"""Единый конвейер обработки трека (раздел 5.3): сервер всегда пересчитывает все метрики сам."""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from app.geo import elevation as el
from app.geo.gpx import TrackPoint, elevation_coverage
from app.geo.haversine import cumulative_km, round_km
from app.geo.simplify import decimate_profile, simplify_preview

ELEVATION_MIN_COVERAGE = 0.9
MAX_PROFILE_POINTS = 4000


@dataclass
class TrackAnalysis:
    distance_km: float
    ascent_m: int
    descent_m: int
    ele_min_m: int | None
    ele_max_m: int | None
    profile: list[list[float]]         # [[km, ele_m], ...] ≤ 4000
    grades_100m: list[float]
    max_grade_pct: float | None
    preview: list[tuple[float, float]]  # [(lat, lon)] для geometry_preview
    elevation_source: str | None        # 'gpx' | 'valhalla' | None (если высот нет)
    cumulative_km: list[float]


def height_sample_indices(n_points: int, max_points: int = 4000) -> list[int]:
    """Индексы точек, высоты которых запрашиваются у Valhalla (равномерно, включая концы)."""
    if n_points <= max_points:
        return list(range(n_points))
    stride = -(-(n_points - 1) // (max_points - 1))
    idx = list(range(0, n_points, stride))
    if idx[-1] != n_points - 1:
        idx.append(n_points - 1)
    return idx


def needs_external_elevation(points: Sequence[TrackPoint]) -> bool:
    return elevation_coverage(list(points)) < ELEVATION_MIN_COVERAGE


def analyze_track(points: Sequence[TrackPoint], *, external_ele: Sequence[tuple[int, float]] | None = None) -> TrackAnalysis:
    """points — очищенные точки. external_ele — [(индекс точки, высота)] от Valhalla (если высот в GPX < 90%)."""
    coords = [(p.lat, p.lon) for p in points]
    cum = cumulative_km(coords)
    preview = simplify_preview(coords)
    distance = round_km(cum[-1])

    source: str | None
    ele_raw: list[float | None]
    if external_ele:
        source = "valhalla"
        ele_raw = [None] * len(points)
        for idx, value in external_ele:
            ele_raw[idx] = value
    elif elevation_coverage(list(points)) >= ELEVATION_MIN_COVERAGE:
        source = "gpx"
        ele_raw = [p.ele for p in points]
    else:
        source, ele_raw = None, [None] * len(points)

    if source is None or all(e is None for e in ele_raw):
        return TrackAnalysis(distance, 0, 0, None, None, [], [], None, preview, None, cum)

    filled = el.fill_gaps(cum, ele_raw)
    grid, smooth = el.smooth_profile(cum, filled)
    asc, desc = el.ascent_descent(smooth)
    g = el.grades(grid, smooth) if len(grid) > 1 else []
    profile = decimate_profile([[d, e] for d, e in zip(grid, smooth, strict=True)], MAX_PROFILE_POINTS)
    profile = [[round(d, 3), round(e, 1)] for d, e in profile]
    return TrackAnalysis(
        distance_km=distance, ascent_m=asc, descent_m=desc, ele_min_m=round(min(smooth)), ele_max_m=round(max(smooth)),
        profile=profile, grades_100m=g, max_grade_pct=max(g) if g else None, preview=preview,
        elevation_source=source, cumulative_km=cum)
