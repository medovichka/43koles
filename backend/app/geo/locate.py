"""Привязка точки к треку: километраж ближайшей точки на ломаной (для расстановки КП/питания)."""
from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

from app.geo.simplify import M_PER_DEG_LAT, M_PER_DEG_LON_EQ


@dataclass(frozen=True)
class Located:
    distance_km: float   # км от старта вдоль трека
    off_track_m: float   # расстояние от точки до трека, м


def locate_on_track(coords: Sequence[tuple[float, float]], cum_km: Sequence[float], lat: float, lon: float) -> Located:
    """coords — [(lat, lon)], cum_km — накопленная дистанция. Линейный поиск по сегментам в локальной проекции."""
    if len(coords) < 2:
        raise ValueError("track must have >= 2 points")
    kx = math.cos(math.radians(lat)) * M_PER_DEG_LON_EQ
    ky = M_PER_DEG_LAT
    best_d2, best_km = float("inf"), 0.0
    for i in range(len(coords) - 1):
        ax, ay = (coords[i][1] - lon) * kx, (coords[i][0] - lat) * ky
        bx, by = (coords[i + 1][1] - lon) * kx, (coords[i + 1][0] - lat) * ky
        dx, dy = bx - ax, by - ay
        seg2 = dx * dx + dy * dy
        t = 0.0 if seg2 == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / seg2))
        px, py = ax + t * dx, ay + t * dy
        d2 = px * px + py * py
        if d2 < best_d2:
            best_d2 = d2
            best_km = cum_km[i] + t * (cum_km[i + 1] - cum_km[i])
    return Located(round(best_km, 3), round(math.sqrt(best_d2), 1))
