from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

Profile = Literal["road", "gravel", "mtb", "urban", "pedestrian"]


class LatLonIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class ProfileOut(BaseModel):
    key: str
    title: str
    bicycle_type: str


class RouteRequest(BaseModel):
    points: list[LatLonIn] = Field(min_length=2, description="От 2 до 25 опорных точек")
    profile: Profile = "road"


class ElevationBlock(BaseModel):
    ascent_m: int
    descent_m: int
    ele_min_m: int | None
    ele_max_m: int | None
    max_grade_pct: float | None
    profile: list[list[float]]
    grades_100m: list[float] = Field(default_factory=list)


class RouteResponse(BaseModel):
    coordinates: list[tuple[float, float]] = Field(description="[[lon, lat], ...]")
    distance_km: float
    elevation: ElevationBlock | None = None
    cached: bool = False


class MatchRequest(BaseModel):
    coordinates: list[tuple[float, float]] = Field(min_length=2, max_length=200_000, description="[[lon, lat], ...]")
    profile: Profile = "road"


class MatchResponse(BaseModel):
    surface_breakdown: dict[str, float]
    coverage: float
    extra: dict[str, Any] = Field(default_factory=dict)
