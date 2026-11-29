from __future__ import annotations

import json
import uuid
from decimal import Decimal
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

ROUTE_COLS = """r.id, r.created_by, r.name, r.source, r.distance_km, r.ascent_m, r.descent_m, r.ele_min_m, r.ele_max_m,
       r.max_grade_pct, r.elevation_source, r.surface_breakdown, r.routing_profile, r.waypoints, r.previous_route_id,
       r.gpx_file_id, r.created_at"""


def linestring_wkt(coords_lonlat: list[tuple[float, float]]) -> str:
    return "LINESTRING(" + ",".join(f"{lon:.6f} {lat:.6f}" for lon, lat in coords_lonlat) + ")"


def _j(value: Any) -> str | None:
    return None if value is None else json.dumps(value, ensure_ascii=False)


class RouteRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def insert(self, *, route_id: uuid.UUID, created_by: uuid.UUID, name: str, source: str,
                     coords_lonlat: list[tuple[float, float]], preview_lonlat: list[tuple[float, float]], a: Any,
                     surface: dict[str, float] | None, routing_profile: dict[str, Any] | None,
                     waypoints: list[dict[str, Any]] | None, gpx_file_id: uuid.UUID | None,
                     previous_route_id: uuid.UUID | None) -> None:
        await self.session.execute(text("""
            INSERT INTO routes (id, created_by, name, source, geometry, geometry_preview, distance_km, ascent_m, descent_m,
                                ele_min_m, ele_max_m, elevation_profile, grades_100m, max_grade_pct, surface_breakdown,
                                elevation_source, routing_profile, waypoints, gpx_file_id, previous_route_id)
            VALUES (:id, :by, :name, :source, ST_GeomFromText(:wkt, 4326), ST_GeomFromText(:wkt_prev, 4326),
                    :dist, :asc, :desc, :emin, :emax, CAST(:profile AS jsonb), CAST(:grades AS jsonb), :maxg,
                    CAST(:surface AS jsonb), :esrc, CAST(:rp AS jsonb), CAST(:wp AS jsonb), :gpx, :prev)"""), {
            "id": route_id, "by": created_by, "name": name, "source": source,
            "wkt": linestring_wkt(coords_lonlat), "wkt_prev": linestring_wkt(preview_lonlat),
            "dist": Decimal(str(a.distance_km)), "asc": a.ascent_m, "desc": a.descent_m, "emin": a.ele_min_m, "emax": a.ele_max_m,
            "profile": json.dumps(a.profile), "grades": json.dumps(a.grades_100m),
            "maxg": None if a.max_grade_pct is None else Decimal(str(a.max_grade_pct)),
            "surface": _j(surface), "esrc": a.elevation_source, "rp": _j(routing_profile), "wp": _j(waypoints),
            "gpx": gpx_file_id, "prev": previous_route_id})

    async def insert_points(self, route_id: uuid.UUID, points: list[dict[str, Any]]) -> None:
        for p in points:
            await self.session.execute(text("""
                INSERT INTO route_points (route_id, kind, name, location, distance_km, open_offset_min, close_offset_min)
                VALUES (:rid, :kind, :name, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326), :km, :o, :c)"""), {
                "rid": route_id, "kind": p["kind"], "name": p["name"], "lon": p["lon"], "lat": p["lat"],
                "km": None if p.get("distance_km") is None else Decimal(str(p["distance_km"])),
                "o": p.get("open_offset_min"), "c": p.get("close_offset_min")})

    async def get(self, route_id: uuid.UUID) -> dict[str, Any] | None:
        row = (await self.session.execute(text(f"SELECT {ROUTE_COLS} FROM routes r WHERE r.id = :id"), {"id": route_id})).mappings().first()  # noqa: S608
        return dict(row) if row else None

    async def points(self, route_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = await self.session.execute(text("""
            SELECT id, kind, name, ST_X(location) AS lon, ST_Y(location) AS lat, distance_km, open_offset_min, close_offset_min
              FROM route_points WHERE route_id = :id ORDER BY distance_km NULLS LAST, name"""), {"id": route_id})
        return [dict(r) for r in rows.mappings()]

    async def geometry(self, route_id: uuid.UUID, *, preview: bool) -> dict[str, Any] | None:
        col = "geometry_preview" if preview else "geometry"
        row = (await self.session.execute(text(f"SELECT ST_AsGeoJSON({col}, 6) AS g FROM routes WHERE id = :id"), {"id": route_id})).first()  # noqa: S608
        return json.loads(row[0]) if row else None

    async def elevation(self, route_id: uuid.UUID) -> dict[str, Any] | None:
        row = (await self.session.execute(text("""
            SELECT elevation_profile, grades_100m, max_grade_pct, ascent_m, descent_m, elevation_source
              FROM routes WHERE id = :id"""), {"id": route_id})).mappings().first()
        return dict(row) if row else None

    async def visibility(self, route_id: uuid.UUID) -> dict[str, Any] | None:
        row = (await self.session.execute(text("""
            SELECT r.created_by,
                   EXISTS (SELECT 1 FROM event_distances d JOIN events e ON e.id = d.event_id
                            WHERE d.route_id = r.id AND e.status IN ('published', 'completed', 'cancelled')) AS is_public,
                   ARRAY(SELECT DISTINCT e.organizer_id FROM event_distances d JOIN events e ON e.id = d.event_id
                          WHERE d.route_id = r.id) AS organizers,
                   ARRAY(SELECT DISTINCT c.user_id FROM event_collaborators c JOIN event_distances d ON d.event_id = c.event_id
                          WHERE d.route_id = r.id) AS collaborators
              FROM routes r WHERE r.id = :id"""), {"id": route_id})).mappings().first()
        return dict(row) if row else None

    async def list_for_user(self, user_id: uuid.UUID, cursor: tuple[str, str] | None, limit: int) -> list[dict[str, Any]]:
        where, params = "r.created_by = :u", {"u": user_id, "lim": limit + 1}
        if cursor:
            where += " AND (r.created_at, r.id) < (CAST(:c_ts AS timestamptz), CAST(:c_id AS uuid))"
            params["c_ts"], params["c_id"] = cursor
        rows = await self.session.execute(text(f"""
            SELECT r.id, r.name, r.source, r.distance_km, r.ascent_m, r.previous_route_id, r.created_at,
                   (SELECT count(DISTINCT d.event_id) FROM event_distances d WHERE d.route_id = r.id) AS used_in_events
              FROM routes r WHERE {where} ORDER BY r.created_at DESC, r.id DESC LIMIT :lim"""), params)  # noqa: S608
        return [dict(r) for r in rows.mappings()]
