from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

PointKind = Literal["checkpoint", "feed", "water", "danger", "poi"]
Name200 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
MAX_TRACK_POINTS = 200_000


class RoutePointIn(BaseModel):
    kind: PointKind
    name: Name200
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class RoutePointOut(BaseModel):
    id: UUID
    kind: PointKind
    name: str
    lat: float
    lon: float
    distance_km: float | None = None
    open_offset_min: int | None = None
    close_offset_min: int | None = None


class RouteSaveIn(BaseModel):
    """Маршрут из редактора. Метрики (длина, набор, профиль, км точек) сервер всегда пересчитывает сам."""
    model_config = ConfigDict(extra="forbid")
    name: Name200
    source: Literal["valhalla", "manual"]
    coordinates: list[tuple[float, float]] = Field(min_length=2, max_length=MAX_TRACK_POINTS, description="[[lon, lat], ...]")
    routing_profile: dict[str, Any] | None = None
    waypoints: list[dict[str, float]] | None = Field(default=None, max_length=500, description="Опорные точки редактора [{lat, lon}]")
    points: list[RoutePointIn] = Field(default_factory=list, max_length=300)
    previous_route_id: UUID | None = None
    compute_acp: bool = False
    compute_surface: bool | None = None


class RouteOut(BaseModel):
    id: UUID
    name: str
    source: str
    distance_km: float
    ascent_m: int
    descent_m: int
    ele_min_m: int | None = None
    ele_max_m: int | None = None
    max_grade_pct: float | None = None
    elevation_source: str | None = None
    surface_breakdown: dict[str, float] | None = None
    routing_profile: dict[str, Any] | None = None
    previous_route_id: UUID | None = None
    created_at: datetime
    points: list[RoutePointOut] = Field(default_factory=list)
    waypoints: list[dict[str, Any]] | None = None   # опорные точки маршрута для карты
    gpx_url: str


class CandidatePoint(BaseModel):
    name: str
    lat: float
    lon: float
    distance_km: float
    off_track_m: float


class GpxUploadOut(RouteOut):
    candidate_points: list[CandidatePoint] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class RouteListItem(BaseModel):
    id: UUID
    name: str
    source: str
    distance_km: float
    ascent_m: int
    previous_route_id: UUID | None = None
    created_at: datetime
    used_in_events: int = 0


class ElevationOut(BaseModel):
    profile: list[list[float]]
    grades_100m: list[float]
    max_grade_pct: float | None
    ascent_m: int
    descent_m: int
    elevation_source: str | None


class AcpIn(BaseModel):
    total_km: float = Field(gt=0, le=1500)
    controls_km: list[float] = Field(min_length=1, max_length=100)


class AcpWindowOut(BaseModel):
    distance_km: float
    open_offset_min: int
    close_offset_min: int
    open_label: str
    close_label: str


class AcpOut(BaseModel):
    brevet_class_km: int | None
    windows: list[AcpWindowOut]
