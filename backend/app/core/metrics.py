"""Метрики Prometheus (внутренний /metrics): латентность HTTP, деградации кэша, очередь outbox."""
from __future__ import annotations

from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Counter, Gauge, Histogram, generate_latest

registry = CollectorRegistry()

HTTP_LATENCY = Histogram(
    "http_request_duration_seconds", "Латентность HTTP по шаблону маршрута", ["method", "route", "status"],
    buckets=(0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 1.5, 3.0, 10.0), registry=registry)
CACHE_FAILURES = Gauge("cache_failures_total", "Сбои Valkey с момента старта процесса", registry=registry)
OUTBOX_PENDING = Gauge("outbox_pending", "Уведомлений в очереди outbox (pending)", registry=registry)
OUTBOX_LAG = Gauge("outbox_oldest_lag_seconds", "Возраст самого старого готового к отправке уведомления", registry=registry)
OUTBOX_DEAD = Gauge("outbox_dead", "Уведомлений в статусе dead", registry=registry)
WEATHER_CACHE = Counter("weather_cache_total", "Чтения погоды по источнику", ["source"], registry=registry)
ROUTING_CACHE = Counter("routing_cache_total", "Запросы маршрутизации по результату кэша", ["result"], registry=registry)


def observe_request(method: str, route: str, status: int, seconds: float) -> None:
    HTTP_LATENCY.labels(method, route, str(status)).observe(seconds)


def render() -> tuple[bytes, str]:
    from app.core.cache import failures_total

    CACHE_FAILURES.set(failures_total())
    return generate_latest(registry), CONTENT_TYPE_LATEST
