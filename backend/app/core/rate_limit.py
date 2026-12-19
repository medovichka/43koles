"""Rate limiting (скользящее окно в Valkey ZSET), fail-open при недоступности Valkey."""
from __future__ import annotations

import logging
import math
import time
import uuid
from collections.abc import Callable, Coroutine
from dataclasses import dataclass
from typing import Any

from fastapi import Request, Response
from redis.exceptions import RedisError

from app.core.cache import PREFIX, Cache
from app.core.errors import AppError

log = logging.getLogger(__name__)
EXEMPT_PATHS = frozenset({"/healthz", "/readyz", "/metrics"})


@dataclass(frozen=True)
class RateResult:
    allowed: bool
    limit: int
    remaining: int
    reset_s: int       # через сколько секунд окно освободится
    retry_after: int   # 0, если запрос разрешён

    def headers(self) -> dict[str, str]:
        h = {
            "X-RateLimit-Limit": str(self.limit),
            "X-RateLimit-Remaining": str(self.remaining),
            "X-RateLimit-Reset": str(int(time.time()) + self.reset_s),
        }
        if not self.allowed:
            h["Retry-After"] = str(max(1, self.retry_after))
        return h


async def sliding_window_hit(cache: Cache, key: str, limit: int, window_s: int) -> RateResult:
    if cache.client is None:
        return RateResult(True, limit, limit, window_s, 0)
    now_ms = int(time.time() * 1000)
    window_ms = window_s * 1000
    member = f"{now_ms}:{uuid.uuid4().hex[:8]}"
    full_key = f"{PREFIX}rl:{key}"
    try:
        pipe = cache.client.pipeline(transaction=True)
        pipe.zremrangebyscore(full_key, 0, now_ms - window_ms)
        pipe.zadd(full_key, {member: now_ms})
        pipe.zcard(full_key)
        pipe.zrange(full_key, 0, 0, withscores=True)
        pipe.pexpire(full_key, window_ms)
        _, _, count, oldest, _ = await pipe.execute()
    except (RedisError, OSError, TimeoutError) as exc:
        log.warning("rate_limiter_fail_open", extra={"error": type(exc).__name__})
        return RateResult(True, limit, limit, window_s, 0)
    oldest_ms = int(oldest[0][1]) if oldest else now_ms
    reset_s = max(1, math.ceil((oldest_ms + window_ms - now_ms) / 1000))
    if count > limit:
        try:  # отказанные запросы не продлевают блокировку
            await cache.client.zrem(full_key, member)
        except (RedisError, OSError, TimeoutError):
            pass
        return RateResult(False, limit, 0, reset_s, reset_s)
    return RateResult(True, limit, max(0, limit - count), reset_s, 0)


def client_ip(request: Request) -> str:
    # uvicorn запущен с --proxy-headers: request.client.host уже содержит реальный IP за Caddy
    return request.client.host if request.client else "unknown"


def request_identity(request: Request, *, by_user: bool) -> str:
    """Ключ лимита: «u:<id>» по валидному Bearer-токену (если by_user), иначе IP клиента.

    Токен разбирается здесь же: зависимости из `dependencies=[...]` выполняются раньше аутентификации
    эндпоинта, поэтому request.state.user_id в этот момент ещё не заполнен.
    """
    if by_user:
        if uid := getattr(request.state, "user_id", None):
            return f"u:{uid}"
        auth = request.headers.get("authorization", "")
        if auth.lower().startswith("bearer "):
            from app.core.config import get_settings
            from app.core.security import decode_access_token

            try:
                return "u:" + decode_access_token(auth[7:].strip(), get_settings().jwt_keys).sub
            except AppError:
                pass  # невалидный токен — считаем по IP, ошибку выдаст зависимость аутентификации
    return client_ip(request)


def rate_limited(
    scope: str, limit: int, window_s: int = 60, *, by_user: bool = False,
) -> Callable[[Request, Response], Coroutine[Any, Any, None]]:
    """Фабрика FastAPI-зависимости. 429 + Retry-After при превышении."""

    async def dependency(request: Request, response: Response) -> None:
        cache: Cache = request.app.state.cache
        ident = request_identity(request, by_user=by_user)
        result = await sliding_window_hit(cache, f"{scope}:{ident}", limit, window_s)
        headers = result.headers()
        if not result.allowed:
            raise AppError("rate_limit_exceeded", f"Повторите запрос через {result.retry_after} с", headers=headers)
        response.headers.update(headers)

    return dependency


class LoginThrottle:
    """Экспоненциальная задержка по паре IP+e-mail: после 3 неудач — 2^(n-3) c (макс. 15 мин)."""

    FREE_ATTEMPTS = 3
    MAX_DELAY_S = 900

    def __init__(self, cache: Cache) -> None:
        self.cache = cache

    @staticmethod
    def delay_for(failures: int) -> int:
        if failures < LoginThrottle.FREE_ATTEMPTS:
            return 0
        return min(LoginThrottle.MAX_DELAY_S, 2 ** (failures - LoginThrottle.FREE_ATTEMPTS))

    @staticmethod
    def _key(ip: str, email: str) -> str:
        import hashlib

        return "lt:" + hashlib.sha256(f"{ip}|{email.lower()}".encode()).hexdigest()[:32]

    async def check(self, ip: str, email: str) -> None:
        state = await self.cache.get_json(self._key(ip, email))
        if not state:
            return
        delay = self.delay_for(int(state.get("n", 0)))
        wait = int(state.get("t", 0)) + delay - int(time.time())
        if delay and wait > 0:
            raise AppError("rate_limit_exceeded", f"Слишком много неудачных попыток. Повторите через {wait} с",
                           headers={"Retry-After": str(wait)})

    async def fail(self, ip: str, email: str) -> None:
        key = self._key(ip, email)
        state = await self.cache.get_json(key) or {"n": 0}
        await self.cache.set_json(key, {"n": int(state.get("n", 0)) + 1, "t": int(time.time())}, ttl=3600)

    async def success(self, ip: str, email: str) -> None:
        await self.cache.delete(self._key(ip, email))


async def global_rate_limit(request: Request, response: Response) -> None:
    """Общий лимит 120 req/мин на пользователя (если токен валиден) либо на IP. Подключается на уровне приложения."""
    if request.url.path in EXEMPT_PATHS:
        return
    from app.core.config import get_settings

    settings = get_settings()
    ident = request_identity(request, by_user=True)
    result = await sliding_window_hit(request.app.state.cache, f"general:{ident}", settings.rl_general_per_min, 60)
    headers = result.headers()
    if not result.allowed:
        raise AppError("rate_limit_exceeded", f"Повторите запрос через {result.retry_after} с", headers=headers)
    response.headers.update(headers)
