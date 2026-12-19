from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.text import utcnow
from app.modules.auth.models import OneTimeToken, RefreshToken


class AuthRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ── refresh ──
    async def add_refresh(self, tok: RefreshToken) -> RefreshToken:
        self.session.add(tok)
        await self.session.flush()
        return tok

    async def get_refresh_for_update(self, token_hash: str) -> RefreshToken | None:
        stmt = select(RefreshToken).where(RefreshToken.token_hash == token_hash).with_for_update()
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def revoke_family(self, family_id: uuid.UUID, now: datetime) -> None:
        await self.session.execute(
            update(RefreshToken).where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now))

    async def revoke_all_for_user(self, user_id: uuid.UUID, now: datetime, *, except_family: uuid.UUID | None = None) -> None:
        stmt = update(RefreshToken).where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        if except_family is not None:
            stmt = stmt.where(RefreshToken.family_id != except_family)
        await self.session.execute(stmt.values(revoked_at=now))

    async def live_tokens(self, token_hashes: set[str]) -> dict[str, str]:
        """{sha256(token): uid} для ещё действующих refresh-токенов (не отозваны, не истекли)."""
        if not token_hashes:
            return {}
        rows = await self.session.execute(
            select(RefreshToken.token_hash, RefreshToken.user_id)
            .where(RefreshToken.token_hash.in_(token_hashes), RefreshToken.revoked_at.is_(None),
                   RefreshToken.expires_at > utcnow()))
        return {h: str(u) for h, u in rows.all()}

    async def live_session_owner(self, token_hash: str, now: datetime) -> uuid.UUID | None:
        """Владелец сессии, если в семье предъявленного токена есть живой (не отозван, не истёк) refresh-токен.

        Семья, а не сам токен: вкладка могла прислать cookie за миг до того, как соседняя её ротировала.
        """
        return (await self.session.execute(text("""
            SELECT t.user_id FROM refresh_tokens t
             WHERE t.token_hash = :h
               AND EXISTS (SELECT 1 FROM refresh_tokens x
                            WHERE x.family_id = t.family_id AND x.revoked_at IS NULL AND x.expires_at > :now)"""),
            {"h": token_hash, "now": now})).scalar_one_or_none()

    async def family_of(self, token_hash: str) -> uuid.UUID | None:
        return (await self.session.execute(
            select(RefreshToken.family_id).where(RefreshToken.token_hash == token_hash))).scalar_one_or_none()

    # ── одноразовые токены ──
    async def add_one_time(self, tok: OneTimeToken) -> OneTimeToken:
        self.session.add(tok)
        await self.session.flush()
        return tok

    async def invalidate_one_time(self, user_id: uuid.UUID, purpose: str, now: datetime) -> None:
        await self.session.execute(
            update(OneTimeToken).where(OneTimeToken.user_id == user_id, OneTimeToken.purpose == purpose,
                                       OneTimeToken.used_at.is_(None)).values(used_at=now))

    async def consume_one_time(self, token_hash: str, purpose: str, now: datetime) -> uuid.UUID | None:
        """Атомарно «сжигает» токен: вернёт user_id, только если токен валиден и ещё не использован."""
        row = (await self.session.execute(
            text("""UPDATE one_time_tokens SET used_at = :now
                     WHERE token_hash = :h AND purpose = :p AND used_at IS NULL AND expires_at > :now
                 RETURNING user_id"""), {"now": now, "h": token_hash, "p": purpose})).first()
        return row[0] if row else None

    async def purge_expired(self, now: datetime) -> tuple[int, int]:
        r1 = await self.session.execute(text("DELETE FROM refresh_tokens WHERE expires_at < :n - interval '7 days'"), {"n": now})
        r2 = await self.session.execute(text("DELETE FROM one_time_tokens WHERE expires_at < :n - interval '1 day'"), {"n": now})
        return r1.rowcount or 0, r2.rowcount or 0  # type: ignore[attr-defined]
