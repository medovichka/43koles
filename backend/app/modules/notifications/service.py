"""Уведомления: транзакционный outbox (в одной транзакции с бизнес-изменением), In-App, диспетчер с ретраями, привязка VK."""
from __future__ import annotations

import logging
import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import PREFIX, Cache
from app.core.config import Settings
from app.core.errors import AppError, validation_error
from app.core.ids import new_id
from app.core.pagination import decode_cursor, encode_cursor
from app.core.schemas import Page
from app.core.security import new_link_code, sha256_hex
from app.core.text import utcnow
from app.integrations.base import ChannelError, NotificationChannel, OutboundMessage
from app.modules.notifications.policy import dedup_key, extract_link_code, resolve_channels, retry_delay
from app.modules.notifications.repository import NotificationRepository
from app.modules.notifications.schemas import InAppOut, SettingItem, VkLinkOut
from app.modules.notifications.templates import CATALOG, render

log = logging.getLogger(__name__)
DEFAULT_STATUSES = ("pending", "confirmed", "waitlist")

# ── реал-тайм: Valkey Pub/Sub (SSE) ────────────────────────────────────────
# Публикуем только после COMMIT транзакции, в которой записаны In-App уведомления: слушатель,
# получив сигнал, инвалидирует кэш ленты и сразу показывает тост. Ошибки публикации не влияют
# на бизнес-операцию (уведомление всё равно лежит в БД и появится при следующем запросе).
_pub_client = None


def _get_pub_redis():  # noqa: ANN202
    global _pub_client
    if _pub_client is None:
        from redis.asyncio import Redis

        from app.core.config import get_settings

        _pub_client = Redis.from_url(get_settings().valkey_url, decode_responses=True, socket_timeout=1.0)
    return _pub_client


async def _publish_users(uids: set[str]) -> None:
    try:
        r = _get_pub_redis()
        for uid in uids:
            await r.publish(f"{PREFIX}notif:{uid}", "1")
    except Exception:  # noqa: BLE001 - реал-тайм не критичен: уведомление уже в БД
        log.warning("notif_publish_failed", exc_info=True)


def _schedule_push(session: AsyncSession, user_ids: set[uuid.UUID]) -> None:
    """Запомнить получателей в session.info и опубликовать сигналы после COMMIT."""
    if not user_ids:
        return
    bucket: set[str] = session.info.setdefault("_notif_push_uids", set())
    bucket.update(str(u) for u in user_ids)
    if not session.info.get("_notif_hook"):
        session.info["_notif_hook"] = True

        @event.listens_for(session.sync_session, "after_commit")
        def _on_commit(_sync_sess) -> None:  # noqa: ANN001
            uids = session.info.pop("_notif_push_uids", None)
            if uids:
                import asyncio

                try:
                    asyncio.get_running_loop().create_task(_publish_users(set(uids)))
                except RuntimeError:
                    pass


async def _enqueue(session: AsyncSession, recipients: list[dict[str, Any]], *, type: str, version: str, payload: dict[str, Any],
                   event_id: uuid.UUID | None, delay: timedelta) -> int:
    """Кладёт уведомления в outbox (VK/e-mail по настройкам) и In-App. Идемпотентно: UNIQUE(dedup_key) + ON CONFLICT DO NOTHING."""
    if type not in CATALOG:
        raise ValueError(f"неизвестный тип уведомления: {type}")
    repo = NotificationRepository(session)
    settings = await repo.settings_for([r["user_id"] for r in recipients])
    r = render(type, payload)
    body_payload = {**payload, **({"event_id": str(event_id)} if event_id else {})}
    next_at = utcnow() + delay
    outbox: list[dict[str, Any]] = []
    in_app: list[dict[str, Any]] = []
    for rec in recipients:
        uid = rec["user_id"]
        for ch in resolve_channels(settings.get(uid, []), type, has_vk=bool(rec.get("vk_user_id")), email_verified=bool(rec.get("email_verified"))):
            key = dedup_key(type, str(event_id) if event_id else None, str(uid), version, ch)
            if ch == "in_app":
                in_app.append({"id": new_id(), "user_id": uid, "type": type, "title": r.title, "body": r.body, "link": r.link_path, "dedup": key})
            else:
                outbox.append({"id": new_id(), "user_id": uid, "channel": ch, "type": type, "payload": body_payload, "dedup": key, "next_at": next_at})
    await repo.insert_outbox(outbox)
    _schedule_push(session, await repo.insert_in_app(in_app))
    return len(outbox) + len(in_app)


async def enqueue_for_user(session: AsyncSession, *, user_id: uuid.UUID, type: str, version: str, payload: dict[str, Any], delay: timedelta = timedelta(0)) -> int:
    contact = await NotificationRepository(session).user_contact(user_id)
    if contact is None:
        return 0
    eid = payload.get("event_id")
    return await _enqueue(session, [contact], type=type, version=version, payload=payload, event_id=uuid.UUID(str(eid)) if eid else None, delay=delay)


async def enqueue_for_event(session: AsyncSession, *, event_id: uuid.UUID, type: str, version: str, payload: dict[str, Any], debounce_minutes: int = 0,
                            statuses: tuple[str, ...] = DEFAULT_STATUSES) -> int:
    """Уведомление всем, у кого активная заявка на событие. debounce_minutes>0: прежние неотправленные того же типа отменяются
    (серия правок маршрута → одно письмо), отправка откладывается на указанное время."""
    repo = NotificationRepository(session)
    if debounce_minutes:
        await repo.skip_pending(event_id, type)
    recipients = await repo.recipients_for_event(event_id, list(statuses))
    return await _enqueue(session, recipients, type=type, version=version, payload=payload, event_id=event_id, delay=timedelta(minutes=debounce_minutes))


async def dispatch_due(session: AsyncSession, channels: dict[str, NotificationChannel], *, base_url: str, limit: int = 50) -> dict[str, int]:
    """Отправка созревших сообщений. Ошибки: denied → skipped + отключение VK; permanent → dead; прочие — ретрай 1м/5м/30м/2ч/12ч."""
    repo = NotificationRepository(session)
    stats = {"sent": 0, "retry": 0, "dead": 0, "skipped": 0}
    for row in await repo.claim_batch(limit):
        attempts = int(row["attempts"]) + 1
        channel = channels.get(row["channel"])
        if channel is None:
            await repo.mark(row["id"], status="skipped", attempts=attempts, error="канал не настроен")
            stats["skipped"] += 1
            continue
        rendered = render(row["type"], row["payload"])
        msg = OutboundMessage(user_id=str(row["user_id"]), type=row["type"], subject=f"{rendered.title} — 43Колеса", text=rendered.body, to_email=row["email"],
                              to_vk_id=row["vk_user_id"], link_url=f"{base_url.rstrip('/')}{rendered.link_path}" if rendered.link_path else None, random_id=row["id"].int % 2**31)
        try:
            await channel.send(msg)
            await repo.mark(row["id"], status="sent", attempts=attempts)
            stats["sent"] += 1
        except ChannelError as exc:
            if exc.denied:
                await repo.mark(row["id"], status="skipped", attempts=attempts, error=str(exc))
                await repo.put_settings(row["user_id"], [{"channel": "vk", "type": "*", "enabled": False}])
                stats["skipped"] += 1
            elif exc.permanent or retry_delay(attempts) is None:
                await repo.mark(row["id"], status="dead", attempts=attempts, error=str(exc))
                stats["dead"] += 1
            else:
                await repo.mark(row["id"], status="pending", attempts=attempts, next_at=utcnow() + retry_delay(attempts), error=str(exc))  # type: ignore[operator]
                stats["retry"] += 1
        except Exception as exc:  # noqa: BLE001 - неожиданные сбои адаптера считаем временными
            log.exception("dispatch_unexpected")
            delay = retry_delay(attempts)
            await repo.mark(row["id"], status="pending" if delay else "dead", attempts=attempts, next_at=utcnow() + delay if delay else None, error=type(exc).__name__)
            stats["retry" if delay else "dead"] += 1
    await session.commit()
    return stats


class NotificationsService:
    def __init__(self, session: AsyncSession, cache: Cache, settings: Settings) -> None:
        self.session, self.cache, self.settings = session, cache, settings
        self.repo = NotificationRepository(session)

    async def inbox(self, user_id: uuid.UUID, cursor: str | None, limit: int) -> Page[InAppOut]:
        cur = decode_cursor(cursor, 2)
        rows = await self.repo.inbox(user_id, tuple(cur) if cur else None, limit)  # type: ignore[arg-type]
        has_more, rows = len(rows) > limit, rows[:limit]
        nxt = encode_cursor([rows[-1]["created_at"].isoformat(), str(rows[-1]["id"])]) if has_more and rows else None
        return Page[InAppOut](items=[InAppOut(**r) for r in rows], next_cursor=nxt, has_more=has_more)

    async def unread(self, user_id: uuid.UUID) -> int:
        return await self.repo.unread_count(user_id)

    async def mark_read(self, user_id: uuid.UUID, ids: list[uuid.UUID] | None) -> None:
        await self.repo.mark_read(user_id, ids)
        await self.session.commit()

    async def get_settings(self, user_id: uuid.UUID) -> list[SettingItem]:
        return [SettingItem(**r) for r in await self.repo.get_settings(user_id)]

    async def put_settings(self, user_id: uuid.UUID, items: list[SettingItem]) -> list[SettingItem]:
        for it in items:
            if it.type != "*" and it.type not in CATALOG:
                raise validation_error("type", f"Неизвестный тип уведомления: {it.type}", "unknown_type")
        await self.repo.put_settings(user_id, [i.model_dump() for i in items])
        await self.session.commit()
        return await self.get_settings(user_id)

    async def vk_link_code(self, user_id: uuid.UUID) -> VkLinkOut:
        code = new_link_code()
        expires = utcnow() + timedelta(minutes=self.settings.vk_link_code_ttl_minutes)
        await self.repo.put_link_code(user_id, sha256_hex(code), expires)
        await self.session.commit()
        gid = self.settings.vk_group_id
        return VkLinkOut(code=code, expires_at=expires, bot_url=f"https://vk.com/write-{gid}" if gid else None)

    async def vk_unlink(self, user_id: uuid.UUID) -> None:
        await self.repo.set_vk(user_id, None)
        await self.session.commit()

    async def link_vk_by_message(self, vk_user_id: int, text: str) -> str:
        """Обработка входящего сообщения боту. Возвращает текст ответа пользователю."""
        code = extract_link_code(text)
        if code is None:
            return "Чтобы получать уведомления «43Колёс», отправьте код привязки из личного кабинета (вида K43-XXXXXX)."
        user_id = await self.repo.consume_link_code(sha256_hex(code))
        if user_id is None:
            await self.session.commit()
            return "Код недействителен или истёк. Получите новый в личном кабинете."
        owner = await self.repo.vk_owner(vk_user_id)
        if owner is not None and owner != user_id:
            await self.session.rollback()
            return "Этот аккаунт VK уже привязан к другому профилю."
        await self.repo.set_vk(user_id, vk_user_id)
        await self.session.commit()
        return "Готово! VK подключён: подтверждения, напоминания и важные изменения будут приходить сюда."

    async def on_message_deny(self, vk_user_id: int) -> None:
        uid = await self.repo.vk_user_by_vk_id(vk_user_id)
        if uid is not None:
            await self.repo.put_settings(uid, [{"channel": "vk", "type": "*", "enabled": False}])
            await self.session.commit()


