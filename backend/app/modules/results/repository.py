from __future__ import annotations

import json
import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


class ResultsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def lock_event(self, event_id: uuid.UUID) -> None:
        await self.session.execute(text("SELECT 1 FROM events WHERE id = :e FOR UPDATE"), {"e": event_id})

    async def event_public(self, event_id: uuid.UUID, user_id: uuid.UUID | None) -> dict[str, Any] | None:
        r = (await self.session.execute(text("""
            SELECT e.id, e.status, e.organizer_id, f.result_kind,
                   (SELECT c.role FROM event_collaborators c WHERE c.event_id = e.id AND c.user_id = :u) AS collab_role
              FROM events e JOIN event_formats f ON f.code = e.format_id WHERE e.id = :e"""), {"e": event_id, "u": user_id})).mappings().first()
        return dict(r) if r else None

    async def distances(self, event_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT d.id, d.title, r.distance_km, r.ascent_m FROM event_distances d LEFT JOIN routes r ON r.id = d.route_id
             WHERE d.event_id = :e ORDER BY d.sort_order, d.created_at"""), {"e": event_id})
        return [dict(r) for r in rows.mappings()]

    async def candidates(self, event_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT r.id, r.user_id, r.bib_number, r.distance_id, d.title AS distance_title,
                   u.last_name || ' ' || u.first_name || COALESCE(' ' || u.middle_name, '') AS name
              FROM event_registrations r JOIN users u ON u.id = r.user_id JOIN event_distances d ON d.id = r.distance_id
             WHERE r.event_id = :e AND r.status IN ('confirmed', 'pending')"""), {"e": event_id})
        return [dict(r) for r in rows.mappings()]

    async def has_final(self, event_id: uuid.UUID) -> bool:
        return (await self.session.execute(text("SELECT 1 FROM event_protocols WHERE event_id = :e AND kind = 'final'"), {"e": event_id})).first() is not None

    async def protocol_status(self, event_id: uuid.UUID) -> str | None:
        r = (await self.session.execute(text("SELECT kind FROM event_protocols WHERE event_id = :e ORDER BY (kind = 'final') DESC, published_at DESC LIMIT 1"), {"e": event_id})).first()
        return r[0] if r else None

    async def protocol_files(self, event_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT p.id, p.kind, p.published_at, f.storage_key FROM event_protocols p LEFT JOIN files f ON f.id = p.file_id
             WHERE p.event_id = :e ORDER BY (p.kind = 'final') DESC, p.published_at DESC"""), {"e": event_id})
        return [dict(r) for r in rows.mappings()]

    async def clear(self, event_id: uuid.UUID) -> None:
        await self.session.execute(text("DELETE FROM event_results WHERE event_id = :e"), {"e": event_id})
        await self.session.execute(text("DELETE FROM event_protocols WHERE event_id = :e AND kind = 'preliminary'"), {"e": event_id})

    async def insert_results(self, rows: list[dict[str, Any]]) -> None:
        if not rows:
            return
        await self.session.execute(text("""
            INSERT INTO event_results (id, event_id, distance_id, registration_id, user_id, participant_name, bib_number, gender, category, status, finish_time_ms,
                                       rank_overall, rank_gender, splits, credited_distance_km, credited_ascent_m, published_at)
            VALUES (:id, :event_id, :distance_id, :registration_id, :user_id, :name, :bib, :gender, :category, :status, :time, :rank, :rank_g,
                    CAST(:splits AS jsonb), :km, :asc, now())"""), [{**r, "splits": json.dumps(r["splits"], ensure_ascii=False) if r["splits"] else None} for r in rows])

    async def insert_protocol(self, event_id: uuid.UUID, file_id: uuid.UUID | None, kind: str, user_id: uuid.UUID) -> None:
        await self.session.execute(text("INSERT INTO event_protocols (event_id, file_id, kind, published_by) VALUES (:e, :f, :k, :u)"), {"e": event_id, "f": file_id, "k": kind, "u": user_id})

    async def distance_summaries(self, event_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT d.id, d.title, r.distance_km, count(x.id) FILTER (WHERE x.status = 'finished') AS finishers
              FROM event_distances d LEFT JOIN routes r ON r.id = d.route_id
              LEFT JOIN event_results x ON x.distance_id = d.id AND x.published_at IS NOT NULL
             WHERE d.event_id = :e GROUP BY d.id, d.title, d.sort_order, d.created_at, r.distance_km ORDER BY d.sort_order, d.created_at"""), {"e": event_id})
        return [dict(r) for r in rows.mappings()]

    async def published(self, event_id: uuid.UUID, distance_id: uuid.UUID | None, q: str | None, offset: int, limit: int) -> list[dict[str, Any]]:
        where, p = ["x.event_id = :e", "x.published_at IS NOT NULL"], {"e": event_id, "off": offset, "lim": limit + 1}
        if distance_id:
            where.append("x.distance_id = :d")
            p["d"] = distance_id
        if q:
            where.append("(x.participant_name ILIKE :q OR x.bib_number::text = :qb)")
            p["q"], p["qb"] = f"%{q.replace('%', '').replace('_', '')}%", q.strip()
        sql = f"""SELECT x.id, x.distance_id, x.rank_overall, x.rank_gender, x.participant_name, x.bib_number, x.gender, x.category, x.status, x.finish_time_ms, x.splits
                    FROM event_results x JOIN event_distances d ON d.id = x.distance_id
                   WHERE {' AND '.join(where)}
                   ORDER BY d.sort_order, d.created_at, (x.rank_overall IS NULL), x.rank_overall, x.participant_name, x.id OFFSET :off LIMIT :lim"""  # noqa: S608
        return [dict(r) for r in (await self.session.execute(text(sql), p)).mappings()]

    async def my_results(self, user_id: uuid.UUID, offset: int, limit: int) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT x.id, x.distance_id, x.rank_overall, x.rank_gender, x.participant_name, x.bib_number, x.gender, x.category, x.status, x.finish_time_ms, x.splits,
                   d.title AS distance_title, e.slug, e.title, e.start_at, e.timezone
              FROM event_results x JOIN events e ON e.id = x.event_id JOIN event_distances d ON d.id = x.distance_id
             WHERE x.user_id = :u AND x.published_at IS NOT NULL ORDER BY e.start_at DESC, x.id OFFSET :off LIMIT :lim"""), {"u": user_id, "off": offset, "lim": limit + 1})
        return [dict(r) for r in rows.mappings()]
