from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.users.models import User


class UserRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, user_id: uuid.UUID, *, for_update: bool = False) -> User | None:
        stmt = select(User).where(User.id == user_id)
        if for_update:
            stmt = stmt.with_for_update()
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_many(self, ids: list[uuid.UUID]) -> dict[uuid.UUID, User]:
        if not ids:
            return {}
        rows = (await self.session.execute(select(User).where(User.id.in_(ids)))).scalars()
        return {u.id: u for u in rows}

    async def get_by_email(self, email: str) -> User | None:
        return (await self.session.execute(select(User).where(User.email == email))).scalar_one_or_none()

    async def get_by_vk_id(self, vk_user_id: int) -> User | None:
        return (await self.session.execute(select(User).where(User.vk_user_id == vk_user_id))).scalar_one_or_none()

    async def add(self, user: User) -> User:
        self.session.add(user)
        await self.session.flush()
        return user

    async def auth_state(self, user_id: uuid.UUID) -> dict[str, Any] | None:
        row = (await self.session.execute(
            text("""SELECT token_version AS ver, role, (blocked_at IS NOT NULL) AS blocked,
                           (deleted_at IS NOT NULL) AS deleted, (email_verified_at IS NOT NULL) AS verified
                      FROM users WHERE id = :id"""), {"id": user_id})).mappings().first()
        return dict(row) if row else None

    async def bump_token_version(self, user_id: uuid.UUID) -> int:
        res = await self.session.execute(
            update(User).where(User.id == user_id).values(token_version=User.token_version + 1)
            .returning(User.token_version))
        return int(res.scalar_one())

    async def revoke_all_refresh(self, user_id: uuid.UUID) -> None:
        await self.session.execute(
            text("UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = :u AND revoked_at IS NULL"), {"u": user_id})

    async def search(self, *, q: str | None, role: str | None, blocked: bool | None,
                     cursor: tuple[str, str] | None, limit: int) -> list[dict[str, Any]]:
        where = ["u.deleted_at IS NULL"]
        params: dict[str, Any] = {"lim": limit + 1}
        if q:
            where.append("(u.email::text ILIKE :q OR (u.last_name || ' ' || u.first_name) ILIKE :q)")
            params["q"] = f"%{q.replace('%', '').replace('_', '')}%"
        if role:
            where.append("u.role = :role")
            params["role"] = role
        if blocked is not None:
            where.append("u.blocked_at IS NOT NULL" if blocked else "u.blocked_at IS NULL")
        if cursor:
            where.append("(u.created_at, u.id) < (CAST(:c_ts AS timestamptz), CAST(:c_id AS uuid))")
            params["c_ts"], params["c_id"] = cursor
        sql = f"SELECT u.* FROM users u WHERE {' AND '.join(where)} ORDER BY u.created_at DESC, u.id DESC LIMIT :lim"  # noqa: S608 - только фиксированные условия
        return [dict(r) for r in (await self.session.execute(text(sql), params)).mappings()]

    # ── статистика (читает представление v_user_stats_yearly и event_results) ──
    async def stats_by_year(self, user_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = await self.session.execute(
            text("""SELECT season_year, starts, finishes, total_km, total_ascent_m, avg_distance_km
                      FROM v_user_stats_yearly WHERE user_id = :u ORDER BY season_year DESC"""), {"u": user_id})
        return [dict(r) for r in rows.mappings()]

    async def stats_by_discipline(self, user_id: uuid.UUID, year: int | None) -> list[dict[str, Any]]:
        rows = await self.session.execute(
            text("""SELECT d.code AS discipline_id, d.title,
                           count(*) FILTER (WHERE r.status <> 'dns') AS starts,
                           count(*) FILTER (WHERE r.status = 'finished') AS finishes,
                           COALESCE(sum(r.credited_distance_km) FILTER (WHERE r.status = 'finished'), 0) AS total_km,
                           COALESCE(sum(r.credited_ascent_m) FILTER (WHERE r.status = 'finished'), 0) AS total_ascent_m,
                           avg(r.credited_distance_km) FILTER (WHERE r.status = 'finished') AS avg_distance_km
                      FROM event_results r
                      JOIN events e ON e.id = r.event_id AND e.status = 'completed'
                      JOIN disciplines d ON d.code = e.discipline_id
                     WHERE r.user_id = :u
                       AND (CAST(:y AS integer) IS NULL OR EXTRACT(YEAR FROM (e.start_at AT TIME ZONE e.timezone)) = :y)
                     GROUP BY d.code, d.title, d.sort_order ORDER BY d.sort_order"""), {"u": user_id, "y": year})
        return [dict(r) for r in rows.mappings()]

    async def stats_monthly(self, user_id: uuid.UUID, year: int) -> list[dict[str, Any]]:
        rows = await self.session.execute(
            text("""SELECT EXTRACT(MONTH FROM (e.start_at AT TIME ZONE e.timezone))::int AS month,
                           count(*) FILTER (WHERE r.status <> 'dns') AS starts,
                           count(*) FILTER (WHERE r.status = 'finished') AS finishes,
                           COALESCE(sum(r.credited_distance_km) FILTER (WHERE r.status = 'finished'), 0) AS km
                      FROM event_results r JOIN events e ON e.id = r.event_id AND e.status = 'completed'
                     WHERE r.user_id = :u AND EXTRACT(YEAR FROM (e.start_at AT TIME ZONE e.timezone)) = :y
                     GROUP BY 1 ORDER BY 1"""), {"u": user_id, "y": year})
        return [dict(r) for r in rows.mappings()]

    async def anonymize_account(self, user_id: uuid.UUID, *, anonymize_results: bool) -> None:
        s = self.session
        p = {"u": user_id}
        await s.execute(text("""
            UPDATE users SET email = 'deleted+' || id::text || '@deleted.local', password_hash = '!deleted',
                   last_name = 'Удалён', first_name = 'Пользователь', middle_name = NULL, city = NULL,
                   birth_year = NULL, gender = NULL, vk_user_id = NULL, avatar_file_id = NULL,
                   profile_public = false, email_verified_at = NULL, deleted_at = now(),
                   token_version = token_version + 1
             WHERE id = :u"""), p)
        await s.execute(text("UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = :u AND revoked_at IS NULL"), p)
        for table in ("one_time_tokens", "user_notification_settings", "favorite_events", "in_app_notifications"):
            await s.execute(text(f"DELETE FROM {table} WHERE user_id = :u"), p)  # noqa: S608 - имя таблицы из белого списка
        await s.execute(text("UPDATE notifications SET status = 'skipped' WHERE user_id = :u AND status = 'pending'"), p)
        if anonymize_results:
            await s.execute(text("""UPDATE event_results SET participant_name = 'Участник (удалён)', user_id = NULL
                                     WHERE user_id = :u"""), p)
