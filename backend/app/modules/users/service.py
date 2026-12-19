from __future__ import annotations

import logging
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import write_audit
from app.core.cache import Cache
from app.core.config import Settings
from app.core.errors import AppError, not_found
from app.core.pagination import decode_cursor, encode_cursor
from app.core.security import hash_password, validate_password_strength, verify_password
from app.core.text import utcnow
from app.modules.files.service import FileService
from app.modules.users.models import User
from app.modules.users.repository import UserRepository
from app.modules.users.schemas import (
    AdminUserCreate, AdminUserOut, StatsDiscipline, StatsMonth, StatsOut, StatsTotals, StatsYear, UserOut,
)

log = logging.getLogger(__name__)
AUTH_STATE_TTL = 60
STATS_TTL = 600
NON_NULLABLE_PROFILE = ("last_name", "first_name", "profile_public")   # NOT NULL в users: null → 422, а не 500


def auth_key(user_id: uuid.UUID | str) -> str:
    return f"auth:{user_id}"


async def get_auth_state(session: AsyncSession, cache: Cache, user_id: uuid.UUID) -> dict[str, Any] | None:
    """Состояние для проверки access-токена: ver/role/blocked/deleted/verified (Valkey -> БД)."""
    state = await cache.get_json(auth_key(user_id))
    if state is not None:
        return state  # type: ignore[no-any-return]
    state = await UserRepository(session).auth_state(user_id)
    if state is not None:
        await cache.set_json(auth_key(user_id), state, AUTH_STATE_TTL)
    return state


async def invalidate_auth_state(cache: Cache, user_id: uuid.UUID) -> None:
    await cache.delete(auth_key(user_id))


def _num(value: Any) -> Any:
    return float(value) if isinstance(value, Decimal) else value


class UsersService:
    def __init__(self, session: AsyncSession, cache: Cache, settings: Settings, files: FileService) -> None:
        self.session, self.cache, self.settings, self.files = session, cache, settings, files
        self.repo = UserRepository(session)

    # ── профиль ──
    async def _out(self, user: User, *, admin: bool = False) -> UserOut:
        data = {
            "id": user.id, "email": user.email, "last_name": user.last_name, "first_name": user.first_name,
            "middle_name": user.middle_name, "city": user.city, "birth_year": user.birth_year, "gender": user.gender,
            "role": user.role, "email_verified": user.email_verified_at is not None, "vk_linked": user.vk_user_id is not None,
            "avatar_url": await self.files.url_by_id(user.avatar_file_id), "profile_public": user.profile_public,
            "created_at": user.created_at,
        }
        if admin:
            return AdminUserOut(**data, blocked_at=user.blocked_at, deleted_at=user.deleted_at)
        return UserOut(**data)

    async def to_out(self, user: User) -> UserOut:
        return await self._out(user)

    async def _get_active(self, user_id: uuid.UUID) -> User:
        user = await self.repo.get(user_id)
        if user is None or user.deleted_at is not None:
            raise not_found("Пользователь")
        return user

    async def me(self, user_id: uuid.UUID) -> UserOut:
        return await self._out(await self._get_active(user_id))

    async def update_me(self, user_id: uuid.UUID, patch: dict[str, Any]) -> UserOut:
        user = await self._get_active(user_id)
        for field in NON_NULLABLE_PROFILE:
            if field in patch and patch[field] is None:
                raise AppError("validation_error", "Поле нельзя очистить",
                               errors=[{"field": field, "code": "required", "message": "Обязательное поле"}])
        for key, value in patch.items():
            if isinstance(value, str) and key in ("middle_name", "city"):
                value = value.strip() or None
            setattr(user, key, value)
        await self.session.commit()
        return await self._out(user)

    async def set_avatar(self, user_id: uuid.UUID, raw: bytes, filename: str | None) -> UserOut:
        user = await self._get_active(user_id)
        new_file = await self.files.store_avatar(user_id, raw, filename)
        old_id = user.avatar_file_id
        user.avatar_file_id = new_file.id
        await self.session.flush()
        if old_id:
            old = await self.files.repo.get(old_id)
            if old:
                await self.files.delete(old)
        await self.session.commit()
        return await self._out(user)

    async def delete_avatar(self, user_id: uuid.UUID) -> None:
        user = await self._get_active(user_id)
        old_id, user.avatar_file_id = user.avatar_file_id, None
        await self.session.flush()
        if old_id and (old := await self.files.repo.get(old_id)):
            await self.files.delete(old)
        await self.session.commit()

    async def delete_account(self, user_id: uuid.UUID, password: str, anonymize_results: bool, ip: str | None) -> None:
        user = await self._get_active(user_id)
        if not await verify_password(user.password_hash, password):
            raise AppError("forbidden", "Неверный пароль")
        # отмена будущих заявок с продвижением очереди (в той же транзакции)
        from app.modules.registrations.service import RegistrationsService

        await RegistrationsService.cancel_future_for_user(self.session, user_id)
        avatar_id = user.avatar_file_id
        await self.repo.anonymize_account(user_id, anonymize_results=anonymize_results)
        await write_audit(self.session, actor_id=user_id, action="user.deleted", entity_type="user", entity_id=user_id,
                          data={"anonymize_results": anonymize_results}, ip=ip)
        if avatar_id and (rec := await self.files.repo.get(avatar_id)):
            await self.files.delete(rec)
        await self.session.commit()
        await invalidate_auth_state(self.cache, user_id)
        await self.cache.bump(f"user_stats:{user_id}", "board", "map")

    # ── статистика ──
    async def stats(self, user_id: uuid.UUID, year: int | None) -> StatsOut:
        data = await self.cache.cached(f"user_stats:{user_id}", {"year": year}, STATS_TTL,
                                       lambda: self._load_stats(user_id, year))
        return StatsOut.model_validate(data)

    async def _load_stats(self, user_id: uuid.UUID, year: int | None) -> dict[str, Any]:
        tz = ZoneInfo(self.settings.default_timezone)
        now = datetime.now(tz)
        by_year = [StatsYear(**{k: _num(v) for k, v in r.items()}) for r in await self.repo.stats_by_year(user_id)]
        by_disc = [StatsDiscipline(**{k: _num(v) for k, v in r.items()}) for r in await self.repo.stats_by_discipline(user_id, year)]
        if year is not None:
            row = next((y for y in by_year if y.season_year == year), None)
            totals = StatsTotals(**row.model_dump(exclude={"season_year"})) if row else StatsTotals()
            months_elapsed = 12 if year < now.year else (now.month if year == now.year else 1)
            monthly_rows = {r["month"]: r for r in await self.repo.stats_monthly(user_id, year)}
        else:
            totals = StatsTotals(
                starts=sum(y.starts for y in by_year), finishes=sum(y.finishes for y in by_year),
                total_km=round(sum(y.total_km for y in by_year), 2), total_ascent_m=sum(y.total_ascent_m for y in by_year),
                avg_distance_km=(round(sum(y.total_km for y in by_year) / max(1, sum(y.finishes for y in by_year)), 2)
                                 if any(y.finishes for y in by_year) else None))
            first = min((y.season_year for y in by_year), default=now.year)
            months_elapsed = (now.year - first) * 12 + now.month
            monthly_rows = {}
        monthly = [StatsMonth(month=m, starts=int(monthly_rows.get(m, {}).get("starts", 0)),
                              finishes=int(monthly_rows.get(m, {}).get("finishes", 0)),
                              km=float(_num(monthly_rows.get(m, {}).get("km", 0)))) for m in range(1, 13)]
        per_month = round(totals.starts / max(1, months_elapsed), 2) if totals.starts else 0.0
        out = StatsOut(year=year, totals=totals, starts_per_month=per_month, monthly=monthly if year else [],
                       by_year=by_year, by_discipline=by_disc)
        return out.model_dump(mode="json")

    # ── администрирование ──
    async def admin_list(self, *, q: str | None, role: str | None, blocked: bool | None,
                         cursor: str | None, limit: int) -> tuple[list[AdminUserOut], str | None, bool]:
        cur = decode_cursor(cursor, 2)
        rows = await self.repo.search(q=q, role=role, blocked=blocked, cursor=tuple(cur) if cur else None, limit=limit)  # type: ignore[arg-type]
        has_more = len(rows) > limit
        rows = rows[:limit]
        users = await self.repo.get_many([r["id"] for r in rows])
        items: list[AdminUserOut] = [
            await self._out(users[r["id"]], admin=True) for r in rows if r["id"] in users]  # type: ignore[misc]
        next_cursor = encode_cursor([rows[-1]["created_at"].isoformat(), str(rows[-1]["id"])]) if has_more and rows else None
        return items, next_cursor, has_more

    async def admin_create(self, actor_id: uuid.UUID, data: AdminUserCreate, ip: str | None) -> AdminUserOut:
        """Создание участника/организатора из админки. Роль admin назначается только через CLI."""
        email = str(data.email).strip().lower()
        validate_password_strength(data.password, email=email, names=(data.last_name, data.first_name))
        if await self.repo.get_by_email(email):
            raise AppError("email_already_exists", "Пользователь с таким e-mail уже зарегистрирован")
        user = User(
            email=email,
            password_hash=await hash_password(data.password),
            last_name=data.last_name,
            first_name=data.first_name,
            middle_name=(data.middle_name or "").strip() or None,
            city=(data.city or "").strip() or None,
            role=data.role,
            email_verified_at=utcnow(),
            pd_consent_at=utcnow(),
            profile_public=True,
            token_version=0,
        )
        await self.repo.add(user)
        await write_audit(
            self.session, actor_id=actor_id, action="user.created_by_admin", entity_type="user",
            entity_id=user.id, data={"role": data.role}, ip=ip,
        )
        await self.session.commit()
        return await self._out(user, admin=True)  # type: ignore[return-value]

    async def admin_update(self, actor_id: uuid.UUID, user_id: uuid.UUID, *, role: str | None, blocked: bool | None,
                           ip: str | None) -> AdminUserOut:
        user = await self.repo.get(user_id, for_update=True)
        if user is None or user.deleted_at is not None:
            raise not_found("Пользователь")
        if role is not None and role not in ("athlete", "organizer"):
            raise AppError("forbidden", "Назначать роль администратора через веб-интерфейс запрещено")
        if user.role == "admin":
            raise AppError("forbidden", "Учётную запись администратора нельзя менять через веб-интерфейс")
        if user_id == actor_id and (role not in (None, "admin") or blocked):
            raise AppError("forbidden", "Нельзя заблокировать или понизить самого себя")
        changed = False
        if role is not None and role != user.role:
            await write_audit(self.session, actor_id=actor_id, action="user.role_changed", entity_type="user",
                              entity_id=user_id, data={"from": user.role, "to": role}, ip=ip)
            user.role, changed = role, True
        if blocked is not None and (user.blocked_at is not None) != blocked:
            user.blocked_at = utcnow() if blocked else None
            await write_audit(self.session, actor_id=actor_id, action="user.blocked" if blocked else "user.unblocked",
                              entity_type="user", entity_id=user_id, data={}, ip=ip)
            changed = True
        if changed:
            await self.repo.bump_token_version(user_id)   # мгновенно аннулирует все access-токены
            await self.repo.revoke_all_refresh(user_id)
        await self.session.commit()
        await invalidate_auth_state(self.cache, user_id)
        return await self._out(user, admin=True)  # type: ignore[return-value]
