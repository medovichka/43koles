from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request

from app.api_deps import AdminUser, CacheDep, CurrentUser, SessionDep, client_ip
from app.core.pagination import clamp_limit
from app.core.schemas import Page
from app.modules.admin.schemas import (
    AuditLogOut,
    ModerationOut,
    OptionalReasonIn,
    OrganizerApplicationAdminOut,
    OrganizerApplicationIn,
    OrganizerApplicationOut,
    ReasonIn,
)
from app.modules.admin.service import AdminService
from app.modules.events.router import get_events_service
from app.modules.events.schemas import OrganizerEventListItem
from app.modules.events.service import EventsService
from app.modules.users.router import get_users_service
from app.modules.users.schemas import AdminUserCreate, AdminUserOut, AdminUserUpdate
from app.modules.users.service import UsersService

router = APIRouter(prefix="/admin", tags=["admin"])
applications_router = APIRouter(prefix="/organizer-applications", tags=["organizer-applications"])


def get_admin_service(session: SessionDep, cache: CacheDep) -> AdminService:
    return AdminService(session, cache)


AdminSvc = Annotated[AdminService, Depends(get_admin_service)]
EventsSvc = Annotated[EventsService, Depends(get_events_service)]
UsersSvc = Annotated[UsersService, Depends(get_users_service)]
Limit = Annotated[int, Query(ge=1, le=100)]


# ───────────────────────── заявки пользователей ─────────────────────────
@applications_router.post("", status_code=201, response_model=OrganizerApplicationOut, summary="Подать заявку на статус организатора")
async def apply_organizer(body: OrganizerApplicationIn, request: Request, user: CurrentUser, svc: AdminSvc) -> OrganizerApplicationOut:
    return await svc.submit_application(user, body.motivation, client_ip(request))


@applications_router.get("/me", response_model=list[OrganizerApplicationOut], summary="Мои заявки на роль организатора")
async def my_applications(user: CurrentUser, svc: AdminSvc) -> list[OrganizerApplicationOut]:
    return await svc.my_applications(user)


# ───────────────────────── модерация событий ─────────────────────────
@router.get("/events", response_model=Page[OrganizerEventListItem], summary="Очередь модерации и список событий")
async def admin_events(
    admin: AdminUser,
    events: EventsSvc,
    status: str | None = "pending_review",
    cursor: str | None = None,
    limit: Limit = 20,
) -> Page[OrganizerEventListItem]:
    lim = clamp_limit(limit)
    if status == "all":
        return await events.organizer_list(admin, None, cursor, lim)
    return await events.admin_list(status, cursor, lim)


@router.post("/events/{event_id}/approve", response_model=ModerationOut, summary="Утвердить событие (→ published)")
async def approve_event(event_id: UUID, request: Request, admin: AdminUser, events: EventsSvc) -> ModerationOut:
    return ModerationOut(**await events.moderate(admin, event_id, "approve", None, client_ip(request)))


@router.post("/events/{event_id}/reject", response_model=ModerationOut, summary="Отклонить событие с причиной (→ rejected)")
async def reject_event(event_id: UUID, body: ReasonIn, request: Request, admin: AdminUser, events: EventsSvc) -> ModerationOut:
    return ModerationOut(**await events.moderate(admin, event_id, "reject", body.reason, client_ip(request)))


@router.post("/events/{event_id}/unpublish", response_model=ModerationOut, summary="Снять событие с публикации (→ draft)")
async def unpublish_event(
    event_id: UUID, request: Request, admin: AdminUser, events: EventsSvc, body: OptionalReasonIn | None = None,
) -> ModerationOut:
    return ModerationOut(**await events.moderate(admin, event_id, "unpublish", body.reason if body else None, client_ip(request)))


# ───────────────────────── заявки на роль организатора ─────────────────────────
@router.get("/organizer-applications", response_model=Page[OrganizerApplicationAdminOut], summary="Заявки на роль организатора")
async def admin_applications(
    admin: AdminUser,
    svc: AdminSvc,
    status: Literal["pending", "approved", "rejected", "all"] = "pending",
    cursor: str | None = None,
    limit: Limit = 20,
) -> Page[OrganizerApplicationAdminOut]:
    return await svc.list_applications(status, cursor, clamp_limit(limit))


@router.post("/organizer-applications/{application_id}/approve", response_model=OrganizerApplicationAdminOut, summary="Одобрить заявку организатора")
async def approve_application(application_id: UUID, request: Request, admin: AdminUser, svc: AdminSvc) -> OrganizerApplicationAdminOut:
    return await svc.approve_application(admin, application_id, client_ip(request))


@router.post("/organizer-applications/{application_id}/reject", response_model=OrganizerApplicationAdminOut, summary="Отклонить заявку организатора")
async def reject_application(
    application_id: UUID, body: ReasonIn, request: Request, admin: AdminUser, svc: AdminSvc,
) -> OrganizerApplicationAdminOut:
    return await svc.reject_application(admin, application_id, body.reason, client_ip(request))


# ───────────────────────── пользователи и аудит ─────────────────────────
@router.get("/users", response_model=Page[AdminUserOut], summary="Поиск пользователей")
async def admin_users(
    admin: AdminUser,
    users: UsersSvc,
    q: Annotated[str | None, Query(max_length=100)] = None,
    role: Literal["athlete", "organizer", "admin"] | None = None,
    blocked: bool | None = None,
    cursor: str | None = None,
    limit: Limit = 20,
) -> Page[AdminUserOut]:
    items, nxt, more = await users.admin_list(q=q, role=role, blocked=blocked, cursor=cursor, limit=clamp_limit(limit))
    return Page[AdminUserOut](items=items, next_cursor=nxt, has_more=more)


@router.post("/users", status_code=201, response_model=AdminUserOut, summary="Создать участника или организатора")
async def admin_create_user(
    body: AdminUserCreate, request: Request, admin: AdminUser, users: UsersSvc,
) -> AdminUserOut:
    return await users.admin_create(admin.id, body, client_ip(request))


@router.patch("/users/{user_id}", response_model=AdminUserOut, summary="Смена роли и блокировка пользователя")
async def admin_patch_user(
    user_id: UUID, body: AdminUserUpdate, request: Request, admin: AdminUser, users: UsersSvc,
) -> AdminUserOut:
    return await users.admin_update(admin.id, user_id, role=body.role, blocked=body.blocked, ip=client_ip(request))


@router.get("/audit-log", response_model=Page[AuditLogOut], summary="Журнал аудита")
async def admin_audit_log(
    admin: AdminUser,
    svc: AdminSvc,
    actor_id: UUID | None = None,
    entity_type: Annotated[str | None, Query(max_length=64)] = None,
    entity_id: UUID | None = None,
    action: Annotated[str | None, Query(max_length=100)] = None,
    from_: Annotated[datetime | None, Query(alias="from")] = None,
    to: datetime | None = None,
    cursor: str | None = None,
    limit: Limit = 50,
) -> Page[AuditLogOut]:
    return await svc.audit_log(
        actor_id=actor_id, entity_type=entity_type, entity_id=entity_id, action=action,
        date_from=from_, date_to=to, cursor=cursor, limit=clamp_limit(limit),
    )
