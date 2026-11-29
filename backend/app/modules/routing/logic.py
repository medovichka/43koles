"""Чистые функции маршрутизации: ключ кэша и проверка области обслуживания."""
from __future__ import annotations

import hashlib
import json

from app.core.errors import AppError

MAX_WAYPOINTS = 25
HEIGHT_POINTS = 1500       # прореживание точек для запроса высот (быстрее, точность профиля достаточна)


def cache_key(points: list[tuple[float, float]], profile: str) -> str:
    """Ключ кэша: нормализованные координаты (6 знаков) + профиль."""
    norm = json.dumps([[round(lat, 6), round(lon, 6)] for lat, lon in points] + [profile], separators=(",", ":"))
    return "route:" + hashlib.sha256(norm.encode()).hexdigest()


def check_bounds(points: list[tuple[float, float]], bbox: tuple[float, float, float, float]) -> None:
    west, south, east, north = bbox
    bad = [i for i, (lat, lon) in enumerate(points) if not (west <= lon <= east and south <= lat <= north)]
    if bad:
        raise AppError("route_out_of_bounds", "Точка вне обслуживаемой области (Кировская область и прилегающие регионы)",
                       errors=[{"field": f"points.{i}", "code": "out_of_bounds", "message": "Вне области"} for i in bad[:10]])
