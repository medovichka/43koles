from __future__ import annotations

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Query, Request, Response, UploadFile

from app.api_deps import CacheDep, FilesDep, OrganizerUser, PrincipalOpt, SessionDep, SettingsDep
from app.core.errors import AppError
from app.core.http_cache import IMMUTABLE, bytes_response, json_response
from app.core.pagination import clamp_limit
from app.core.schemas import Page
from app.integrations.valhalla import get_routing_engine
from app.modules.routes.schemas import AcpIn, AcpOut, GpxUploadOut, RouteListItem, RouteOut, RouteSaveIn
from app.modules.routes.service import RoutesService

router = APIRouter(tags=["routes"])


def get_routes_service(session: SessionDep, settings: SettingsDep, files: FilesDep) -> RoutesService:
    return RoutesService(session, settings, files, get_routing_engine())


Svc = Annotated[RoutesService, Depends(get_routes_service)]
PRIVATE = "private, no-cache"


def _cc(is_public: bool) -> str:
    return IMMUTABLE if is_public else PRIVATE   # ревизии неизменяемы -> кэш на сутки


@router.get("/routes/{route_id}", response_model=RouteOut, summary="Метаданные маршрута и точки (waypoints — опорные точки для карты)")
async def get_route(route_id: UUID, request: Request, svc: Svc, principal: PrincipalOpt) -> Response:
    out, is_public = await svc.get(route_id, principal)
    return json_response(request, out.model_dump(mode="json"), cache_control=_cc(is_public), personalised=principal is not None and not is_public)


@router.get("/routes/{route_id}/geojson", summary="GeoJSON трека (detail=full|preview) и route_points")
async def get_geojson(route_id: UUID, request: Request, svc: Svc, principal: PrincipalOpt,
                      detail: Literal["full", "preview"] = "full") -> Response:
    data, is_public = await svc.geojson(route_id, principal, detail=detail)
    return json_response(request, data, cache_control=_cc(is_public), media_type="application/geo+json")


@router.get("/routes/{route_id}/elevation", summary="Профиль высот (≤ 4000 пар [км, м]), уклоны по 100 м")
async def get_elevation(route_id: UUID, request: Request, svc: Svc, principal: PrincipalOpt) -> Response:
    out, is_public = await svc.elevation(route_id, principal)
    return json_response(request, out.model_dump(mode="json"), cache_control=_cc(is_public))


@router.get("/routes/{route_id}/gpx", summary="Скачивание GPX")
async def get_gpx(route_id: UUID, request: Request, svc: Svc, principal: PrincipalOpt) -> Response:
    body, filename, is_public = await svc.gpx(route_id, principal)
    return bytes_response(request, body, media_type="application/gpx+xml", cache_control=_cc(is_public), filename=filename)


@router.get("/organizer/routes", response_model=Page[RouteListItem], summary="Мои маршруты")
async def my_routes(user: OrganizerUser, svc: Svc, cursor: str | None = None,
                    limit: Annotated[int, Query(ge=1, le=100)] = 20) -> Page[RouteListItem]:
    items, nxt, more = await svc.list_mine(user, cursor, clamp_limit(limit))
    return Page[RouteListItem](items=items, next_cursor=nxt, has_more=more)


@router.post("/organizer/routes/gpx", status_code=201, response_model=GpxUploadOut,
             summary="Загрузка и обработка GPX (≤ 10 МБ, опц. привязка к дорогам)")
async def upload_gpx(user: OrganizerUser, svc: Svc, settings: SettingsDep, file: UploadFile = File(...),
                     name: Annotated[str | None, Form(max_length=200)] = None, snap_to_roads: Annotated[bool, Form()] = False,
                     previous_route_id: Annotated[UUID | None, Form()] = None) -> GpxUploadOut:
    raw = await file.read(settings.max_gpx_bytes + 1)
    if len(raw) > settings.max_gpx_bytes:
        raise AppError("file_too_large", "GPX больше 10 МБ")
    return await svc.create_from_gpx(user, raw, file.filename, name=name, snap_to_roads=snap_to_roads, previous_route_id=previous_route_id)


@router.post("/organizer/routes", status_code=201, response_model=RouteOut,
             summary="Сохранение маршрута редактора / новая ревизия (previous_route_id)")
async def save_route(body: RouteSaveIn, user: OrganizerUser, svc: Svc) -> RouteOut:
    return await svc.save_route(user, body)


@router.post("/routing/acp-windows", response_model=AcpOut, summary="(v1.1) Окна КП бревета по правилам ACP")
async def acp_windows(body: AcpIn, user: OrganizerUser) -> AcpOut:
    return RoutesService.acp(body)
