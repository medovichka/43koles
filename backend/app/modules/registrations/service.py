"""Заявки: атомарный захват слота (§4.3), лист ожидания FIFO, решения организатора, CSV, календарная подписка."""
from __future__ import annotations

import logging
import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import write_audit
from app.core.cache import Cache
from app.core.config import Settings
from app.core.errors import AppError, not_found, validation_error
from app.core.ids import new_id
from app.core.pagination import decode_cursor, encode_cursor
from app.core.principal import Principal
from app.core.schemas import Page
from app.core.text import utcnow
from app.modules.events import domain as events_domain
from app.modules.events.ics import build_calendar
from app.modules.events.policies import PUBLIC_STATUSES, Cap, can_view_event, has_cap
from app.modules.notifications.service import enqueue_for_user
from app.modules.registrations import calendar_token, domain
from app.modules.registrations.csv_export import build_csv
from app.modules.registrations.repository import RegistrationRepository
from app.modules.registrations.schemas import (
    CalendarLinkOut, EventBrief, MyRegistrationItem, OrganizerRegistrationItem, ParticipantItem, ParticipantsOut, ParticipantUser,
    RegistrationIn, RegistrationOut, RegistrationPatch,
)

log = logging.getLogger(__name__)
NOTIFY_TYPE = {"confirmed": "registration_confirmed", "pending": "registration_pending", "waitlist": "registration_waitlist"}


def _payload(ev: dict[str, Any], **extra: Any) -> dict[str, Any]:
    return {"event_id": str(ev["id"]), "title": ev["title"], "slug": ev["slug"], **extra}


async def release_slot(session: AsyncSession, distance_id: uuid.UUID) -> uuid.UUID | None:
    """Слот освободился: первый в листе ожидания занимает его (счётчик не меняется), иначе registered_count -= 1."""
    repo = RegistrationRepository(session)
    nxt = await repo.next_waitlisted(distance_id)
    if nxt is None:
        await repo.release_counter(distance_id)
        return None
    status = domain.promoted_status(nxt["registration_mode"])
    await repo.set_status(nxt["id"], status)
    detail = "Участие подтверждено автоматически." if status == "confirmed" else "Заявка передана организатору на рассмотрение."
    await enqueue_for_user(session, user_id=nxt["user_id"], type="waitlist_promoted", version=str(nxt["id"]),
                           payload={"event_id": str(nxt["event_id"]), "title": nxt["title"], "slug": nxt["slug"], "detail": detail})
    return nxt["id"]  # type: ignore[no-any-return]


class RegistrationsService:
    def __init__(self, session: AsyncSession, cache: Cache, settings: Settings) -> None:
        self.session, self.cache, self.settings = session, cache, settings
        self.repo = RegistrationRepository(session)

    # ───────── статические точки входа для других модулей ─────────
    @staticmethod
    async def promote_waitlist(session: AsyncSession, distance_id: uuid.UUID) -> int:
        """Лимит дистанции вырос: пока есть свободные слоты и очередь — продвигаем FIFO (events.set_distances)."""
        repo = RegistrationRepository(session)
        event_id = await repo.distance_event_id(distance_id)
        promoted = 0
        while event_id is not None and await repo.claim_slot(distance_id, event_id):
            nxt = await repo.next_waitlisted(distance_id)
            if nxt is None:
                await repo.release_counter(distance_id)
                break
            status = domain.promoted_status(nxt["registration_mode"])
            await repo.set_status(nxt["id"], status)
            await enqueue_for_user(session, user_id=nxt["user_id"], type="waitlist_promoted", version=str(nxt["id"]),
                                   payload={"event_id": str(nxt["event_id"]), "title": nxt["title"], "slug": nxt["slug"], "detail": "Лимит мест увеличен."})
            promoted += 1
        return promoted

    @staticmethod
    async def cancel_future_for_user(session: AsyncSession, user_id: uuid.UUID) -> int:
        """Удаление аккаунта: отмена будущих заявок с продвижением очередей (в одной транзакции)."""
        repo = RegistrationRepository(session)
        rows = await repo.future_active(user_id, utcnow())
        for r in rows:
            await repo.set_status(r["id"], "cancelled")
            if domain.holds_slot(r["status"]):
                await release_slot(session, r["distance_id"])
        return len(rows)

    # ───────── вспомогательное ─────────
    async def _bump(self, event_id: uuid.UUID) -> None:
        await self.cache.bump("board", "map", f"event:{event_id}")

    async def _authorize(self, principal: Principal | None, event_id: uuid.UUID, cap: Cap | None) -> dict[str, Any]:
        ev = await self.repo.event_basic(event_id)
        if ev is None:
            raise not_found("Событие")
        role = await self.repo.collab_role(event_id, principal.id) if principal else None
        if not can_view_event(principal, ev["status"], ev["organizer_id"], role):
            raise not_found("Событие")
        if cap is not None and not has_cap(principal, cap, ev["organizer_id"], role):
            raise AppError("not_event_owner", "Операция доступна организатору события")
        return ev

    def _out(self, r: dict[str, Any]) -> RegistrationOut:
        return RegistrationOut(id=r["id"], event_id=r["event_id"], distance_id=r["distance_id"], status=r["status"], bib_number=r["bib_number"], note=r["note"],
                               created_at=r["created_at"], status_changed_at=r["status_changed_at"])

    # ───────── участник ─────────
    async def register(self, principal: Principal, event_id: uuid.UUID, data: RegistrationIn, ip: str | None) -> RegistrationOut:
        if not data.waiver_accepted:
            raise AppError("waiver_required", "Необходимо принять регламент и дисклеймер")
        ev = await self.repo.event_basic(event_id)
        if ev is None or ev["status"] not in PUBLIC_STATUSES:
            raise not_found("Событие")
        if ev["registration_mode"] == "external":
            raise AppError("registration_not_open", "Регистрация ведётся на внешней площадке", extra={"external_url": ev["external_url"]})
        state = events_domain.registration_window_state(mode=ev["registration_mode"], status=ev["status"], opens_at=ev["registration_opens_at"],
                                                        deadline=ev["registration_deadline"], start_at=ev["start_at"], now=utcnow())
        if state:
            raise AppError(state, "Регистрация закрыта" if state == "registration_closed" else "Регистрация ещё не открыта")
        if await self.repo.active_for_user(event_id, principal.id):
            raise AppError("already_registered", "Вы уже зарегистрированы на это событие")
        distance = await self.repo.distance(data.distance_id, event_id)
        if distance is None:
            raise not_found("Дистанция")
        if await self.repo.claim_slot(data.distance_id, event_id):
            status = domain.initial_status(ev["registration_mode"])
        elif ev["waitlist_enabled"]:
            status = "waitlist"
        else:
            raise AppError("capacity_exceeded", "Свободных мест на этой дистанции не осталось")
        reg_id = new_id()
        try:
            await self.repo.insert({"id": reg_id, "event_id": event_id, "distance_id": data.distance_id, "user_id": principal.id, "status": status,
                                    "note": (data.note or "").strip() or None})
            await self.session.flush()
        except IntegrityError as exc:       # гонка двойной отправки: откат отменяет и захват слота
            await self.session.rollback()
            raise AppError("already_registered", "Вы уже зарегистрированы на это событие") from exc
        await enqueue_for_user(self.session, user_id=principal.id, type=NOTIFY_TYPE[status], version=str(reg_id), payload=_payload(ev, distance=distance["title"]))
        await write_audit(self.session, actor_id=principal.id, action="registration.created", entity_type="registration", entity_id=reg_id, data={"status": status}, ip=ip)
        await self.session.commit()
        await self._bump(event_id)
        return self._out((await self.repo.get(reg_id)) or {})  # type: ignore[arg-type]

    async def cancel_mine(self, principal: Principal, event_id: uuid.UUID, ip: str | None) -> None:
        reg = await self.repo.active_for_user(event_id, principal.id, for_update=True)
        if reg is None:
            raise not_found("Активная заявка")
        ev = await self.repo.event_basic(event_id)
        if ev is not None and ev["start_at"] <= utcnow():
            raise AppError("registration_closed", "Событие уже началось")
        await self.repo.set_status(reg["id"], "cancelled")
        if domain.holds_slot(reg["status"]):
            await release_slot(self.session, reg["distance_id"])
        await write_audit(self.session, actor_id=principal.id, action="registration.cancelled", entity_type="registration", entity_id=reg["id"], data={"by": "user"}, ip=ip)
        await self.session.commit()
        await self._bump(event_id)

    async def my_list(self, principal: Principal, status: str | None, cursor: str | None, limit: int) -> Page[MyRegistrationItem]:
        cur = decode_cursor(cursor, 2)
        rows = await self.repo.my_list(principal.id, status, tuple(cur) if cur else None, limit)  # type: ignore[arg-type]
        has_more, rows = len(rows) > limit, rows[:limit]
        now, items = utcnow(), []
        for r in rows:
            phase = events_domain.compute_phase(status=r["event_status"], start_at=r["start_at"], end_at=r["end_at"], registration_opens_at=r["registration_opens_at"],
                                                registration_deadline=r["registration_deadline"], now=now)
            pos = await self.repo.waitlist_position(r["id"], r["distance_id"]) if r["status"] == "waitlist" else None
            items.append(MyRegistrationItem(**self._out(r).model_dump(), distance_title=r["distance_title"], waitlist_position=pos,
                                            event=EventBrief(id=r["event_id"], slug=r["slug"], title=r["title"], start_at=r["start_at"], end_at=r["end_at"],
                                                             timezone=r["timezone"], status=r["event_status"], phase=phase)))
        nxt = encode_cursor([rows[-1]["created_at"].isoformat(), str(rows[-1]["id"])]) if has_more and rows else None
        return Page[MyRegistrationItem](items=items, next_cursor=nxt, has_more=has_more)

    async def participants(self, principal: Principal | None, event_id: uuid.UUID, cursor: str | None, limit: int) -> ParticipantsOut:
        await self._authorize(principal, event_id, None)
        cur = decode_cursor(cursor, 2)
        counts, rows = await self.repo.participants(event_id, tuple(cur) if cur else None, limit)  # type: ignore[arg-type]
        has_more, rows = len(rows) > limit, rows[:limit]
        items = [ParticipantItem(distance_id=r["distance_id"], distance_title=r["distance_title"], bib_number=r["bib_number"],
                                 name=f"{r['last_name']} {r['first_name']}" if r["profile_public"] else None, city=r["city"] if r["profile_public"] else None,
                                 hidden=not r["profile_public"]) for r in rows]
        nxt = encode_cursor([rows[-1]["created_at"].isoformat(), str(rows[-1]["id"])]) if has_more and rows else None
        return ParticipantsOut(total_confirmed=counts["total_confirmed"], total_waitlist=counts["total_waitlist"], items=items, next_cursor=nxt, has_more=has_more)

    # ───────── организатор ─────────
    def _org_item(self, r: dict[str, Any]) -> OrganizerRegistrationItem:
        return OrganizerRegistrationItem(
            id=r["id"], event_id=r["event_id"], distance_id=r["distance_id"], distance_title=r["distance_title"], status=r["status"], bib_number=r["bib_number"],
            note=r["note"], waiver_accepted_at=r["waiver_accepted_at"], created_at=r["created_at"], status_changed_at=r["status_changed_at"],
            user=ParticipantUser(id=r["user_id"], last_name=r["last_name"], first_name=r["first_name"], middle_name=r["middle_name"], email=r["email"], city=r["city"],
                                 birth_year=r["birth_year"], gender=r["gender"], vk_linked=r["vk_linked"]))

    async def organizer_list(self, principal: Principal, event_id: uuid.UUID, *, status: str | None, distance_id: uuid.UUID | None, q: str | None,
                             cursor: str | None, limit: int) -> Page[OrganizerRegistrationItem]:
        await self._authorize(principal, event_id, Cap.VIEW_REGISTRATIONS)
        cur = decode_cursor(cursor, 2)
        rows = await self.repo.organizer_list(event_id, status=status, distance_id=distance_id, q=q, cursor=tuple(cur) if cur else None, limit=limit)  # type: ignore[arg-type]
        has_more, rows = len(rows) > limit, rows[:limit]
        nxt = encode_cursor([rows[-1]["created_at"].isoformat(), str(rows[-1]["id"])]) if has_more and rows else None
        return Page[OrganizerRegistrationItem](items=[self._org_item(r) for r in rows], next_cursor=nxt, has_more=has_more)

    async def organizer_csv(self, principal: Principal, event_id: uuid.UUID, status: str | None) -> tuple[bytes, str]:
        ev = await self._authorize(principal, event_id, Cap.VIEW_REGISTRATIONS)
        rows = await self.repo.organizer_list(event_id, status=status, distance_id=None, q=None, cursor=None, limit=None)
        return build_csv(rows), f"{ev['slug']}-registrations.csv"

    async def organizer_patch(self, principal: Principal, reg_id: uuid.UUID, patch: RegistrationPatch, ip: str | None) -> OrganizerRegistrationItem:
        reg = await self.repo.get(reg_id, for_update=True)
        if reg is None:
            raise not_found("Заявка")
        ev = await self._authorize(principal, reg["event_id"], Cap.MANAGE_REGISTRATIONS)
        fields = patch.model_dump(exclude_unset=True)
        new_status: str | None = fields.get("status")
        if new_status and new_status != reg["status"]:
            domain.check_organizer_transition(reg["status"], new_status)
            if domain.needs_slot_claim(reg["status"], new_status) and not await self.repo.claim_slot(reg["distance_id"], reg["event_id"]):
                raise AppError("capacity_exceeded", "Нет свободных слотов: увеличьте лимит дистанции")
            await self.repo.set_status(reg_id, new_status)
            if domain.frees_slot(reg["status"], new_status):
                await release_slot(self.session, reg["distance_id"])
            if new_status == "confirmed":
                await enqueue_for_user(self.session, user_id=reg["user_id"], type="registration_confirmed", version=f"{reg_id}:{new_status}", payload=_payload(ev, distance=""))
            elif new_status == "rejected":
                await enqueue_for_user(self.session, user_id=reg["user_id"], type="registration_rejected", version=str(reg_id), payload=_payload(ev, reason=fields.get("reason")))
        if "bib_number" in fields:
            bib, final = fields["bib_number"], new_status or reg["status"]
            if bib is not None and final not in ("pending", "confirmed"):
                raise validation_error("bib_number", "Номер назначается только заявке на рассмотрении или подтверждённой", "invalid_status")
            try:
                await self.repo.set_bib(reg_id, bib)
                await self.session.flush()
            except IntegrityError as exc:
                await self.session.rollback()
                raise AppError("bib_already_taken", f"Стартовый номер {bib} уже занят") from exc
        await write_audit(self.session, actor_id=principal.id, action="registration.updated", entity_type="registration", entity_id=reg_id,
                          data={k: v for k, v in fields.items() if k != "reason"}, ip=ip)
        await self.session.commit()
        await self._bump(reg["event_id"])
        return self._org_item((await self.repo.organizer_item(reg_id)) or {})  # type: ignore[arg-type]

    # ───────── календарная подписка ─────────
    async def calendar_link(self, principal: Principal) -> CalendarLinkOut:
        state = await self.repo.token_state(principal.id)
        if state is None:
            raise not_found("Пользователь")
        token = calendar_token.make_token(self.settings.jwt_secret.get_secret_value(), principal.id, int(state["token_version"]))
        return CalendarLinkOut(url=f"{self.settings.public_base_url.rstrip('/')}/api/v1/users/me/calendar.ics?token={token}")

    async def calendar_ics(self, token: str) -> bytes:
        uid = calendar_token.parse_user_id(token)
        state = await self.repo.token_state(uid) if uid else None
        if uid is None or state is None or state["deleted_at"] or state["blocked_at"] or not calendar_token.verify_token(
                self.settings.jwt_secret.get_secret_value(), token, uid, int(state["token_version"])):
            raise not_found("Календарь")        # единый ответ: нельзя отличить неверный токен от несуществующего пользователя
        events = await self.repo.calendar_events(uid, utcnow() - timedelta(days=30))
        return build_calendar(events, self.settings.public_base_url, name="Мои старты — 43Колеса")
