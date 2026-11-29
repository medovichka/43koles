from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile

from app.api_deps import CacheDep, CurrentUser, FilesDep, PrincipalOpt, SessionDep, SettingsDep, client_ip
from app.core.errors import AppError
from app.core.http_cache import PUBLIC_5MIN, json_response
from app.core.pagination import clamp_limit
from app.core.schemas import Page
from app.modules.events.router import get_events_service
from app.modules.events.service import EventsService
from app.modules.results.schemas import CommitOut, MyResultItem, PreviewOut, ProtocolOut, ResultsCommitIn, ResultsOut
from app.modules.results.service import ResultsService

router = APIRouter(tags=["results"])
organizer_router = APIRouter(prefix="/organizer/events", tags=["organizer"])


def get_service(session: SessionDep, cache: CacheDep, settings: SettingsDep, files: FilesDep, events: Annotated[EventsService, Depends(get_events_service)]) -> ResultsService:
    return ResultsService(session, cache, settings, files, events)


Svc = Annotated[ResultsService, Depends(get_service)]


@router.get("/events/{event_id}/results", response_model=ResultsOut, summary="Протокол результатов (кэш 5 мин)")
async def results(event_id: UUID, request: Request, principal: PrincipalOpt, svc: Svc, distance_id: UUID | None = None, q: Annotated[str | None, Query(max_length=100)] = None,
                  cursor: str | None = None, limit: int = 200) -> Response:
    out = await svc.results(principal, event_id, distance_id, q, cursor, limit)
    return json_response(request, out.model_dump(mode="json"), cache_control=PUBLIC_5MIN, personalised=principal is not None)


@router.get("/events/{event_id}/protocol", response_model=list[ProtocolOut], summary="Файлы протоколов (CSV)")
async def protocol(event_id: UUID, request: Request, principal: PrincipalOpt, svc: Svc) -> Response:
    return json_response(request, [p.model_dump(mode="json") for p in await svc.protocols(principal, event_id)], cache_control=PUBLIC_5MIN, personalised=principal is not None)


@router.get("/users/me/results", response_model=Page[MyResultItem], summary="История моих результатов")
async def my_results(user: CurrentUser, svc: Svc, cursor: str | None = None, limit: int = 50) -> Page[MyResultItem]:
    return await svc.my_results(user, cursor, clamp_limit(limit))


@organizer_router.post("/{event_id}/results/preview", response_model=PreviewOut, summary="Загрузка CSV хронометража → предпросмотр и сопоставление")
async def preview(event_id: UUID, user: CurrentUser, svc: Svc, settings: SettingsDep, file: UploadFile = File(...)) -> PreviewOut:
    raw = await file.read(settings.max_csv_bytes + 1)
    if len(raw) > settings.max_csv_bytes:
        raise AppError("file_too_large", "CSV больше 5 МБ")
    return await svc.preview(user, event_id, raw, file.filename)


@organizer_router.post("/{event_id}/results/commit", response_model=CommitOut, summary="Публикация результатов (preliminary | final)")
async def commit(event_id: UUID, body: ResultsCommitIn, request: Request, user: CurrentUser, svc: Svc) -> CommitOut:
    return await svc.commit(user, event_id, body, client_ip(request))


@organizer_router.delete("/{event_id}/results", status_code=204, summary="Сбросить предварительные результаты")
async def reset(event_id: UUID, request: Request, user: CurrentUser, svc: Svc) -> Response:
    await svc.reset(user, event_id, client_ip(request))
    return Response(status_code=204)
