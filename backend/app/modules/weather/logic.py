"""Чистая логика погоды: сетка кэша, политика свежести, окно прогноза, сводка, пороги непогоды."""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

from app.integrations.open_meteo import HourlyForecast

GRID_STEP = Decimal("0.05")
MAX_DAYS_AHEAD = 16
ATTRIBUTION = {"text": "Weather data by Open-Meteo.com (CC BY 4.0)", "url": "https://open-meteo.com/"}

# Пороги непогоды (раздел 2.2.5)
PRECIP_PROB_THRESHOLD = 60
GUST_THRESHOLD_MS = 12.0
COLD_C, HEAT_C = 0.0, 30.0


def grid_key(value: float) -> Decimal:
    """Округление координаты до сетки 0.05° (~3–6 км); Decimal — для точного сравнения с numeric(…,2) в БД."""
    return (Decimal(round(value / 0.05)) * GRID_STEP).quantize(Decimal("0.01"))


def ttl_for(hours_to_start: float) -> timedelta | None:
    """Политика свежести: ≤ 48 ч — 1 ч; ≤ 7 сут — 3 ч; ≤ 16 сут — 6 ч; дальше — прогноза нет (None)."""
    if hours_to_start > MAX_DAYS_AHEAD * 24:
        return None
    if hours_to_start <= 48:
        return timedelta(hours=1)
    if hours_to_start <= 7 * 24:
        return timedelta(hours=3)
    return timedelta(hours=6)


def available_from(start_at: datetime) -> datetime:
    return start_at - timedelta(days=MAX_DAYS_AHEAD)


def forecast_window(start_at: datetime, end_at: datetime) -> tuple[datetime, datetime]:
    """[старт − 1 ч .. старт + min(длительность, 6 ч)], границы — по началу часа."""
    a = start_at - timedelta(hours=1)
    b = start_at + min(end_at - start_at, timedelta(hours=6))
    return a.replace(minute=0, second=0, microsecond=0), b.replace(minute=0, second=0, microsecond=0)


def nearest_hour(ts: datetime) -> datetime:
    base = ts.replace(minute=0, second=0, microsecond=0)
    return base + timedelta(hours=1) if ts.minute >= 30 else base


_DIRS_SHORT = ("С", "СВ", "В", "ЮВ", "Ю", "ЮЗ", "З", "СЗ")
_DIRS_LONG = ("северный", "северо-восточный", "восточный", "юго-восточный", "южный", "юго-западный", "западный", "северо-западный")


def wind_dir_words(deg: float | None) -> tuple[str | None, str | None]:
    if deg is None:
        return None, None
    i = int(((deg % 360) + 22.5) // 45) % 8
    return _DIRS_SHORT[i], _DIRS_LONG[i]


def wmo_info(code: int | None) -> tuple[str | None, str | None]:
    """WMO weather code -> (ключ иконки, подпись)."""
    if code is None:
        return None, None
    table: tuple[tuple[range, str, str], ...] = (
        (range(0, 1), "clear", "Ясно"), (range(1, 3), "partly_cloudy", "Малооблачно"), (range(3, 4), "cloudy", "Пасмурно"),
        (range(45, 49), "fog", "Туман"), (range(51, 58), "drizzle", "Морось"), (range(61, 68), "rain", "Дождь"),
        (range(71, 78), "snow", "Снег"), (range(80, 83), "showers", "Ливень"), (range(85, 87), "snow", "Снегопад"),
        (range(95, 100), "thunder", "Гроза"),
    )
    for rng, icon, label in table:
        if code in rng:
            return icon, label
    return "cloudy", "Облачно"


def _vals(items: Sequence[HourlyForecast], attr: str) -> list[float]:
    return [v for v in (getattr(i, attr) for i in items) if v is not None]


def hour_to_dict(h: HourlyForecast) -> dict[str, Any]:
    icon, label = wmo_info(h.weather_code)
    short, long = wind_dir_words(h.wind_dir_deg)
    return {"time": h.forecast_at.isoformat(), "temperature_c": h.temperature_c, "precipitation_mm": h.precipitation_mm,
            "precipitation_prob": h.precipitation_prob, "wind_speed_ms": h.wind_speed_ms, "wind_gust_ms": h.wind_gust_ms,
            "wind_dir_deg": h.wind_dir_deg, "wind_dir": short, "wind_dir_text": long, "weather_code": h.weather_code,
            "icon": icon, "label": label}


def summarize(hourly: Sequence[HourlyForecast], start_at: datetime) -> dict[str, Any] | None:
    if not hourly:
        return None
    at_start = min(hourly, key=lambda h: abs((h.forecast_at - start_at).total_seconds()))
    temps, probs = _vals(hourly, "temperature_c"), _vals(hourly, "precipitation_prob")
    winds, gusts, precip = _vals(hourly, "wind_speed_ms"), _vals(hourly, "wind_gust_ms"), _vals(hourly, "precipitation_mm")
    short, long = wind_dir_words(at_start.wind_dir_deg)
    icon, label = wmo_info(at_start.weather_code)
    return {
        "temperature_c_start": at_start.temperature_c, "temperature_c_min": min(temps) if temps else None,
        "temperature_c_max": max(temps) if temps else None, "precipitation_mm_total": round(sum(precip), 1) if precip else None,
        "precipitation_prob_max": int(max(probs)) if probs else None, "wind_speed_ms_max": max(winds) if winds else None,
        "wind_gust_ms_max": max(gusts) if gusts else None, "wind_dir_deg": at_start.wind_dir_deg, "wind_dir": short,
        "wind_dir_text": long, "weather_code": at_start.weather_code, "icon": icon, "label": label}


def badge_from_row(row: dict[str, Any]) -> dict[str, Any]:
    """Мини-виджет карточки доски: температура/осадки/ветер/иконка на час старта."""
    icon, label = wmo_info(row.get("weather_code"))
    return {"temperature_c": row.get("temperature_c"), "precipitation_prob": row.get("precipitation_prob"),
            "wind_speed_ms": row.get("wind_speed_ms"), "weather_code": row.get("weather_code"), "icon": icon, "label": label}


@dataclass(frozen=True)
class Threat:
    kind: str       # rain | wind | cold | heat
    value: float
    text: str


def detect_threats(hourly: Sequence[HourlyForecast]) -> list[Threat]:
    """Осадки > 60%, порывы > 12 м/с, T < 0 °C или > 30 °C в окне старта. По одной угрозе каждого типа."""
    out: list[Threat] = []
    probs, gusts, temps = _vals(hourly, "precipitation_prob"), _vals(hourly, "wind_gust_ms"), _vals(hourly, "temperature_c")
    if probs and max(probs) > PRECIP_PROB_THRESHOLD:
        out.append(Threat("rain", max(probs), f"вероятность осадков до {int(max(probs))}%"))
    if gusts and max(gusts) > GUST_THRESHOLD_MS:
        out.append(Threat("wind", max(gusts), f"порывы ветра до {max(gusts):.0f} м/с"))
    if temps and min(temps) < COLD_C:
        out.append(Threat("cold", min(temps), f"температура до {min(temps):.0f} °C"))
    if temps and max(temps) > HEAT_C:
        out.append(Threat("heat", max(temps), f"жара до {max(temps):.0f} °C"))
    return out
