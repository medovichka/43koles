"""RFC 9457 (application/problem+json): сборка ответов и глобальные обработчики исключений."""
from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.errors import ERRORS, TYPE_BASE, AppError
from app.core.logging import request_id_var

log = logging.getLogger(__name__)
PROBLEM_CT = "application/problem+json"


def problem_body(
    request: Request | None, *, status: int, code: str, title: str, detail: str | None,
    errors: list[dict[str, Any]] | None = None, extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    body: dict[str, Any] = {
        "type": TYPE_BASE + code,
        "title": title,
        "status": status,
        "code": code,
        "detail": detail or title,
        "instance": request.url.path if request else None,
        "request_id": request_id_var.get(),
        "errors": errors or [],
    }
    if extra:
        body.update(extra)
    return body


def problem_response(request: Request | None, exc: AppError) -> JSONResponse:
    return JSONResponse(
        problem_body(request, status=exc.status, code=exc.code, title=exc.title, detail=exc.detail,
                     errors=exc.errors, extra=exc.extra),
        status_code=exc.status,
        media_type=PROBLEM_CT,
        headers=exc.headers or None,
    )


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(request: Request, exc: AppError) -> JSONResponse:
        if exc.status >= 500:
            log.error("app_error", extra={"code": exc.code, "detail": exc.detail})
        return problem_response(request, exc)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError) -> JSONResponse:
        errors = []
        for err in exc.errors():
            loc = [str(p) for p in err.get("loc", ()) if p not in ("body", "query", "path", "header", "cookie")]
            errors.append({"field": ".".join(loc), "code": str(err.get("type", "invalid")), "message": str(err.get("msg", ""))})
        status, title = ERRORS["validation_error"]
        return JSONResponse(
            problem_body(request, status=status, code="validation_error", title=title,
                         detail="Некорректные данные запроса", errors=errors),
            status_code=status, media_type=PROBLEM_CT,
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = {404: "not_found", 401: "unauthorized", 403: "forbidden", 429: "rate_limit_exceeded"}.get(exc.status_code)
        if code:
            status, title = ERRORS[code]
        else:
            code, status, title = f"http_{exc.status_code}", exc.status_code, str(exc.detail)
        return JSONResponse(
            problem_body(request, status=status, code=code, title=title, detail=str(exc.detail)),
            status_code=status, media_type=PROBLEM_CT, headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception) -> JSONResponse:
        log.exception("unhandled_exception", extra={"path": request.url.path})
        status, title = ERRORS["internal_error"]
        return JSONResponse(
            problem_body(request, status=status, code="internal_error", title=title, detail=title),
            status_code=status, media_type=PROBLEM_CT,
        )
