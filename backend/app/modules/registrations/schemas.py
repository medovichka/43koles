from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints


class RegistrationIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    distance_id: UUID
    waiver_accepted: bool = Field(description="Должно быть true: принятие регламента и дисклеймера")
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None


class RegistrationOut(BaseModel):
    id: UUID
    event_id: UUID
    distance_id: UUID
    status: Literal["pending", "confirmed", "waitlist", "cancelled", "rejected"]
    bib_number: int | None = None
    note: str | None = None
    created_at: datetime
    status_changed_at: datetime


class EventBrief(BaseModel):
    id: UUID
    slug: str
    title: str
    start_at: datetime
    end_at: datetime
    timezone: str
    status: str
    phase: str


class MyRegistrationItem(RegistrationOut):
    event: EventBrief
    distance_title: str
    waitlist_position: int | None = None


class RegistrationPatch(BaseModel):
    """Решение организатора. Поля, не переданные клиентом, не меняются."""
    model_config = ConfigDict(extra="forbid")
    status: Literal["confirmed", "rejected"] | None = None
    bib_number: int | None = Field(default=None, ge=1, le=99999)
    reason: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None


class ParticipantUser(BaseModel):
    id: UUID
    last_name: str
    first_name: str
    middle_name: str | None = None
    email: str
    city: str | None = None
    birth_year: int | None = None
    gender: str | None = None
    vk_linked: bool = False


class OrganizerRegistrationItem(BaseModel):
    id: UUID
    event_id: UUID
    distance_id: UUID
    distance_title: str
    status: str
    bib_number: int | None
    note: str | None
    waiver_accepted_at: datetime | None
    created_at: datetime
    status_changed_at: datetime
    user: ParticipantUser


class ParticipantItem(BaseModel):
    """Публичный стартовый список. Скрытые профили (profile_public=false) показываются без ФИО."""
    distance_id: UUID
    distance_title: str
    bib_number: int | None = None
    name: str | None = None
    city: str | None = None
    hidden: bool = False


class ParticipantsOut(BaseModel):
    total_confirmed: int
    total_waitlist: int
    items: list[ParticipantItem]
    next_cursor: str | None = None
    has_more: bool = False


class CalendarLinkOut(BaseModel):
    url: str
