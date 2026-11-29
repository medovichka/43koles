"""Курсорная пагинация (чистые функции): непрозрачный base64url-токен."""
from __future__ import annotations

import base64
import json
from collections.abc import Sequence
from typing import Any

from app.core.errors import AppError

DEFAULT_LIMIT = 20
MAX_LIMIT = 100


def encode_cursor(values: Sequence[Any]) -> str:
    raw = json.dumps(list(values), separators=(",", ":"), ensure_ascii=False).encode()
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def decode_cursor(token: str | None, expected_len: int) -> list[Any] | None:
    if not token:
        return None
    try:
        padded = token + "=" * (-len(token) % 4)
        values = json.loads(base64.urlsafe_b64decode(padded.encode()))
    except (ValueError, UnicodeDecodeError) as exc:
        raise AppError("invalid_cursor", "Курсор не удалось разобрать") from exc
    if not isinstance(values, list) or len(values) != expected_len:
        raise AppError("invalid_cursor", "Курсор имеет неверную структуру")
    return values


def clamp_limit(limit: int | None) -> int:
    if limit is None:
        return DEFAULT_LIMIT
    return max(1, min(MAX_LIMIT, limit))
