"""Чистые функции маршрутизации: polyline6, покрытие, чанки, привязка КП к треку."""
from __future__ import annotations

import pytest

from app.geo.haversine import cumulative_km
from app.geo.locate import locate_on_track
from app.integrations.valhalla import (
    PROFILES, MatchResult, chunk_with_overlap, costing_options, decode_polyline6, encode_polyline6, merge_matches,
    surface_breakdown_from_edges,
)


def test_polyline6_roundtrip_with_negative_and_large_deltas():
    pts = [(58.603592, 49.668023), (58.6041, 49.6702), (-33.8688, 151.2093), (0.0, -0.000001), (58.6, 49.66)]
    decoded = decode_polyline6(encode_polyline6(pts))
    assert len(decoded) == len(pts)
    for (a, b), (c, d) in zip(pts, decoded, strict=True):
        assert a == pytest.approx(c, abs=1e-6) and b == pytest.approx(d, abs=1e-6)


def test_polyline6_known_vector():
    # lat/lon 38.5,-120.2 -> 40.7,-120.95 -> 43.252,-126.453 (канонический пример Google, точность 5 -> умножаем в 6)
    google5 = "_p~iF~ps|U_ulLnnqC_mqNvxq`@"
    pts = decode_polyline6(google5)   # при точности 6 значения будут в 10 раз меньше
    assert pts[0] == pytest.approx((3.85, -12.02), abs=1e-6)


def test_profiles_match_spec():
    assert set(PROFILES) == {"road", "gravel", "mtb", "urban"}
    assert costing_options("road")["bicycle"] == {"bicycle_type": "Road", "use_roads": 0.7, "avoid_bad_surfaces": 0.9, "use_hills": 0.5}
    assert costing_options("gravel")["bicycle"]["bicycle_type"] == "Cross"
    assert costing_options("mtb")["bicycle"] == {"bicycle_type": "Mountain", "use_roads": 0.1, "avoid_bad_surfaces": 0.0, "use_hills": 0.5}
    assert costing_options("urban")["bicycle"]["bicycle_type"] == "Hybrid"


def test_surface_breakdown_ignores_unknown():
    res = surface_breakdown_from_edges([
        {"surface": "paved_smooth", "length": 6.0}, {"surface": "paved_rough", "length": 2.0},
        {"surface": "gravel", "length": 1.0}, {"surface": "compacted", "length": 1.0}, {"length": 10.0},
    ])
    assert res.surface_breakdown == {"asphalt": 0.8, "compacted": 0.1, "gravel": 0.1}
    assert res.coverage == 0.5
    empty = surface_breakdown_from_edges([{"length": 3}])
    assert empty.coverage == 0.0 and sum(empty.surface_breakdown.values()) == 0


def test_merge_matches_weighted():
    a = MatchResult({"asphalt": 1.0, "compacted": 0.0, "gravel": 0.0}, 1.0)
    b = MatchResult({"asphalt": 0.0, "compacted": 0.0, "gravel": 1.0}, 1.0)
    m = merge_matches([(a, 30.0), (b, 10.0)])
    assert m.surface_breakdown["asphalt"] == 0.75 and m.surface_breakdown["gravel"] == 0.25 and m.coverage == 1.0


def test_chunk_with_overlap():
    chunks = chunk_with_overlap(list(range(10)), 4)
    assert chunks[0] == [0, 1, 2, 3] and chunks[1][0] == 3 and chunks[-1][-1] == 9
    assert chunk_with_overlap([1, 2], 5) == [[1, 2]]


def test_locate_on_track():
    track = [(58.0 + i * 0.001, 49.0) for i in range(101)]      # ~11.1 км по меридиану
    cum = cumulative_km(track)
    on = locate_on_track(track, cum, 58.05, 49.0)
    assert on.distance_km == pytest.approx(cum[50], abs=0.01) and on.off_track_m < 1
    off = locate_on_track(track, cum, 58.05, 49.001)             # ~59 м в сторону
    assert 50 < off.off_track_m < 70 and off.distance_km == pytest.approx(cum[50], abs=0.01)
    assert locate_on_track(track, cum, 57.0, 49.0).distance_km == 0.0           # до старта -> 0
    assert locate_on_track(track, cum, 59.0, 49.0).distance_km == pytest.approx(cum[-1], abs=0.001)
