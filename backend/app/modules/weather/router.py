from __future__ import annotations

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response

from app.api_deps import CacheDep, PrincipalOpt, SessionDep
from app.core.errors import not_found
from app.core.http_cache import PUBLIC_5MIN, json_response
from app.integrations.open_meteo import get_weather_provider
from app.modules.weather.service import WeatherService

router = APIRouter(tags=["weather"])


def get_weather_service(session: SessionDep, cache: CacheDep) -> WeatherService:
    return WeatherService(session, cache, get_weather_provider())


@router.get("/events/{event_id}/weather", summary="Сводка и почасовой прогноз (или available=false)")
async def event_weather(event_id: UUID, request: Request, principal: PrincipalOpt,
                        svc: Annotated[WeatherService, Depends(get_weather_service)]) -> Response:
    body: dict[str, Any] | None = await svc.for_event(event_id, principal)
    if body is None:
        raise not_found("Событие")
    return json_response(request, body, cache_control=PUBLIC_5MIN, personalised=principal is not None)
