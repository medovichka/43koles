"""Порты внешних каналов доставки (Ports & Adapters)."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass
class OutboundMessage:
    user_id: str
    type: str
    subject: str
    text: str
    to_email: str | None = None
    to_vk_id: int | None = None
    html: str | None = None
    link_url: str | None = None
    random_id: int | None = None   # идемпотентность на стороне VK
    extra: dict[str, Any] = field(default_factory=dict)


class ChannelError(Exception):
    """Ошибка доставки. permanent=True — ретраи бессмысленны; denied=True — адресат запретил сообщения."""

    def __init__(self, message: str, *, permanent: bool = False, denied: bool = False) -> None:
        super().__init__(message)
        self.permanent = permanent
        self.denied = denied


class NotificationChannel(Protocol):
    name: str

    async def send(self, msg: OutboundMessage) -> None: ...
