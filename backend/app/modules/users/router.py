from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, File, Query, Request, UploadFile
from fastapi.responses import Response

from app.api_deps import CacheDep, CurrentUser, FilesDep, SessionDep, SettingsDep, client_ip
from app.core.errors import AppError
from app.modules.users.schemas import DeleteAccountIn, StatsOut, UserOut, UserUpdate
from app.modules.users.service import UsersService

router = APIRouter(prefix="/users", tags=["users"])


def get_users_service(session: SessionDep, cache: CacheDep, settings: SettingsDep, files: FilesDep) -> UsersService:
    return UsersService(session, cache, settings, files)


Svc = Annotated[UsersService, Depends(get_users_service)]


@router.get("/me", response_model=UserOut, summary="Профиль текущего пользователя")
async def get_me(user: CurrentUser, svc: Svc) -> UserOut:
    return await svc.me(user.id)


@router.patch("/me", response_model=UserOut, summary="Редактирование профиля и приватности")
async def patch_me(body: UserUpdate, user: CurrentUser, svc: Svc) -> UserOut:
    return await svc.update_me(user.id, body.model_dump(exclude_unset=True))


@router.delete("/me", status_code=204, summary="Удаление аккаунта с обезличиванием (152-ФЗ)")
async def delete_me(body: DeleteAccountIn, request: Request, user: CurrentUser, svc: Svc, settings: SettingsDep,
                    sessions_cookie: Annotated[str | None, Cookie(alias="kolesa_sessions")] = None) -> Response:
    from app.modules.auth.router import clear_session_cookies   # лениво: auth.router импортирует users.service

    await svc.delete_account(user.id, body.password, body.anonymize_results, client_ip(request))
    resp = Response(status_code=204)
    # Те же атрибуты (domain/path), что при установке: иначе при K43_COOKIE_DOMAIN cookie не удаляются;
    # удалённый аккаунт убирается и из списка сохранённых для переключения.
    clear_session_cookies(resp, settings, remove_user_id=str(user.id), sessions_cookie=sessions_cookie)
    return resp


@router.put("/me/avatar", response_model=UserOut, summary="Загрузка аватара (≤ 5 МБ → WebP 512×512)")
async def put_avatar(user: CurrentUser, svc: Svc, settings: SettingsDep, file: UploadFile = File(...)) -> UserOut:
    raw = await file.read(settings.max_image_bytes + 1)
    if len(raw) > settings.max_image_bytes:
        raise AppError("file_too_large", "Изображение больше 5 МБ")
    return await svc.set_avatar(user.id, raw, file.filename)


@router.delete("/me/avatar", status_code=204, summary="Удаление аватара")
async def delete_avatar(user: CurrentUser, svc: Svc) -> Response:
    await svc.delete_avatar(user.id)
    return Response(status_code=204)


@router.get("/me/stats", response_model=StatsOut, summary="Накопительная статистика (кэш 10 мин)")
async def my_stats(user: CurrentUser, svc: Svc, year: Annotated[int | None, Query(ge=2000, le=2100)] = None) -> StatsOut:
    return await svc.stats(user.id, year)
