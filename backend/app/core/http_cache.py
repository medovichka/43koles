"""ETag + Cache-Control для публичных GET (If-None-Match -> 304)."""
from __future__ import annotations

import hashlib
import json
from typing import Any

from fastapi import Request, Response
from fastapi.encoders import jsonable_encoder

# Динамические данные (лента, карта, погода, результаты) не кэшируем «вслепую»: браузер обязан
# сверять с сервером, но благодаря ETag получает быстрый 304, если ничего не изменилось.
PUBLIC_SHORT = "no-cache"
PUBLIC_5MIN = "no-cache"
PUBLIC_1H = "public, max-age=3600"
# Только для неизменяемых сущностей (ревизии маршрутов: правка создаёт новый UUID).
IMMUTABLE = "public, max-age=86400, immutable"


def _matches(header: str | None, etag: str) -> bool:
    if not header:
        return False
    if header.strip() == "*":
        return True
    return any(t.strip().removeprefix("W/") == etag.removeprefix("W/") for t in header.split(","))


def cache_control_for(base: str, personalised: bool) -> str:
    """Персональные ответы (избранное, моя заявка) не кэшируются браузером без ревалидации (ETag сохраняется)."""
    return "private, no-cache" if personalised else base


def json_response(request: Request, data: Any, *, cache_control: str, personalised: bool = False,
                  status_code: int = 200, media_type: str = "application/json") -> Response:
    body = json.dumps(jsonable_encoder(data), ensure_ascii=False, separators=(",", ":")).encode()
    etag = 'W/"' + hashlib.sha1(body, usedforsecurity=False).hexdigest()[:24] + '"'
    headers = {"ETag": etag, "Cache-Control": cache_control_for(cache_control, personalised), "Vary": "Authorization"}
    if request.method == "GET" and _matches(request.headers.get("if-none-match"), etag):
        return Response(status_code=304, headers=headers)
    return Response(body, status_code=status_code, media_type=f"{media_type}; charset=utf-8", headers=headers)


def bytes_response(request: Request, body: bytes, *, media_type: str, cache_control: str,
                   filename: str | None = None) -> Response:
    etag = 'W/"' + hashlib.sha1(body, usedforsecurity=False).hexdigest()[:24] + '"'
    headers = {"ETag": etag, "Cache-Control": cache_control}
    if filename:
        headers["Content-Disposition"] = f'attachment; filename="{filename}"'
    if _matches(request.headers.get("if-none-match"), etag):
        return Response(status_code=304, headers=headers)
    return Response(body, media_type=media_type, headers=headers)
