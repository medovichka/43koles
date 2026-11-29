from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import AwareDatetime, BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200)]
Url = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500, pattern=r"^https?://\S+$")]
RegistrationMode = Literal["auto", "manual", "external", "open"]
Phase = Literal["registration_soon", "registration_open", "registration_closed", "in_progress", "finished", "cancelled"]


class LatLon(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class Ref(BaseModel):
    code: str
    title: str
    color_token: str | None = None
    result_kind: str | None = None
    supports_checkpoints: bool | None = None


class RouteSummary(BaseModel):
    route_id: UUID
    distance_km: float
    ascent_m: int
    descent_m: int
    surface_breakdown: dict[str, float] | None = None
    elevation_source: str | None = None


class DistanceOut(BaseModel):
    id: UUID
    title: str
    capacity: int | None
    registered_count: int
    free_slots: int | None
    start_at: datetime | None
    time_limit_minutes: int | None
    sort_order: int
    route_id: UUID | None
    route_summary: RouteSummary | None = None


class MyRegistration(BaseModel):
    id: UUID
    status: str
    distance_id: UUID
    bib_number: int | None = None


class EventCard(BaseModel):
    id: UUID
    slug: str
    title: str
    summary: str | None
    discipline: Ref
    format: Ref
    status: str
    phase: Phase
    start_at: datetime
    end_at: datetime
    timezone: str
    start_point: LatLon | None
    start_point_name: str | None
    start_address: str | None
    cover_url: str | None
    registration_mode: RegistrationMode
    registration_opens_at: datetime | None
    registration_deadline: datetime | None
    waitlist_enabled: bool
    external_url: str | None
    fee_note: str | None
    distances: list[DistanceOut]
    protocol_status: Literal["final", "preliminary", "pending"] | None = None
    weather_badge: dict[str, Any] | None = None
    my_registration_status: str | None = None
    is_favorite: bool = False


class OrganizerRef(BaseModel):
    id: UUID
    name: str
    city: str | None = None


class EventDetail(EventCard):
    description_html: str
    organizer: OrganizerRef
    has_results: bool
    protocol_pending: bool
    my_registration: MyRegistration | None = None
    announcements_count: int = 0


class RegistrationCounters(BaseModel):
    pending: int = 0
    confirmed: int = 0
    waitlist: int = 0


class OrganizerEventOut(EventDetail):
    description_md: str
    rejection_reason: str | None = None
    cancel_reason: str | None = None
    counters: RegistrationCounters = Field(default_factory=RegistrationCounters)
    capabilities: list[str] = Field(default_factory=list)
    updated_at: datetime
    organizer_id: UUID


class OrganizerEventListItem(BaseModel):
    id: UUID
    slug: str
    title: str
    status: str
    phase: Phase
    discipline: Ref
    start_at: datetime
    end_at: datetime
    counters: RegistrationCounters
    my_role: Literal["owner", "co_organizer", "timer", "admin"]
    updated_at: datetime


# ───────────────────────── входные модели ─────────────────────────
class _EventFields(BaseModel):
    model_config = ConfigDict(extra="forbid")

    @field_validator("timezone", check_fields=False)
    @classmethod
    def _tz(cls, v: str | None) -> str | None:
        if v is None:
            return v
        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError, OSError) as exc:
            raise ValueError("Неизвестный часовой пояс IANA") from exc
        return v


class EventCreateIn(_EventFields):
    title: Title
    summary: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None
    description_md: Annotated[str, StringConstraints(max_length=20000)] = ""
    discipline_id: str
    format_id: str
    start_at: AwareDatetime
    end_at: AwareDatetime
    timezone: str = "Europe/Kirov"
    registration_mode: RegistrationMode = "auto"
    registration_opens_at: AwareDatetime | None = None
    registration_deadline: AwareDatetime | None = None
    waitlist_enabled: bool = False
    start_point: LatLon | None = None
    start_point_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None
    start_address: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None
    external_url: Url | None = None
    fee_note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None
    slug: Annotated[str, StringConstraints(max_length=120, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")] | None = None


class EventUpdateIn(_EventFields):
    """PATCH: передаются только изменяемые поля (exclude_unset)."""
    title: Title | None = None
    summary: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None
    description_md: Annotated[str, StringConstraints(max_length=20000)] | None = None
    discipline_id: str | None = None
    format_id: str | None = None
    start_at: AwareDatetime | None = None
    end_at: AwareDatetime | None = None
    timezone: str | None = None
    registration_mode: RegistrationMode | None = None
    registration_opens_at: AwareDatetime | None = None
    registration_deadline: AwareDatetime | None = None
    waitlist_enabled: bool | None = None
    start_point: LatLon | None = None
    start_point_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None
    start_address: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None
    external_url: Url | None = None
    fee_note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None


class DistanceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID | None = None
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    route_id: UUID | None = None
    capacity: int | None = Field(default=None, ge=1, le=100_000)
    start_at: AwareDatetime | None = None
    time_limit_minutes: int | None = Field(default=None, ge=1, le=14_400)


class CancelIn(BaseModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=1000)]


class AnnouncementIn(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    body_md: Annotated[str, StringConstraints(min_length=1, max_length=5000)]
    pinned: bool = False


class AnnouncementOut(BaseModel):
    id: UUID
    title: str
    body_html: str
    pinned: bool
    created_at: datetime


class CollaboratorIn(BaseModel):
    email: EmailStr
    role: Literal["co_organizer", "timer"]


class CollaboratorOut(BaseModel):
    user_id: UUID
    name: str
    email: str | None = None
    role: str


class MapOut(BaseModel):
    type: Literal["FeatureCollection"] = "FeatureCollection"
    features: list[dict[str, Any]]
    preview_routes: dict[str, Any] = Field(default_factory=dict)
    truncated: bool = False
