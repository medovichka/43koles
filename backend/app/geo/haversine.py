"""Расстояния по формуле гаверсинусов. R = 6371.0088 км (средний радиус по IUGG). Без I/O."""
from __future__ import annotations

import math
from collections.abc import Sequence

EARTH_RADIUS_KM = 6371.0088


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = p2 - p1
    dlmb = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(a)))


def cumulative_km(points: Sequence[tuple[float, float]]) -> list[float]:
    """Накопленная дистанция вдоль ломаной [(lat, lon), ...], км. cum[0] == 0."""
    out = [0.0]
    for i in range(1, len(points)):
        out.append(out[-1] + haversine_km(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]))
    return out


def path_length_km(points: Sequence[tuple[float, float]]) -> float:
    return cumulative_km(points)[-1] if len(points) > 1 else 0.0


def round_km(value: float) -> float:
    """Округление дистанции до 0.01 км при выводе."""
    return round(value + 1e-12, 2)
