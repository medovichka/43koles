"""Служебные эндпоинты (только внутренняя сеть): /healthz, /readyz, /metrics."""
from __future__ import annotations

import logging

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response

from app.core import metrics
from app.core.config import get_settings
from app.core.db import ping_db

log = logging.getLogger(__name__)
router = APIRouter(tags=["system"], include_in_schema=False)


@router.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/readyz")
async def readyz(request: Request) -> JSONResponse:
    """БД критична (503); Valkey и Valhalla — деградация (200 degraded)."""
    checks = {"db": await ping_db(), "cache": await request.app.state.cache.ping(), "valhalla": await _valhalla_ok()}
    if not checks["db"]:
        return JSONResponse({"status": "unavailable", "checks": checks}, status_code=503)
    degraded = not (checks["cache"] and checks["valhalla"])
    return JSONResponse({"status": "degraded" if degraded else "ok", "checks": checks})


async def _valhalla_ok() -> bool:
    try:
        async with httpx.AsyncClient(timeout=1.0) as client:
            return (await client.get(f"{get_settings().valhalla_url}/status")).status_code == 200
    except (httpx.HTTPError, OSError):
        return False


@router.get("/metrics")
async def prometheus_metrics() -> Response:
    if not get_settings().metrics_enabled:
        return Response(status_code=404)
    try:
        from app.modules.notifications.repository import outbox_stats

        pending, lag, dead = await outbox_stats()
        metrics.OUTBOX_PENDING.set(pending)
        metrics.OUTBOX_LAG.set(lag)
        metrics.OUTBOX_DEAD.set(dead)
    except Exception:  # noqa: BLE001 - метрики не должны падать из-за БД/модуля
        log.debug("outbox_metrics_unavailable")
    body, content_type = metrics.render()
    return Response(body, media_type=content_type)
