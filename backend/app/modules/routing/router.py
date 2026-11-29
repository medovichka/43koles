from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends

from app.api_deps import CacheDep, OrganizerUser, SettingsDep
from app.core.rate_limit import rate_limited
from app.integrations.valhalla import get_routing_engine
from app.modules.routing.schemas import MatchRequest, MatchResponse, ProfileOut, RouteRequest, RouteResponse
from app.modules.routing.service import RoutingService

router = APIRouter(prefix="/routing", tags=["routing"])


def get_routing_service(cache: CacheDep, settings: SettingsDep) -> RoutingService:
    return RoutingService(cache, settings, get_routing_engine())


Svc = Annotated[RoutingService, Depends(get_routing_service)]
_limit = Depends(rate_limited("routing", 60, 60, by_user=True))


@router.get("/profiles", response_model=list[ProfileOut], summary="Доступные велопрофили")
async def profiles(user: OrganizerUser) -> list[ProfileOut]:
    return RoutingService.profiles()


@router.post("/route", response_model=RouteResponse, dependencies=[_limit],
             summary="Маршрут по ≤ 25 опорным точкам (Valkey 7 сут → Valhalla 5 с)")
async def route(body: RouteRequest, user: OrganizerUser, svc: Svc) -> RouteResponse:
    return await svc.route(body)


@router.post("/match", response_model=MatchResponse, dependencies=[_limit],
             summary="Привязка трека к дорогам и доли покрытия (30 с)")
async def match(body: MatchRequest, user: OrganizerUser, svc: Svc) -> MatchResponse:
    return await svc.match(body)
