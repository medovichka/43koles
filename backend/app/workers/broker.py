from __future__ import annotations

import logging

from taskiq import TaskiqEvents, TaskiqScheduler, TaskiqState
from taskiq.schedule_sources import LabelScheduleSource
from taskiq_redis import ListQueueBroker

from app.core.cache import Cache
from app.core.config import get_settings
from app.core.db import dispose_engine
from app.core.logging import setup_logging

log = logging.getLogger(__name__)
settings = get_settings()

# ВАЖНО: brpop на пустой очереди блокирует соединение. У redis-py socket_timeout по умолчанию
# = 5 с, и через 5 с простоя воркер получает TimeoutError → падает, taskiq его перезапускает,
# и в логах бесконечная карусель «is dead. Scheduling reload». Для блокирующих команд
# timeout должен быть больше времени блокировки (brpop ждёт до 30 с) либо отсутствовать.
#
# Передаём параметры напрямую (не через connection_kwargs=): taskiq_redis и так распаковывает
# их в BlockingConnectionPool.from_url, а вложенный словарь ломает Connection с TypeError.
# health_check_interval держит соединение живым — Valkey рвёт idle-соединения.
broker = ListQueueBroker(
    url=settings.valkey_url,
    socket_timeout=None,
    health_check_interval=30,
)
scheduler = TaskiqScheduler(broker=broker, sources=[LabelScheduleSource(broker)])


@broker.on_event(TaskiqEvents.WORKER_STARTUP)
async def _on_startup(state: TaskiqState) -> None:
    s = get_settings()
    setup_logging(s.debug)
    state.cache = Cache.from_url(s.valkey_url, socket_timeout=s.valkey_socket_timeout_s)
    log.info("worker_startup", extra={"env": s.env})


@broker.on_event(TaskiqEvents.WORKER_SHUTDOWN)
async def _on_shutdown(state: TaskiqState) -> None:
    cache: Cache | None = getattr(state, "cache", None)
    if cache is not None:
        await cache.close()
    await dispose_engine()
    log.info("worker_shutdown")
