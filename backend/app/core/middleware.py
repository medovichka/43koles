"""ASGI-middleware: request_id + JSON access log + метрики Prometheus, лимит размера тела запроса."""
from __future__ import annotations

import json
import logging
import time

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.ids import new_id
from app.core.logging import request_id_var

log = logging.getLogger("app.access")


class RequestContextMiddleware:
    """Сквозной request_id (X-Request-ID), структурный access-log, секундомер запроса."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = {k.decode().lower(): v.decode() for k, v in scope["headers"]}
        incoming = headers.get("x-request-id", "")
        rid = incoming if incoming.startswith("req_") and len(incoming) <= 64 else f"req_{new_id().hex}"
        token = request_id_var.set(rid)
        scope.setdefault("state", {})["request_id"] = rid
        started = time.perf_counter()
        status_holder = {"status": 500}

        async def send_wrapper(message: Message) -> None:
            if message["type"] == "http.response.start":
                status_holder["status"] = message["status"]
                message.setdefault("headers", []).append((b"x-request-id", rid.encode()))
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            elapsed = time.perf_counter() - started
            route = scope.get("route")
            template = getattr(route, "path", scope["path"])
            from app.core.metrics import observe_request

            observe_request(scope["method"], template, status_holder["status"], elapsed)
            if scope["path"] not in ("/healthz", "/readyz", "/metrics"):
                log.info("request", extra={"method": scope["method"], "path": scope["path"],
                                           "status": status_holder["status"], "ms": round(elapsed * 1000, 1)})
            request_id_var.reset(token)


class BodySizeLimitMiddleware:
    """Жёсткий лимит размера тела (по Content-Length и по фактическому потоку). Ответ — RFC 9457 413."""

    def __init__(self, app: ASGIApp, max_bytes: int = 12 * 1024 * 1024) -> None:
        self.app, self.max_bytes = app, max_bytes

    async def _reject(self, send: Send) -> None:
        body = json.dumps({
            "type": "https://43kolesa.ru/errors/file_too_large", "title": "Файл слишком большой", "status": 413,
            "code": "file_too_large", "detail": f"Тело запроса больше {self.max_bytes // (1024 * 1024)} МБ",
            "request_id": request_id_var.get(), "errors": []}, ensure_ascii=False).encode()
        await send({"type": "http.response.start", "status": 413,
                    "headers": [(b"content-type", b"application/problem+json"), (b"content-length", str(len(body)).encode())]})
        await send({"type": "http.response.body", "body": body})

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] in ("GET", "HEAD", "OPTIONS"):
            await self.app(scope, receive, send)
            return
        for k, v in scope["headers"]:
            if k == b"content-length" and v.isdigit() and int(v) > self.max_bytes:
                await self._reject(send)
                return
        received = 0
        rejected = False

        async def limited_receive() -> Message:
            nonlocal received, rejected
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_bytes:
                    rejected = True
                    raise _TooLarge
            return message

        try:
            await self.app(scope, limited_receive, send)
        except _TooLarge:
            if rejected:
                await self._reject(send)


class _TooLarge(Exception):
    pass
