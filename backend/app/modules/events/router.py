from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile
from fastapi.responses import HTMLResponse

from app.api_deps import CacheDep, CurrentUser, FilesDep, OrganizerUser, PrincipalOpt, SessionDep, SettingsDep, client_ip
from app.core.errors import AppError
from app.core.http_cache import PUBLIC_1H, PUBLIC_5MIN, PUBLIC_SHORT, bytes_response, json_response
from app.core.pagination import clamp_limit
from app.core.schemas import Page
from app.integrations.open_meteo import get_weather_provider
from app.modules.events.filters import EventFilters, parse_bbox
from app.modules.events.schemas import (
    AnnouncementIn, AnnouncementOut, CancelIn, CollaboratorIn, CollaboratorOut, DistanceIn, DistanceOut, EventCard, EventCreateIn,
    EventDetail, EventUpdateIn, MapOut, OrganizerEventListItem, OrganizerEventOut,
)
from app.modules.events.service import EventsService
from app.modules.weather.service import WeatherService

public_router = APIRouter(tags=["events"])
organizer_router = APIRouter(prefix="/organizer/events", tags=["organizer"])
me_router = APIRouter(prefix="/users/me/favorites", tags=["favorites"])
share_router = APIRouter(tags=["seo"], include_in_schema=False)


def get_events_service(session: SessionDep, cache: CacheDep, settings: SettingsDep, files: FilesDep) -> EventsService:
    return EventsService(session, cache, settings, files, WeatherService(session, cache, get_weather_provider()))


Svc = Annotated[EventsService, Depends(get_events_service)]
Limit = Annotated[int, Query(ge=1, le=100)]


def board_filters(
    discipline: Annotated[list[str] | None, Query(alias="discipline[]")] = None,
    format: Annotated[list[str] | None, Query(alias="format[]")] = None,  # noqa: A002
    phase: Annotated[list[str] | None, Query(alias="phase[]")] = None,
    archived: bool = False,
    from_: Annotated[datetime | None, Query(alias="from")] = None,
    to: datetime | None = None,
    distance_min: Annotated[float | None, Query(ge=0, le=5000)] = None,
    distance_max: Annotated[float | None, Query(ge=0, le=5000)] = None,
    ascent_min: Annotated[int | None, Query(ge=0, le=50000)] = None,
    ascent_max: Annotated[int | None, Query(ge=0, le=50000)] = None,
    surface: Literal["asphalt", "compacted", "gravel"] | None = None,
    registration_open: bool = False,
    has_free_slots: bool = False,
    favorites_only: bool = False,
    q: Annotated[str | None, Query(max_length=100)] = None,
    sort: Literal["start_asc", "start_desc"] = "start_asc",
) -> EventFilters:
    return EventFilters(
        disciplines=discipline or [], formats=format or [], phases=phase or [], archived=archived, date_from=from_, date_to=to,
        distance_min=distance_min, distance_max=distance_max, ascent_min=ascent_min, ascent_max=ascent_max, surface=surface,
        registration_open=registration_open, has_free_slots=has_free_slots, favorites_only=favorites_only, q=q, sort=sort)


Filters = Annotated[EventFilters, Depends(board_filters)]


def _need_user(f: EventFilters, principal: object) -> None:
    if f.favorites_only and principal is None:
        raise AppError("unauthorized", "Для фильтра «избранное» нужна авторизация")


# ───────────────────────── публичные ─────────────────────────
@public_router.get("/dictionaries", summary="Справочники disciplines и event_formats (кэш 1 ч)")
async def dictionaries(request: Request, svc: Svc) -> Response:
    return json_response(request, await svc.dictionaries(), cache_control=PUBLIC_1H)


@public_router.get("/events", response_model=Page[EventCard], summary="Timeline-доска и архив (кэш 30 с)")
async def list_events(request: Request, svc: Svc, principal: PrincipalOpt, f: Filters, cursor: str | None = None, limit: Limit = 20) -> Response:
    _need_user(f, principal)
    page = await svc.board(f, principal, cursor, clamp_limit(limit))
    return json_response(request, page.model_dump(mode="json"), cache_control=PUBLIC_SHORT, personalised=principal is not None)


@public_router.get("/events/map", response_model=MapOut, summary="GeoJSON-карта в bbox (≤ 500 объектов) + preview_routes")
async def events_map(request: Request, svc: Svc, principal: PrincipalOpt, f: Filters, bbox: Annotated[str, Query(description="west,south,east,north")]) -> Response:
    _need_user(f, principal)
    f.bbox = parse_bbox(bbox)
    out = await svc.map(f, principal)
    return json_response(request, out.model_dump(mode="json"), cache_control=PUBLIC_SHORT, media_type="application/geo+json", personalised=principal is not None)


@public_router.get("/events/{slug}", response_model=EventDetail, summary="Полная карточка события (чужие черновики → 404)")
async def event_detail(slug: str, request: Request, svc: Svc, principal: PrincipalOpt) -> Response:
    detail = await svc.detail(slug, principal)
    return json_response(request, detail.model_dump(mode="json"), cache_control=PUBLIC_SHORT, personalised=principal is not None)


@public_router.get("/events/{event_id}/announcements", response_model=list[AnnouncementOut], summary="(v1.1) Объявления организатора")
async def event_announcements(event_id: UUID, request: Request, svc: Svc, principal: PrincipalOpt) -> Response:
    items = await svc.announcements(event_id, principal)
    return json_response(request, [i.model_dump(mode="json") for i in items], cache_control=PUBLIC_SHORT, personalised=principal is not None)


@public_router.get("/events/{event_id}/calendar.ics", summary="(v1.1) Скачать событие в iCalendar")
async def event_calendar(event_id: UUID, request: Request, svc: Svc, principal: PrincipalOpt) -> Response:
    body, filename = await svc.calendar(event_id, principal)
    return bytes_response(request, body, media_type="text/calendar; charset=utf-8", cache_control="public, max-age=300" if principal is None else "private, max-age=300", filename=filename)


# ───────────────────────── избранное ─────────────────────────
@me_router.get("", response_model=Page[EventCard], summary="Избранные события")
async def my_favorites(user: CurrentUser, svc: Svc, cursor: str | None = None, limit: Limit = 20) -> Page[EventCard]:
    return await svc.favorites(user, cursor, clamp_limit(limit))


@me_router.put("/{event_id}", status_code=204, summary="В избранное (идемпотентно)")
async def add_favorite(event_id: UUID, user: CurrentUser, svc: Svc) -> Response:
    await svc.set_favorite(user, event_id, True)
    return Response(status_code=204)


@me_router.delete("/{event_id}", status_code=204, summary="Убрать из избранного (идемпотентно)")
async def remove_favorite(event_id: UUID, user: CurrentUser, svc: Svc) -> Response:
    await svc.set_favorite(user, event_id, False)
    return Response(status_code=204)


# ───────────────────────── кабинет организатора ─────────────────────────
@organizer_router.get("", response_model=Page[OrganizerEventListItem], summary="Мои события (включая черновики)")
async def organizer_events(user: OrganizerUser, svc: Svc, status: str | None = None, cursor: str | None = None, limit: Limit = 20) -> Page[OrganizerEventListItem]:
    return await svc.organizer_list(user, status, cursor, clamp_limit(limit))


@organizer_router.post("", status_code=201, response_model=OrganizerEventOut, summary="Создание черновика события")
async def create_event(body: EventCreateIn, request: Request, user: OrganizerUser, svc: Svc) -> OrganizerEventOut:
    return await svc.create(user, body, client_ip(request))


@organizer_router.get("/{event_id}", response_model=OrganizerEventOut, summary="Карточка с description_md и счётчиками")
async def organizer_event(event_id: UUID, user: CurrentUser, svc: Svc) -> OrganizerEventOut:
    return await svc.organizer_get(user, event_id)


@organizer_router.patch("/{event_id}", response_model=OrganizerEventOut, summary="Обновление по правилам статусов")
async def update_event(event_id: UUID, body: EventUpdateIn, request: Request, user: CurrentUser, svc: Svc) -> OrganizerEventOut:
    return await svc.update(user, event_id, body, client_ip(request))


@organizer_router.delete("/{event_id}", status_code=204, summary="Удаление draft/rejected")
async def delete_event(event_id: UUID, request: Request, user: CurrentUser, svc: Svc) -> Response:
    await svc.delete(user, event_id, client_ip(request))
    return Response(status_code=204)


@organizer_router.put("/{event_id}/cover", response_model=OrganizerEventOut, summary="Загрузка обложки (≤ 5 МБ → WebP 1600×900)")
async def put_cover(event_id: UUID, user: CurrentUser, svc: Svc, settings: SettingsDep, file: UploadFile = File(...)) -> OrganizerEventOut:
    raw = await file.read(settings.max_image_bytes + 1)
    if len(raw) > settings.max_image_bytes:
        raise AppError("file_too_large", "Изображение больше 5 МБ")
    return await svc.set_cover(user, event_id, raw, file.filename)


@organizer_router.delete("/{event_id}/cover", status_code=204, summary="Удаление обложки")
async def delete_cover(event_id: UUID, user: CurrentUser, svc: Svc) -> Response:
    await svc.delete_cover(user, event_id)
    return Response(status_code=204)


@organizer_router.put("/{event_id}/distances", response_model=list[DistanceOut], summary="Сохранение списка дистанций (≥ 1)")
async def put_distances(event_id: UUID, body: list[DistanceIn], request: Request, user: CurrentUser, svc: Svc) -> list[DistanceOut]:
    return await svc.set_distances(user, event_id, body, client_ip(request))


@organizer_router.post("/{event_id}/submit", response_model=OrganizerEventOut, summary="На модерацию (draft/rejected → pending_review)")
async def submit_event(event_id: UUID, request: Request, user: CurrentUser, svc: Svc) -> OrganizerEventOut:
    return await svc.submit(user, event_id, client_ip(request))


@organizer_router.post("/{event_id}/cancel", response_model=OrganizerEventOut, summary="Отмена с причиной (published → cancelled)")
async def cancel_event(event_id: UUID, body: CancelIn, request: Request, user: CurrentUser, svc: Svc) -> OrganizerEventOut:
    return await svc.cancel(user, event_id, body.reason, client_ip(request))


@organizer_router.post("/{event_id}/announcements", status_code=201, response_model=AnnouncementOut, summary="(v1.1) Объявление + рассылка участникам")
async def post_announcement(event_id: UUID, body: AnnouncementIn, user: CurrentUser, svc: Svc) -> AnnouncementOut:
    return await svc.add_announcement(user, event_id, body)


@organizer_router.delete("/{event_id}/announcements/{announcement_id}", status_code=204, summary="(v1.1) Удалить объявление")
async def remove_announcement(event_id: UUID, announcement_id: UUID, user: CurrentUser, svc: Svc) -> Response:
    await svc.delete_announcement(user, event_id, announcement_id)
    return Response(status_code=204)


@organizer_router.get("/{event_id}/collaborators", response_model=list[CollaboratorOut], summary="(v1.1) Команда события")
async def list_collaborators(event_id: UUID, user: CurrentUser, svc: Svc) -> list[CollaboratorOut]:
    return await svc.list_collaborators(user, event_id)


@organizer_router.put("/{event_id}/collaborators", response_model=list[CollaboratorOut], summary="(v1.1) Добавить/изменить соорганизатора или судью")
async def put_collaborator(event_id: UUID, body: CollaboratorIn, user: CurrentUser, svc: Svc) -> list[CollaboratorOut]:
    return await svc.add_collaborator(user, event_id, body)


@organizer_router.delete("/{event_id}/collaborators/{user_id}", status_code=204, summary="(v1.1) Убрать из команды")
async def delete_collaborator(event_id: UUID, user_id: UUID, user: CurrentUser, svc: Svc) -> Response:
    await svc.remove_collaborator(user, event_id, user_id)
    return Response(status_code=204)


# ───────────────────────── SEO (вне /api/v1) ─────────────────────────
@share_router.get("/share/events/{slug}", response_class=HTMLResponse)
async def share_event(slug: str, svc: Svc) -> HTMLResponse:
    return HTMLResponse(await svc.share_html(slug), headers={"Cache-Control": PUBLIC_5MIN})


@share_router.get("/sitemap.xml")
async def sitemap(svc: Svc) -> Response:
    return Response(await svc.sitemap_xml(), media_type="application/xml", headers={"Cache-Control": PUBLIC_1H})
