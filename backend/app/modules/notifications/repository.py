from __future__ import annotations

import json
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_sessionmaker
from app.modules.notifications.policy import SettingRow


def in_app_columns(rows: list[dict[str, Any]]) -> dict[str, list[Any]]:
    """Строки in-app уведомлений → столбцы для одного INSERT … SELECT unnest(...) (порядок строк сохраняется)."""
    return {
        "ids": [r["id"] for r in rows], "user_ids": [r["user_id"] for r in rows], "types": [r["type"] for r in rows],
        "titles": [r["title"] for r in rows], "bodies": [r["body"] for r in rows], "links": [r["link"] for r in rows],
        "dedups": [r["dedup"] for r in rows],
    }


class NotificationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ── получатели и контакты ──
    async def recipients_for_event(self, event_id: uuid.UUID, statuses: list[str]) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT DISTINCT u.id AS user_id, u.email::text AS email, (u.email_verified_at IS NOT NULL) AS email_verified, u.vk_user_id
              FROM event_registrations r JOIN users u ON u.id = r.user_id
             WHERE r.event_id = :e AND r.status = ANY(CAST(:st AS text[])) AND u.deleted_at IS NULL AND u.blocked_at IS NULL"""), {"e": event_id, "st": statuses})
        return [dict(r) for r in rows.mappings()]

    async def user_contact(self, user_id: uuid.UUID) -> dict[str, Any] | None:
        r = (await self.session.execute(text("""
            SELECT id AS user_id, email::text AS email, (email_verified_at IS NOT NULL) AS email_verified, vk_user_id
              FROM users WHERE id = :u AND deleted_at IS NULL AND blocked_at IS NULL"""), {"u": user_id})).mappings().first()
        return dict(r) if r else None

    async def settings_for(self, user_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[SettingRow]]:
        if not user_ids:
            return {}
        rows = await self.session.execute(text(
            "SELECT user_id, channel, type, enabled FROM user_notification_settings WHERE user_id = ANY(CAST(:ids AS uuid[]))"), {"ids": user_ids})
        out: dict[uuid.UUID, list[SettingRow]] = {}
        for r in rows.mappings():
            out.setdefault(r["user_id"], []).append(SettingRow(r["channel"], r["type"], r["enabled"]))
        return out

    async def get_settings(self, user_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("SELECT channel, type, enabled FROM user_notification_settings WHERE user_id = :u ORDER BY channel, type"), {"u": user_id})
        return [dict(r) for r in rows.mappings()]

    async def put_settings(self, user_id: uuid.UUID, items: list[dict[str, Any]]) -> None:
        for it in items:
            await self.session.execute(text("""
                INSERT INTO user_notification_settings (user_id, channel, type, enabled) VALUES (:u, :c, :t, :e)
                ON CONFLICT (user_id, channel, type) DO UPDATE SET enabled = EXCLUDED.enabled"""), {"u": user_id, "c": it["channel"], "t": it["type"], "e": it["enabled"]})

    # ── очередь ──
    async def skip_pending(self, event_id: uuid.UUID, type_: str) -> None:
        await self.session.execute(text("""
            UPDATE notifications SET status = 'skipped'
             WHERE type = :t AND status = 'pending' AND payload ->> 'event_id' = :e"""), {"t": type_, "e": str(event_id)})

    async def insert_outbox(self, rows: list[dict[str, Any]]) -> None:
        if rows:
            await self.session.execute(text("""
                INSERT INTO notifications (id, user_id, channel, type, payload, dedup_key, next_attempt_at)
                VALUES (:id, :user_id, :channel, :type, CAST(:payload AS jsonb), :dedup, :next_at) ON CONFLICT (dedup_key) DO NOTHING"""),
                [{**r, "payload": json.dumps(r["payload"], ensure_ascii=False, default=str)} for r in rows])

    async def insert_in_app(self, rows: list[dict[str, Any]]) -> set[uuid.UUID]:
        """Возвращает получателей, которым уведомление действительно записано (дубликаты по dedup_key пропущены)."""
        if not rows:
            return set()
        # Один INSERT … SELECT unnest(...): список параметров в execute() — это executemany, а у него
        # RETURNING не возвращает строк (ResourceClosedError при ≥ 2 получателях → 500 на публикации протокола).
        res = await self.session.execute(text("""
            INSERT INTO in_app_notifications (id, user_id, type, title, body, link_url, dedup_key)
            SELECT * FROM unnest(CAST(:ids AS uuid[]), CAST(:user_ids AS uuid[]), CAST(:types AS text[]),
                                 CAST(:titles AS text[]), CAST(:bodies AS text[]), CAST(:links AS text[]), CAST(:dedups AS text[]))
            ON CONFLICT (dedup_key) DO NOTHING
            RETURNING user_id"""), in_app_columns(rows))
        return {r[0] for r in res.all()}

    async def claim_batch(self, limit: int) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT n.id, n.user_id, n.channel, n.type, n.payload, n.attempts, u.email::text AS email, u.vk_user_id
              FROM notifications n JOIN users u ON u.id = n.user_id
             WHERE n.status = 'pending' AND n.next_attempt_at <= now()
             ORDER BY n.next_attempt_at LIMIT :n FOR UPDATE OF n SKIP LOCKED"""), {"n": limit})
        return [dict(r) for r in rows.mappings()]

    async def mark(self, nid: uuid.UUID, *, status: str, attempts: int, next_at: datetime | None = None, error: str | None = None) -> None:
        await self.session.execute(text("""
            UPDATE notifications SET status = :s, attempts = :a, next_attempt_at = COALESCE(:n, next_attempt_at), last_error = :e,
                   sent_at = CASE WHEN :s = 'sent' THEN now() ELSE sent_at END WHERE id = :id"""), {"s": status, "a": attempts, "n": next_at, "e": error, "id": nid})

    async def purge(self, days: int = 30) -> int:
        r = await self.session.execute(text("DELETE FROM notifications WHERE status <> 'pending' AND created_at < now() - make_interval(days => :d)"), {"d": days})
        r2 = await self.session.execute(text("DELETE FROM in_app_notifications WHERE created_at < now() - interval '90 days'"))
        return (r.rowcount or 0) + (r2.rowcount or 0)  # type: ignore[attr-defined]

    # ── In-App ──
    async def inbox(self, user_id: uuid.UUID, cursor: tuple[str, str] | None, limit: int) -> list[dict[str, Any]]:
        where, p = "user_id = :u", {"u": user_id, "lim": limit + 1}
        if cursor:
            where += " AND (created_at, id) < (CAST(:c_ts AS timestamptz), CAST(:c_id AS uuid))"
            p["c_ts"], p["c_id"] = cursor
        rows = await self.session.execute(text(f"SELECT id, type, title, body, link_url, read_at, created_at FROM in_app_notifications WHERE {where} ORDER BY created_at DESC, id DESC LIMIT :lim"), p)  # noqa: S608
        return [dict(r) for r in rows.mappings()]

    async def unread_count(self, user_id: uuid.UUID) -> int:
        return int((await self.session.execute(text("SELECT count(*) FROM in_app_notifications WHERE user_id = :u AND read_at IS NULL"), {"u": user_id})).scalar_one())

    async def mark_read(self, user_id: uuid.UUID, ids: list[uuid.UUID] | None) -> None:
        if ids is None:
            await self.session.execute(text("UPDATE in_app_notifications SET read_at = now() WHERE user_id = :u AND read_at IS NULL"), {"u": user_id})
        elif ids:
            await self.session.execute(text("UPDATE in_app_notifications SET read_at = now() WHERE user_id = :u AND read_at IS NULL AND id = ANY(CAST(:ids AS uuid[]))"), {"u": user_id, "ids": ids})

    # ── привязка VK ──
    async def put_link_code(self, user_id: uuid.UUID, token_hash: str, expires_at: datetime) -> None:
        await self.session.execute(text("UPDATE one_time_tokens SET used_at = now() WHERE user_id = :u AND purpose = 'vk_link' AND used_at IS NULL"), {"u": user_id})
        await self.session.execute(text("INSERT INTO one_time_tokens (user_id, purpose, token_hash, expires_at) VALUES (:u, 'vk_link', :h, :e)"), {"u": user_id, "h": token_hash, "e": expires_at})

    async def consume_link_code(self, token_hash: str) -> uuid.UUID | None:
        r = (await self.session.execute(text("""
            UPDATE one_time_tokens SET used_at = now() WHERE token_hash = :h AND purpose = 'vk_link' AND used_at IS NULL AND expires_at > now()
         RETURNING user_id"""), {"h": token_hash})).first()
        return r[0] if r else None

    async def set_vk(self, user_id: uuid.UUID, vk_user_id: int | None) -> None:
        await self.session.execute(text("UPDATE users SET vk_user_id = :v WHERE id = :u"), {"v": vk_user_id, "u": user_id})

    async def vk_owner(self, vk_user_id: int) -> uuid.UUID | None:
        r = (await self.session.execute(text("SELECT id FROM users WHERE vk_user_id = :v"), {"v": vk_user_id})).first()
        return r[0] if r else None

    async def vk_user_by_vk_id(self, vk_user_id: int) -> uuid.UUID | None:
        return await self.vk_owner(vk_user_id)


async def outbox_stats() -> tuple[int, float, int]:
    """(pending, возраст самого старого готового к отправке в секундах, dead) — для /metrics."""
    async with get_sessionmaker()() as s:
        r = (await s.execute(text("""
            SELECT count(*) FILTER (WHERE status = 'pending') AS pending,
                   COALESCE(EXTRACT(EPOCH FROM now() - min(next_attempt_at) FILTER (WHERE status = 'pending' AND next_attempt_at <= now())), 0) AS lag,
                   count(*) FILTER (WHERE status = 'dead') AS dead FROM notifications"""))).mappings().one()
    return int(r["pending"]), float(r["lag"]), int(r["dead"])
