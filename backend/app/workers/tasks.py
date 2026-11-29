from __future__ import annotations

import logging
from datetime import timedelta

from sqlalchemy import text
from taskiq import Context, TaskiqDepends

from app.core.cache import Cache
from app.core.config import get_settings
from app.core.db import session_scope
from app.core.text import utcnow
from app.integrations.email import get_mailer
from app.integrations.open_meteo import get_weather_provider
from app.integrations.storage import get_storage
from app.integrations.vk import VkChannel
from app.modules.auth.repository import AuthRepository
from app.modules.files.service import FileService
from app.modules.notifications.repository import NotificationRepository
from app.modules.notifications.service import dispatch_due, enqueue_for_event, enqueue_for_user
from app.modules.weather.service import WeatherService
from app.workers.broker import broker

log = logging.getLogger(__name__)


def _cache_from(ctx: Context) -> Cache:
    cache: Cache | None = getattr(ctx.state, "cache", None)
    if cache is not None:
        return cache
    return Cache.from_url(get_settings().valkey_url, socket_timeout=get_settings().valkey_socket_timeout_s)


@broker.task(schedule=[{"cron": "* * * * *"}])
async def dispatch_outbox() -> dict[str, int]:
    """Каждую минуту: отправка созревших уведомлений из transactional outbox."""
    s = get_settings()
    channels = {"email": get_mailer(), "vk": VkChannel(s)}
    totals = {"sent": 0, "retry": 0, "dead": 0, "skipped": 0}
    async with session_scope() as session:
        for _ in range(10):  # до 500 сообщений за цикл
            batch = await dispatch_due(session, channels, base_url=s.public_base_url, limit=50)
            for k, v in batch.items():
                totals[k] += v
            if sum(batch.values()) < 50:
                break
    return totals


@broker.task(schedule=[{"cron": "*/5 * * * *"}])
async def snapshot_and_protocol_reminders(ctx: Context = TaskiqDepends()) -> dict[str, int]:
    """Каждые 5 мин: снимок погоды завершённых событий + напоминание «протокол ожидается»."""
    cache = _cache_from(ctx)
    now = utcnow()
    reminded = 0
    async with session_scope() as session:
        snaps = await WeatherService(session, cache, get_weather_provider()).snapshot_finished()
        rows = (await session.execute(text("""
            SELECT e.id, e.organizer_id, e.title, e.slug
              FROM events e
             WHERE e.status = 'published'
               AND e.end_at <= :cutoff
               AND NOT EXISTS (SELECT 1 FROM event_protocols p WHERE p.event_id = e.id)
             ORDER BY e.end_at DESC
             LIMIT 100
        """), {"cutoff": now - timedelta(hours=1)})).mappings().all()
        for e in rows:
            reminded += await enqueue_for_user(
                session,
                user_id=e["organizer_id"],
                type="protocol_reminder",
                version="1",
                payload={"event_id": str(e["id"]), "title": e["title"], "slug": e["slug"]},
            )
    return {"snapshots": snaps, "protocol_reminders": reminded}


@broker.task(schedule=[{"cron": "*/15 * * * *"}])
async def send_event_reminders() -> int:
    """Каждые 15 мин: напоминание участникам за 24 ч и за 2 ч до старта."""
    now = utcnow()
    total = 0
    async with session_scope() as session:
        for lead_h in (24, 2):
            lo, hi = now + timedelta(hours=lead_h - 1), now + timedelta(hours=lead_h)
            rows = (await session.execute(text("""
                SELECT id, title, slug FROM events
                 WHERE status = 'published' AND start_at > :lo AND start_at <= :hi
            """), {"lo": lo, "hi": hi})).mappings().all()
            for e in rows:
                total += await enqueue_for_event(
                    session,
                    event_id=e["id"],
                    type="event_reminder",
                    version=f"{lead_h}h",
                    statuses=("confirmed",),
                    payload={"title": e["title"], "slug": e["slug"]},
                )
    return total


@broker.task(schedule=[{"cron": "0 * * * *"}])
async def warm_weather_and_alerts(ctx: Context = TaskiqDepends()) -> dict[str, int]:
    """Каждый час: прогрев weather_cache (≤16 сут) и алерты при опасной погоде за 48/24 ч."""
    cache = _cache_from(ctx)
    alerts = 0
    async with session_scope() as session:
        ws = WeatherService(session, cache, get_weather_provider())
        warmed = await ws.warm_upcoming()
        candidates = await ws.alert_candidates()
        if candidates:
            ids = [c["event_id"] for c in candidates]
            ev_rows = {
                r["id"]: r
                for r in (await session.execute(
                    text("SELECT id, title, slug FROM events WHERE id = ANY(CAST(:ids AS uuid[]))"),
                    {"ids": ids},
                )).mappings()
            }
            for c in candidates:
                ev = ev_rows.get(c["event_id"])
                if not ev:
                    continue
                for threat in c["threats"]:
                    alerts += await enqueue_for_event(
                        session,
                        event_id=c["event_id"],
                        type="weather_alert",
                        version=f"{c['lead_hours']}h:{threat.kind}",
                        statuses=("confirmed", "pending"),
                        payload={"title": ev["title"], "slug": ev["slug"], "threat": threat.text},
                    )
    return {"warmed_cells": warmed, "alerts_enqueued": alerts}


@broker.task(schedule=[{"cron": "0 4 * * *"}])
async def daily_cleanup(ctx: Context = TaskiqDepends()) -> dict[str, int]:
    """04:00 UTC: очистка просроченных токенов, старого кэша погоды, доставленных уведомлений и файлов-сирот."""
    cache = _cache_from(ctx)
    s = get_settings()
    now = utcnow()
    async with session_scope() as session:
        ref_del, ott_del = await AuthRepository(session).purge_expired(now)
        notif_del = await NotificationRepository(session).purge(days=90)
        weather_del = await WeatherService(session, cache, get_weather_provider()).purge()
        fs = FileService(session, get_storage(), s)
        orphans = await fs.repo.orphans(older_than_hours=24, limit=500)
        for rec in orphans:
            await fs.delete(rec)
    return {
        "refresh_tokens": ref_del,
        "one_time_tokens": ott_del,
        "notifications": notif_del,
        "weather_rows": weather_del,
        "orphan_files": len(orphans),
    }
