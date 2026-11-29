from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import write_audit
from app.core.cache import Cache
from app.core.errors import AppError, not_found
from app.core.ids import new_id
from app.core.pagination import decode_cursor, encode_cursor
from app.core.principal import Principal, role_at_least
from app.core.schemas import Page
from app.modules.admin.repository import AdminRepository
from app.modules.admin.schemas import (
    ApplicationApplicant,
    AuditLogOut,
    OrganizerApplicationAdminOut,
    OrganizerApplicationOut,
)
from app.modules.notifications.service import enqueue_for_user
from app.modules.users.service import invalidate_auth_state


class AdminService:
    def __init__(self, session: AsyncSession, cache: Cache) -> None:
        self.session = session
        self.cache = cache
        self.repo = AdminRepository(session)

    # ── заявки пользователя ──
    async def submit_application(self, principal: Principal, motivation: str, ip: str | None) -> OrganizerApplicationOut:
        if role_at_least(principal.role, "organizer"):
            raise AppError("already_organizer", "У вас уже есть права организатора")
        if await self.repo.has_pending_application(principal.id):
            raise AppError("organizer_application_pending", "Заявка на статус организатора уже подана")
        app_id = new_id()
        try:
            row = await self.repo.insert_application(app_id, principal.id, motivation)
        except IntegrityError as exc:
            await self.session.rollback()
            raise AppError("organizer_application_pending", "Заявка на статус организатора уже подана") from exc
        await write_audit(
            self.session,
            actor_id=principal.id,
            action="organizer_app.submitted",
            entity_type="organizer_application",
            entity_id=app_id,
            data={},
            ip=ip,
        )
        await self.session.commit()
        return OrganizerApplicationOut(**row)

    async def my_applications(self, principal: Principal) -> list[OrganizerApplicationOut]:
        return [OrganizerApplicationOut(**r) for r in await self.repo.my_applications(principal.id)]

    # ── модерация заявок (admin) ──
    @staticmethod
    def _admin_app_out(row: dict[str, Any], applicant: dict[str, Any]) -> OrganizerApplicationAdminOut:
        return OrganizerApplicationAdminOut(
            **row,
            user=ApplicationApplicant(
                id=applicant["user_id"],
                email=applicant["email"],
                last_name=applicant["last_name"],
                first_name=applicant["first_name"],
                city=applicant["city"],
            ),
        )

    async def list_applications(self, status: str | None, cursor: str | None, limit: int) -> Page[OrganizerApplicationAdminOut]:
        cur = decode_cursor(cursor, 2)
        rows = await self.repo.list_applications(status, tuple(cur) if cur else None, limit)  # type: ignore[arg-type]
        has_more, rows = len(rows) > limit, rows[:limit]
        items = [
            OrganizerApplicationAdminOut(
                id=r["id"], user_id=r["user_id"], motivation=r["motivation"], status=r["status"],
                reviewed_by=r["reviewed_by"], reviewed_at=r["reviewed_at"], created_at=r["created_at"], updated_at=r["updated_at"],
                user=ApplicationApplicant(id=r["user_id"], email=r["email"], last_name=r["last_name"], first_name=r["first_name"], city=r["city"]),
            )
            for r in rows
        ]
        nxt = encode_cursor([rows[-1]["created_at"].isoformat(), str(rows[-1]["id"])]) if has_more and rows else None
        return Page[OrganizerApplicationAdminOut](items=items, next_cursor=nxt, has_more=has_more)

    async def approve_application(self, admin: Principal, app_id: uuid.UUID, ip: str | None) -> OrganizerApplicationAdminOut:
        row = await self.repo.get_application(app_id, for_update=True)
        if row is None or row["deleted_at"] is not None:
            raise not_found("Заявка")
        if row["status"] != "pending":
            raise AppError("invalid_status_transition", f"Заявку в статусе «{row['status']}» нельзя одобрить")
        updated = await self.repo.set_application_status(app_id, "approved", admin.id)
        promoted = await self.repo.promote_to_organizer(row["user_id"])
        await write_audit(
            self.session,
            actor_id=admin.id,
            action="organizer_app.approved",
            entity_type="organizer_application",
            entity_id=app_id,
            data={"user_id": str(row["user_id"]), "promoted": promoted},
            ip=ip,
        )
        await enqueue_for_user(
            self.session,
            user_id=row["user_id"],
            type="organizer_application_result",
            version=str(app_id),
            payload={"decision": "approved"},
        )
        await self.session.commit()
        if promoted:
            await invalidate_auth_state(self.cache, row["user_id"])
        return self._admin_app_out(updated, row)

    async def reject_application(
        self, admin: Principal, app_id: uuid.UUID, reason: str, ip: str | None,
    ) -> OrganizerApplicationAdminOut:
        row = await self.repo.get_application(app_id, for_update=True)
        if row is None:
            raise not_found("Заявка")
        if row["status"] != "pending":
            raise AppError("invalid_status_transition", f"Заявку в статусе «{row['status']}» нельзя отклонить")
        updated = await self.repo.set_application_status(app_id, "rejected", admin.id)
        await write_audit(
            self.session,
            actor_id=admin.id,
            action="organizer_app.rejected",
            entity_type="organizer_application",
            entity_id=app_id,
            data={"user_id": str(row["user_id"]), "reason": reason},
            ip=ip,
        )
        await enqueue_for_user(
            self.session,
            user_id=row["user_id"],
            type="organizer_application_result",
            version=str(app_id),
            payload={"decision": "rejected", "reason": reason},
        )
        await self.session.commit()
        return self._admin_app_out(updated, row)

    # ── журнал аудита ──
    async def audit_log(
        self,
        *,
        actor_id: uuid.UUID | None,
        entity_type: str | None,
        entity_id: uuid.UUID | None,
        action: str | None,
        date_from: datetime | None,
        date_to: datetime | None,
        cursor: str | None,
        limit: int,
    ) -> Page[AuditLogOut]:
        cur = decode_cursor(cursor, 1)
        rows = await self.repo.list_audit(
            actor_id=actor_id, entity_type=entity_type, entity_id=entity_id, action=action,
            date_from=date_from, date_to=date_to, cursor=int(cur[0]) if cur else None, limit=limit,
        )
        has_more, rows = len(rows) > limit, rows[:limit]
        nxt = encode_cursor([rows[-1]["id"]]) if has_more and rows else None
        return Page[AuditLogOut](items=[AuditLogOut(**r) for r in rows], next_cursor=nxt, has_more=has_more)
