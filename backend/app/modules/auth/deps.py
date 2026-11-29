"""Защита cookie-эндпоинтов (/auth/refresh, /auth/logout): строгий Origin + Double-Submit CSRF."""
from __future__ import annotations

from fastapi import Request

from app.api_deps import SettingsDep
from app.core.errors import AppError
from app.core.security import CSRF_COOKIE, CSRF_HEADER, csrf_valid, origin_allowed


async def csrf_protected(request: Request, settings: SettingsDep) -> None:
    if not origin_allowed(request.headers.get("origin"), request.headers.get("referer"), settings.origins):
        raise AppError("csrf_failed", "Недопустимый Origin запроса")
    if not csrf_valid(request.cookies.get(CSRF_COOKIE), request.headers.get(CSRF_HEADER)):
        raise AppError("csrf_failed", "Отсутствует или неверен CSRF-токен")
