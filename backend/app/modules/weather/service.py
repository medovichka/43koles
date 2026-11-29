"""Погода события: чтение Valkey -> weather_cache -> синхронный Open-Meteo (2 с); деградация со stale; прогрев и алерты."""
from __future__ import annotations

import logging
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import Cache
from app.core.metrics import WEATHER_CACHE
from app.core.principal import Principal
from app.core.text import utcnow
from app.integrations.open_meteo import HourlyForecast, WeatherProvider, WeatherUnavailable
from app.modules.events.policies import can_view_event
from app.modules.weather import logic
from app.modules.weather.repository import WeatherRepository

log = logging.getLogger(__name__)
VALKEY_TTL_S = 300


def _row_to_hourly(r: dict[str, Any]) -> HourlyForecast:
    return HourlyForecast(r["forecast_at"], r["temperature_c"], r["precipitation_mm"], r["precipitation_prob"], r["wind_speed_ms"],
                          r["wind_gust_ms"], r["wind_dir_deg"], r["weather_code"])


class WeatherService:
    def __init__(self, session: AsyncSession, cache: Cache, provider: WeatherProvider) -> None:
        self.session, self.cache, self.provider = session, cache, provider
        self.repo = WeatherRepository(session)

    @staticmethod
    def _body(hourly: list[HourlyForecast], start_at: datetime, *, source: str, stale: bool, fetched_at: datetime | None) -> dict[str, Any]:
        return {"available": True, "source": source, "stale": stale,
                "fetched_at": fetched_at.isoformat() if fetched_at else None, "attribution": logic.ATTRIBUTION,
                "summary": logic.summarize(hourly, start_at), "hourly": [logic.hour_to_dict(h) for h in hourly]}

    # ───────────────────────── чтение прогноза события ─────────────────────────
    async def for_event(self, event_id: uuid.UUID, principal: Principal | None) -> dict[str, Any] | None:
        """None -> 404 (нет события или нет прав). Остальное — штатные ответы, в т.ч. available=false."""
        ev = await self.repo.event_row(event_id, principal.id if principal else None)
        if ev is None or not can_view_event(principal, ev["status"], ev["organizer_id"], ev["collab_role"]):
            return None
        return await self.forecast(ev)

    async def forecast(self, ev: dict[str, Any]) -> dict[str, Any]:
        now = utcnow()
        start, end = ev["start_at"], ev["end_at"]
        snap = ev.get("weather_snapshot")
        if snap is not None and (ev["status"] == "completed" or end <= now):
            WEATHER_CACHE.labels("snapshot").inc()
            return {**snap, "source": "snapshot", "stale": False} if snap.get("available", True) else {
                "available": False, "reason": snap.get("reason", "no_data"), "source": "snapshot"}
        hours_to_start = (start - now).total_seconds() / 3600
        ttl = logic.ttl_for(hours_to_start)
        if ttl is None:
            return {"available": False, "reason": "too_far", "available_from": logic.available_from(start).isoformat()}
        if ev["lat"] is None:
            return {"available": False, "reason": "no_location"}
        key = f"weather:ev:{ev['id']}:{int(start.timestamp())}:{int(end.timestamp())}"
        hit = await self.cache.get_json(key)
        if hit is not None:
            WEATHER_CACHE.labels("valkey").inc()
            return hit  # type: ignore[no-any-return]
        lat_key, lon_key = logic.grid_key(ev["lat"]), logic.grid_key(ev["lon"])
        a, b = logic.forecast_window(start, end)
        rows = await self.repo.rows(lat_key, lon_key, a, b)
        expected_hours = int((b - a).total_seconds() // 3600) + 1
        oldest = min((r["fetched_at"] for r in rows), default=None)
        fresh = len(rows) >= expected_hours and oldest is not None and oldest >= now - ttl
        stale = False
        if fresh:
            WEATHER_CACHE.labels("db").inc()
        else:
            try:
                fetched = (await self.provider.fetch_many([(float(lat_key), float(lon_key))], max(a.date(), now.date()),
                                                          min(b.date(), now.date() + timedelta(days=logic.MAX_DAYS_AHEAD - 1))))[0]
                await self.repo.upsert(lat_key, lon_key, fetched)
                await self.session.commit()
                rows = await self.repo.rows(lat_key, lon_key, a, b)
                WEATHER_CACHE.labels("open_meteo").inc()
            except WeatherUnavailable as exc:
                log.warning("weather_provider_unavailable", extra={"error": str(exc)})
                if not rows:
                    return {"available": False, "reason": "unavailable"}
                stale = True
                WEATHER_CACHE.labels("stale").inc()
        if not rows:
            return {"available": False, "reason": "no_data"}
        body = self._body([_row_to_hourly(r) for r in rows], start, source="open_meteo", stale=stale,
                          fetched_at=max(r["fetched_at"] for r in rows))
        if not stale:
            await self.cache.set_json(key, body, VALKEY_TTL_S)
        return body

    # ───────────────────────── бейджи для карточек доски ─────────────────────────
    async def badges(self, events: list[dict[str, Any]]) -> dict[uuid.UUID, dict[str, Any]]:
        """events: [{id, start_at, lat, lon}] -> {id: badge}. Только чтение кэша БД, только для событий ≤ 16 суток."""
        now = utcnow()
        items: list[tuple[uuid.UUID, Decimal, Decimal, datetime]] = []
        for e in events:
            if e.get("lat") is None or e["start_at"] <= now - timedelta(hours=6):
                continue
            if logic.ttl_for((e["start_at"] - now).total_seconds() / 3600) is None:
                continue
            items.append((e["id"], logic.grid_key(e["lat"]), logic.grid_key(e["lon"]), logic.nearest_hour(e["start_at"])))
        rows = await self.repo.badges(items)
        return {eid: logic.badge_from_row(r) for eid, r in rows.items()}

    # ───────────────────────── регламентные задачи ─────────────────────────
    async def warm_upcoming(self) -> int:
        """Ежечасный прогрев: уникальные ячейки событий ближайших 16 суток, пакетный запрос только по устаревшим."""
        now = utcnow()
        events = await self.repo.upcoming_event_cells(now, logic.MAX_DAYS_AHEAD)
        cells: dict[tuple[Decimal, Decimal], dict[str, Any]] = {}
        for e in events:
            k = (logic.grid_key(e["lat"]), logic.grid_key(e["lon"]))
            c = cells.setdefault(k, {"first": e["start_at"], "last": e["end_at"]})
            c["first"], c["last"] = min(c["first"], e["start_at"]), max(c["last"], e["end_at"])
        stale: list[tuple[Decimal, Decimal]] = []
        for (la, lo), span in cells.items():
            ttl = logic.ttl_for(max(0.0, (span["first"] - now).total_seconds() / 3600)) or timedelta(hours=6)
            a, b = logic.forecast_window(span["first"], span["last"])
            oldest = await self.repo.oldest_fetch(la, lo, a, b)
            if oldest is None or oldest < now - ttl:
                stale.append((la, lo))
        if not stale:
            return 0
        horizon = now.date() + timedelta(days=logic.MAX_DAYS_AHEAD - 1)
        try:
            results = await self.provider.fetch_many([(float(la), float(lo)) for la, lo in stale], now.date(), horizon)
        except WeatherUnavailable as exc:
            log.warning("weather_warmup_failed", extra={"error": str(exc)})
            return 0
        for (la, lo), hourly in zip(stale, results, strict=True):
            await self.repo.upsert(la, lo, hourly)
        await self.session.commit()
        return len(stale)

    async def alert_candidates(self, now: datetime | None = None) -> list[dict[str, Any]]:
        """События, стартующие через 48 ч / 24 ч (окно 1 ч), у которых в окне старта есть угрозы. Дедупликация — в outbox."""
        now = now or utcnow()
        out: list[dict[str, Any]] = []
        for lead_h in (48, 24):
            lo, hi = now + timedelta(hours=lead_h - 1), now + timedelta(hours=lead_h)
            for e in await self.repo.upcoming_event_cells(now, logic.MAX_DAYS_AHEAD):
                if not (lo < e["start_at"] <= hi):
                    continue
                a, b = logic.forecast_window(e["start_at"], e["end_at"])
                rows = await self.repo.rows(logic.grid_key(e["lat"]), logic.grid_key(e["lon"]), a, b)
                threats = logic.detect_threats([_row_to_hourly(r) for r in rows])
                if threats:
                    out.append({"event_id": e["id"], "lead_hours": lead_h, "threats": threats})
        return out

    async def snapshot_finished(self) -> int:
        """Каждые 5 минут: заморозить прогноз завершённых событий (events.weather_snapshot) из кэша БД."""
        now = utcnow()
        done = 0
        for e in await self.repo.events_needing_snapshot(now):
            snapshot: dict[str, Any]
            if e["lat"] is None:
                snapshot = {"available": False, "reason": "no_location"}
            else:
                a, b = logic.forecast_window(e["start_at"], e["end_at"])
                rows = await self.repo.rows(logic.grid_key(e["lat"]), logic.grid_key(e["lon"]), a, b)
                if rows:
                    hourly = [_row_to_hourly(r) for r in rows]
                    snapshot = self._body(hourly, e["start_at"], source="snapshot", stale=False, fetched_at=max(r["fetched_at"] for r in rows))
                else:
                    snapshot = {"available": False, "reason": "no_data"}
            await self.repo.set_snapshot(e["id"], snapshot)
            done += 1
        await self.session.commit()
        return done

    async def purge(self) -> int:
        n = await self.repo.purge_old(utcnow())
        await self.session.commit()
        return n


