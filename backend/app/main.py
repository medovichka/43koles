"""Сборка приложения FastAPI: lifespan, middleware, роутеры, OpenAPI 3.1."""
from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI

from app.core.cache import Cache
from app.core.config import get_settings
from app.core.db import dispose_engine
from app.core.logging import setup_logging
from app.core.middleware import BodySizeLimitMiddleware, RequestContextMiddleware
from app.core.problem import install_error_handlers
from app.core.rate_limit import global_rate_limit
from app.core.security import configure_hasher

log = logging.getLogger(__name__)
API_PREFIX = "/api/v1"


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    setup_logging(settings.debug)
    configure_hasher(time_cost=settings.argon2_time_cost, memory_kib=settings.argon2_memory_kib,
                     parallelism=settings.argon2_parallelism)
    app.state.cache = Cache.from_url(settings.valkey_url, socket_timeout=settings.valkey_socket_timeout_s)
    log.info("startup", extra={"env": settings.env})
    try:
        yield
    finally:
        await app.state.cache.close()
        await dispose_engine()
        log.info("shutdown")


def include_routers(app: FastAPI) -> None:
    from app.modules.admin import system
    from app.modules.auth.router import router as auth_router
    from app.modules.users.router import router as users_router

    app.include_router(system.router)
    for r in (auth_router, users_router):
        app.include_router(r, prefix=API_PREFIX)
    # Этапы 2–4 подключаются через register_optional_routers (модули появляются по мере реализации).
    _register_optional_routers(app)


def _register_optional_routers(app: FastAPI) -> None:
    import importlib

    candidates = [
        ("app.modules.events.router", "public_router", API_PREFIX), ("app.modules.events.router", "organizer_router", API_PREFIX),
        ("app.modules.events.router", "me_router", API_PREFIX), ("app.modules.events.router", "share_router", ""),
        ("app.modules.routes.router", "router", API_PREFIX), ("app.modules.routing.router", "router", API_PREFIX),
        ("app.modules.weather.router", "router", API_PREFIX),
        ("app.modules.registrations.router", "router", API_PREFIX), ("app.modules.registrations.router", "organizer_router", API_PREFIX),
        ("app.modules.results.router", "router", API_PREFIX), ("app.modules.results.router", "organizer_router", API_PREFIX),
        ("app.modules.notifications.router", "router", API_PREFIX),
        ("app.modules.notifications.router", "vk_router", API_PREFIX),
        ("app.modules.admin.router", "router", API_PREFIX), ("app.modules.admin.router", "applications_router", API_PREFIX),
    ]
    for module_name, attr, prefix in candidates:
        try:
            module = importlib.import_module(module_name)
        except ModuleNotFoundError as exc:
            if exc.name == module_name:
                continue  # модуль ещё не реализован
            raise
        router = getattr(module, attr, None)
        if router is not None:
            app.include_router(router, prefix=prefix)


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="ИС «43Колеса» API", version="1.0.0", lifespan=lifespan,
        # За TLS-терминирующим Caddy авто-307 на слэш строит Location по внутренней схеме http
        # и зацикливается с внешним редиректом https (ERR_TOO_MANY_REDIRECTS).
        redirect_slashes=False,
        docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json",
        dependencies=[Depends(global_rate_limit)],
        description="REST API v1 информационной системы «43Колеса» (OpenAPI 3.1).",
    )
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_gpx_bytes + 2 * 1024 * 1024)
    app.add_middleware(RequestContextMiddleware)
    install_error_handlers(app)
    include_routers(app)
    return app


app = create_app()
