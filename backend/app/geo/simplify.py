"""Упрощение геометрии: Дуглас–Пекер (итеративный, без рекурсии) и прореживание профиля высот."""
from __future__ import annotations

import math
from collections.abc import Sequence

M_PER_DEG_LAT = 110_540.0
M_PER_DEG_LON_EQ = 111_320.0


def _project(points: Sequence[tuple[float, float]]) -> list[tuple[float, float]]:
    """Локальная равнопромежуточная проекция (x, y) в метрах — достаточно для допуска порядка 30 м."""
    lat0 = sum(p[0] for p in points) / len(points)
    k = math.cos(math.radians(lat0)) * M_PER_DEG_LON_EQ
    return [(p[1] * k, p[0] * M_PER_DEG_LAT) for p in points]


def _perp_dist(p: tuple[float, float], a: tuple[float, float], b: tuple[float, float]) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    if dx == 0 and dy == 0:
        return math.hypot(p[0] - a[0], p[1] - a[1])
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))


def douglas_peucker(points: Sequence[tuple[float, float]], tolerance_m: float) -> list[tuple[float, float]]:
    """points: [(lat, lon)]. Возвращает подмножество точек (первая и последняя сохраняются)."""
    n = len(points)
    if n <= 2:
        return list(points)
    xy = _project(points)
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        lo, hi = stack.pop()
        if hi <= lo + 1:
            continue
        a, b = xy[lo], xy[hi]
        best, idx = -1.0, -1
        for i in range(lo + 1, hi):
            d = _perp_dist(xy[i], a, b)
            if d > best:
                best, idx = d, i
        if best > tolerance_m:
            keep[idx] = True
            stack.append((lo, idx))
            stack.append((idx, hi))
    return [p for p, k in zip(points, keep, strict=True) if k]


def simplify_preview(points: Sequence[tuple[float, float]], tolerance_m: float = 30.0, max_points: int = 1500) -> list[tuple[float, float]]:
    """geometry_preview: допуск ~30 м (≈300 точек на типичный маршрут); при превышении max_points допуск удваивается."""
    tol = tolerance_m
    result = douglas_peucker(points, tol)
    while len(result) > max_points and tol < 5000:
        tol *= 2
        result = douglas_peucker(points, tol)
    if len(result) < 2:
        result = [points[0], points[-1]]
    return result


def decimate_profile(profile: Sequence[Sequence[float]], max_points: int = 4000) -> list[list[float]]:
    """Прореживание профиля [[km, ele], ...] до ≤ max_points: равномерный шаг, первая и последняя точки сохраняются."""
    n = len(profile)
    if n <= max_points:
        return [[float(p[0]), float(p[1])] for p in profile]
    stride = math.ceil((n - 1) / (max_points - 1))
    idx = list(range(0, n, stride))
    if idx[-1] != n - 1:
        idx.append(n - 1)
    while len(idx) > max_points:     # страховка при граничных округлениях
        idx.pop(len(idx) // 2)
    return [[float(profile[i][0]), float(profile[i][1])] for i in idx]
