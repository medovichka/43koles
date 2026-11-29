"""Политика доставки: выбор каналов по настройкам пользователя, расписание повторов, код привязки VK. Чистые функции."""
from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import timedelta

from app.modules.notifications.templates import CHANNELS, ESSENTIAL

# 1 мин, 5 мин, 30 мин, 2 ч, 12 ч — затем статус dead
RETRY_SCHEDULE: tuple[timedelta, ...] = (timedelta(minutes=1), timedelta(minutes=5), timedelta(minutes=30), timedelta(hours=2), timedelta(hours=12))
LINK_CODE_RE = re.compile(r"\bK43-([A-HJ-NP-Z2-9]{6})\b", re.IGNORECASE)


def retry_delay(attempts_done: int) -> timedelta | None:
    """Задержка перед следующей попыткой после `attempts_done` неудач; None — исчерпано (dead)."""
    return RETRY_SCHEDULE[attempts_done - 1] if 1 <= attempts_done <= len(RETRY_SCHEDULE) else None


@dataclass(frozen=True)
class SettingRow:
    channel: str
    type: str       # '*' — все типы
    enabled: bool


def channel_enabled(rows: Iterable[SettingRow], channel: str, type_: str) -> bool:
    """Приоритет: точная настройка (канал+тип) > настройка канала целиком ('*') > включено по умолчанию. ESSENTIAL нельзя отключить."""
    if type_ in ESSENTIAL and channel == "in_app":
        return True
    exact = wildcard = None
    for r in rows:
        if r.channel != channel:
            continue
        if r.type == type_:
            exact = r.enabled
        elif r.type == "*":
            wildcard = r.enabled
    if exact is not None:
        return exact
    return wildcard if wildcard is not None else True


def resolve_channels(rows: Iterable[SettingRow], type_: str, *, has_vk: bool, email_verified: bool) -> list[str]:
    """Каналы доставки для пользователя: In-App всегда по настройкам; VK — только привязанный; e-mail — только подтверждённый."""
    rows = list(rows)
    out: list[str] = []
    for ch in CHANNELS:
        if ch == "vk" and not has_vk:
            continue
        if ch == "email" and not email_verified:
            continue
        if channel_enabled(rows, ch, type_):
            out.append(ch)
    return out


def dedup_key(type_: str, event_id: str | None, user_id: str, version: str, channel: str) -> str:
    return f"{type_}:{event_id or '-'}:{user_id}:{version}:{channel}"


def extract_link_code(text: str) -> str | None:
    """Код привязки из сообщения пользователя боту: «K43-AB3CDE» (регистр и окружающий текст не важны)."""
    m = LINK_CODE_RE.search(text or "")
    return f"K43-{m.group(1).upper()}" if m else None


# Коды ошибок VK API: что делать с сообщением
VK_DENIED = frozenset({901, 902, 7})          # нет разрешения на сообщения / приватность / запрещено
VK_RETRY = frozenset({6, 9, 10, 29})          # лимиты и временные сбои


def classify_vk_error(code: int) -> str:
    """'denied' — адресат закрыл сообщения (не ретраим, отключаем канал); 'retry' — повторить; 'permanent' — не повторять."""
    if code in VK_DENIED:
        return "denied"
    return "retry" if code in VK_RETRY else "permanent"
