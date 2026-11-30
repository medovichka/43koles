"""Безопасность: argon2id, JWT (HS256 + kid), sha256, одноразовые токены, CSRF double-submit.

Функции принимают параметры явно (ключи, TTL) и не зависят от Settings — их легко тестировать.
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt

from app.core.common_passwords import COMMON_PASSWORDS
from app.core.errors import AppError

MIN_PASSWORD_LEN = 10
ACCESS_ALG = "HS256"
CSRF_HEADER = "X-CSRF-Token"
REFRESH_COOKIE = "kolesa_refresh"
CSRF_COOKIE = "kolesa_csrf"

# ───────────────────────────── пароли ─────────────────────────────
_hasher: Any = None


def configure_hasher(*, time_cost: int = 3, memory_kib: int = 19_456, parallelism: int = 1) -> None:
    global _hasher
    from argon2 import PasswordHasher
    from argon2.low_level import Type

    _hasher = PasswordHasher(time_cost=time_cost, memory_cost=memory_kib, parallelism=parallelism, type=Type.ID)


def _get_hasher() -> Any:
    if _hasher is None:
        configure_hasher()
    return _hasher


async def hash_password(password: str) -> str:
    return await asyncio.to_thread(_get_hasher().hash, password)


async def verify_password(password_hash: str, password: str) -> bool:
    from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

    def _verify() -> bool:
        try:
            return bool(_get_hasher().verify(password_hash, password))
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return False

    return await asyncio.to_thread(_verify)


def password_needs_rehash(password_hash: str) -> bool:
    try:
        return bool(_get_hasher().check_needs_rehash(password_hash))
    except Exception:  # noqa: BLE001
        return False


_dummy_hash: str | None = None


async def burn_password_time(password: str) -> None:
    """Выравнивает время ответа при неизвестном e-mail (защита от тайминг-перебора)."""
    global _dummy_hash
    if _dummy_hash is None:
        _dummy_hash = await hash_password("dummy-password-for-timing")
    await verify_password(_dummy_hash, password)


def validate_password_strength(password: str, *, email: str | None = None, names: tuple[str, ...] = ()) -> None:
    """422 weak_password: длина >= 10, не из словаря распространённых, не производная от e-mail/ФИО."""
    problems: list[str] = []
    low = password.lower()
    if len(password) < MIN_PASSWORD_LEN:
        problems.append(f"минимальная длина — {MIN_PASSWORD_LEN} символов")
    if len(password) > 128:
        problems.append("максимальная длина — 128 символов")
    if low in COMMON_PASSWORDS:
        problems.append("пароль входит в список распространённых")
    if len(set(password)) < 4:
        problems.append("слишком мало различных символов")
    if email and email.split("@")[0].lower() and email.split("@")[0].lower() in low and len(email.split("@")[0]) >= 4:
        problems.append("пароль не должен содержать часть e-mail")
    for n in names:
        if n and len(n) >= 4 and n.lower() in low:
            problems.append("пароль не должен содержать ваше имя")
            break
    if problems:
        raise AppError(
            "weak_password", "; ".join(problems),
            errors=[{"field": "password", "code": "weak_password", "message": p} for p in problems],
        )


# ───────────────────────────── хеши и токены ─────────────────────────────
def sha256_hex(value: str | bytes) -> str:
    data = value.encode() if isinstance(value, str) else value
    return hashlib.sha256(data).hexdigest()


def new_opaque_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def new_link_code() -> str:
    """Код привязки VK-бота: K43-XXXXXX (без похожих символов)."""
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "K43-" + "".join(secrets.choice(alphabet) for _ in range(6))


def constant_time_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode(), b.encode())


# ───────────────────────────── JWT ─────────────────────────────
@dataclass(frozen=True)
class AccessClaims:
    sub: str
    role: str
    ver: int
    jti: str
    exp: int


def create_access_token(
    *, user_id: str, role: str, ver: int, key: str, kid: str, ttl_seconds: int, now: datetime | None = None,
) -> tuple[str, datetime]:
    now = now or datetime.now(UTC)
    exp = now + timedelta(seconds=ttl_seconds)
    payload = {
        "sub": user_id, "role": role, "ver": ver, "jti": secrets.token_hex(8),
        "iat": int(now.timestamp()), "exp": int(exp.timestamp()),
    }
    token = jwt.encode(payload, key, algorithm=ACCESS_ALG, headers={"kid": kid})
    return token, exp


def decode_access_token(token: str, keys: dict[str, str], *, now: datetime | None = None, verify_exp: bool = True) -> AccessClaims:
    """Проверяет подпись (ключ выбирается по kid) и срок. Бросает AppError(401).

    `verify_exp=False` — для заведомо живой сессии: проверяется только подпись (продление access-токена).
    """
    try:
        header = jwt.get_unverified_header(token)
        key = keys.get(header.get("kid", ""))
        if key is None or header.get("alg") != ACCESS_ALG:
            raise AppError("unauthorized", "Неизвестный ключ подписи")
        # Срок проверяем сами в двух случаях: при продлении (`verify_exp=False`) и в тестах с фиксированным `now`
        data: dict[str, Any] = {"require": ["exp", "sub", "jti", "ver", "role"]}
        manual_exp = not verify_exp or now is not None
        payload = jwt.decode(token, key, algorithms=[ACCESS_ALG], options={**data, "verify_exp": not manual_exp})  # type: ignore[arg-type]
        if verify_exp and now is not None and int(payload["exp"]) <= int(now.timestamp()):
            raise jwt.ExpiredSignatureError()
    except jwt.ExpiredSignatureError as exc:
        raise AppError("token_expired", "Access-токен просрочен") from exc
    except jwt.InvalidTokenError as exc:
        raise AppError("unauthorized", "Недействительный токен") from exc
    return AccessClaims(sub=str(payload["sub"]), role=str(payload["role"]), ver=int(payload["ver"]),
                        jti=str(payload["jti"]), exp=int(payload["exp"]))


# ───────────────────────────── CSRF (double-submit) ─────────────────────────────
def new_csrf_token() -> str:
    return secrets.token_urlsafe(24)


def csrf_valid(cookie_value: str | None, header_value: str | None) -> bool:
    if not cookie_value or not header_value:
        return False
    return constant_time_equals(cookie_value, header_value)


def origin_allowed(origin: str | None, referer: str | None, allowed: list[str]) -> bool:
    """Строгая проверка Origin (или Referer как запасной вариант) для cookie-эндпоинтов."""
    allowed_norm = [a.rstrip("/").lower() for a in allowed]
    if origin:
        return origin.rstrip("/").lower() in allowed_norm
    if referer:
        ref = referer.lower()
        return any(ref == a or ref.startswith(a + "/") for a in allowed_norm)
    return False
