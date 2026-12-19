from __future__ import annotations

import asyncio
import hmac
import json
from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from fastapi.responses import PlainTextResponse, StreamingResponse
from redis.asyncio import Redis

from app.api_deps import CacheDep, CurrentUser, SessionDep, SettingsDep
from app.core.cache import PREFIX
from app.core.errors import AppError
from app.core.pagination import clamp_limit
from app.core.rate_limit import rate_limited
from app.core.schemas import Page
from app.integrations.vk import VkChannel
from app.modules.notifications.schemas import InAppOut, MarkReadIn, SettingsIn, SettingItem, UnreadOut, VkLinkOut
from app.modules.notifications.service import NotificationsService

router = APIRouter(prefix="/users/me", tags=["notifications"])
vk_router = APIRouter(prefix="/vk", tags=["vk"], include_in_schema=False)


def get_service(session: SessionDep, cache: CacheDep, settings: SettingsDep) -> NotificationsService:
    return NotificationsService(session, cache, settings)


Svc = Annotated[NotificationsService, Depends(get_service)]


@router.get("/notifications", response_model=Page[InAppOut], summary="In-App уведомления")
async def inbox(user: CurrentUser, svc: Svc, cursor: str | None = None, limit: int = 20) -> Page[InAppOut]:
    return await svc.inbox(user.id, cursor, clamp_limit(limit))


@router.get("/notifications/unread-count", response_model=UnreadOut, summary="Число непрочитанных")
async def unread(user: CurrentUser, svc: Svc) -> UnreadOut:
    return UnreadOut(count=await svc.unread(user.id))


@router.post("/notifications/read", status_code=204, summary="Отметить прочитанными (ids или все)")
async def read(body: MarkReadIn, user: CurrentUser, svc: Svc) -> Response:
    await svc.mark_read(user.id, body.ids)
    return Response(status_code=204)


@router.get("/notifications/stream", summary="Реал-тайм поток In-App уведомлений (SSE)")
async def notifications_stream(request: Request, user: CurrentUser, settings: SettingsDep, session: SessionDep) -> StreamingResponse:
    """SSE-канал: сигнал «есть новое уведомление» → клиент инвалидирует ленту.

    Сессия БД здесь не удерживается: открыто только соединение с Valkey Pub/Sub (канал пользователя).
    Зависимость-сессия (та же, что использовала аутентификация) закрывается до начала потока: иначе
    yield-зависимость держала бы соединение пула «idle in transaction» всё время жизни SSE.
    """
    await session.close()

    async def events():  # noqa: ANN202
        client = Redis.from_url(settings.valkey_url, decode_responses=True, socket_timeout=None, health_check_interval=30)
        pubsub = client.pubsub()
        channel = f"{PREFIX}notif:{user.id}"
        await pubsub.subscribe(channel)
        try:
            yield "event: ready\ndata: {}\n\n"
            while not await request.is_disconnected():
                try:
                    msg = await asyncio.wait_for(pubsub.get_message(ignore_subscribe_messages=True, timeout=20.0), timeout=25.0)
                    if msg and msg.get("type") == "message":
                        yield f"event: notification\ndata: {json.dumps({'ok': True})}\n\n"
                    else:
                        yield ": ping\n\n"
                except TimeoutError:
                    yield ": ping\n\n"
        finally:
            await pubsub.unsubscribe(channel)
            await pubsub.aclose()
            await client.aclose()

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive", "X-Accel-Buffering": "no"},
    )


@router.get("/notification-settings", response_model=list[SettingItem], summary="Матрица каналов × типов")
async def get_settings(user: CurrentUser, svc: Svc) -> list[SettingItem]:
    return await svc.get_settings(user.id)


@router.put("/notification-settings", response_model=list[SettingItem], summary="Сохранить настройки")
async def put_settings(body: SettingsIn, user: CurrentUser, svc: Svc) -> list[SettingItem]:
    return await svc.put_settings(user.id, body.items)


@router.post("/vk/link-code", response_model=VkLinkOut, dependencies=[Depends(rate_limited("vk_link", 5, 60, by_user=True))], summary="Одноразовый код привязки VK (10 мин)")
async def vk_link_code(user: CurrentUser, svc: Svc) -> VkLinkOut:
    return await svc.vk_link_code(user.id)


@router.delete("/vk", status_code=204, summary="Отвязать VK")
async def vk_unlink(user: CurrentUser, svc: Svc) -> Response:
    await svc.vk_unlink(user.id)
    return Response(status_code=204)


@vk_router.post("/callback", response_class=PlainTextResponse, dependencies=[Depends(rate_limited("vk_callback", 600, 60))])
async def vk_callback(request: Request, bg: BackgroundTasks, svc: Svc, settings: SettingsDep) -> PlainTextResponse:
    """VK Callback API: подтверждение адреса, входящие сообщения (код привязки), запрет/разрешение сообщений. Ответ «ok» — быстро."""
    try:
        data: dict[str, Any] = await request.json()
    except ValueError as exc:
        raise AppError("validation_error", "Ожидается JSON") from exc
    secret = settings.vk_callback_secret.get_secret_value()
    if not secret or not hmac.compare_digest(str(data.get("secret", "")), secret):
        raise AppError("forbidden", "Неверный secret Callback API")
    kind = data.get("type")
    if kind == "confirmation":
        return PlainTextResponse(settings.vk_confirmation_code)
    obj = data.get("object") or {}
    if kind == "message_new":
        msg = obj.get("message") or obj
        vk_id, text = int(msg.get("from_id") or 0), str(msg.get("text") or "")
        if vk_id > 0:
            reply = await svc.link_vk_by_message(vk_id, text)
            bg.add_task(_reply, settings, vk_id, reply)
    elif kind == "message_deny":
        uid = int(obj.get("user_id") or 0)
        if uid > 0:
            await svc.on_message_deny(uid)
    return PlainTextResponse("ok")


async def _reply(settings: Any, vk_id: int, text: str) -> None:
    try:
        await VkChannel(settings).send_text(vk_id, text)
    except Exception:  # noqa: BLE001 - ответ боту не критичен
        pass
