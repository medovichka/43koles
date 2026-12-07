"""Маршрутизация для редактора: ≤ 25 точек, область обслуживания, кэш Valkey (7 суток), деградация при падении Valhalla."""
from __future__ import annotations

import asyncio

from app.core.cache import Cache
from app.core.config import Settings
from app.core.errors import AppError
from app.core.metrics import ROUTING_CACHE
from app.geo.analysis import analyze_track, height_sample_indices
from app.geo.gpx import TrackPoint
from app.geo.simplify import douglas_peucker
from app.integrations.open_meteo import WeatherUnavailable, get_weather_provider
from app.integrations.valhalla import PEDESTRIAN_PROFILE, PROFILES, RoutingEngine, RoutingPathNotFound, RoutingUnavailable
from app.modules.routing.logic import HEIGHT_POINTS, MAX_WAYPOINTS, cache_key, check_bounds
from app.modules.routing.schemas import (
    ElevationBlock, LatLonIn, MatchRequest, MatchResponse, ProfileOut, RouteRequest, RouteResponse,
)

class RoutingService:
    def __init__(self, cache: Cache, settings: Settings, engine: RoutingEngine) -> None:
        self.cache, self.settings, self.engine = cache, settings, engine

    @staticmethod
    def profiles() -> list[ProfileOut]:
        out = [ProfileOut(key=k, title=v["title"], bicycle_type=v["bicycle_type"]) for k, v in PROFILES.items()]
        # Пешеходный режим не входит в велопрофили раздела 5.3, но доступен в редакторе маршрутов.
        out.append(ProfileOut(key=PEDESTRIAN_PROFILE, title="Пеший", bicycle_type=""))
        return out

    async def route(self, req: RouteRequest) -> RouteResponse:
        if len(req.points) > MAX_WAYPOINTS:
            raise AppError("too_many_waypoints", f"Максимум {MAX_WAYPOINTS} опорных точек", errors=[
                {"field": "points", "code": "too_many_waypoints", "message": f"Передано {len(req.points)}, максимум {MAX_WAYPOINTS}"}])
        pts = [(p.lat, p.lon) for p in req.points]
        check_bounds(pts, self.settings.routing_bbox)
        key = cache_key(pts, req.profile)
        hit = await self.cache.get_json(key)
        if hit is not None and hit.get("elevation") is not None:
            ROUTING_CACHE.labels("hit").inc()
            return RouteResponse(**{**hit, "cached": True})
        # Старые записи без высот (Valhalla без SRTM) не переиспользуем — пересчитываем с fallback
        ROUTING_CACHE.labels("miss").inc()
        try:
            result = await self.engine.route(pts, req.profile)
        except RoutingPathNotFound as exc:
            # 4xx от Valhalla = точка не рядом с дорогой / нет пути. Это ошибка запроса (422),
            # а не поломка сервиса: клиент НЕ должен переключаться на прямые линии.
            raise AppError("validation_error", "Не удалось проложить маршрут через выбранную точку — поставьте её ближе к дороге.",
                           errors=[{"field": "points", "code": "no_route_near_point", "message": str(exc)[:200]}]) from exc
        except RoutingUnavailable as exc:
            raise AppError("routing_unavailable", "Сервис маршрутизации недоступен. Режим «прямые линии» доступен на клиенте.") from exc
        elevation = await self._elevation(result.coordinates)
        out = RouteResponse(coordinates=[(lon, lat) for lat, lon in result.coordinates], distance_km=round(result.distance_km, 2), elevation=elevation)
        await self.cache.set_json(key, out.model_dump(mode="json"), self.settings.routing_cache_ttl_s)
        return out

    async def _elevation(self, coords: list[tuple[float, float]]) -> ElevationBlock | None:
        """Высоты: сначала Valhalla (SRTM), при ошибке/пустом ответе — Open-Meteo Elevation API."""
        points = [TrackPoint(lat, lon, None) for lat, lon in coords]
        idx = height_sample_indices(len(points), HEIGHT_POINTS)
        sample = [coords[i] for i in idx]
        heights: list[float | None] | None = None
        try:
            heights = await self.engine.heights(sample)
        except (RoutingUnavailable, RoutingPathNotFound):
            heights = None
        if not heights or all(h is None for h in heights):
            try:
                heights = await get_weather_provider().fetch_elevation(sample)
            except (WeatherUnavailable, ValueError):
                return None
        ext = [(i, h) for i, h in zip(idx, heights, strict=True) if h is not None]
        if not ext:
            return None
        a = await asyncio.to_thread(analyze_track, points, external_ele=ext)
        return ElevationBlock(ascent_m=a.ascent_m, descent_m=a.descent_m, ele_min_m=a.ele_min_m, ele_max_m=a.ele_max_m,
                              max_grade_pct=a.max_grade_pct, profile=a.profile, grades_100m=a.grades_100m)

    async def match(self, req: MatchRequest) -> MatchResponse:
        coords = [(lat, lon) for lon, lat in req.coordinates]
        step = max(1, len(coords) // 300)
        check_bounds(coords[::step] + [coords[-1]], self.settings.routing_bbox)
        simplified = await asyncio.to_thread(douglas_peucker, coords, 5.0)
        try:
            res = await self.engine.match(simplified, req.profile)
        except (RoutingUnavailable, RoutingPathNotFound) as exc:
            raise AppError("routing_unavailable", "Сервис привязки к дорогам недоступен") from exc
        return MatchResponse(surface_breakdown=res.surface_breakdown, coverage=res.coverage)


