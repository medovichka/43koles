"""VK: отправка сообщений сообщества (NotificationChannel), VK ID (OAuth2 PKCE) для входа, ответы бота."""
from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass
from typing import Any

import httpx

from app.core.config import Settings
from app.core.errors import AppError
from app.integrations.base import ChannelError, OutboundMessage
from app.modules.notifications.policy import classify_vk_error

log = logging.getLogger(__name__)
VK_API = "https://api.vk.com/method"
VK_ID = "https://id.vk.com/oauth2"


class VkChannel:
    """messages.send: random_id обеспечивает идемпотентность, интервал между сообщениями ≤ vk_messages_per_second."""

    name = "vk"

    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self.s = settings
        self._client = client or httpx.AsyncClient()
        self._lock = asyncio.Lock()
        self._last = 0.0

    async def _throttle(self) -> None:
        async with self._lock:
            wait = self._last + 1.0 / max(1, self.s.vk_messages_per_second) - time.monotonic()
            if wait > 0:
                await asyncio.sleep(wait)
            self._last = time.monotonic()

    async def send_text(self, vk_user_id: int, text: str, random_id: int | None = None) -> None:
        token = self.s.vk_access_token.get_secret_value()
        if not token:
            raise ChannelError("VK не настроен (нет access_token)", permanent=True)
        await self._throttle()
        try:
            resp = await self._client.post(f"{VK_API}/messages.send", data={
                "user_id": vk_user_id, "random_id": random_id if random_id is not None else time.time_ns() % 2**31, "message": text[:4000],
                "access_token": token, "v": self.s.vk_api_version}, timeout=self.s.vk_api_timeout_s)
            data: dict[str, Any] = resp.json()
        except (httpx.HTTPError, ValueError, OSError) as exc:
            raise ChannelError(f"VK недоступен: {type(exc).__name__}") from exc
        err = data.get("error")
        if err:
            code = int(err.get("error_code", 0))
            kind = classify_vk_error(code)
            raise ChannelError(f"VK {code}: {err.get('error_msg', '')}", permanent=kind != "retry", denied=kind == "denied")

    async def send(self, msg: OutboundMessage) -> None:
        if not msg.to_vk_id:
            raise ChannelError("нет VK-идентификатора", permanent=True)
        body = f"{msg.subject}\n{msg.text}" + (f"\n{msg.link_url}" if msg.link_url else "")
        await self.send_text(msg.to_vk_id, body, msg.random_id)


@dataclass(frozen=True)
class VkProfile:
    user_id: int
    first_name: str
    last_name: str
    email: str | None


class VkIdClient:
    """Обмен кода авторизации VK ID (PKCE) на профиль пользователя."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self.s = settings
        self._client = client or httpx.AsyncClient()

    @classmethod
    def from_settings(cls, settings: Settings) -> VkIdClient:
        return cls(settings)

    async def exchange(self, *, code: str, code_verifier: str, device_id: str, state: str | None) -> VkProfile:
        if not self.s.vk_id_client_id:
            raise AppError("service_unavailable", "Вход через VK ID не настроен")
        try:
            tok = await self._client.post(f"{VK_ID}/auth", data={
                "grant_type": "authorization_code", "code": code, "code_verifier": code_verifier, "client_id": self.s.vk_id_client_id,
                "device_id": device_id, "redirect_uri": self.s.vk_id_redirect_uri, "state": state or ""}, timeout=self.s.vk_api_timeout_s)
            tdata = tok.json()
            if tok.status_code != 200 or "access_token" not in tdata:
                raise AppError("invalid_token", "Не удалось подтвердить вход через VK ID")
            info = await self._client.post(f"{VK_ID}/user_info", data={"client_id": self.s.vk_id_client_id, "access_token": tdata["access_token"]}, timeout=self.s.vk_api_timeout_s)
            user = (info.json() or {}).get("user") or {}
        except (httpx.HTTPError, ValueError, OSError) as exc:
            raise AppError("service_unavailable", "VK ID временно недоступен") from exc
        uid = user.get("user_id") or tdata.get("user_id")
        if not uid:
            raise AppError("invalid_token", "VK ID не вернул идентификатор пользователя")
        return VkProfile(int(uid), str(user.get("first_name") or ""), str(user.get("last_name") or ""), (user.get("email") or None))
