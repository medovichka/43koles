from __future__ import annotations

import json
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.events.filters import PUBLIC, EventFilters, build_where

EVENT_SELECT = """
SELECT e.id, e.slug, e.organizer_id, e.title, e.summary, e.description_md, e.description_html, e.discipline_id, e.format_id,
       e.status, e.rejection_reason, e.cancel_reason, e.start_at, e.end_at, e.timezone, e.registration_mode,
       e.registration_opens_at, e.registration_deadline, e.waitlist_enabled,
       ST_Y(e.start_point) AS lat, ST_X(e.start_point) AS lon, e.start_point_name, e.start_address,
       e.cover_file_id, cf.storage_key AS cover_key, e.external_url, e.fee_note, e.published_at, e.created_at, e.updated_at,
       d.title AS discipline_title, d.color_token, f.title AS format_title, f.result_kind, f.supports_checkpoints,
       u.last_name AS org_last_name, u.first_name AS org_first_name, u.city AS org_city,
       (SELECT p.kind FROM event_protocols p WHERE p.event_id = e.id
         ORDER BY (p.kind = 'final') DESC, p.published_at DESC LIMIT 1) AS protocol_kind
  FROM events e
  JOIN disciplines d ON d.code = e.discipline_id
  JOIN event_formats f ON f.code = e.format_id
  JOIN users u ON u.id = e.organizer_id
  LEFT JOIN files cf ON cf.id = e.cover_file_id
"""

UPDATABLE = frozenset({
    "slug", "title", "summary", "description_md", "description_html", "discipline_id", "format_id", "status", "rejection_reason",
    "cancel_reason", "start_at", "end_at", "timezone", "registration_mode", "registration_opens_at", "registration_deadline",
    "waitlist_enabled", "start_point_name", "start_address", "cover_file_id", "external_url", "fee_note", "published_at"})


class EventRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ───────────────────────── чтение ─────────────────────────
    async def get_by_slug(self, slug: str) -> dict[str, Any] | None:
        r = (await self.session.execute(text(EVENT_SELECT + " WHERE e.slug = :s"), {"s": slug})).mappings().first()
        return dict(r) if r else None

    async def get_by_id(self, event_id: uuid.UUID, *, for_update: bool = False) -> dict[str, Any] | None:
        sql = EVENT_SELECT + " WHERE e.id = :id" + (" FOR UPDATE OF e" if for_update else "")
        r = (await self.session.execute(text(sql), {"id": event_id})).mappings().first()
        return dict(r) if r else None

    async def list_page(self, f: EventFilters, now: datetime, user_id: uuid.UUID | None,
                        cursor: tuple[str, str] | None, limit: int) -> list[dict[str, Any]]:
        where, p = build_where(f, now, user_id)
        asc = f.sort != "start_desc"
        if cursor:
            where.append(f"(e.start_at, e.id) {'>' if asc else '<'} (CAST(:c_ts AS timestamptz), CAST(:c_id AS uuid))")
            p["c_ts"], p["c_id"] = cursor
        order = "e.start_at ASC, e.id ASC" if asc else "e.start_at DESC, e.id DESC"
        p["lim"] = limit + 1
        sql = f"{EVENT_SELECT} WHERE {' AND '.join(where)} ORDER BY {order} LIMIT :lim"  # noqa: S608 - фрагменты WHERE статичны, значения — bind-параметры
        return [dict(r) for r in (await self.session.execute(text(sql), p)).mappings()]

    async def map_points(self, f: EventFilters, now: datetime, user_id: uuid.UUID | None, limit: int) -> list[dict[str, Any]]:
        where, p = build_where(f, now, user_id)
        where.append("e.start_point IS NOT NULL")
        p["lim"] = limit + 1
        sql = f"""SELECT e.id, e.slug, e.title, e.discipline_id, e.format_id, e.status, e.start_at, e.end_at,
                         e.registration_opens_at, e.registration_deadline, ST_Y(e.start_point) AS lat,
                         ST_X(e.start_point) AS lon, d.color_token
                    FROM events e JOIN disciplines d ON d.code = e.discipline_id
                   WHERE {' AND '.join(where)} ORDER BY e.start_at, e.id LIMIT :lim"""  # noqa: S608
        return [dict(r) for r in (await self.session.execute(text(sql), p)).mappings()]

    async def preview_geometries(self, event_ids: list[uuid.UUID]) -> dict[uuid.UUID, dict[str, Any]]:
        if not event_ids:
            return {}
        rows = await self.session.execute(text("""
            SELECT DISTINCT ON (ed.event_id) ed.event_id, ST_AsGeoJSON(r.geometry_preview, 5) AS g
              FROM event_distances ed JOIN routes r ON r.id = ed.route_id
             WHERE ed.event_id = ANY(CAST(:ids AS uuid[])) ORDER BY ed.event_id, r.distance_km DESC"""), {"ids": event_ids})
        return {r["event_id"]: json.loads(r["g"]) for r in rows.mappings()}

    async def distances_for(self, event_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[dict[str, Any]]]:
        if not event_ids:
            return {}
        rows = await self.session.execute(text("""
            SELECT d.id, d.event_id, d.title, d.route_id, d.capacity, d.registered_count, d.start_at, d.time_limit_minutes,
                   d.sort_order, r.distance_km, r.ascent_m, r.descent_m, r.surface_breakdown, r.elevation_source
              FROM event_distances d LEFT JOIN routes r ON r.id = d.route_id
             WHERE d.event_id = ANY(CAST(:ids AS uuid[])) ORDER BY d.event_id, d.sort_order, d.created_at, d.id"""), {"ids": event_ids})
        out: dict[uuid.UUID, list[dict[str, Any]]] = {}
        for r in rows.mappings():
            out.setdefault(r["event_id"], []).append(dict(r))
        return out

    async def my_registrations(self, user_id: uuid.UUID, event_ids: list[uuid.UUID]) -> dict[uuid.UUID, dict[str, Any]]:
        if not event_ids:
            return {}
        rows = await self.session.execute(text("""
            SELECT id, event_id, status, distance_id, bib_number FROM event_registrations
             WHERE user_id = :u AND event_id = ANY(CAST(:ids AS uuid[])) AND status IN ('pending', 'confirmed', 'waitlist')"""),
            {"u": user_id, "ids": event_ids})
        return {r["event_id"]: dict(r) for r in rows.mappings()}

    async def favorite_ids(self, user_id: uuid.UUID, event_ids: list[uuid.UUID]) -> set[uuid.UUID]:
        if not event_ids:
            return set()
        rows = await self.session.execute(text(
            "SELECT event_id FROM favorite_events WHERE user_id = :u AND event_id = ANY(CAST(:ids AS uuid[]))"), {"u": user_id, "ids": event_ids})
        return {r[0] for r in rows}

    async def counters(self, event_ids: list[uuid.UUID]) -> dict[uuid.UUID, dict[str, int]]:
        if not event_ids:
            return {}
        rows = await self.session.execute(text("""
            SELECT event_id, count(*) FILTER (WHERE status = 'pending') AS pending,
                   count(*) FILTER (WHERE status = 'confirmed') AS confirmed, count(*) FILTER (WHERE status = 'waitlist') AS waitlist
              FROM event_registrations WHERE event_id = ANY(CAST(:ids AS uuid[])) GROUP BY event_id"""), {"ids": event_ids})
        return {r["event_id"]: {"pending": r["pending"], "confirmed": r["confirmed"], "waitlist": r["waitlist"]} for r in rows.mappings()}

    async def announcements_count(self, event_id: uuid.UUID) -> int:
        return int((await self.session.execute(text("SELECT count(*) FROM event_announcements WHERE event_id = :id"), {"id": event_id})).scalar_one())

    async def collab_role(self, event_id: uuid.UUID, user_id: uuid.UUID | None) -> str | None:
        if user_id is None:
            return None
        row = (await self.session.execute(text("SELECT role FROM event_collaborators WHERE event_id = :e AND user_id = :u"),
                                          {"e": event_id, "u": user_id})).first()
        return row[0] if row else None

    async def organizer_list(self, user_id: uuid.UUID, is_admin: bool, status: str | None, cursor: tuple[str, str] | None,
                             limit: int) -> list[dict[str, Any]]:
        where = ["TRUE"] if is_admin else [
            "(e.organizer_id = :u OR EXISTS (SELECT 1 FROM event_collaborators c WHERE c.event_id = e.id AND c.user_id = :u))"]
        p: dict[str, Any] = {"u": user_id, "lim": limit + 1}
        if status:
            where.append("e.status = :st")
            p["st"] = status
        if cursor:
            where.append("(e.start_at, e.id) < (CAST(:c_ts AS timestamptz), CAST(:c_id AS uuid))")
            p["c_ts"], p["c_id"] = cursor
        sql = f"""{EVENT_SELECT} WHERE {' AND '.join(where)} ORDER BY e.start_at DESC, e.id DESC LIMIT :lim"""  # noqa: S608
        rows = [dict(r) for r in (await self.session.execute(text(sql), p)).mappings()]
        roles = {r["event_id"]: r["role"] for r in (await self.session.execute(text(
            "SELECT event_id, role FROM event_collaborators WHERE user_id = :u"), {"u": user_id})).mappings()}
        for r in rows:
            r["my_role"] = "admin" if is_admin and r["organizer_id"] != user_id else ("owner" if r["organizer_id"] == user_id else roles.get(r["id"], "co_organizer"))
        return rows

    async def slug_exists(self, slug: str) -> bool:
        return (await self.session.execute(text("SELECT 1 FROM events WHERE slug = :s"), {"s": slug})).first() is not None

    # ───────────────────────── запись ─────────────────────────
    async def insert(self, v: dict[str, Any]) -> None:
        sp = v.get("start_point")
        await self.session.execute(text("""
            INSERT INTO events (id, slug, organizer_id, title, summary, description_md, description_html, discipline_id, format_id,
                                start_at, end_at, timezone, registration_mode, registration_opens_at, registration_deadline,
                                waitlist_enabled, start_point, start_point_name, start_address, external_url, fee_note)
            VALUES (:id, :slug, :org, :title, :summary, :md, :html, :disc, :fmt, :start, :end, :tz, :mode, :opens, :deadline, :wl,
                    CASE WHEN CAST(:lon AS float8) IS NULL THEN NULL
                         ELSE ST_SetSRID(ST_MakePoint(CAST(:lon AS float8), CAST(:lat AS float8)), 4326) END,
                    :spn, :addr, :url, :fee)"""), {
            "id": v["id"], "slug": v["slug"], "org": v["organizer_id"], "title": v["title"], "summary": v.get("summary"),
            "md": v.get("description_md", ""), "html": v.get("description_html", ""), "disc": v["discipline_id"], "fmt": v["format_id"],
            "start": v["start_at"], "end": v["end_at"], "tz": v["timezone"], "mode": v["registration_mode"],
            "opens": v.get("registration_opens_at"), "deadline": v.get("registration_deadline"), "wl": v.get("waitlist_enabled", False),
            "lon": sp["lon"] if sp else None, "lat": sp["lat"] if sp else None, "spn": v.get("start_point_name"),
            "addr": v.get("start_address"), "url": v.get("external_url"), "fee": v.get("fee_note")})

    async def update(self, event_id: uuid.UUID, fields: dict[str, Any]) -> None:
        sets, p = [], {"id": event_id}
        for key, value in fields.items():
            if key == "start_point":
                if value is None:
                    sets.append("start_point = NULL")
                else:
                    sets.append("start_point = ST_SetSRID(ST_MakePoint(:sp_lon, :sp_lat), 4326)")
                    p["sp_lon"], p["sp_lat"] = value["lon"], value["lat"]
            elif key in UPDATABLE:
                sets.append(f"{key} = :{key}")   # имена колонок — только из белого списка UPDATABLE
                p[key] = value
            else:
                raise KeyError(f"поле {key} нельзя обновлять")
        if sets:
            await self.session.execute(text(f"UPDATE events SET {', '.join(sets)} WHERE id = :id"), p)  # noqa: S608

    async def delete(self, event_id: uuid.UUID) -> None:
        await self.session.execute(text("DELETE FROM events WHERE id = :id"), {"id": event_id})

    # ───────────────────────── дистанции ─────────────────────────
    async def distances_with_usage(self, event_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT d.id, d.title, d.route_id, d.capacity, d.registered_count, d.start_at, d.time_limit_minutes, d.sort_order,
                   EXISTS (SELECT 1 FROM event_registrations r WHERE r.distance_id = d.id) AS has_regs,
                   EXISTS (SELECT 1 FROM event_results x WHERE x.distance_id = d.id) AS has_results
              FROM event_distances d WHERE d.event_id = :e ORDER BY d.sort_order, d.created_at FOR UPDATE OF d"""), {"e": event_id})
        return [dict(r) for r in rows.mappings()]

    async def insert_distance(self, event_id: uuid.UUID, d: dict[str, Any], sort_order: int) -> uuid.UUID:
        did = d["id"]
        await self.session.execute(text("""
            INSERT INTO event_distances (id, event_id, title, route_id, capacity, start_at, time_limit_minutes, sort_order)
            VALUES (:id, :e, :title, :route, :cap, :start, :limit, :ord)"""), {
            "id": did, "e": event_id, "title": d["title"], "route": d.get("route_id"), "cap": d.get("capacity"),
            "start": d.get("start_at"), "limit": d.get("time_limit_minutes"), "ord": sort_order})
        return did  # type: ignore[no-any-return]

    async def update_distance(self, did: uuid.UUID, d: dict[str, Any], sort_order: int) -> None:
        await self.session.execute(text("""
            UPDATE event_distances SET title = :title, route_id = :route, capacity = :cap, start_at = :start,
                   time_limit_minutes = :limit, sort_order = :ord WHERE id = :id"""), {
            "id": did, "title": d["title"], "route": d.get("route_id"), "cap": d.get("capacity"), "start": d.get("start_at"),
            "limit": d.get("time_limit_minutes"), "ord": sort_order})

    async def delete_distance(self, did: uuid.UUID) -> None:
        await self.session.execute(text("DELETE FROM event_distances WHERE id = :id"), {"id": did})

    async def routes_available(self, route_ids: list[uuid.UUID], owner_ids: list[uuid.UUID] | None) -> set[uuid.UUID]:
        """Маршруты, которые можно привязать: созданные перечисленными авторами; owner_ids=None (admin) — любые существующие."""
        if not route_ids:
            return set()
        sql = "SELECT id FROM routes WHERE id = ANY(CAST(:ids AS uuid[]))" + ("" if owner_ids is None else " AND created_by = ANY(CAST(:owners AS uuid[]))")
        params: dict[str, Any] = {"ids": route_ids}
        if owner_ids is not None:
            params["owners"] = owner_ids
        return {r[0] for r in await self.session.execute(text(sql), params)}

    # ───────────────────────── избранное ─────────────────────────
    async def add_favorite(self, user_id: uuid.UUID, event_id: uuid.UUID) -> None:
        await self.session.execute(text(
            "INSERT INTO favorite_events (user_id, event_id) VALUES (:u, :e) ON CONFLICT DO NOTHING"), {"u": user_id, "e": event_id})

    async def remove_favorite(self, user_id: uuid.UUID, event_id: uuid.UUID) -> None:
        await self.session.execute(text("DELETE FROM favorite_events WHERE user_id = :u AND event_id = :e"), {"u": user_id, "e": event_id})

    # ───────────────────────── объявления / соорганизаторы ─────────────────────────
    async def add_announcement(self, a: dict[str, Any]) -> None:
        await self.session.execute(text("""
            INSERT INTO event_announcements (id, event_id, author_id, title, body_md, body_html, pinned)
            VALUES (:id, :e, :a, :t, :md, :html, :p)"""), a)

    async def list_announcements(self, event_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT id, title, body_html, pinned, created_at FROM event_announcements
             WHERE event_id = :e ORDER BY pinned DESC, created_at DESC LIMIT 100"""), {"e": event_id})
        return [dict(r) for r in rows.mappings()]

    async def delete_announcement(self, event_id: uuid.UUID, ann_id: uuid.UUID) -> int:
        res = await self.session.execute(text("DELETE FROM event_announcements WHERE id = :a AND event_id = :e"), {"a": ann_id, "e": event_id})
        return res.rowcount or 0  # type: ignore[attr-defined]

    async def list_collaborators(self, event_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT c.user_id, c.role, u.email::text AS email, u.last_name || ' ' || u.first_name AS name
              FROM event_collaborators c JOIN users u ON u.id = c.user_id WHERE c.event_id = :e ORDER BY c.created_at"""), {"e": event_id})
        return [dict(r) for r in rows.mappings()]

    async def user_by_email(self, email: str) -> dict[str, Any] | None:
        r = (await self.session.execute(text("""
            SELECT id, last_name || ' ' || first_name AS name, email::text AS email FROM users
             WHERE email = :e AND deleted_at IS NULL AND blocked_at IS NULL"""), {"e": email})).mappings().first()
        return dict(r) if r else None

    async def upsert_collaborator(self, event_id: uuid.UUID, user_id: uuid.UUID, role: str, added_by: uuid.UUID) -> None:
        await self.session.execute(text("""
            INSERT INTO event_collaborators (event_id, user_id, role, added_by) VALUES (:e, :u, :r, :by)
            ON CONFLICT (event_id, user_id) DO UPDATE SET role = EXCLUDED.role"""), {"e": event_id, "u": user_id, "r": role, "by": added_by})

    async def remove_collaborator(self, event_id: uuid.UUID, user_id: uuid.UUID) -> int:
        res = await self.session.execute(text("DELETE FROM event_collaborators WHERE event_id = :e AND user_id = :u"), {"e": event_id, "u": user_id})
        return res.rowcount or 0  # type: ignore[attr-defined]

    # ───────────────────────── SEO / справочники ─────────────────────────
    async def sitemap_rows(self) -> list[dict[str, Any]]:
        rows = await self.session.execute(text(
            "SELECT slug, updated_at FROM events e WHERE " + PUBLIC + " ORDER BY start_at DESC LIMIT 20000"))  # noqa: S608
        return [dict(r) for r in rows.mappings()]

    async def dictionaries(self) -> dict[str, list[dict[str, Any]]]:
        d = await self.session.execute(text("SELECT code, title, color_token FROM disciplines ORDER BY sort_order"))
        f = await self.session.execute(text("SELECT code, title, result_kind, supports_checkpoints FROM event_formats ORDER BY sort_order"))
        return {"disciplines": [dict(r) for r in d.mappings()], "event_formats": [dict(r) for r in f.mappings()]}
