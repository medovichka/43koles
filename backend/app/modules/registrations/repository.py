from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

EVENT_BASIC = """SELECT id, slug, title, status, registration_mode, registration_opens_at, registration_deadline, waitlist_enabled,
                        start_at, end_at, timezone, organizer_id, external_url FROM events WHERE id = :id"""


class RegistrationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def event_basic(self, event_id: uuid.UUID) -> dict[str, Any] | None:
        r = (await self.session.execute(text(EVENT_BASIC), {"id": event_id})).mappings().first()
        return dict(r) if r else None

    async def collab_role(self, event_id: uuid.UUID, user_id: uuid.UUID) -> str | None:
        r = (await self.session.execute(text("SELECT role FROM event_collaborators WHERE event_id = :e AND user_id = :u"),
                                        {"e": event_id, "u": user_id})).first()
        return r[0] if r else None

    async def distance_event_id(self, distance_id: uuid.UUID) -> uuid.UUID | None:
        """Событие дистанции — нужно promote_waitlist, когда известен только distance_id (сбой → None, а не исключение)."""
        try:
            r = (await self.session.execute(text("SELECT event_id FROM event_distances WHERE id = :d"), {"d": distance_id})).first()
        except Exception:  # noqa: BLE001 - защитный вызов: любая ошибка БД не должна ломать сохранение дистанций
            return None
        return r[0] if r else None

    async def distance(self, distance_id: uuid.UUID, event_id: uuid.UUID) -> dict[str, Any] | None:
        r = (await self.session.execute(text("""SELECT id, title, capacity, registered_count FROM event_distances
                                                 WHERE id = :d AND event_id = :e"""), {"d": distance_id, "e": event_id})).mappings().first()
        return dict(r) if r else None

    async def claim_slot(self, distance_id: uuid.UUID, event_id: uuid.UUID) -> bool:
        """Атомарный захват слота (§4.3): гонка за последнее место исключена на уровне БД."""
        r = await self.session.execute(text("""
            UPDATE event_distances SET registered_count = registered_count + 1
             WHERE id = :d AND event_id = :e AND (capacity IS NULL OR registered_count < capacity)
         RETURNING id"""), {"d": distance_id, "e": event_id})
        return r.first() is not None

    async def release_counter(self, distance_id: uuid.UUID) -> None:
        await self.session.execute(text(
            "UPDATE event_distances SET registered_count = registered_count - 1 WHERE id = :d AND registered_count > 0"), {"d": distance_id})

    async def active_for_user(self, event_id: uuid.UUID, user_id: uuid.UUID, *, for_update: bool = False) -> dict[str, Any] | None:
        sql = ("SELECT id, event_id, distance_id, user_id, status FROM event_registrations "
               "WHERE event_id = :e AND user_id = :u AND status IN ('pending', 'confirmed', 'waitlist')")
        r = (await self.session.execute(text(sql + (" FOR UPDATE" if for_update else "")), {"e": event_id, "u": user_id})).mappings().first()
        return dict(r) if r else None

    async def insert(self, reg: dict[str, Any]) -> None:
        await self.session.execute(text("""
            INSERT INTO event_registrations (id, event_id, distance_id, user_id, status, waiver_accepted_at, note)
            VALUES (:id, :event_id, :distance_id, :user_id, :status, now(), :note)"""), reg)

    async def get(self, reg_id: uuid.UUID, *, for_update: bool = False) -> dict[str, Any] | None:
        sql = """SELECT r.id, r.event_id, r.distance_id, r.user_id, r.status, r.bib_number, r.note, r.created_at, r.status_changed_at,
                        e.organizer_id, e.status AS event_status, e.registration_mode, e.title, e.slug
                   FROM event_registrations r JOIN events e ON e.id = r.event_id WHERE r.id = :id"""
        r = (await self.session.execute(text(sql + (" FOR UPDATE OF r" if for_update else "")), {"id": reg_id})).mappings().first()
        return dict(r) if r else None

    async def set_status(self, reg_id: uuid.UUID, status: str) -> None:
        await self.session.execute(text("UPDATE event_registrations SET status = :s WHERE id = :id"), {"s": status, "id": reg_id})

    async def set_bib(self, reg_id: uuid.UUID, bib: int | None) -> None:
        await self.session.execute(text("UPDATE event_registrations SET bib_number = :b WHERE id = :id"), {"b": bib, "id": reg_id})

    async def next_waitlisted(self, distance_id: uuid.UUID) -> dict[str, Any] | None:
        """Первый в очереди (FIFO); SKIP LOCKED — параллельные отмены продвигают разных людей, а не блокируются."""
        r = (await self.session.execute(text("""
            SELECT r.id, r.user_id, r.event_id, e.registration_mode, e.title, e.slug
              FROM event_registrations r JOIN events e ON e.id = r.event_id
             WHERE r.distance_id = :d AND r.status = 'waitlist'
             ORDER BY r.created_at ASC, r.id ASC LIMIT 1 FOR UPDATE OF r SKIP LOCKED"""), {"d": distance_id})).mappings().first()
        return dict(r) if r else None

    async def waitlist_position(self, reg_id: uuid.UUID, distance_id: uuid.UUID) -> int:
        r = await self.session.execute(text("""
            SELECT count(*) FROM event_registrations x
             WHERE x.distance_id = :d AND x.status = 'waitlist'
               AND (x.created_at, x.id) <= (SELECT created_at, id FROM event_registrations WHERE id = :id)"""), {"d": distance_id, "id": reg_id})
        return int(r.scalar_one())

    # ── списки ──
    async def organizer_list(self, event_id: uuid.UUID, *, status: str | None, distance_id: uuid.UUID | None, q: str | None,
                             cursor: tuple[str, str] | None, limit: int | None) -> list[dict[str, Any]]:
        where, p = ["r.event_id = :e"], {"e": event_id}
        if status:
            where.append("r.status = :st")
            p["st"] = status
        if distance_id:
            where.append("r.distance_id = :d")
            p["d"] = distance_id
        if q:
            where.append("(u.last_name || ' ' || u.first_name || ' ' || u.email::text) ILIKE :q")
            p["q"] = f"%{q.replace('%', '').replace('_', '')}%"
        if cursor:
            where.append("(r.created_at, r.id) > (CAST(:c_ts AS timestamptz), CAST(:c_id AS uuid))")
            p["c_ts"], p["c_id"] = cursor
        limit_sql = ""
        if limit is not None:
            limit_sql, p["lim"] = " LIMIT :lim", limit + 1
        sql = f"""SELECT r.id, r.event_id, r.distance_id, d.title AS distance_title, r.status, r.bib_number, r.note, r.waiver_accepted_at,
                         r.created_at, r.status_changed_at, u.id AS user_id, u.last_name, u.first_name, u.middle_name, u.email::text AS email,
                         u.city, u.birth_year, u.gender, (u.vk_user_id IS NOT NULL) AS vk_linked
                    FROM event_registrations r JOIN users u ON u.id = r.user_id JOIN event_distances d ON d.id = r.distance_id
                   WHERE {' AND '.join(where)} ORDER BY r.created_at, r.id{limit_sql}"""  # noqa: S608
        return [dict(r) for r in (await self.session.execute(text(sql), p)).mappings()]

    async def organizer_item(self, reg_id: uuid.UUID) -> dict[str, Any] | None:
        """Полная карточка заявки для организатора (после PATCH /organizer/registrations/{id})."""
        r = (await self.session.execute(text("""
            SELECT r.id, r.event_id, r.distance_id, d.title AS distance_title, r.status, r.bib_number, r.note, r.waiver_accepted_at,
                   r.created_at, r.status_changed_at, u.id AS user_id, u.last_name, u.first_name, u.middle_name, u.email::text AS email,
                   u.city, u.birth_year, u.gender, (u.vk_user_id IS NOT NULL) AS vk_linked
              FROM event_registrations r
              JOIN users u ON u.id = r.user_id
              JOIN event_distances d ON d.id = r.distance_id
             WHERE r.id = :id"""), {"id": reg_id})).mappings().first()
        return dict(r) if r else None

    async def participants(self, event_id: uuid.UUID, cursor: tuple[str, str] | None, limit: int) -> tuple[dict[str, int], list[dict[str, Any]]]:
        counts = (await self.session.execute(text("""
            SELECT count(*) FILTER (WHERE status = 'confirmed') AS c, count(*) FILTER (WHERE status = 'waitlist') AS w
              FROM event_registrations WHERE event_id = :e"""), {"e": event_id})).mappings().one()
        where, p = "r.event_id = :e AND r.status = 'confirmed'", {"e": event_id, "lim": limit + 1}
        if cursor:
            where += " AND (r.created_at, r.id) > (CAST(:c_ts AS timestamptz), CAST(:c_id AS uuid))"
            p["c_ts"], p["c_id"] = cursor
        rows = await self.session.execute(text(f"""
            SELECT r.id, r.created_at, r.distance_id, d.title AS distance_title, r.bib_number, u.profile_public,
                   u.last_name, u.first_name, u.city
              FROM event_registrations r JOIN users u ON u.id = r.user_id JOIN event_distances d ON d.id = r.distance_id
             WHERE {where} ORDER BY r.created_at, r.id LIMIT :lim"""), p)  # noqa: S608
        return {"total_confirmed": counts["c"], "total_waitlist": counts["w"]}, [dict(r) for r in rows.mappings()]

    async def my_list(self, user_id: uuid.UUID, status: str | None, cursor: tuple[str, str] | None, limit: int) -> list[dict[str, Any]]:
        where, p = ["r.user_id = :u"], {"u": user_id, "lim": limit + 1}
        if status:
            where.append("r.status = :st")
            p["st"] = status
        if cursor:
            where.append("(r.created_at, r.id) < (CAST(:c_ts AS timestamptz), CAST(:c_id AS uuid))")
            p["c_ts"], p["c_id"] = cursor
        sql = f"""SELECT r.id, r.event_id, r.distance_id, r.status, r.bib_number, r.note, r.created_at, r.status_changed_at,
                         d.title AS distance_title, e.slug, e.title, e.start_at, e.end_at, e.timezone, e.status AS event_status,
                         e.registration_opens_at, e.registration_deadline
                    FROM event_registrations r JOIN events e ON e.id = r.event_id JOIN event_distances d ON d.id = r.distance_id
                   WHERE {' AND '.join(where)} ORDER BY r.created_at DESC, r.id DESC LIMIT :lim"""  # noqa: S608
        return [dict(r) for r in (await self.session.execute(text(sql), p)).mappings()]

    async def future_active(self, user_id: uuid.UUID, now: datetime) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT r.id, r.distance_id, r.status FROM event_registrations r JOIN events e ON e.id = r.event_id
             WHERE r.user_id = :u AND r.status IN ('pending', 'confirmed', 'waitlist') AND e.status = 'published' AND e.start_at > :now
             ORDER BY r.id FOR UPDATE OF r"""), {"u": user_id, "now": now})
        return [dict(r) for r in rows.mappings()]

    async def calendar_events(self, user_id: uuid.UUID, since: datetime) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT e.id, e.slug, e.title, e.summary, e.start_at, e.end_at, e.status, ST_Y(e.start_point) AS lat, ST_X(e.start_point) AS lon,
                   e.start_point_name, e.start_address, e.updated_at
              FROM event_registrations r JOIN events e ON e.id = r.event_id
             WHERE r.user_id = :u AND r.status IN ('pending', 'confirmed') AND e.status IN ('published', 'cancelled') AND e.end_at > :since
             ORDER BY e.start_at LIMIT 500"""), {"u": user_id, "since": since})
        return [dict(r) for r in rows.mappings()]

    async def token_state(self, user_id: uuid.UUID) -> dict[str, Any] | None:
        r = (await self.session.execute(text("SELECT token_version, blocked_at, deleted_at FROM users WHERE id = :u"), {"u": user_id})).mappings().first()
        return dict(r) if r else None
