"""Окна открытия/закрытия контрольных пунктов бреветов по правилам Audax Club Parisien (ACP)."""
from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta

# (от км, до км, мин. скорость км/ч — закрытие, макс. скорость км/ч — открытие)
ACP_BANDS: tuple[tuple[float, float, float, float], ...] = (
    (0, 200, 15.0, 34.0),
    (200, 400, 15.0, 32.0),
    (400, 600, 15.0, 30.0),
    (600, 1000, 11.428, 28.0),
    (1000, 1300, 13.333, 26.0),
)
NOMINAL_DISTANCES = (200, 300, 400, 600, 1000, 1200)
# Официальные лимиты времени финиша (ч) — отличаются от расчёта по скоростям для 200 и 400 км
FINAL_LIMIT_H = {200: 13.5, 300: 20.0, 400: 27.0, 600: 40.0, 1000: 75.0, 1200: 90.0}
START_CLOSE_MIN = 60
EARLY_CONTROL_KM = 60.0   # до 60 км закрытие = км/20 + 1 ч


@dataclass(frozen=True)
class ControlWindow:
    distance_km: float
    open_offset_min: int
    close_offset_min: int


def _round_min(hours: float) -> int:
    return math.floor(hours * 60.0 + 0.5)


def nominal_distance(total_km: float) -> int | None:
    """Класс бревета: наибольшая номинальная дистанция, не превышающая длину трассы (None для < 200 км)."""
    cls = [n for n in NOMINAL_DISTANCES if total_km + 1e-9 >= n]
    return max(cls) if cls else None


def _time_by_bands(km: float, *, closing: bool) -> float:
    hours = 0.0
    for lo, hi, vmin, vmax in ACP_BANDS:
        if km <= lo:
            break
        hours += (min(km, hi) - lo) / (vmin if closing else vmax)
    return hours


def open_offset_min(km: float, brevet_km: float | None = None) -> int:
    if km < 0:
        raise ValueError("distance must be >= 0")
    effective = min(km, brevet_km) if brevet_km else km
    return _round_min(_time_by_bands(effective, closing=False))


def close_offset_min(km: float, brevet_km: float | None = None) -> int:
    if km < 0:
        raise ValueError("distance must be >= 0")
    if km == 0:
        return START_CLOSE_MIN
    if brevet_km and km >= brevet_km and int(brevet_km) in FINAL_LIMIT_H:
        return _round_min(FINAL_LIMIT_H[int(brevet_km)])          # финиш — фиксированный лимит
    effective = min(km, brevet_km) if brevet_km else km
    if effective <= EARLY_CONTROL_KM:
        return _round_min(effective / 20.0 + 1.0)
    return _round_min(_time_by_bands(effective, closing=True))


def compute_windows(control_km: Sequence[float], total_km: float) -> list[ControlWindow]:
    """Окна для КП на отметках control_km (км от старта) на трассе длиной total_km."""
    brevet = nominal_distance(total_km)
    brevet_km = float(brevet) if brevet else None
    out: list[ControlWindow] = []
    for km in control_km:
        # КП в пределах 20% сверх номинала считается финишным; последний КП на финише
        is_finish = brevet_km is not None and km >= total_km - 1e-9
        eff = brevet_km if (is_finish and brevet_km) else km
        out.append(ControlWindow(km, open_offset_min(eff, brevet_km), close_offset_min(eff, brevet_km)))
    return out


def absolute_time(start_at: datetime, offset_min: int) -> datetime:
    return start_at + timedelta(minutes=offset_min)


def format_offset(offset_min: int) -> str:
    return f"{offset_min // 60}:{offset_min % 60:02d}"
