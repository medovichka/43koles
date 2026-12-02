"""WeatherProvider: адаптер Open-Meteo (CC BY 4.0). Пакетный запрос по нескольким ячейкам сетки."""
from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any, Protocol

import httpx

log = logging.getLogger(__name__)
HOURLY_VARS = "temperature_2m,precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code"
MODEL_NAME = "open-meteo/best_match"
ELEVATION_URL = "https://api.open-meteo.com/v1/elevation"
MAX_ELEVATION_BATCH = 100
MAX_LOCATIONS_PER_REQUEST = 10


class WeatherUnavailable(Exception):
    pass


@dataclass(frozen=True)
class HourlyForecast:
    forecast_at: datetime          # UTC, начало часа
    temperature_c: float | None
    precipitation_mm: float | None
    precipitation_prob: int | None
    wind_speed_ms: float | None
    wind_gust_ms: float | None
    wind_dir_deg: int | None
    weather_code: int | None


class WeatherProvider(Protocol):
    async def fetch_many(self, cells: list[tuple[float, float]], start_date: date, end_date: date) -> list[list[HourlyForecast]]: ...


def _at(series: dict[str, Any], key: str, i: int) -> Any:
    values = series.get(key)
    return values[i] if values is not None and i < len(values) else None


def _int(v: Any) -> int | None:
    return None if v is None else int(round(float(v)))


def parse_location(payload: dict[str, Any]) -> list[HourlyForecast]:
    hourly = payload.get("hourly") or {}
    out: list[HourlyForecast] = []
    for i, t in enumerate(hourly.get("time", [])):
        ts = datetime.fromisoformat(t).replace(tzinfo=UTC)
        fv = lambda k: (None if _at(hourly, k, i) is None else float(_at(hourly, k, i)))  # noqa: E731
        out.append(HourlyForecast(
            forecast_at=ts, temperature_c=fv("temperature_2m"), precipitation_mm=fv("precipitation"),
            precipitation_prob=_int(_at(hourly, "precipitation_probability", i)), wind_speed_ms=fv("wind_speed_10m"),
            wind_gust_ms=fv("wind_gusts_10m"), wind_dir_deg=_int(_at(hourly, "wind_direction_10m", i)),
            weather_code=_int(_at(hourly, "weather_code", i))))
    return out


def parse_response(payload: Any) -> list[list[HourlyForecast]]:
    """Один запрос по одной точке возвращает объект, по нескольким — массив объектов."""
    items = payload if isinstance(payload, list) else [payload]
    return [parse_location(item) for item in items]


class OpenMeteoClient:
    def __init__(self, url: str, timeout: float = 2.0, client: httpx.AsyncClient | None = None) -> None:
        self.url, self.timeout = url, timeout
        self._client = client or httpx.AsyncClient()

    async def fetch_many(self, cells: list[tuple[float, float]], start_date: date, end_date: date) -> list[list[HourlyForecast]]:
        out: list[list[HourlyForecast]] = []
        for i in range(0, len(cells), MAX_LOCATIONS_PER_REQUEST):
            chunk = cells[i: i + MAX_LOCATIONS_PER_REQUEST]
            params = {
                "latitude": ",".join(f"{lat:.2f}" for lat, _ in chunk), "longitude": ",".join(f"{lon:.2f}" for _, lon in chunk),
                "hourly": HOURLY_VARS, "wind_speed_unit": "ms", "timezone": "UTC",
                "start_date": start_date.isoformat(), "end_date": end_date.isoformat(),
            }
            try:
                resp = await self._client.get(self.url, params=params, timeout=self.timeout)
                resp.raise_for_status()
                parsed = parse_response(resp.json())
            except (httpx.HTTPError, OSError, ValueError, KeyError) as exc:
                raise WeatherUnavailable(f"open-meteo: {type(exc).__name__}") from exc
            if len(parsed) != len(chunk):
                raise WeatherUnavailable("open-meteo: число ответов не совпадает с числом точек")
            out.extend(parsed)
        return out

    async def fetch_elevation(self, coords: list[tuple[float, float]]) -> list[float | None]:
        """Высоты по координатам [lat, lon] (fallback, если Valhalla не отдаёт SRTM). Пакетами по 100 точек."""
        out: list[float | None] = []
        for i in range(0, len(coords), MAX_ELEVATION_BATCH):
            chunk = coords[i: i + MAX_ELEVATION_BATCH]
            params = {
                "latitude": ",".join(f"{lat:.5f}" for lat, _ in chunk),
                "longitude": ",".join(f"{lon:.5f}" for _, lon in chunk),
            }
            try:
                resp = await self._client.get(ELEVATION_URL, params=params, timeout=max(self.timeout, 5.0))
                resp.raise_for_status()
                vals = (resp.json() or {}).get("elevation") or []
            except (httpx.HTTPError, OSError, ValueError) as exc:
                raise WeatherUnavailable(f"open-meteo elevation: {type(exc).__name__}") from exc
            if len(vals) != len(chunk):
                raise WeatherUnavailable("open-meteo elevation: mismatched length")
            out.extend(None if v is None else float(v) for v in vals)
        return out

    async def aclose(self) -> None:
        await self._client.aclose()


_provider: OpenMeteoClient | None = None


def get_weather_provider() -> OpenMeteoClient:
    global _provider
    if _provider is None:
        from app.core.config import get_settings

        s = get_settings()
        _provider = OpenMeteoClient(s.open_meteo_url, s.open_meteo_timeout_s)
    return _provider
