"""Unit-тесты чистого ядра geo/: длина, GPX-парсер и защита, высоты, упрощение, окна КП ACP."""
from __future__ import annotations

import math

import pytest

from app.geo import brevet
from app.geo.analysis import analyze_track, height_sample_indices, needs_external_elevation
from app.geo.elevation import ascent_descent, fill_gaps, resample
from app.geo.gpx import GeoError, TrackPoint, clean_points, parse_gpx, to_gpx_xml
from app.geo.haversine import EARTH_RADIUS_KM, cumulative_km, haversine_km, path_length_km, round_km
from app.geo.simplify import decimate_profile, douglas_peucker, simplify_preview

NS = 'xmlns="http://www.topografix.com/GPX/1/1"'


def gpx_bytes(points, *, ns=NS, wpts="", route=False, name="Тест") -> bytes:
    tag = "rtept" if route else "trkpt"
    body = "".join(
        f'<{tag} lat="{lat:.6f}" lon="{lon:.6f}">' + (f"<ele>{ele:.1f}</ele>" if ele is not None else "") + f"</{tag}>"
        for lat, lon, ele in points)
    wrap = f"<rte><name>{name}</name>{body}</rte>" if route else f"<trk><name>{name}</name><trkseg>{body}</trkseg></trk>"
    return f'<?xml version="1.0"?><gpx version="1.1" {ns}>{wpts}{wrap}</gpx>'.encode()


def meridian(lat0, lat1, n, lon=49.66, ele=None):
    return [(lat0 + (lat1 - lat0) * i / (n - 1), lon, None if ele is None else ele(i / (n - 1))) for i in range(n)]


def vincenty_km(lat1, lon1, lat2, lon2) -> float:
    """Независимая эллипсоидальная дистанция (WGS-84) — аналог PostGIS ST_Length(geography)."""
    a, f = 6378137.0, 1 / 298.257223563
    b = (1 - f) * a
    L = math.radians(lon2 - lon1)
    U1, U2 = math.atan((1 - f) * math.tan(math.radians(lat1))), math.atan((1 - f) * math.tan(math.radians(lat2)))
    sU1, cU1, sU2, cU2 = math.sin(U1), math.cos(U1), math.sin(U2), math.cos(U2)
    lam = L
    for _ in range(200):
        sl, cl = math.sin(lam), math.cos(lam)
        ss = math.hypot(cU2 * sl, cU1 * sU2 - sU1 * cU2 * cl)
        if ss == 0:
            return 0.0
        cs = sU1 * sU2 + cU1 * cU2 * cl
        sigma = math.atan2(ss, cs)
        ca = cU1 * cU2 * sl / ss
        c2a = 1 - ca * ca
        c2sm = cs - 2 * sU1 * sU2 / c2a if c2a else 0.0
        C = f / 16 * c2a * (4 + f * (4 - 3 * c2a))
        new = L + (1 - C) * f * ca * (sigma + C * ss * (c2sm + C * cs * (-1 + 2 * c2sm**2)))
        if abs(new - lam) < 1e-12:
            lam = new
            break
        lam = new
    u2 = c2a * (a * a - b * b) / (b * b)
    A = 1 + u2 / 16384 * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)))
    B = u2 / 1024 * (256 + u2 * (-128 + u2 * (74 - 47 * u2)))
    ds = B * ss * (c2sm + B / 4 * (cs * (-1 + 2 * c2sm**2) - B / 6 * c2sm * (-3 + 4 * ss**2) * (-3 + 4 * c2sm**2)))
    return b * A * (sigma - ds) / 1000


# ───────────────────────── haversine ─────────────────────────
def test_haversine_one_degree_equator():
    assert haversine_km(0, 0, 0, 1) == pytest.approx(2 * math.pi * EARTH_RADIUS_KM / 360, rel=1e-9)
    assert haversine_km(10, 20, 10, 20) == 0.0


def test_haversine_antipodal():
    assert haversine_km(0, 0, 0, 180) == pytest.approx(math.pi * EARTH_RADIUS_KM, rel=1e-9)


def test_length_within_half_percent_of_ellipsoid_at_kirov_latitudes():
    for lat0, lat1, lon0, lon1 in [(58.0, 58.5, 49.6, 49.6), (58.0, 58.0, 49.0, 50.5), (57.5, 58.4, 48.9, 50.2)]:
        d_h = haversine_km(lat0, lon0, lat1, lon1)
        d_v = vincenty_km(lat0, lon0, lat1, lon1)
        assert abs(d_h - d_v) / d_v <= 0.005, (d_h, d_v)


def test_path_length_and_rounding():
    pts = [(p[0], p[1]) for p in meridian(58.0, 58.5, 1000)]
    assert path_length_km(pts) == pytest.approx(0.5 * 111.1949, rel=1e-4)
    assert cumulative_km(pts)[0] == 0.0
    assert round_km(12.3456) == 12.35 and path_length_km([(1, 1)]) == 0.0


# ───────────────────────── GPX ─────────────────────────
def test_parse_basic_with_namespace_waypoints_and_name():
    wpts = '<wpt lat="58.1" lon="49.7"><name>КП-1</name><ele>150</ele></wpt>'
    parsed = parse_gpx(gpx_bytes(meridian(58, 58.1, 50, ele=lambda t: 100 + 50 * t), wpts=wpts))
    assert len(parsed.points) == 50 and parsed.name == "Тест"
    assert parsed.waypoints[0].name == "КП-1" and parsed.waypoints[0].ele == 150.0
    assert parsed.points[0].ele == 100.0


def test_parse_gpx10_without_namespace_and_route_fallback():
    p = parse_gpx(gpx_bytes(meridian(58, 58.1, 10), ns="", route=True))
    assert len(p.points) == 10 and p.points[0].ele is None


def test_trksegs_are_glued():
    xml = ('<gpx><trk><trkseg><trkpt lat="58" lon="49"/><trkpt lat="58.01" lon="49"/></trkseg>'
           '<trkseg><trkpt lat="58.02" lon="49"/></trkseg></trk></gpx>').encode()
    assert len(parse_gpx(xml).points) == 3


@pytest.mark.parametrize("payload", [
    b"not xml at all",
    b"<gpx><trk><trkseg><trkpt lat='95' lon='10'/><trkpt lat='1' lon='1'/></trkseg></trk></gpx>",
    b"<gpx><trk><trkseg><trkpt lat='10' lon='200'/><trkpt lat='1' lon='1'/></trkseg></trk></gpx>",
    b"<gpx><trk><trkseg><trkpt lon='10'/><trkpt lat='1' lon='1'/></trkseg></trk></gpx>",
    b"<gpx><trk><trkseg><trkpt lat='1' lon='1'/></trkseg></trk></gpx>",
    b"<gpx></gpx>",
])
def test_invalid_gpx_rejected(payload):
    with pytest.raises(GeoError) as e:
        parse_gpx(payload)
    assert e.value.code == "gpx_parse_error"


def test_xxe_and_entity_bombs_rejected():
    xxe = b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><gpx><trk><name>&e;</name></trk></gpx>'
    bomb = (b'<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]>'
            b"<gpx><trk><name>&b;</name></trk></gpx>")
    for payload in (xxe, bomb):
        with pytest.raises(GeoError) as e:
            parse_gpx(payload)
        assert e.value.code == "gpx_parse_error"


def test_limits_on_size_and_points():
    data = gpx_bytes(meridian(58, 58.1, 30))
    with pytest.raises(GeoError):
        parse_gpx(data, max_bytes=100)
    with pytest.raises(GeoError):
        parse_gpx(data, max_points=10)


def test_jump_detection_reports_index_and_coordinates():
    pts = [TrackPoint(58.0 + i * 0.001, 49.0, None) for i in range(10)] + [TrackPoint(58.5, 49.0, None)]
    with pytest.raises(GeoError) as e:
        clean_points(pts)
    assert e.value.code == "gpx_jump_detected" and e.value.details["index"] == 10 and e.value.details["lat"] == 58.5


def test_clean_points_drops_duplicates_keeps_elevation():
    pts = [TrackPoint(58.0, 49.0, None), TrackPoint(58.0, 49.0, 120.0), TrackPoint(58.001, 49.0, 121.0)]
    out = clean_points(pts)
    assert len(out) == 2 and out[0].ele == 120.0


def test_to_gpx_roundtrip_and_escaping():
    xml = to_gpx_xml('A & <B>', [(58.0, 49.0, 100.0), (58.01, 49.0, 110.0)], [(58.0, 49.0, "КП <1>", "checkpoint")])
    parsed = parse_gpx(xml)
    assert len(parsed.points) == 2 and parsed.waypoints[0].name == "КП <1>" and parsed.name == "A & <B>"


# ───────────────────────── высоты ─────────────────────────
def test_ascent_hysteresis_ignores_noise_but_keeps_real_climbs():
    noise = [100 + (1.4 if i % 2 else -1.4) for i in range(200)]
    assert ascent_descent(noise) == (0, 0)
    saw = [100.0]
    for _ in range(5):                                  # 5 подъёмов по 40 м со спусками по 20 м
        saw += [saw[-1] + 1.0 * k for k in range(1, 41)]
        saw += [saw[-1] - 1.0 * k for k in range(1, 21)]
    asc, desc = ascent_descent(saw)
    assert asc == pytest.approx(5 * 40 + 0, abs=1) or asc > 190
    assert abs(asc - desc - (saw[-1] - saw[0])) <= 1


def test_ascent_within_10_percent_on_noisy_climb():
    import random
    rnd = random.Random(7)
    n = 800
    pts = meridian(58.0, 58.18, n, ele=lambda t: 100 + 200 * t + rnd.uniform(-1.5, 1.5))
    res = analyze_track([TrackPoint(*p) for p in pts])
    assert res.elevation_source == "gpx"
    assert 180 <= res.ascent_m <= 220 and res.descent_m <= 20
    assert res.distance_km == pytest.approx(20.0, abs=0.05)
    assert len(res.profile) <= 4000 and res.profile[0][0] == 0.0
    assert res.profile[-1][0] == pytest.approx(res.distance_km, abs=0.03)
    assert res.max_grade_pct is not None and 0.5 < res.max_grade_pct < 3.0
    assert res.ele_min_m <= 105 and res.ele_max_m >= 295


def test_profile_decimated_to_4000_for_long_track():
    pts = meridian(55.0, 60.0, 3000, ele=lambda t: 100 + 50 * math.sin(t * 40))   # ~556 км
    res = analyze_track([TrackPoint(*p) for p in pts])
    assert 550 < res.distance_km < 560 and len(res.profile) <= 4000
    assert res.profile[-1][0] == pytest.approx(res.distance_km, abs=0.05)


def test_no_elevation_and_external_elevation():
    pts = [TrackPoint(*p) for p in meridian(58.0, 58.1, 200)]
    assert needs_external_elevation(pts)
    none = analyze_track(pts)
    assert none.elevation_source is None and none.profile == [] and none.ascent_m == 0
    idx = height_sample_indices(len(pts), 50)
    assert idx[0] == 0 and idx[-1] == len(pts) - 1 and len(idx) <= 50
    ext = analyze_track(pts, external_ele=[(i, 100 + i * 0.5) for i in idx])
    assert ext.elevation_source == "valhalla" and ext.ascent_m > 80


def test_fill_gaps_and_resample():
    assert fill_gaps([0, 1, 2, 3], [None, 10.0, None, 30.0]) == [10.0, 10.0, 20.0, 30.0]
    grid, ele = resample([0.0, 0.1], [0.0, 10.0], step_m=25)
    assert grid[0] == 0 and grid[-1] == pytest.approx(0.1) and ele[-1] == pytest.approx(10.0) and ele[1] == pytest.approx(2.5)


# ───────────────────────── упрощение ─────────────────────────
def test_douglas_peucker():
    line = [(58.0 + i * 0.0001, 49.0 + (0.00001 if i % 2 else 0)) for i in range(200)]
    assert len(douglas_peucker(line, 30)) == 2
    corner = [(58.0, 49.0), (58.0, 49.05), (58.05, 49.05)]
    assert douglas_peucker(corner, 30) == corner
    assert douglas_peucker(corner[:2], 30) == corner[:2]


def test_simplify_preview_caps_points():
    import random
    rnd = random.Random(1)
    wiggle = [(58.0 + i * 0.0002 + rnd.uniform(-0.002, 0.002), 49.0 + rnd.uniform(-0.002, 0.002)) for i in range(5000)]
    out = simplify_preview(wiggle, 30, max_points=300)
    assert 2 <= len(out) <= 300 and out[0] == wiggle[0] and out[-1] == wiggle[-1]


def test_decimate_profile_keeps_endpoints():
    prof = [[i * 0.025, float(i % 7)] for i in range(10001)]
    out = decimate_profile(prof, 4000)
    assert len(out) <= 4000 and out[0] == prof[0] and out[-1] == prof[-1]
    assert decimate_profile(prof[:10], 4000) == prof[:10]


# ───────────────────────── ACP ─────────────────────────
@pytest.mark.parametrize("km,opn,cls", [
    (200, "5:53", "13:30"), (300, "9:00", "20:00"), (400, "12:08", "27:00"),
    (600, "18:48", "40:00"), (1000, "33:05", "75:00"),
])
def test_acp_official_finish_times(km, opn, cls):
    w = brevet.compute_windows([km], km)[0]
    assert (brevet.format_offset(w.open_offset_min), brevet.format_offset(w.close_offset_min)) == (opn, cls)


@pytest.mark.parametrize("km,brevet_km,opn,cls", [
    (0, 200, "0:00", "1:00"),
    (60, 200, "1:46", "4:00"),     # ≤ 60 км: закрытие = км/20 + 1 ч
    (100, 200, "2:56", "6:40"),
    (250, 300, "7:27", "16:40"),
    (200, 300, "5:53", "13:20"),
    (450, 600, "13:48", "30:00"),
])
def test_acp_intermediate_controls(km, brevet_km, opn, cls):
    assert brevet.format_offset(brevet.open_offset_min(km, brevet_km)) == opn
    assert brevet.format_offset(brevet.close_offset_min(km, brevet_km)) == cls


def test_nominal_distance_and_finish_overshoot():
    assert [brevet.nominal_distance(x) for x in (150, 200, 213, 299, 300, 612, 1001)] == [None, 200, 200, 200, 300, 600, 1000]
    w = brevet.compute_windows([0, 60, 100, 205], 205)
    assert (w[-1].open_offset_min, w[-1].close_offset_min) == (353, 810)   # финиш 205 км считается как 200 км-бревет
    assert w[0].close_offset_min == 60


def test_acp_windows_monotonic():
    ws = brevet.compute_windows([0, 30, 80, 140, 199, 213], 213)
    assert all(a.open_offset_min <= b.open_offset_min and a.close_offset_min <= b.close_offset_min for a, b in zip(ws, ws[1:], strict=False))
    assert all(w.open_offset_min <= w.close_offset_min for w in ws)
