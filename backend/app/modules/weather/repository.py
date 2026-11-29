from __future__ import annotations

import json
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.integrations.open_meteo import MODEL_NAME, HourlyForecast


class WeatherRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def event_row(self, event_id: uuid.UUID, user_id: uuid.UUID | None) -> dict[str, Any] | None:
        row = (await self.session.execute(text("""
            SELECT e.id, e.status, e.organizer_id, e.start_at, e.end_at, e.weather_snapshot,
                   ST_Y(e.start_point) AS lat, ST_X(e.start_point) AS lon,
                   (SELECT c.role FROM event_collaborators c WHERE c.event_id = e.id AND c.user_id = :u) AS collab_role
              FROM events e WHERE e.id = :id"""), {"id": event_id, "u": user_id})).mappings().first()
        return dict(row) if row else None

    async def rows(self, lat_key: Decimal, lon_key: Decimal, a: datetime, b: datetime) -> list[dict[str, Any]]:
        res = await self.session.execute(text("""
            SELECT forecast_at, temperature_c, precipitation_mm, precipitation_prob, wind_speed_ms, wind_gust_ms,
                   wind_dir_deg, weather_code, fetched_at
              FROM weather_cache WHERE lat_key = :la AND lon_key = :lo AND forecast_at BETWEEN :a AND :b
             ORDER BY forecast_at"""), {"la": lat_key, "lo": lon_key, "a": a, "b": b})
        return [dict(r) for r in res.mappings()]

    async def upsert(self, lat_key: Decimal, lon_key: Decimal, hourly: list[HourlyForecast]) -> None:
        if not hourly:
            return
        await self.session.execute(text("""
            INSERT INTO weather_cache (lat_key, lon_key, forecast_at, temperature_c, precipitation_mm, precipitation_prob,
                                       wind_speed_ms, wind_gust_ms, wind_dir_deg, weather_code, fetched_at, model)
            VALUES (:la, :lo, :t, :temp, :pmm, :pprob, :ws, :wg, :wd, :wc, now(), :model)
            ON CONFLICT (lat_key, lon_key, forecast_at) DO UPDATE SET
              temperature_c = EXCLUDED.temperature_c, precipitation_mm = EXCLUDED.precipitation_mm,
              precipitation_prob = EXCLUDED.precipitation_prob, wind_speed_ms = EXCLUDED.wind_speed_ms,
              wind_gust_ms = EXCLUDED.wind_gust_ms, wind_dir_deg = EXCLUDED.wind_dir_deg,
              weather_code = EXCLUDED.weather_code, fetched_at = now(), model = EXCLUDED.model"""),
            [{"la": lat_key, "lo": lon_key, "t": h.forecast_at, "temp": h.temperature_c, "pmm": h.precipitation_mm,
              "pprob": h.precipitation_prob, "ws": h.wind_speed_ms, "wg": h.wind_gust_ms, "wd": h.wind_dir_deg,
              "wc": h.weather_code, "model": MODEL_NAME} for h in hourly])

    async def badges(self, items: list[tuple[uuid.UUID, Decimal, Decimal, datetime]]) -> dict[uuid.UUID, dict[str, Any]]:
        """Пакетное чтение прогноза на час старта для карточек доски (без сетевых вызовов)."""
        if not items:
            return {}
        res = await self.session.execute(text("""
            SELECT t.event_id, w.temperature_c, w.precipitation_prob, w.wind_speed_ms, w.weather_code
              FROM unnest(CAST(:ids AS uuid[]), CAST(:las AS numeric[]), CAST(:los AS numeric[]), CAST(:hours AS timestamptz[]))
                   AS t(event_id, la, lo, hour)
              JOIN weather_cache w ON w.lat_key = t.la AND w.lon_key = t.lo AND w.forecast_at = t.hour"""), {
            "ids": [i[0] for i in items], "las": [i[1] for i in items], "los": [i[2] for i in items], "hours": [i[3] for i in items]})
        return {r["event_id"]: dict(r) for r in res.mappings()}

    async def upcoming_event_cells(self, now: datetime, days: int) -> list[dict[str, Any]]:
        res = await self.session.execute(text("""
            SELECT e.id, e.start_at, e.end_at, ST_Y(e.start_point) AS lat, ST_X(e.start_point) AS lon
              FROM events e
             WHERE e.status = 'published' AND e.start_point IS NOT NULL
               AND e.end_at > :now AND e.start_at <= :now + make_interval(days => :d)"""), {"now": now, "d": days})
        return [dict(r) for r in res.mappings()]

    async def oldest_fetch(self, lat_key: Decimal, lon_key: Decimal, a: datetime, b: datetime) -> datetime | None:
        row = (await self.session.execute(text("""
            SELECT min(fetched_at) FROM weather_cache
             WHERE lat_key = :la AND lon_key = :lo AND forecast_at BETWEEN :a AND :b"""),
            {"la": lat_key, "lo": lon_key, "a": a, "b": b})).first()
        return row[0] if row else None

    async def events_needing_snapshot(self, now: datetime, limit: int = 100) -> list[dict[str, Any]]:
        res = await self.session.execute(text("""
            SELECT e.id, e.start_at, e.end_at, ST_Y(e.start_point) AS lat, ST_X(e.start_point) AS lon
              FROM events e
             WHERE e.end_at <= :now AND e.weather_snapshot IS NULL AND e.status IN ('published', 'completed')
             ORDER BY e.end_at LIMIT :lim"""), {"now": now, "lim": limit})
        return [dict(r) for r in res.mappings()]

    async def set_snapshot(self, event_id: uuid.UUID, snapshot: dict[str, Any]) -> None:
        await self.session.execute(text("UPDATE events SET weather_snapshot = CAST(:s AS jsonb) WHERE id = :id"),
                                   {"s": json.dumps(snapshot, ensure_ascii=False, default=str), "id": event_id})

    async def purge_old(self, now: datetime) -> int:
        res = await self.session.execute(text("DELETE FROM weather_cache WHERE forecast_at < :n - interval '3 days'"), {"n": now})
        return res.rowcount or 0  # type: ignore[attr-defined]
