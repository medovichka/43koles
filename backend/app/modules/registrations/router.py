from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response

from app.api_deps import CacheDep, CurrentUser, PrincipalOpt, SessionDep, SettingsDep, VerifiedUser, client_ip
from app.core.http_cache import PUBLIC_SHORT, json_response
from app.core.pagination import clamp_limit
from app.core.rate_limit import rate_limited
from app.core.schemas import Page
from app.modules.registrations.schemas import (
    CalendarLinkOut, MyRegistrationItem, OrganizerRegistrationItem, ParticipantsOut, RegistrationIn, RegistrationOut, RegistrationPatch,
)
from app.modules.registrations.service import RegistrationsService

router = APIRouter(tags=["registrations"])
organizer_router = APIRouter(prefix="/organizer", tags=["organizer"])


def get_service(session: SessionDep, cache: CacheDep, settings: SettingsDep) -> RegistrationsService:
    return RegistrationsService(session, cache, settings)


Svc = Annotated[RegistrationsService, Depends(get_service)]
Limit = Annotated[int, Query(ge=1, le=100)]


@router.post("/events/{event_id}/registrations", status_code=201, response_model=RegistrationOut, summary="Подать заявку (атомарный захват слота / лист ожидания)")
async def register(event_id: UUID, body: RegistrationIn, request: Request, user: VerifiedUser, svc: Svc) -> RegistrationOut:
    return await svc.register(user, event_id, body, client_ip(request))


@router.delete("/events/{event_id}/registrations/me", status_code=204, summary="Отменить свою заявку (слот передаётся листу ожидания)")
async def cancel_mine(event_id: UUID, request: Request, user: CurrentUser, svc: Svc) -> Response:
    await svc.cancel_mine(user, event_id, client_ip(request))
    return Response(status_code=204)


@router.get("/events/{event_id}/participants", response_model=ParticipantsOut, summary="Публичный список подтверждённых (с учётом profile_public)")
async def participants(event_id: UUID, request: Request, principal: PrincipalOpt, svc: Svc, cursor: str | None = None, limit: Limit = 100) -> Response:
    out = await svc.participants(principal, event_id, cursor, clamp_limit(limit))
    return json_response(request, out.model_dump(mode="json"), cache_control=PUBLIC_SHORT, personalised=principal is not None)


@router.get("/users/me/registrations", response_model=Page[MyRegistrationItem], summary="Мои заявки")
async def my_registrations(user: CurrentUser, svc: Svc, status: str | None = None, cursor: str | None = None, limit: Limit = 20) -> Page[MyRegistrationItem]:
    return await svc.my_list(user, status, cursor, clamp_limit(limit))


@router.get("/users/me/calendar-link", response_model=CalendarLinkOut, summary="Ссылка на личную календарную подписку")
async def calendar_link(user: CurrentUser, svc: Svc) -> CalendarLinkOut:
    return await svc.calendar_link(user)


@router.get("/users/me/calendar.ics", dependencies=[Depends(rate_limited("ical", 60, 60))], summary="Календарная подписка (iCalendar, доступ по токену)")
async def calendar_ics(token: Annotated[str, Query(min_length=20, max_length=200)], svc: Svc) -> Response:
    return Response(await svc.calendar_ics(token), media_type="text/calendar; charset=utf-8", headers={"Cache-Control": "private, max-age=900"})


@organizer_router.get("/events/{event_id}/registrations", response_model=Page[OrganizerRegistrationItem], summary="Заявки события")
async def organizer_registrations(event_id: UUID, user: CurrentUser, svc: Svc, status: str | None = None, distance_id: UUID | None = None, q: Annotated[str | None, Query(max_length=100)] = None,
                                  cursor: str | None = None, limit: Limit = 50) -> Page[OrganizerRegistrationItem]:
    return await svc.organizer_list(user, event_id, status=status, distance_id=distance_id, q=q, cursor=cursor, limit=clamp_limit(limit))


@organizer_router.get("/events/{event_id}/registrations.csv", summary="Выгрузка заявок CSV (UTF-8 BOM, «;»)")
async def organizer_registrations_csv(event_id: UUID, user: CurrentUser, svc: Svc, status: str | None = None) -> Response:
    body, filename = await svc.organizer_csv(user, event_id, status)
    return Response(body, media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@organizer_router.patch("/registrations/{registration_id}", response_model=OrganizerRegistrationItem, summary="Решение организатора: подтвердить/отклонить, назначить номер")
async def organizer_patch(registration_id: UUID, body: RegistrationPatch, request: Request, user: CurrentUser, svc: Svc) -> OrganizerRegistrationItem:
    return await svc.organizer_patch(user, registration_id, body, client_ip(request))
