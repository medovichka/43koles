"""Маршруты: загрузка GPX, сохранение маршрута редактора, чтение метрик/GeoJSON/профиля/GPX.

Все метрики пересчитываются на сервере в чистом ядре geo/ (клиентским значениям не доверяем).
Маршруты неизменяемы: правка = новая ревизия (previous_route_id).
"""
from __future__ import annotations

import asyncio
import logging
import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError, not_found, validation_error
from app.core.pagination import decode_cursor, encode_cursor
from app.core.principal import Principal
from app.core.text import clean_str
from app.geo import brevet
from app.geo.analysis import TrackAnalysis, analyze_track, height_sample_indices, needs_external_elevation
from app.geo.gpx import GeoError, TrackPoint, clean_points, parse_gpx, to_gpx_xml
from app.geo.locate import locate_on_track
from app.geo.simplify import douglas_peucker
from app.integrations.open_meteo import WeatherUnavailable, get_weather_provider
from app.integrations.valhalla import RoutingEngine, RoutingPathNotFound, RoutingUnavailable
from app.modules.files.service import FileService
from app.modules.routes import policies
from app.modules.routes.repository import RouteRepository
from app.modules.routes.schemas import (
    AcpIn, AcpOut, AcpWindowOut, CandidatePoint, ElevationOut, GpxUploadOut, RouteListItem, RouteOut, RoutePointOut, RouteSaveIn,
)

log = logging.getLogger(__name__)


def geo_error_to_app(exc: GeoError) -> AppError:
    extra = {k: v for k, v in exc.details.items()}
    return AppError(exc.code, exc.message, extra=extra, errors=[{"field": "file", "code": exc.code, "message": exc.message, **extra}])


class RoutesService:
    def __init__(self, session: AsyncSession, settings: Settings, files: FileService, engine: RoutingEngine) -> None:
        self.session, self.settings, self.files, self.engine = session, settings, files, engine
        self.repo = RouteRepository(session)

    # ───────────────────────── вспомогательное ─────────────────────────
    async def _external_elevation(self, points: list[TrackPoint], warnings: list[str]) -> list[tuple[int, float]] | None:
        """Высоты у Valhalla (SRTM), если в треке < 90% точек с <ele>. Недоступность — деградация, не ошибка."""
        if not needs_external_elevation(points):
            return None
        idx = height_sample_indices(len(points))
        sample = [(points[i].lat, points[i].lon) for i in idx]
        heights: list[float | None] | None = None
        try:
            heights = await self.engine.heights(sample)
        except (RoutingUnavailable, RoutingPathNotFound) as exc:
            log.warning("elevation_unavailable", extra={"error": str(exc)})
        if not heights or all(h is None for h in heights):
            # Valhalla без SRTM (build_elevation не включён) — резервный источник высот
            try:
                heights = await get_weather_provider().fetch_elevation(sample)
            except (WeatherUnavailable, ValueError) as exc:
                log.warning("elevation_fallback_unavailable", extra={"error": str(exc)})
                warnings.append("elevation_unavailable")
                return None
        return [(i, h) for i, h in zip(idx, heights, strict=True) if h is not None]

    async def _surface(self, points: list[TrackPoint], profile: str, warnings: list[str]) -> dict[str, float] | None:
        coords = douglas_peucker([(p.lat, p.lon) for p in points], 5.0)
        try:
            result = await self.engine.match(coords, profile)
        except (RoutingUnavailable, RoutingPathNotFound) as exc:
            log.warning("surface_unavailable", extra={"error": str(exc)})
            warnings.append("surface_unavailable")
            return None
        return result.surface_breakdown if result.coverage > 0 else None

    @staticmethod
    def _points_with_km(a: TrackAnalysis, points: list[TrackPoint], pts_in: list[Any], compute_acp: bool) -> list[dict[str, Any]]:
        coords = [(p.lat, p.lon) for p in points]
        out: list[dict[str, Any]] = []
        for p in pts_in:
            loc = locate_on_track(coords, a.cumulative_km, p.lat, p.lon)
            out.append({"kind": p.kind, "name": p.name, "lat": p.lat, "lon": p.lon, "distance_km": loc.distance_km,
                        "off_track_m": loc.off_track_m})
        out.sort(key=lambda x: x["distance_km"])
        if compute_acp:
            cps = [o for o in out if o["kind"] == "checkpoint"]
            for o, w in zip(cps, brevet.compute_windows([c["distance_km"] for c in cps], a.distance_km), strict=True):
                o["open_offset_min"], o["close_offset_min"] = w.open_offset_min, w.close_offset_min
        return out

    def _to_out(self, row: dict[str, Any], points: list[dict[str, Any]], principal: Principal | None) -> RouteOut:
        return RouteOut(
            id=row["id"], name=row["name"], source=row["source"], distance_km=float(row["distance_km"]), ascent_m=row["ascent_m"],
            descent_m=row["descent_m"], ele_min_m=row["ele_min_m"], ele_max_m=row["ele_max_m"],
            max_grade_pct=None if row["max_grade_pct"] is None else float(row["max_grade_pct"]),
            elevation_source=row["elevation_source"], surface_breakdown=row["surface_breakdown"],
            routing_profile=row["routing_profile"], previous_route_id=row["previous_route_id"], created_at=row["created_at"],
            points=[RoutePointOut(id=p["id"], kind=p["kind"], name=p["name"], lat=p["lat"], lon=p["lon"],
                                  distance_km=None if p["distance_km"] is None else float(p["distance_km"]),
                                  open_offset_min=p["open_offset_min"], close_offset_min=p["close_offset_min"]) for p in points],
            waypoints=row["waypoints"] if policies.can_see_waypoints(principal, row["created_by"]) else None,
            gpx_url=f"/api/v1/routes/{row['id']}/gpx")

    async def _check_revision(self, principal: Principal, previous_route_id: uuid.UUID | None) -> None:
        if previous_route_id is None:
            return
        prev = await self.repo.get(previous_route_id)
        if prev is None or not policies.can_revise_route(principal, prev["created_by"]):
            raise not_found("Предыдущая ревизия маршрута")   # чужой объект неотличим от несуществующего

    # ───────────────────────── создание ─────────────────────────
    async def create_from_gpx(self, principal: Principal, raw: bytes, filename: str | None, *, name: str | None,
                              snap_to_roads: bool, previous_route_id: uuid.UUID | None = None) -> GpxUploadOut:
        await self._check_revision(principal, previous_route_id)
        file_rec = await self.files.store_gpx(principal.id, raw, filename)
        try:
            parsed = await asyncio.to_thread(parse_gpx, raw, max_bytes=self.settings.max_gpx_bytes)
            points = await asyncio.to_thread(clean_points, parsed.points)
        except GeoError as exc:
            raise geo_error_to_app(exc) from exc
        warnings: list[str] = []
        external = await self._external_elevation(points, warnings)
        analysis = await asyncio.to_thread(analyze_track, points, external_ele=external)
        surface = await self._surface(points, "road", warnings) if snap_to_roads else None
        route_name = clean_str(name) or parsed.name or (filename or "Маршрут").rsplit(".", 1)[0][:200] or "Маршрут"
        route_id = uuid.uuid4()
        coords_lonlat = [(p.lon, p.lat) for p in points]
        await self.repo.insert(
            route_id=route_id, created_by=principal.id, name=route_name, source="gpx", coords_lonlat=coords_lonlat,
            preview_lonlat=[(lon, lat) for lat, lon in analysis.preview], a=analysis, surface=surface, routing_profile=None,
            waypoints=None, gpx_file_id=file_rec.id, previous_route_id=previous_route_id)
        candidates: list[CandidatePoint] = []
        for w in parsed.waypoints[:300]:
            loc = locate_on_track([(p.lat, p.lon) for p in points], analysis.cumulative_km, w.lat, w.lon)
            candidates.append(CandidatePoint(name=w.name or "Точка", lat=w.lat, lon=w.lon, distance_km=loc.distance_km, off_track_m=loc.off_track_m))
        await self.session.commit()
        out = self._to_out((await self.repo.get(route_id)) or {}, [], principal)  # type: ignore[arg-type]
        return GpxUploadOut(**out.model_dump(), candidate_points=candidates, warnings=warnings)

    async def save_route(self, principal: Principal, data: RouteSaveIn) -> RouteOut:
        await self._check_revision(principal, data.previous_route_id)
        west, south, east, north = self.settings.routing_bbox
        raw_points: list[TrackPoint] = []
        for i, (lon, lat) in enumerate(data.coordinates):
            if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                raise validation_error(f"coordinates.{i}", "Координаты вне границ WGS-84")
            raw_points.append(TrackPoint(lat, lon, None))
        try:   # для редактора «скачок» допустим (прямые линии между опорными точками), дубликаты удаляем
            points = await asyncio.to_thread(clean_points, raw_points, jump_km=float("inf"))
        except GeoError as exc:
            raise geo_error_to_app(exc) from exc
        if not all(west <= p.lon <= east and south <= p.lat <= north for p in points[:: max(1, len(points) // 200)]):
            raise AppError("route_out_of_bounds", "Маршрут выходит за обслуживаемую область")
        warnings: list[str] = []
        external = await self._external_elevation(points, warnings)
        analysis = await asyncio.to_thread(analyze_track, points, external_ele=external)
        want_surface = data.compute_surface if data.compute_surface is not None else data.source == "valhalla"
        profile_key = str((data.routing_profile or {}).get("profile", "road"))
        surface = await self._surface(points, profile_key if profile_key in ("road", "gravel", "mtb", "urban") else "road",
                                      warnings) if want_surface else None
        route_id = uuid.uuid4()
        await self.repo.insert(
            route_id=route_id, created_by=principal.id, name=data.name, source=data.source,
            coords_lonlat=[(p.lon, p.lat) for p in points], preview_lonlat=[(lon, lat) for lat, lon in analysis.preview],
            a=analysis, surface=surface, routing_profile=data.routing_profile, waypoints=data.waypoints, gpx_file_id=None,
            previous_route_id=data.previous_route_id)
        pts = self._points_with_km(analysis, points, data.points, data.compute_acp)
        await self.repo.insert_points(route_id, pts)
        await self.session.commit()
        row = await self.repo.get(route_id)
        return self._to_out(row, await self.repo.points(route_id), principal)  # type: ignore[arg-type]

    # ───────────────────────── чтение ─────────────────────────
    async def _visible_or_404(self, route_id: uuid.UUID, principal: Principal | None) -> bool:
        """Возвращает is_public; 404 — если маршрута нет или он недоступен (не раскрываем существование)."""
        vis = await self.repo.visibility(route_id)
        if vis is None or not policies.can_view_route(principal, vis):
            raise not_found("Маршрут")
        return bool(vis["is_public"])

    async def get(self, route_id: uuid.UUID, principal: Principal | None) -> tuple[RouteOut, bool]:
        is_public = await self._visible_or_404(route_id, principal)
        row = await self.repo.get(route_id)
        if row is None:
            raise not_found("Маршрут")
        return self._to_out(row, await self.repo.points(route_id), principal), is_public

    async def geojson(self, route_id: uuid.UUID, principal: Principal | None, *, detail: str) -> tuple[dict[str, Any], bool]:
        is_public = await self._visible_or_404(route_id, principal)
        geom = await self.repo.geometry(route_id, preview=detail == "preview")
        points = await self.repo.points(route_id)
        features: list[dict[str, Any]] = [{"type": "Feature", "id": str(route_id), "properties": {"kind": "track"}, "geometry": geom}]
        for p in points:
            features.append({"type": "Feature", "id": str(p["id"]), "geometry": {"type": "Point", "coordinates": [p["lon"], p["lat"]]},
                             "properties": {"kind": p["kind"], "name": p["name"],
                                            "distance_km": None if p["distance_km"] is None else float(p["distance_km"]),
                                            "open_offset_min": p["open_offset_min"], "close_offset_min": p["close_offset_min"]}})
        return {"type": "FeatureCollection", "features": features}, is_public

    async def elevation(self, route_id: uuid.UUID, principal: Principal | None) -> tuple[ElevationOut, bool]:
        is_public = await self._visible_or_404(route_id, principal)
        row = await self.repo.elevation(route_id)
        if row is None:
            raise not_found("Маршрут")
        return ElevationOut(
            profile=row["elevation_profile"], grades_100m=row["grades_100m"],
            max_grade_pct=None if row["max_grade_pct"] is None else float(row["max_grade_pct"]), ascent_m=row["ascent_m"],
            descent_m=row["descent_m"], elevation_source=row["elevation_source"]), is_public

    async def gpx(self, route_id: uuid.UUID, principal: Principal | None) -> tuple[bytes, str, bool]:
        """Оригинальный файл (для маршрутов из GPX) либо генерация на лету из geometry + профиля + route_points."""
        is_public = await self._visible_or_404(route_id, principal)
        row = await self.repo.get(route_id)
        if row is None:
            raise not_found("Маршрут")
        filename = f"route-{route_id}.gpx"
        if row["gpx_file_id"]:
            rec = await self.files.repo.get(row["gpx_file_id"])
            if rec is not None:
                return await self.files.read(rec), filename, is_public
        geom = await self.repo.geometry(route_id, preview=False)
        coords = [(c[1], c[0]) for c in (geom or {}).get("coordinates", [])]
        elev = await self.repo.elevation(route_id)
        profile = (elev or {}).get("elevation_profile") or []
        from app.geo.haversine import cumulative_km

        cum = cumulative_km(coords) if coords else []
        points = [(lat, lon, _ele_at(profile, d)) for (lat, lon), d in zip(coords, cum, strict=True)]
        waypoints = [(p["lat"], p["lon"], p["name"], p["kind"]) for p in await self.repo.points(route_id)]
        return to_gpx_xml(row["name"], points, waypoints), filename, is_public

    async def list_mine(self, principal: Principal, cursor: str | None, limit: int) -> tuple[list[RouteListItem], str | None, bool]:
        cur = decode_cursor(cursor, 2)
        rows = await self.repo.list_for_user(principal.id, tuple(cur) if cur else None, limit)  # type: ignore[arg-type]
        has_more = len(rows) > limit
        rows = rows[:limit]
        items = [RouteListItem(id=r["id"], name=r["name"], source=r["source"], distance_km=float(r["distance_km"]), ascent_m=r["ascent_m"],
                               previous_route_id=r["previous_route_id"], created_at=r["created_at"], used_in_events=r["used_in_events"]) for r in rows]
        nxt = encode_cursor([rows[-1]["created_at"].isoformat(), str(rows[-1]["id"])]) if has_more and rows else None
        return items, nxt, has_more

    @staticmethod
    def acp(data: AcpIn) -> AcpOut:
        windows = brevet.compute_windows(sorted(data.controls_km), data.total_km)
        return AcpOut(
            brevet_class_km=brevet.nominal_distance(data.total_km),
            windows=[AcpWindowOut(distance_km=w.distance_km, open_offset_min=w.open_offset_min, close_offset_min=w.close_offset_min,
                                  open_label=brevet.format_offset(w.open_offset_min), close_label=brevet.format_offset(w.close_offset_min))
                     for w in windows])


def _ele_at(profile: list[list[float]], km: float) -> float | None:
    """Линейная интерполяция высоты по сохранённому профилю [[km, ele], ...]."""
    if not profile:
        return None
    import bisect

    xs = [p[0] for p in profile]
    i = bisect.bisect_left(xs, km)
    if i <= 0:
        return profile[0][1]
    if i >= len(profile):
        return profile[-1][1]
    (x0, y0), (x1, y1) = profile[i - 1], profile[i]
    return y1 if x1 == x0 else y0 + (y1 - y0) * (km - x0) / (x1 - x0)
