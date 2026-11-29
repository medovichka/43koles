"""Подписанный токен персональной календарной подписки (`/users/me/calendar.ics?token=`).

Формат: <user_id hex>.<HMAC-SHA256(secret, "ical:<user_id>:<token_version>")[:32]>. Хранения нет; токен
аннулируется сменой token_version (смена пароля/блокировка/выход со всех устройств)."""
from __future__ import annotations

import hashlib
import hmac
import uuid


def _mac(secret: str, user_id: uuid.UUID, token_version: int) -> str:
    return hmac.new(secret.encode(), f"ical:{user_id}:{token_version}".encode(), hashlib.sha256).hexdigest()[:32]


def make_token(secret: str, user_id: uuid.UUID, token_version: int) -> str:
    return f"{user_id.hex}.{_mac(secret, user_id, token_version)}"


def parse_user_id(token: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(hex=token.split(".", 1)[0])
    except (ValueError, IndexError):
        return None


def verify_token(secret: str, token: str, user_id: uuid.UUID, token_version: int) -> bool:
    return hmac.compare_digest(token, make_token(secret, user_id, token_version))
