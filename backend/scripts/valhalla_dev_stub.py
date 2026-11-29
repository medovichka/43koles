"""Временная dev-заглушка Valhalla на 127.0.0.1:8002 — ТОЛЬКО для локальной разработки без Docker.

Зачем: `POST /api/v1/routing/route` ходит в Valhalla; без неё редактор маршрутов уходит в «прямые линии».
Заглушка позволяет прогнать полный цикл (`/routing/route` → профиль высот → сохранение) и увидеть `/readyz` = ok.

Что НЕ делает: не строит маршруты по реальным дорогам (отдаёт прямые линии между точками) и не знает
покрытие. Для приёмки, нагрузочного и контрактного тестирования нужна настоящая Valhalla.

Запуск (в отдельном терминале):
    cd backend && .venv/bin/python scripts/valhalla_dev_stub.py

Формат ответов повторяет то, что читает app/integrations/valhalla.py:
  /route            → {"trip": {"legs": [{"shape": <polyline6>}], "summary": {"length": км}}}
  /height           → {"height": [h1..hN]} ровно N значений (иначе клиент считаетответ битым)
  /trace_attributes → {"edges": [{"surface": ..., "length": км}]}
"""
from __future__ import annotations

import math
from typing import Any

import uvicorn
from fastapi import FastAPI
from pydantic import BaseModel

from app.geo.haversine import haversine_km
from app.integrations.valhalla import encode_polyline6

stub = FastAPI(title="Valhalla dev stub", description="Не для продакшена: маршруты = прямые линии")


class Location(BaseModel):
    lat: float
    lon: float


class RouteIn(BaseModel):
    locations: list[Location]


class HeightIn(BaseModel):
    shape: list[Location]


class TraceIn(BaseModel):
    shape: list[Location]


@stub.get("/status")
async def status() -> dict[str, bool]:
    return {"ok": True}


@stub.post("/route")
async def route(body: RouteIn) -> dict[str, Any]:
    pts = [(p.lat, p.lon) for p in body.locations]
    if len(pts) < 2:
        return {"trip": {"legs": [], "summary": {"length": 0.0}}}
    length = sum(haversine_km(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) for i in range(1, len(pts)))
    return {"trip": {"legs": [{"shape": encode_polyline6(pts)}], "summary": {"length": round(length, 3)}}}


@stub.post("/height")
async def height(body: HeightIn) -> dict[str, Any]:
    # Небольшой детерминированный рельеф, чтобы профиль высот и уклоны выглядели правдоподобно.
    return {"height": [150.0 + 25.0 * math.sin(i / 40.0) for i in range(len(body.shape))]}


@stub.post("/trace_attributes")
async def trace(body: TraceIn) -> dict[str, Any]:
    pts = body.shape
    if len(pts) < 2:
        return {"edges": []}
    length = sum(haversine_km(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon) for i in range(1, len(pts)))
    # Половина «асфальт», половина «гравий» — чтобы в карточке появилась структура покрытия.
    return {"edges": [{"surface": "paved", "length": round(length / 2, 3)}, {"surface": "gravel", "length": round(length / 2, 3)}]}


if __name__ == "__main__":
    uvicorn.run(stub, host="127.0.0.1", port=8002, log_level="info")
