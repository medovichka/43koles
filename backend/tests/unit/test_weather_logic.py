"""Логика погоды: сетка, TTL, окно, сводка, угрозы, парсинг ответа Open-Meteo."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from app.integrations.open_meteo import HourlyForecast, parse_response
from app.modules.weather import logic

T0 = datetime(2026, 7, 4, 7, 0, tzinfo=UTC)


def hf(i, temp=15.0, prob=10, gust=5.0, code=1, wind=3.0, deg=270, mm=0.0):
    return HourlyForecast(T0 + timedelta(hours=i), temp, mm, prob, wind, gust, deg, code)


@pytest.mark.parametrize("value,expected", [(58.13, "58.15"), (58.10, "58.10"), (49.6, "49.60"), (49.62, "49.60"), (49.63, "49.65"), (-0.01, "0.00")])
def test_grid_key_is_exact_decimal(value, expected):
    k = logic.grid_key(value)
    assert isinstance(k, Decimal) and str(k) == expected


@pytest.mark.parametrize("hours,ttl_h", [(1, 1), (48, 1), (49, 3), (7 * 24, 3), (7 * 24 + 1, 6), (16 * 24, 6)])
def test_ttl_policy(hours, ttl_h):
    assert logic.ttl_for(hours) == timedelta(hours=ttl_h)


def test_ttl_none_beyond_16_days_and_available_from():
    assert logic.ttl_for(16 * 24 + 0.1) is None
    assert logic.available_from(T0) == T0 - timedelta(days=16)


def test_forecast_window():
    a, b = logic.forecast_window(T0 + timedelta(minutes=30), T0 + timedelta(hours=10))
    assert a == T0 - timedelta(hours=1) + timedelta(hours=0) and b == T0 + timedelta(hours=6)
    a, b = logic.forecast_window(T0, T0 + timedelta(hours=2))
    assert b == T0 + timedelta(hours=2)


def test_nearest_hour():
    assert logic.nearest_hour(T0 + timedelta(minutes=29)) == T0
    assert logic.nearest_hour(T0 + timedelta(minutes=30)) == T0 + timedelta(hours=1)


@pytest.mark.parametrize("deg,short", [(0, "С"), (44, "СВ"), (90, "В"), (180, "Ю"), (225, "ЮЗ"), (270, "З"), (315, "СЗ"), (359, "С"), (None, None)])
def test_wind_dir(deg, short):
    assert logic.wind_dir_words(deg)[0] == short


def test_wmo():
    assert logic.wmo_info(0) == ("clear", "Ясно") and logic.wmo_info(63)[0] == "rain" and logic.wmo_info(95)[0] == "thunder"
    assert logic.wmo_info(None) == (None, None) and logic.wmo_info(77)[0] == "snow"


def test_summary_uses_hour_closest_to_start():
    s = logic.summarize([hf(0, temp=10, code=3), hf(1, temp=14, code=61), hf(2, temp=18, code=0)], T0 + timedelta(hours=1))
    assert s["temperature_c_start"] == 14 and s["icon"] == "rain" and s["temperature_c_min"] == 10 and s["temperature_c_max"] == 18
    assert logic.summarize([], T0) is None


def test_threat_thresholds():
    assert logic.detect_threats([hf(0), hf(1)]) == []
    kinds = {t.kind for t in logic.detect_threats([hf(0, prob=61), hf(1, gust=12.1), hf(2, temp=-0.5), hf(3, temp=30.1)])}
    assert kinds == {"rain", "wind", "cold", "heat"}
    assert logic.detect_threats([hf(0, prob=60, gust=12.0, temp=0.0)]) == []     # границы не включаются


def test_badge_from_row():
    b = logic.badge_from_row({"temperature_c": 12.0, "precipitation_prob": 40, "wind_speed_ms": 4.0, "weather_code": 2})
    assert b["icon"] == "partly_cloudy" and b["temperature_c"] == 12.0


def test_parse_open_meteo_single_and_batch():
    one = {"hourly": {"time": ["2026-07-04T07:00", "2026-07-04T08:00"], "temperature_2m": [11.2, None], "precipitation": [0.0, 0.4],
                      "precipitation_probability": [10, 55], "wind_speed_10m": [3.1, 4.0], "wind_gusts_10m": [6.0, 8.2],
                      "wind_direction_10m": [270, 280], "weather_code": [1, 61]}}
    r = parse_response(one)
    assert len(r) == 1 and len(r[0]) == 2 and r[0][0].forecast_at == T0 and r[0][0].forecast_at.tzinfo is not None
    assert r[0][1].temperature_c is None and r[0][1].precipitation_prob == 55 and r[0][1].weather_code == 61
    assert len(parse_response([one, one])) == 2
    assert parse_response({"hourly": {}}) == [[]]
