"""Результаты: CSV preview → сопоставление → commit (места, протокол, completed, статистика, уведомления)."""
from __future__ import annotations

import asyncio
import logging
import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import write_audit
from app.core.cache import Cache
from app.core.config import Settings
from app.core.errors import AppError, not_found, validation_error
from app.core.pagination import decode_cursor, encode_cursor
from app.core.principal import Principal
from app.core.schemas import Page
from app.core.text import utcnow
from app.modules.events.policies import Cap, can_view_event
from app.modules.events.service import EventsService
from app.modules.files.service import FileService
from app.modules.notifications.service import enqueue_for_event
from app.modules.results.csv_import import parse_csv, validate_for_kind
from app.modules.results.matching import RegCandidate, match_rows
from app.modules.results.ranking import RankInput, assign_ranks, credited
from app.modules.results.repository import ResultsRepository
from app.modules.results.schemas import (
    CommitOut, DistanceSummaryOut, MyResultEvent, MyResultItem, PreviewMatch, PreviewOut, PreviewRow, PreviewSummary, ProtocolOut, ResultRowOut,
    ResultsCommitIn, ResultsOut, UnmatchedRegistration,
)

log = logging.getLogger(__name__)
PREVIEW_PREFIX = "results_preview:"
MAX_PAGE = 500


class ResultsService:
    def __init__(self, session: AsyncSession, cache: Cache, settings: Settings, files: FileService, events: EventsService) -> None:
        self.session, self.cache, self.settings, self.files, self.events = session, cache, settings, files, events
        self.repo = ResultsRepository(session)

    # ───────── публичное чтение ─────────
    async def _visible(self, principal: Principal | None, event_id: uuid.UUID) -> dict[str, Any]:
        ev = await self.repo.event_public(event_id, principal.id if principal else None)
        if ev is None or not can_view_event(principal, ev["status"], ev["organizer_id"], ev["collab_role"]):
            raise not_found("Событие")
        return ev

    async def results(self, principal: Principal | None, event_id: uuid.UUID, distance_id: uuid.UUID | None, q: str | None, cursor: str | None, limit: int) -> ResultsOut:
        ev = await self._visible(principal, event_id)
        cur = decode_cursor(cursor, 1)
        offset, limit = int(cur[0]) if cur else 0, max(1, min(limit, MAX_PAGE))
        rows = await self.repo.published(event_id, distance_id, (q or "").strip() or None, offset, limit)
        has_more, rows = len(rows) > limit, rows[:limit]
        return ResultsOut(
            result_kind=ev["result_kind"], protocol_status=await self.repo.protocol_status(event_id),  # type: ignore[arg-type]
            distances=[DistanceSummaryOut(id=d["id"], title=d["title"], distance_km=None if d["distance_km"] is None else float(d["distance_km"]), finishers=d["finishers"])
                       for d in await self.repo.distance_summaries(event_id)],
            items=[ResultRowOut(**r) for r in rows], next_cursor=encode_cursor([offset + limit]) if has_more else None, has_more=has_more)

    async def protocols(self, principal: Principal | None, event_id: uuid.UUID) -> list[ProtocolOut]:
        await self._visible(principal, event_id)
        return [ProtocolOut(id=p["id"], kind=p["kind"], published_at=p["published_at"], url=self.files.storage.url_for(p["storage_key"]) if p["storage_key"] else None)
                for p in await self.repo.protocol_files(event_id)]

    async def my_results(self, principal: Principal, cursor: str | None, limit: int) -> Page[MyResultItem]:
        cur = decode_cursor(cursor, 1)
        offset, limit = int(cur[0]) if cur else 0, max(1, min(limit, 100))
        rows = await self.repo.my_results(principal.id, offset, limit)
        has_more, rows = len(rows) > limit, rows[:limit]
        items = [MyResultItem(**ResultRowOut(**{k: r[k] for k in ResultRowOut.model_fields}).model_dump(), distance_title=r["distance_title"],
                              event=MyResultEvent(slug=r["slug"], title=r["title"], start_at=r["start_at"], timezone=r["timezone"])) for r in rows]
        return Page[MyResultItem](items=items, next_cursor=encode_cursor([offset + limit]) if has_more else None, has_more=has_more)

    # ───────── организатор: предпросмотр ─────────
    async def preview(self, principal: Principal, event_id: uuid.UUID, raw: bytes, filename: str | None) -> PreviewOut:
        ev = await self.events.event_for_cap(principal, event_id, Cap.ENTER_RESULTS)
        if ev["status"] not in ("published", "completed"):
            raise AppError("invalid_status_transition", "Результаты можно загружать только для опубликованного события")
        parsed = await asyncio.to_thread(parse_csv, raw)
        kind = ev["result_kind"]
        validate_for_kind(parsed.rows, kind)
        dists = await self.repo.distances(event_id)
        dmap = {d["id"]: d["title"] for d in dists}
        cands = await self.repo.candidates(event_id)
        regs = [RegCandidate(c["id"], c["user_id"], c["bib_number"], c["name"], c["distance_id"], c["distance_title"]) for c in cands]
        matches = {m.row: m for m in match_rows(parsed.rows, regs, dmap)}
        names = {c["id"]: c["name"] for c in cands}
        out_rows: list[PreviewRow] = []
        for r in parsed.rows:
            m = matches[r.index]
            row = PreviewRow(row=r.index, bib=r.bib, name=r.name, distance=r.distance, distance_id=m.distance_id, gender=r.gender, category=r.category, status=r.status,
                             finish_time_ms=r.finish_time_ms, splits=r.splits, errors=list(r.errors),
                             matched=PreviewMatch(registration_id=m.registration_id, name=names[m.registration_id], method=m.method or "", score=m.score) if m.registration_id else None)
            if m.distance_id is None and not row.errors:
                row.errors.append("не удалось определить дистанцию — укажите её в файле или вручную")
            if row.distance and m.distance_id is None:
                row.warnings.append(f"дистанция «{row.distance}» не найдена среди дистанций события")
            if m.method == "fuzzy":
                row.warnings.append(f"имя сопоставлено приблизительно ({int(m.score * 100)}%) — проверьте")
            out_rows.append(row)
        used = {m.registration_id for m in matches.values() if m.registration_id}
        unmatched = [UnmatchedRegistration(registration_id=c["id"], name=c["name"], bib=c["bib_number"], distance_id=c["distance_id"], distance_title=c["distance_title"])
                     for c in cands if c["id"] not in used]
        rec = await self.files.store_protocol(principal.id, raw, filename)
        preview_id = uuid.uuid4()
        payload = {"event_id": str(event_id), "user_id": str(principal.id), "file_id": str(rec.id), "kind": kind,
                   "rows": [r.model_dump(mode="json") for r in out_rows]}
        await self.cache.set_json(PREVIEW_PREFIX + str(preview_id), payload, self.settings.results_preview_ttl_s)
        if await self.cache.get_json(PREVIEW_PREFIX + str(preview_id)) is None:
            raise AppError("service_unavailable", "Хранилище предпросмотра временно недоступно — повторите загрузку")
        await self.session.commit()
        return PreviewOut(
            preview_id=preview_id, filename=filename, result_kind=kind, unknown_columns=parsed.unknown_columns, unmatched_registrations=unmatched,
            distances=[{"id": str(d["id"]), "title": d["title"]} for d in dists],
            summary=PreviewSummary(total=len(out_rows), matched=sum(1 for r in out_rows if r.matched), unmatched=sum(1 for r in out_rows if not r.matched),
                                   with_errors=sum(1 for r in out_rows if r.errors), finished=sum(1 for r in out_rows if r.status == "finished")),
            rows=out_rows)

    # ───────── организатор: публикация ─────────
    async def commit(self, principal: Principal, event_id: uuid.UUID, body: ResultsCommitIn, ip: str | None) -> CommitOut:
        ev = await self.events.event_for_cap(principal, event_id, Cap.ENTER_RESULTS)
        await self.repo.lock_event(event_id)
        if ev["status"] not in ("published", "completed"):
            raise AppError("invalid_status_transition", "Результаты можно публиковать только для опубликованного события")
        if await self.repo.has_final(event_id):
            raise AppError("final_protocol_exists", "Финальный протокол уже опубликован")
        if ev["start_at"] > utcnow():
            raise AppError("invalid_status_transition", "Событие ещё не началось")
        data = await self.cache.get_json(PREVIEW_PREFIX + str(body.preview_id))
        if not data or data["event_id"] != str(event_id) or data["user_id"] != str(principal.id):
            raise validation_error("preview_id", "Предпросмотр устарел — загрузите файл заново", "preview_expired")
        kind = ev["result_kind"]
        dists = {d["id"]: d for d in await self.repo.distances(event_id)}
        cands = {c["id"]: c for c in await self.repo.candidates(event_id)}
        rows: dict[int, dict[str, Any]] = {r["row"]: r for r in data["rows"]}

        for ov in body.overrides:                                     # ручные правки организатора
            r = rows.get(ov.row)
            if r is None:
                raise validation_error("overrides", f"Нет строки №{ov.row}", "unknown_row")
            if ov.unlink:
                r["matched"] = None
            elif ov.registration_id is not None:
                c = cands.get(ov.registration_id)
                if c is None:
                    raise validation_error("overrides", f"Заявка не найдена среди заявок события (строка {ov.row})", "unknown_registration")
                r["matched"] = {"registration_id": str(c["id"]), "name": c["name"], "method": "manual", "score": 1.0}
                r["distance_id"] = str(c["distance_id"])
            if ov.distance_id is not None:
                if ov.distance_id not in dists:
                    raise validation_error("overrides", f"Дистанция не найдена (строка {ov.row})", "unknown_distance")
                r["distance_id"] = str(ov.distance_id)
            r["errors"] = [e for e in r["errors"] if "дистанцию" not in e] if r.get("distance_id") else r["errors"]

        problems = [f"строка {r['row']}: {e}" for r in rows.values() for e in r["errors"]]
        used: set[str] = set()
        for r in rows.values():
            reg = (r.get("matched") or {}).get("registration_id")
            if reg:
                if reg in used:
                    problems.append(f"строка {r['row']}: заявка уже использована в другой строке")
                used.add(reg)
        if problems:
            raise AppError("validation_error", "В протоколе есть ошибки — исправьте файл или сопоставление", errors=[{"field": "rows", "code": "invalid_row", "message": p} for p in problems[:30]])

        inputs: list[RankInput] = []
        out: list[dict[str, Any]] = []
        for key, r in rows.items():
            reg_id = (r.get("matched") or {}).get("registration_id")
            c = cands.get(uuid.UUID(reg_id)) if reg_id else None
            did = uuid.UUID(r["distance_id"])
            name = r["name"] or (c["name"] if c else "Без имени")
            inputs.append(RankInput(key, did, r.get("gender"), r["status"], r.get("finish_time_ms"), r.get("bib") or (c["bib_number"] if c else None), name))
            out.append({"key": key, "id": uuid.uuid4(), "event_id": event_id, "distance_id": did, "registration_id": uuid.UUID(reg_id) if reg_id else None,
                        "user_id": c["user_id"] if c else None, "name": name, "bib": r.get("bib") or (c["bib_number"] if c else None), "gender": r.get("gender"),
                        "category": r.get("category"), "status": r["status"], "time": r.get("finish_time_ms"), "splits": r.get("splits") or None})
        if body.mark_missing_as_dns:
            for cid, c in cands.items():
                if str(cid) not in used:
                    k = -len(out) - 1
                    inputs.append(RankInput(k, c["distance_id"], None, "dns", None, c["bib_number"], c["name"]))
                    out.append({"key": k, "id": uuid.uuid4(), "event_id": event_id, "distance_id": c["distance_id"], "registration_id": cid, "user_id": c["user_id"], "name": c["name"],
                                "bib": c["bib_number"], "gender": None, "category": None, "status": "dns", "time": None, "splits": None})
        ranks = assign_ranks(inputs, kind)
        for o in out:
            d = dists[o["distance_id"]]
            o["rank"], o["rank_g"] = ranks[o["key"]]
            o["km"], o["asc"] = credited(o["status"], float(d["distance_km"]) if d["distance_km"] is not None else None, d["ascent_m"])
            del o["key"]

        await self.repo.clear(event_id)
        await self.repo.insert_results(out)
        await self.repo.insert_protocol(event_id, uuid.UUID(data["file_id"]), body.kind, principal.id)
        if body.kind == "final" and ev["status"] == "published":
            await self.events.complete(event_id, principal.id, ip)
        await write_audit(self.session, actor_id=principal.id, action=f"results.{body.kind}", entity_type="event", entity_id=event_id, data={"rows": len(out)}, ip=ip)
        await enqueue_for_event(self.session, event_id=event_id, type="results_published", version=body.kind, statuses=("confirmed",),
                                payload={"title": ev["title"], "slug": ev["slug"], "kind": body.kind})
        await self.session.commit()
        await self.cache.delete(PREVIEW_PREFIX + str(body.preview_id))
        affected = {o["user_id"] for o in out if o["user_id"]}
        await self.cache.bump("board", "map", f"event:{event_id}", *[f"user_stats:{u}" for u in affected])
        return CommitOut(kind=body.kind, results_count=len(out), matched_count=sum(1 for o in out if o["registration_id"]))

    async def reset(self, principal: Principal, event_id: uuid.UUID, ip: str | None) -> None:
        await self.events.event_for_cap(principal, event_id, Cap.ENTER_RESULTS)
        await self.repo.lock_event(event_id)
        if await self.repo.has_final(event_id):
            raise AppError("final_protocol_exists", "Финальный протокол опубликован — сброс невозможен")
        await self.repo.clear(event_id)
        await write_audit(self.session, actor_id=principal.id, action="results.reset", entity_type="event", entity_id=event_id, data={}, ip=ip)
        await self.session.commit()
        await self.cache.bump("board", "map", f"event:{event_id}")


