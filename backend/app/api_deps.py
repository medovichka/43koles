"""Корень композиции зависимостей FastAPI: сессия, кэш, настройки, аутентификация, роли."""
from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession
from uuid import UUID

from app.core.cache import Cache
from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.core.errors import AppError
from app.core.principal import Principal, role_at_least
from app.core.security import decode_access_token
from app.integrations.storage import get_storage
from app.modules.files.service import FileService
from app.modules.users.service import get_auth_state

_bearer = HTTPBearer(auto_error=False, description="Access-JWT (15 минут)")

SessionDep = Annotated[AsyncSession, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


def get_cache(request: Request) -> Cache:
    return request.app.state.cache  # type: ignore[no-any-return]


CacheDep = Annotated[Cache, Depends(get_cache)]


def get_file_service(session: SessionDep, settings: SettingsDep) -> FileService:
    return FileService(session, get_storage(), settings)


FilesDep = Annotated[FileService, Depends(get_file_service)]


def client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


async def principal_optional(
    request: Request,
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    session: SessionDep,
    cache: CacheDep,
    settings: SettingsDep,
) -> Principal | None:
    """Guest -> None. Проверяет подпись, срок, token_version, блокировку (состояние кэшируется на 60 с)."""
    if creds is None or not creds.credentials:
        return None
    claims = decode_access_token(creds.credentials, settings.jwt_keys)
    user_id = UUID(claims.sub)
    state = await get_auth_state(session, cache, user_id)
    if state is None or state["deleted"]:
        raise AppError("token_revoked", "Учётная запись не найдена")
    if int(state["ver"]) != claims.ver:
        raise AppError("token_revoked", "Токен аннулирован (смена пароля, роли или блокировка)")
    if state["blocked"]:
        raise AppError("user_blocked", "Учётная запись заблокирована")
    request.state.user_id = str(user_id)
    return Principal(id=user_id, role=str(state["role"]), email_verified=bool(state["verified"]))


PrincipalOpt = Annotated[Principal | None, Depends(principal_optional)]


async def require_user(principal: PrincipalOpt) -> Principal:
    if principal is None:
        raise AppError("unauthorized", "Требуется авторизация")
    return principal


def require_role(minimum: str):  # noqa: ANN201
    async def dependency(principal: Annotated[Principal, Depends(require_user)]) -> Principal:
        if not role_at_least(principal.role, minimum):
            raise AppError("forbidden", "Недостаточно прав для операции")
        return principal

    return dependency


def require_exact_role(expected: str):  # noqa: ANN201
    """Строгий доступ по роли: admin ≠ organizer (разграниченные кабинеты и API)."""

    async def dependency(principal: Annotated[Principal, Depends(require_user)]) -> Principal:
        if principal.role != expected:
            raise AppError("forbidden", "Недостаточно прав для операции")
        return principal

    return dependency


async def require_verified(principal: Annotated[Principal, Depends(require_user)]) -> Principal:
    if not principal.email_verified:
        raise AppError("email_not_verified", "Подтвердите e-mail, чтобы выполнить действие")
    return principal


CurrentUser = Annotated[Principal, Depends(require_user)]
VerifiedUser = Annotated[Principal, Depends(require_verified)]
OrganizerUser = Annotated[Principal, Depends(require_exact_role("organizer"))]
AdminUser = Annotated[Principal, Depends(require_exact_role("admin"))]
