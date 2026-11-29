"""Профиль высот: ресемплинг 25 м → медианный фильтр (5) → скользящее среднее (~100 м) → набор/спуск с гистерезисом 3 м → уклоны."""
from __future__ import annotations

import bisect
import statistics
from collections.abc import Sequence

STEP_M = 25.0
MEDIAN_WINDOW = 5
SMOOTH_WINDOW = 5          # 5 отсчётов по 25 м ≈ 100 м
HYSTERESIS_M = 3.0
GRADE_SEGMENT_M = 100.0


def fill_gaps(dist_km: Sequence[float], ele: Sequence[float | None]) -> list[float]:
    """Заполняет пропуски высот линейной интерполяцией по дистанции; края — ближайшим известным значением."""
    known = [(d, e) for d, e in zip(dist_km, ele, strict=True) if e is not None]
    if not known:
        raise ValueError("нет ни одной высоты")
    kd = [k[0] for k in known]
    out: list[float] = []
    for d in dist_km:
        i = bisect.bisect_left(kd, d)
        if i == 0:
            out.append(known[0][1])
        elif i >= len(known):
            out.append(known[-1][1])
        else:
            (d0, e0), (d1, e1) = known[i - 1], known[i]
            out.append(e1 if d1 == d0 else e0 + (e1 - e0) * (d - d0) / (d1 - d0))
    return out


def resample(dist_km: Sequence[float], ele: Sequence[float], step_m: float = STEP_M) -> tuple[list[float], list[float]]:
    """Линейный ресемплинг высоты по длине с шагом step_m. Последний отсчёт — конец трека."""
    total = dist_km[-1]
    if total <= 0:
        return [0.0], [float(ele[0])]
    step = step_m / 1000.0
    n = int(total / step)
    grid = [i * step for i in range(n + 1)]
    if total - grid[-1] > 1e-9:
        grid.append(total)
    out: list[float] = []
    j = 0
    for d in grid:
        while j < len(dist_km) - 2 and dist_km[j + 1] < d:
            j += 1
        d0, d1 = dist_km[j], dist_km[j + 1]
        t = 0.0 if d1 == d0 else min(1.0, max(0.0, (d - d0) / (d1 - d0)))
        out.append(ele[j] + (ele[j + 1] - ele[j]) * t)
    return grid, out


def median_filter(values: Sequence[float], window: int = MEDIAN_WINDOW) -> list[float]:
    half = window // 2
    return [statistics.median(values[max(0, i - half): i + half + 1]) for i in range(len(values))]


def moving_average(values: Sequence[float], window: int = SMOOTH_WINDOW) -> list[float]:
    half = window // 2
    out: list[float] = []
    for i in range(len(values)):
        seg = values[max(0, i - half): i + half + 1]
        out.append(sum(seg) / len(seg))
    return out


def smooth_profile(dist_km: Sequence[float], ele: Sequence[float]) -> tuple[list[float], list[float]]:
    grid, res = resample(dist_km, ele)
    if len(res) < 3:
        return grid, res
    return grid, moving_average(median_filter(res))


def ascent_descent(ele: Sequence[float], hysteresis: float = HYSTERESIS_M) -> tuple[int, int]:
    """Набор/спуск (м) с гистерезисом: подтверждённые «зигзагом» экстремумы, колебания < порога отбрасываются."""
    if len(ele) < 2:
        return 0, 0
    pivots: list[float] = [ele[0]]
    mode = 0                       # 0 — направление не определено, 1 — идём вверх, -1 — вниз
    hi = lo = cand = ele[0]
    for e in ele[1:]:
        if mode == 0:
            hi, lo = max(hi, e), min(lo, e)
            if e - lo >= hysteresis:
                mode, cand = 1, e
            elif hi - e >= hysteresis:
                mode, cand = -1, e
        elif mode == 1:
            if e > cand:
                cand = e
            elif cand - e >= hysteresis:
                pivots.append(cand)
                mode, cand = -1, e
        else:
            if e < cand:
                cand = e
            elif e - cand >= hysteresis:
                pivots.append(cand)
                mode, cand = 1, e
    if mode != 0:
        pivots.append(cand)
    asc = desc = 0.0
    for a, b in zip(pivots, pivots[1:], strict=False):
        if b > a:
            asc += b - a
        else:
            desc += a - b
    return round(asc), round(desc)


def grades(grid_km: Sequence[float], ele: Sequence[float], segment_m: float = GRADE_SEGMENT_M) -> list[float]:
    """Средний уклон (%) по отрезкам по 100 м (по сглаженному профилю)."""
    total = grid_km[-1]
    seg = segment_m / 1000.0
    n = max(1, int(total / seg + 0.999999))
    out: list[float] = []

    def at(d: float) -> float:
        i = bisect.bisect_right(grid_km, d) - 1
        i = max(0, min(i, len(grid_km) - 2))
        d0, d1 = grid_km[i], grid_km[i + 1]
        t = 0.0 if d1 == d0 else min(1.0, max(0.0, (d - d0) / (d1 - d0)))
        return ele[i] + (ele[i + 1] - ele[i]) * t

    for k in range(n):
        a, b = k * seg, min(total, (k + 1) * seg)
        length_m = (b - a) * 1000.0
        out.append(round((at(b) - at(a)) / length_m * 100.0, 1) if length_m > 1.0 else 0.0)
    return out
