from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


class AdminRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ── заявки организаторов ──
    async def has_pending_application(self, user_id: uuid.UUID) -> bool:
        r = await self.session.execute(
            text("SELECT 1 FROM organizer_applications WHERE user_id = :u AND status = 'pending'"),
            {"u": user_id},
        )
        return r.first() is not None

    async def insert_application(self, app_id: uuid.UUID, user_id: uuid.UUID, motivation: str) -> dict[str, Any]:
        r = (await self.session.execute(text("""
            INSERT INTO organizer_applications (id, user_id, motivation, status)
            VALUES (:id, :u, :m, 'pending')
            RETURNING id, user_id, motivation, status, reviewed_by, reviewed_at, created_at, updated_at
        """), {"id": app_id, "u": user_id, "m": motivation})).mappings().one()
        return dict(r)

    async def my_applications(self, user_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT id, user_id, motivation, status, reviewed_by, reviewed_at, created_at, updated_at
              FROM organizer_applications
             WHERE user_id = :u
             ORDER BY created_at DESC, id DESC
             LIMIT 20
        """), {"u": user_id})
        return [dict(r) for r in rows.mappings()]

    async def get_application(self, app_id: uuid.UUID, *, for_update: bool = False) -> dict[str, Any] | None:
        sql = """
            SELECT a.id, a.user_id, a.motivation, a.status, a.reviewed_by, a.reviewed_at, a.created_at, a.updated_at,
                   u.email::text AS email, u.last_name, u.first_name, u.city, u.role, u.deleted_at
              FROM organizer_applications a
              JOIN users u ON u.id = a.user_id
             WHERE a.id = :id
        """ + (" FOR UPDATE OF a" if for_update else "")
        r = (await self.session.execute(text(sql), {"id": app_id})).mappings().first()
        return dict(r) if r else None

    async def set_application_status(self, app_id: uuid.UUID, status: str, reviewer_id: uuid.UUID) -> dict[str, Any]:
        r = (await self.session.execute(text("""
            UPDATE organizer_applications
               SET status = :st, reviewed_by = :by, reviewed_at = now()
             WHERE id = :id
            RETURNING id, user_id, motivation, status, reviewed_by, reviewed_at, created_at, updated_at
        """), {"st": status, "by": reviewer_id, "id": app_id})).mappings().one()
        return dict(r)

    async def list_applications(self, status: str | None, cursor: tuple[str, str] | None, limit: int) -> list[dict[str, Any]]:
        where, params = ["TRUE"], {"lim": limit + 1}
        if status and status != "all":
            where.append("a.status = :st")
            params["st"] = status
        if cursor:
            where.append("(a.created_at, a.id) < (CAST(:c_ts AS timestamptz), CAST(:c_id AS uuid))")
            params["c_ts"], params["c_id"] = cursor
        sql = f"""
            SELECT a.id, a.user_id, a.motivation, a.status, a.reviewed_by, a.reviewed_at, a.created_at, a.updated_at,
                   u.email::text AS email, u.last_name, u.first_name, u.city
              FROM organizer_applications a
              JOIN users u ON u.id = a.user_id
             WHERE {' AND '.join(where)}
             ORDER BY a.created_at DESC, a.id DESC
             LIMIT :lim
        """  # noqa: S608
        return [dict(r) for r in (await self.session.execute(text(sql), params)).mappings()]

    async def promote_to_organizer(self, user_id: uuid.UUID) -> bool:
        """Повышает athlete → organizer с инкрементом token_version. Возвращает True, если роль изменилась."""
        res = await self.session.execute(text("""
            UPDATE users
               SET role = 'organizer', token_version = token_version + 1
             WHERE id = :u AND role = 'athlete' AND deleted_at IS NULL
         RETURNING id
        """), {"u": user_id})
        return res.first() is not None

    # ── журнал аудита ──
    async def list_audit(
        self,
        *,
        actor_id: uuid.UUID | None,
        entity_type: str | None,
        entity_id: uuid.UUID | None,
        action: str | None,
        date_from: datetime | None,
        date_to: datetime | None,
        cursor: int | None,
        limit: int,
    ) -> list[dict[str, Any]]:
        where, params = ["TRUE"], {"lim": limit + 1}
        if actor_id is not None:
            where.append("a.actor_id = :actor")
            params["actor"] = actor_id
        if entity_type:
            where.append("a.entity_type = :etype")
            params["etype"] = entity_type
        if entity_id is not None:
            where.append("a.entity_id = :eid")
            params["eid"] = entity_id
        if action:
            where.append("a.action = :act")
            params["act"] = action
        if date_from is not None:
            where.append("a.created_at >= :dfrom")
            params["dfrom"] = date_from
        if date_to is not None:
            where.append("a.created_at <= :dto")
            params["dto"] = date_to
        if cursor is not None:
            where.append("a.id < :cid")
            params["cid"] = cursor
        sql = f"""
            SELECT a.id, a.actor_id, a.action, a.entity_type, a.entity_id, a.data,
                   host(a.ip) AS ip, a.created_at,
                   u.email::text AS actor_email,
                   CASE WHEN u.id IS NOT NULL THEN u.last_name || ' ' || u.first_name ELSE NULL END AS actor_name
              FROM audit_log a
              LEFT JOIN users u ON u.id = a.actor_id
             WHERE {' AND '.join(where)}
             ORDER BY a.id DESC
             LIMIT :lim
        """  # noqa: S608
        return [dict(r) for r in (await self.session.execute(text(sql), params)).mappings()]
