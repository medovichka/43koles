"""События: публичные списки/карта/карточка, кабинет организатора, модерация, SEO. Бизнес-правила — в domain.py."""
from __future__ import annotations

import html
import json
import logging
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import write_audit
from app.core.cache import Cache
from app.core.config import Settings
from app.core.errors import AppError, not_found, validation_error
from app.core.ids import new_id
from app.core.markdown import render_markdown
from app.core.pagination import decode_cursor, encode_cursor
from app.core.principal import Principal
from app.core.schemas import Page
from app.core.text import clean_str, slugify, utcnow
from app.modules.events import domain
from app.modules.events.filters import EventFilters
from app.modules.events.ics import build_calendar
from app.modules.events.policies import Cap, PUBLIC_STATUSES, capabilities, has_cap
from app.modules.events.repository import EventRepository
from app.modules.events.schemas import (
    AnnouncementIn, AnnouncementOut, CollaboratorIn, CollaboratorOut, DistanceIn, DistanceOut, EventCard, EventCreateIn,
    EventDetail, EventUpdateIn, MapOut, MyRegistration, OrganizerEventListItem, OrganizerEventOut, OrganizerRef, Ref,
    RegistrationCounters, RouteSummary,
)
from app.modules.files.service import FileService
from app.modules.weather.service import WeatherService

log = logging.getLogger(__name__)
# BOARD_TTL удалён: лента и карта больше не кэшируются в Valkey (см. board()/map())
DICT_TTL, MAP_LIMIT, MAP_PREVIEW_LIMIT = 3600, 500, 150
NON_NULLABLE = {"title", "discipline_id", "format_id", "start_at", "end_at", "timezone", "registration_mode", "waitlist_enabled"}
TEXT_FIELDS = {"summary", "start_point_name", "start_address", "fee_note", "external_url"}


def _notifications():  # noqa: ANN202 - ленивый импорт: модуль уведомлений зависит от событий
    from app.modules.notifications import service as notif

    return notif


class EventsService:
    def __init__(self, session: AsyncSession, cache: Cache, settings: Settings, files: FileService, weather: WeatherService) -> None:
        self.session, self.cache, self.settings, self.files, self.weather = session, cache, settings, files, weather
        self.repo = EventRepository(session)

    # ───────────────────────── сборка карточек ─────────────────────────
    def _distance_out(self, d: dict[str, Any]) -> DistanceOut:
        cap = d["capacity"]
        summary = None
        if d.get("route_id") is not None and d.get("distance_km") is not None:
            summary = RouteSummary(route_id=d["route_id"], distance_km=float(d["distance_km"]), ascent_m=d["ascent_m"], descent_m=d["descent_m"],
                                   surface_breakdown=d["surface_breakdown"], elevation_source=d["elevation_source"])
        return DistanceOut(id=d["id"], title=d["title"], capacity=cap, registered_count=d["registered_count"],
                           free_slots=None if cap is None else max(0, cap - d["registered_count"]), start_at=d["start_at"],
                           time_limit_minutes=d["time_limit_minutes"], sort_order=d["sort_order"], route_id=d["route_id"], route_summary=summary)

    def phase_of(self, r: dict[str, Any], now: datetime) -> str:
        return domain.compute_phase(status=r["status"], start_at=r["start_at"], end_at=r["end_at"],
                                    registration_opens_at=r["registration_opens_at"], registration_deadline=r["registration_deadline"], now=now)

    @staticmethod
    def protocol_status(r: dict[str, Any], phase: str) -> str | None:
        if r["protocol_kind"] in ("final", "preliminary"):
            return str(r["protocol_kind"])
        return "pending" if phase == "finished" and r["status"] in ("published", "completed") else None

    def _card(self, r: dict[str, Any], dists: list[dict[str, Any]], now: datetime, badge: dict[str, Any] | None) -> EventCard:
        phase = self.phase_of(r, now)
        return EventCard(
            id=r["id"], slug=r["slug"], title=r["title"], summary=r["summary"],
            discipline=Ref(code=r["discipline_id"], title=r["discipline_title"], color_token=r["color_token"]),
            format=Ref(code=r["format_id"], title=r["format_title"], result_kind=r["result_kind"], supports_checkpoints=r["supports_checkpoints"]),
            status=r["status"], phase=phase, start_at=r["start_at"], end_at=r["end_at"], timezone=r["timezone"],  # type: ignore[arg-type]
            start_point=None if r["lat"] is None else {"lat": r["lat"], "lon": r["lon"]},  # type: ignore[arg-type]
            start_point_name=r["start_point_name"], start_address=r["start_address"],
            cover_url=self.files.storage.url_for(r["cover_key"]) if r["cover_key"] else None, registration_mode=r["registration_mode"],
            registration_opens_at=r["registration_opens_at"], registration_deadline=r["registration_deadline"],
            waitlist_enabled=r["waitlist_enabled"], external_url=r["external_url"], fee_note=r["fee_note"],
            distances=[self._distance_out(d) for d in dists], protocol_status=self.protocol_status(r, phase),  # type: ignore[arg-type]
            weather_badge=badge)

    async def _cards(self, rows: list[dict[str, Any]], now: datetime) -> list[EventCard]:
        ids = [r["id"] for r in rows]
        dists = await self.repo.distances_for(ids)
        badges = await self.weather.badges([{"id": r["id"], "start_at": r["start_at"], "lat": r["lat"], "lon": r["lon"]} for r in rows])
        return [self._card(r, dists.get(r["id"], []), now, badges.get(r["id"])) for r in rows]

    async def _overlay(self, cards: list[EventCard], principal: Principal | None) -> list[EventCard]:
        if principal is None or not cards:
            return cards
        ids = [c.id for c in cards]
        regs, favs = await self.repo.my_registrations(principal.id, ids), await self.repo.favorite_ids(principal.id, ids)
        for c in cards:
            c.my_registration_status = regs[c.id]["status"] if c.id in regs else None
            c.is_favorite = c.id in favs
        return cards

    async def _invalidate(self, event_id: uuid.UUID | None = None) -> None:
        await self.cache.bump("board", "map", *( [f"event:{event_id}"] if event_id else []))

    # ───────────────────────── публичное чтение ─────────────────────────
    async def dictionaries(self) -> dict[str, Any]:
        return await self.cache.cached("dict", {}, DICT_TTL, self.repo.dictionaries)  # type: ignore[no-any-return]

    async def board(self, f: EventFilters, principal: Principal | None, cursor: str | None, limit: int) -> Page[EventCard]:
        """Без кэша Valkey: выборка по индексам занимает миллисекунды, а общий кэш рассинхронизировался
        с публикацией/модерацией событий. Личные поля (избранное, мой статус) накладываются поверх."""
        cur = decode_cursor(cursor, 2)
        now = utcnow()
        rows = await self.repo.list_page(f, now, principal.id if principal else None, tuple(cur) if cur else None, limit)  # type: ignore[arg-type]
        has_more, rows = len(rows) > limit, rows[:limit]
        cards = await self._overlay(await self._cards(rows, now), principal)
        nxt = encode_cursor([rows[-1]["start_at"].isoformat(), str(rows[-1]["id"])]) if has_more and rows else None
        return Page[EventCard](items=cards, next_cursor=nxt, has_more=has_more)

    async def map(self, f: EventFilters, principal: Principal | None) -> MapOut:
        """Без кэша Valkey — по той же причине, что и лента: маркеры должны отражать текущий статус."""
        now = utcnow()
        rows = await self.repo.map_points(f, now, principal.id if principal else None, MAP_LIMIT)
        truncated, rows = len(rows) > MAP_LIMIT, rows[:MAP_LIMIT]
        previews = await self.repo.preview_geometries([r["id"] for r in rows[:MAP_PREVIEW_LIMIT]])
        features = [{"type": "Feature", "id": str(r["id"]), "geometry": {"type": "Point", "coordinates": [r["lon"], r["lat"]]},
                     "properties": {"slug": r["slug"], "title": r["title"], "discipline": r["discipline_id"], "format": r["format_id"],
                                    "color_token": r["color_token"], "start_at": r["start_at"].isoformat(), "phase": self.phase_of(r, now),
                                    "status": r["status"]}} for r in rows]
        return MapOut(features=features, preview_routes={str(k): v for k, v in previews.items()}, truncated=truncated)

    async def _load_row(self, row: dict[str, Any] | None, principal: Principal | None) -> dict[str, Any]:
        if row is None:
            raise not_found("Событие")
        role = await self.repo.collab_role(row["id"], principal.id if principal else None)
        if not domain_can_view(principal, row, role):
            raise not_found("Событие")        # чужие черновики неотличимы от несуществующих
        row["_collab_role"] = role
        return row

    async def detail(self, slug: str, principal: Principal | None) -> EventDetail:
        row = await self._load_row(await self.repo.get_by_slug(slug), principal)
        return await self._detail(row, principal)

    async def _detail(self, row: dict[str, Any], principal: Principal | None) -> EventDetail:
        now = utcnow()
        card = (await self._cards([row], now))[0]
        card = (await self._overlay([card], principal))[0]
        regs = await self.repo.my_registrations(principal.id, [row["id"]]) if principal else {}
        r = regs.get(row["id"])
        phase = card.phase
        return EventDetail(
            **card.model_dump(), description_html=row["description_html"],
            organizer=OrganizerRef(id=row["organizer_id"], name=f"{row['org_last_name']} {row['org_first_name']}", city=row["org_city"]),
            has_results=row["protocol_kind"] is not None,
            protocol_pending=phase == "finished" and row["protocol_kind"] != "final" and row["status"] != "cancelled",
            my_registration=MyRegistration(id=r["id"], status=r["status"], distance_id=r["distance_id"], bib_number=r["bib_number"]) if r else None,
            announcements_count=await self.repo.announcements_count(row["id"]))

    async def public_event_row(self, event_id: uuid.UUID, principal: Principal | None) -> dict[str, Any]:
        """Для подресурсов /events/{id}/*: 404 для чужих непубличных событий."""
        return await self._load_row(await self.repo.get_by_id(event_id), principal)

    async def announcements(self, event_id: uuid.UUID, principal: Principal | None) -> list[AnnouncementOut]:
        await self.public_event_row(event_id, principal)
        return [AnnouncementOut(**a) for a in await self.repo.list_announcements(event_id)]

    async def calendar(self, event_id: uuid.UUID, principal: Principal | None) -> tuple[bytes, str]:
        r = await self.public_event_row(event_id, principal)
        body = build_calendar([{k: r[k] for k in ("id", "slug", "title", "summary", "start_at", "end_at", "status", "lat", "lon",
                                                  "start_point_name", "start_address", "updated_at")}], self.settings.public_base_url)
        return body, f"{r['slug']}.ics"

    # ───────────────────────── избранное ─────────────────────────
    async def set_favorite(self, principal: Principal, event_id: uuid.UUID, on: bool) -> None:
        row = await self.repo.get_by_id(event_id)
        if row is None or row["status"] not in PUBLIC_STATUSES:
            if on:
                raise not_found("Событие")
        if on:
            await self.repo.add_favorite(principal.id, event_id)
        else:
            await self.repo.remove_favorite(principal.id, event_id)
        await self.session.commit()

    async def favorites(self, principal: Principal, cursor: str | None, limit: int) -> Page[EventCard]:
        return await self.board(EventFilters(archived=None, favorites_only=True, sort="start_desc"), principal, cursor, limit)

    # ───────────────────────── кабинет организатора ─────────────────────────
    async def _load_for(self, principal: Principal, event_id: uuid.UUID, cap: Cap, *, lock: bool = False) -> dict[str, Any]:
        row = await self.repo.get_by_id(event_id, for_update=lock)
        if row is None:
            raise not_found("Событие")
        role = await self.repo.collab_role(event_id, principal.id)
        if not domain_can_view(principal, row, role):
            raise not_found("Событие")
        if not has_cap(principal, cap, row["organizer_id"], role):
            raise AppError("not_event_owner", "Операция доступна организатору события")
        row["_collab_role"] = role
        return row

    async def event_for_cap(self, principal: Principal, event_id: uuid.UUID, cap: Cap) -> dict[str, Any]:
        """Публичная точка для модулей registrations/results: событие + проверка capability."""
        return await self._load_for(principal, event_id, cap)

    async def _organizer_out(self, row: dict[str, Any], principal: Principal) -> OrganizerEventOut:
        detail = await self._detail(row, principal)
        counters = (await self.repo.counters([row["id"]])).get(row["id"], {})
        caps = sorted(c.value for c in capabilities(principal, row["organizer_id"], row.get("_collab_role")))
        return OrganizerEventOut(**detail.model_dump(), description_md=row["description_md"], rejection_reason=row["rejection_reason"],
                                 cancel_reason=row["cancel_reason"], counters=RegistrationCounters(**counters), capabilities=caps,
                                 updated_at=row["updated_at"], organizer_id=row["organizer_id"])

    async def organizer_get(self, principal: Principal, event_id: uuid.UUID) -> OrganizerEventOut:
        return await self._organizer_out(await self._load_for(principal, event_id, Cap.VIEW_PRIVATE), principal)

    async def organizer_list(self, principal: Principal, status: str | None, cursor: str | None, limit: int) -> Page[OrganizerEventListItem]:
        cur = decode_cursor(cursor, 2)
        rows = await self.repo.organizer_list(principal.id, principal.is_admin, status, tuple(cur) if cur else None, limit)  # type: ignore[arg-type]
        has_more, rows = len(rows) > limit, rows[:limit]
        counters, now = await self.repo.counters([r["id"] for r in rows]), utcnow()
        items = [OrganizerEventListItem(
            id=r["id"], slug=r["slug"], title=r["title"], status=r["status"], phase=self.phase_of(r, now),  # type: ignore[arg-type]
            discipline=Ref(code=r["discipline_id"], title=r["discipline_title"], color_token=r["color_token"]), start_at=r["start_at"],
            end_at=r["end_at"], counters=RegistrationCounters(**counters.get(r["id"], {})), my_role=r["my_role"], updated_at=r["updated_at"])
            for r in rows]
        nxt = encode_cursor([rows[-1]["start_at"].isoformat(), str(rows[-1]["id"])]) if has_more and rows else None
        return Page[OrganizerEventListItem](items=items, next_cursor=nxt, has_more=has_more)

    async def _check_dictionaries(self, discipline_id: str | None, format_id: str | None) -> None:
        d = await self.repo.dictionaries()
        if discipline_id is not None and discipline_id not in {x["code"] for x in d["disciplines"]}:
            raise validation_error("discipline_id", "Неизвестная дисциплина", "unknown_discipline")
        if format_id is not None and format_id not in {x["code"] for x in d["event_formats"]}:
            raise validation_error("format_id", "Неизвестный формат", "unknown_format")

    async def _unique_slug(self, title: str, start_at: datetime) -> str:
        base = slugify(title, max_len=90)
        for candidate in (base, f"{base}-{start_at:%Y-%m}", *(f"{base}-{start_at:%Y}-{n}" for n in range(2, 30))):
            if not await self.repo.slug_exists(candidate):
                return candidate
        return f"{base}-{uuid.uuid4().hex[:8]}"

    async def create(self, principal: Principal, data: EventCreateIn, ip: str | None) -> OrganizerEventOut:
        await self._check_dictionaries(data.discipline_id, data.format_id)
        errors = domain.validate_dates(start_at=data.start_at, end_at=data.end_at, opens_at=data.registration_opens_at, deadline=data.registration_deadline)
        if errors:
            raise AppError("validation_error", "Некорректные даты события", errors=errors)
        if data.slug and await self.repo.slug_exists(data.slug):
            raise AppError("slug_conflict", "Адрес события (slug) уже занят")
        values = data.model_dump(exclude={"slug", "start_point"})
        values.update(id=new_id(), organizer_id=principal.id, slug=data.slug or await self._unique_slug(data.title, data.start_at),
                      description_html=render_markdown(data.description_md), start_point=data.start_point.model_dump() if data.start_point else None)
        for k in TEXT_FIELDS:
            values[k] = clean_str(values.get(k))
        try:
            await self.repo.insert(values)
        except IntegrityError as exc:
            await self.session.rollback()
            raise AppError("slug_conflict", "Адрес события (slug) уже занят") from exc
        await write_audit(self.session, actor_id=principal.id, action="event.created", entity_type="event", entity_id=values["id"], data={"slug": values["slug"]}, ip=ip)
        await self.session.commit()
        return await self._organizer_out(await self._load_for(principal, values["id"], Cap.VIEW_PRIVATE), principal)

    @staticmethod
    def _same(a: Any, b: Any) -> bool:
        # Моменты времени сравниваются по значению: «10:00+03:00» из формы и «07:00+00:00» из БД — одно и то же,
        # иначе неизменённая дата считалась правкой (критическое поле → аудит, рассылка «событие изменено»).
        return bool(a == b)

    async def update(self, principal: Principal, event_id: uuid.UUID, patch: EventUpdateIn, ip: str | None) -> OrganizerEventOut:
        row = await self._load_for(principal, event_id, Cap.EDIT, lock=True)
        raw = patch.model_dump(exclude_unset=True)
        for key in NON_NULLABLE & raw.keys():
            if raw[key] is None:
                raise validation_error(key, "Поле нельзя очистить", "required")
        if "discipline_id" in raw or "format_id" in raw:
            await self._check_dictionaries(raw.get("discipline_id"), raw.get("format_id"))
        for k in TEXT_FIELDS & raw.keys():
            raw[k] = clean_str(raw[k])
        # оставляем только реально изменившиеся поля
        before = {"start_point": None if row["lat"] is None else {"lat": row["lat"], "lon": row["lon"]}, **{k: row[k] for k in row if k in raw}}
        changed = {k: v for k, v in raw.items() if not self._same(before.get(k), v)}
        if not changed:
            return await self._organizer_out(row, principal)
        critical = domain.check_edit(row["status"], set(changed))
        eff = {k: changed.get(k, row[k]) for k in ("start_at", "end_at", "registration_opens_at", "registration_deadline")}
        errors = domain.validate_dates(start_at=eff["start_at"], end_at=eff["end_at"], opens_at=eff["registration_opens_at"], deadline=eff["registration_deadline"])
        if errors:
            raise AppError("validation_error", "Некорректные даты события", errors=errors)
        fields = dict(changed)
        if "start_point" in fields and fields["start_point"] is not None:
            fields["start_point"] = dict(fields["start_point"])
        if "description_md" in fields:
            fields["description_html"] = render_markdown(fields["description_md"])
        await self.repo.update(event_id, fields)
        if row["status"] == "published":
            await self._invalidate(event_id)
            if critical:
                snapshot = {k: _jsonable(before.get(k)) for k in critical}
                await write_audit(self.session, actor_id=principal.id, action="event.updated_critical", entity_type="event", entity_id=event_id,
                                  data={"fields": sorted(critical), "before": snapshot, "after": {k: _jsonable(changed[k]) for k in critical}}, ip=ip)
                await _notifications().enqueue_for_event(self.session, event_id=event_id, type="event_updated", version=utcnow().strftime("%Y%m%d%H%M"),
                                                         payload={"fields": sorted(critical), "title": row["title"], "slug": row["slug"]})
        await self.session.commit()
        return await self._organizer_out(await self._load_for(principal, event_id, Cap.VIEW_PRIVATE), principal)

    async def set_distances(self, principal: Principal, event_id: uuid.UUID, items: list[DistanceIn], ip: str | None) -> list[DistanceOut]:
        row = await self._load_for(principal, event_id, Cap.EDIT, lock=True)
        if row["status"] not in ("draft", "rejected", "published"):
            raise AppError("invalid_status_transition", f"Дистанции нельзя менять в статусе «{row['status']}»")
        if not items:
            raise AppError("event_requires_distance", "Добавьте хотя бы одну дистанцию")
        titles = [i.title.strip().casefold() for i in items]
        if len(set(titles)) != len(titles):
            raise validation_error("distances", "Названия дистанций должны быть уникальными", "duplicate_title")
        if row["registration_mode"] == "open" and any(i.capacity is not None for i in items):
            raise validation_error("distances", "В режиме «свободный сбор» лимит мест не задаётся", "capacity_not_allowed")
        existing = {d["id"]: d for d in await self.repo.distances_with_usage(event_id)}
        for i in items:
            if i.id is not None and i.id not in existing:
                raise not_found("Дистанция")
        keep_ids = {i.id for i in items if i.id is not None}
        for did, d in existing.items():
            if did not in keep_ids and (d["has_regs"] or d["has_results"]):
                raise AppError("distance_in_use", f"Дистанцию «{d['title']}» нельзя удалить: есть заявки или результаты")
        for i in items:
            if i.id is not None and i.capacity is not None and i.capacity < existing[i.id]["registered_count"]:
                raise AppError("capacity_below_registered", f"Лимит «{i.title}» меньше числа заявок ({existing[i.id]['registered_count']})")
        route_ids = [i.route_id for i in items if i.route_id is not None]
        ok = await self.repo.routes_available(route_ids, None if principal.is_admin else [principal.id, row["organizer_id"]])
        if any(r not in ok for r in route_ids):
            raise not_found("Маршрут")
        route_changed, capacity_grew = False, []
        # Сначала удаляем убранные дистанции: иначе новая дистанция с названием удаляемой
        # («убрал 100 км, добавил 100 км заново») нарушала UNIQUE (event_id, title) → 500.
        try:
            for did in set(existing) - keep_ids:
                await self.repo.delete_distance(did)
            for pos, i in enumerate(items):
                payload = {"title": i.title.strip(), "route_id": i.route_id, "capacity": i.capacity, "start_at": i.start_at, "time_limit_minutes": i.time_limit_minutes}
                if i.id is None:
                    await self.repo.insert_distance(event_id, {**payload, "id": new_id()}, pos)
                else:
                    old = existing[i.id]
                    route_changed |= old["route_id"] != i.route_id
                    if old["capacity"] is not None and (i.capacity is None or i.capacity > old["capacity"]):
                        capacity_grew.append(i.id)
                    await self.repo.update_distance(i.id, payload, pos)
            await self.session.flush()
        except IntegrityError as exc:
            # Обмен названиями между дистанциями (UNIQUE title) или заявка, пришедшая после проверки лимита
            # (CHECK registered_count <= capacity): конфликт данных, а не сбой сервера.
            await self.session.rollback()
            raise AppError("validation_error", "Не удалось сохранить дистанции: названия пересекаются или изменилось число заявок — обновите страницу",
                           errors=[{"field": "distances", "code": "conflict", "message": "Конфликт при сохранении дистанций"}]) from exc
        if row["status"] == "published" and route_changed:
            await write_audit(self.session, actor_id=principal.id, action="event.route_changed", entity_type="event", entity_id=event_id, data={}, ip=ip)
            await _notifications().enqueue_for_event(self.session, event_id=event_id, type="route_changed", version=utcnow().strftime("%Y%m%d%H%M"),
                                                     payload={"title": row["title"], "slug": row["slug"]}, debounce_minutes=10)
        if capacity_grew and row["waitlist_enabled"]:
            from app.modules.registrations.service import RegistrationsService

            for did in capacity_grew:
                await RegistrationsService.promote_waitlist(self.session, did)
        await self.session.commit()
        await self._invalidate(event_id)
        dists = (await self.repo.distances_for([event_id])).get(event_id, [])
        return [self._distance_out(d) for d in dists]

    async def set_cover(self, principal: Principal, event_id: uuid.UUID, raw: bytes, filename: str | None) -> OrganizerEventOut:
        row = await self._load_for(principal, event_id, Cap.EDIT, lock=True)
        if row["status"] in ("completed", "cancelled", "pending_review"):
            raise AppError("invalid_status_transition", "В этом статусе обложку менять нельзя")
        rec = await self.files.store_cover(principal.id, raw, filename)
        old = row["cover_file_id"]
        await self.repo.update(event_id, {"cover_file_id": rec.id})
        if old and (old_rec := await self.files.repo.get(old)):
            await self.session.flush()
            await self.files.delete(old_rec)
        await self.session.commit()
        await self._invalidate(event_id)
        return await self._organizer_out(await self._load_for(principal, event_id, Cap.VIEW_PRIVATE), principal)

    async def delete_cover(self, principal: Principal, event_id: uuid.UUID) -> None:
        row = await self._load_for(principal, event_id, Cap.EDIT, lock=True)
        old = row["cover_file_id"]
        await self.repo.update(event_id, {"cover_file_id": None})
        if old and (rec := await self.files.repo.get(old)):
            await self.session.flush()
            await self.files.delete(rec)
        await self.session.commit()
        await self._invalidate(event_id)

    async def submit(self, principal: Principal, event_id: uuid.UUID, ip: str | None) -> OrganizerEventOut:
        row = await self._load_for(principal, event_id, Cap.EDIT, lock=True)
        new_status = domain.transition(row["status"], "submit")
        dists = (await self.repo.distances_for([event_id])).get(event_id, [])
        errors: list[dict[str, Any]] = []
        if not dists:
            raise AppError("event_requires_distance", "Добавьте хотя бы одну дистанцию перед отправкой на модерацию")
        if row["start_at"] <= utcnow():
            errors.append({"field": "start_at", "code": "in_past", "message": "Дата старта уже прошла"})
        if row["lat"] is None:
            errors.append({"field": "start_point", "code": "required", "message": "Укажите точку старта на карте"})
        if row["registration_mode"] == "external" and not row["external_url"]:
            errors.append({"field": "external_url", "code": "required", "message": "Для внешней регистрации укажите ссылку"})
        if errors:
            raise AppError("validation_error", "Событие не готово к отправке на модерацию", errors=errors)
        await self.repo.update(event_id, {"status": new_status, "rejection_reason": None})
        await write_audit(self.session, actor_id=principal.id, action="event.submitted", entity_type="event", entity_id=event_id, data={}, ip=ip)
        await self.session.commit()
        return await self._organizer_out(await self._load_for(principal, event_id, Cap.VIEW_PRIVATE), principal)

    async def cancel(self, principal: Principal, event_id: uuid.UUID, reason: str, ip: str | None) -> OrganizerEventOut:
        row = await self._load_for(principal, event_id, Cap.EDIT, lock=True)
        new_status = domain.transition(row["status"], "cancel")
        await self.repo.update(event_id, {"status": new_status, "cancel_reason": reason})
        await write_audit(self.session, actor_id=principal.id, action="event.cancelled", entity_type="event", entity_id=event_id, data={"reason": reason}, ip=ip)
        await _notifications().enqueue_for_event(self.session, event_id=event_id, type="event_cancelled", version="1",
                                                 payload={"title": row["title"], "slug": row["slug"], "reason": reason})
        await self.session.commit()
        await self._invalidate(event_id)
        return await self._organizer_out(await self._load_for(principal, event_id, Cap.VIEW_PRIVATE), principal)

    async def delete(self, principal: Principal, event_id: uuid.UUID, ip: str | None) -> None:
        row = await self._load_for(principal, event_id, Cap.DELETE, lock=True)
        if row["status"] not in ("draft", "rejected"):
            raise AppError("invalid_status_transition", "Удалять можно только черновики и отклонённые события")
        cover = row["cover_file_id"]
        await self.repo.delete(event_id)
        await write_audit(self.session, actor_id=principal.id, action="event.deleted", entity_type="event", entity_id=event_id, data={"slug": row["slug"]}, ip=ip)
        await self.session.flush()
        if cover and (rec := await self.files.repo.get(cover)):
            await self.files.delete(rec)
        await self.session.commit()

    # ───────────────────────── завершение (вызывается results) ─────────────────────────
    async def complete(self, event_id: uuid.UUID, actor_id: uuid.UUID, ip: str | None) -> None:
        row = await self.repo.get_by_id(event_id, for_update=True)
        if row is None:
            raise not_found("Событие")
        new_status = domain.transition(row["status"], "complete")
        await self.repo.update(event_id, {"status": new_status})
        await write_audit(self.session, actor_id=actor_id, action="event.completed", entity_type="event", entity_id=event_id, data={}, ip=ip)

    # ───────────────────────── модерация (admin) ─────────────────────────
    async def moderate(self, admin: Principal, event_id: uuid.UUID, action: str, reason: str | None, ip: str | None) -> dict[str, Any]:
        row = await self.repo.get_by_id(event_id, for_update=True)
        if row is None:
            raise not_found("Событие")
        new_status = domain.transition(row["status"], action)
        if action == "approve" and row["start_at"] <= utcnow():
            raise AppError("invalid_status_transition", "Событие уже началось — публикация невозможна")
        if action == "reject" and not (reason and reason.strip()):
            raise validation_error("reason", "Укажите причину отклонения", "required")
        fields: dict[str, Any] = {"status": new_status}
        if action == "approve":
            fields.update(rejection_reason=None, published_at=row["published_at"] or utcnow())
        elif action == "reject":
            fields["rejection_reason"] = reason
        await self.repo.update(event_id, fields)
        audit_action = {"approve": "event.approved", "reject": "event.rejected", "unpublish": "event.unpublished"}[action]
        await write_audit(self.session, actor_id=admin.id, action=audit_action, entity_type="event", entity_id=event_id,
                          data={"from": row["status"], "to": new_status, "reason": reason}, ip=ip)
        await _notifications().enqueue_for_user(self.session, user_id=row["organizer_id"], type="moderation_result", version=f"{action}:{utcnow():%Y%m%d%H%M%S}",
                                                payload={"title": row["title"], "slug": row["slug"], "decision": action, "reason": reason, "event_id": str(event_id)})
        await self.session.commit()
        await self._invalidate(event_id)
        return {"id": event_id, "status": new_status}

    async def admin_list(self, status: str | None, cursor: str | None, limit: int) -> Page[OrganizerEventListItem]:
        admin = Principal(uuid.UUID(int=0), "admin", True)
        return await self.organizer_list(admin, status or "pending_review", cursor, limit)

    # ───────────────────────── объявления и соорганизаторы ─────────────────────────
    async def add_announcement(self, principal: Principal, event_id: uuid.UUID, data: AnnouncementIn) -> AnnouncementOut:
        row = await self._load_for(principal, event_id, Cap.EDIT)
        if row["status"] != "published":
            raise AppError("invalid_status_transition", "Объявления доступны только для опубликованных событий")
        aid, now = new_id(), utcnow()
        html_body = render_markdown(data.body_md)
        await self.repo.add_announcement({"id": aid, "e": event_id, "a": principal.id, "t": data.title, "md": data.body_md, "html": html_body, "p": data.pinned})
        await _notifications().enqueue_for_event(self.session, event_id=event_id, type="announcement", version=str(aid),
                                                 payload={"title": row["title"], "slug": row["slug"], "announcement_title": data.title})
        await self.session.commit()
        await self._invalidate(event_id)
        return AnnouncementOut(id=aid, title=data.title, body_html=html_body, pinned=data.pinned, created_at=now)

    async def delete_announcement(self, principal: Principal, event_id: uuid.UUID, ann_id: uuid.UUID) -> None:
        await self._load_for(principal, event_id, Cap.EDIT)
        if not await self.repo.delete_announcement(event_id, ann_id):
            raise not_found("Объявление")
        await self.session.commit()

    async def list_collaborators(self, principal: Principal, event_id: uuid.UUID) -> list[CollaboratorOut]:
        await self._load_for(principal, event_id, Cap.MANAGE_COLLABORATORS)
        return [CollaboratorOut(**c) for c in await self.repo.list_collaborators(event_id)]

    async def add_collaborator(self, principal: Principal, event_id: uuid.UUID, data: CollaboratorIn) -> list[CollaboratorOut]:
        row = await self._load_for(principal, event_id, Cap.MANAGE_COLLABORATORS)
        user = await self.repo.user_by_email(str(data.email).strip().lower())
        if user is None:
            raise not_found("Пользователь с таким e-mail")
        if user["id"] == row["organizer_id"]:
            raise validation_error("email", "Организатор уже управляет событием", "already_owner")
        await self.repo.upsert_collaborator(event_id, user["id"], data.role, principal.id)
        await self.session.commit()
        return [CollaboratorOut(**c) for c in await self.repo.list_collaborators(event_id)]

    async def remove_collaborator(self, principal: Principal, event_id: uuid.UUID, user_id: uuid.UUID) -> None:
        await self._load_for(principal, event_id, Cap.MANAGE_COLLABORATORS)
        if not await self.repo.remove_collaborator(event_id, user_id):
            raise not_found("Участник команды")
        await self.session.commit()

    # ───────────────────────── SEO ─────────────────────────
    async def sitemap_xml(self) -> bytes:
        async def load() -> dict[str, Any]:
            base = self.settings.public_base_url.rstrip("/")
            urls = [f"<url><loc>{base}/</loc></url>", f"<url><loc>{base}/archive</loc></url>"]
            for r in await self.repo.sitemap_rows():
                urls.append(f"<url><loc>{base}/events/{html.escape(r['slug'])}</loc><lastmod>{r['updated_at']:%Y-%m-%d}</lastmod></url>")
            return {"xml": '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + "".join(urls) + "</urlset>"}

        return str((await self.cache.cached("board", {"sitemap": 1}, 3600, load))["xml"]).encode()

    async def share_html(self, slug: str) -> str:
        row = await self.repo.get_by_slug(slug)
        if row is None or row["status"] not in PUBLIC_STATUSES:
            raise not_found("Событие")
        base = self.settings.public_base_url.rstrip("/")
        url = f"{base}/events/{row['slug']}"
        e = lambda v: html.escape(str(v or ""), quote=True)  # noqa: E731
        desc = row["summary"] or f"{row['discipline_title']} · {row['format_title']} · {row['start_at']:%d.%m.%Y}"
        image = (base + self.files.storage.url_for(row["cover_key"])) if row["cover_key"] else f"{base}/og-default.png"
        ld: dict[str, Any] = {
            "@context": "https://schema.org", "@type": "SportsEvent", "name": row["title"], "description": desc, "sport": "Cycling",
            "startDate": row["start_at"].isoformat(), "endDate": row["end_at"].isoformat(), "url": url, "image": [image],
            "eventStatus": "https://schema.org/EventCancelled" if row["status"] == "cancelled" else "https://schema.org/EventScheduled",
            "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
            "organizer": {"@type": "Person", "name": f"{row['org_last_name']} {row['org_first_name']}"},
            "location": {"@type": "Place", "name": row["start_point_name"] or "Старт", "address": row["start_address"] or "Кировская область, Россия"}}
        if row["lat"] is not None:
            ld["location"]["geo"] = {"@type": "GeoCoordinates", "latitude": row["lat"], "longitude": row["lon"]}
        ld_json = json.dumps(ld, ensure_ascii=False).replace("</", "<\\/")
        return (f'<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>{e(row["title"])} — 43Колеса</title>'
                f'<meta name="description" content="{e(desc)}"><link rel="canonical" href="{e(url)}">'
                f'<meta property="og:type" content="website"><meta property="og:site_name" content="43Колеса">'
                f'<meta property="og:title" content="{e(row["title"])}"><meta property="og:description" content="{e(desc)}">'
                f'<meta property="og:url" content="{e(url)}"><meta property="og:image" content="{e(image)}">'
                f'<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{e(row["title"])}">'
                f'<meta name="twitter:description" content="{e(desc)}"><meta name="twitter:image" content="{e(image)}">'
                f'<meta http-equiv="refresh" content="0; url={e(url)}"><script type="application/ld+json">{ld_json}</script></head>'
                f'<body><p><a href="{e(url)}">{e(row["title"])}</a></p></body></html>')


def domain_can_view(principal: Principal | None, row: dict[str, Any], role: str | None) -> bool:
    from app.modules.events.policies import can_view_event

    return can_view_event(principal, row["status"], row["organizer_id"], role)


def _jsonable(v: Any) -> Any:
    return v.isoformat() if isinstance(v, datetime) else v
