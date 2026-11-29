"""Обёртка над Valkey (redis-py asyncio) с деградацией: сбои кэша не ломают API.

Инвалидация без SCAN: у каждого «пространства» (board, map, event:<id>, user_stats:<id>) есть счётчик
версии; ключи содержат версию, а сброс = INCR счётчика (O(1)).
"""
from __future__ import annotations

import hashlib
import json
import logging
from collections.abc import Awaitable, Callable
from typing import Any

from redis.asyncio import Redis
from redis.exceptions import RedisError

log = logging.getLogger(__name__)
PREFIX = "k43:"
_FAILURES = {"count": 0}


class Cache:
    def __init__(self, client: Redis | None) -> None:
        self.client = client

    @classmethod
    def from_url(cls, url: str, *, socket_timeout: float = 0.25) -> Cache:
        client = Redis.from_url(
            url, decode_responses=True, socket_timeout=socket_timeout, socket_connect_timeout=socket_timeout,
            health_check_interval=30,
        )
        return cls(client)

    def _fail(self, op: str, exc: Exception) -> None:
        _FAILURES["count"] += 1
        log.warning("cache_unavailable", extra={"op": op, "error": type(exc).__name__})

    async def close(self) -> None:
        if self.client is not None:
            await self.client.aclose()

    async def ping(self) -> bool:
        if self.client is None:
            return False
        try:
            return bool(await self.client.ping())
        except (RedisError, OSError, TimeoutError):
            return False

    # ── значения ──
    async def get_json(self, key: str) -> Any | None:
        if self.client is None:
            return None
        try:
            raw = await self.client.get(PREFIX + key)
        except (RedisError, OSError, TimeoutError) as exc:
            self._fail("get", exc)
            return None
        return json.loads(raw) if raw is not None else None

    async def set_json(self, key: str, value: Any, ttl: int) -> None:
        if self.client is None:
            return
        try:
            await self.client.set(PREFIX + key, json.dumps(value, ensure_ascii=False, default=str), ex=ttl)
        except (RedisError, OSError, TimeoutError) as exc:
            self._fail("set", exc)

    async def delete(self, *keys: str) -> None:
        if self.client is None or not keys:
            return
        try:
            await self.client.delete(*[PREFIX + k for k in keys])
        except (RedisError, OSError, TimeoutError) as exc:
            self._fail("delete", exc)

    async def set_if_absent(self, key: str, ttl: int) -> bool:
        """True, если ключ создан (нет в кэше). При недоступности Valkey возвращает True (fail-open)."""
        if self.client is None:
            return True
        try:
            return bool(await self.client.set(PREFIX + key, "1", ex=ttl, nx=True))
        except (RedisError, OSError, TimeoutError) as exc:
            self._fail("setnx", exc)
            return True

    # ── версионированные пространства ──
    async def ns_version(self, ns: str) -> int:
        if self.client is None:
            return 0
        try:
            raw = await self.client.get(f"{PREFIX}ns:{ns}")
            return int(raw) if raw else 0
        except (RedisError, OSError, TimeoutError, ValueError) as exc:
            self._fail("ns_version", exc)
            return 0

    async def bump(self, *namespaces: str) -> None:
        if self.client is None:
            return
        try:
            async with self.client.pipeline(transaction=False) as pipe:
                for ns in namespaces:
                    pipe.incr(f"{PREFIX}ns:{ns}")
                await pipe.execute()
        except (RedisError, OSError, TimeoutError) as exc:
            self._fail("bump", exc)

    async def cached(
        self, ns: str, params: dict[str, Any], ttl: int, loader: Callable[[], Awaitable[Any]],
    ) -> Any:
        """get-or-load с ключом (ns, версия ns, sha256 параметров)."""
        digest = hashlib.sha256(json.dumps(params, sort_keys=True, default=str).encode()).hexdigest()[:24]
        key = f"c:{ns}:{await self.ns_version(ns)}:{digest}"
        hit = await self.get_json(key)
        if hit is not None:
            return hit
        value = await loader()
        await self.set_json(key, value, ttl)
        return value


def failures_total() -> int:
    return _FAILURES["count"]
