from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints


class ReasonIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=1000)]


class OptionalReasonIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None


class ModerationOut(BaseModel):
    id: UUID
    status: str


class OrganizerApplicationIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    motivation: Annotated[str, StringConstraints(strip_whitespace=True, min_length=20, max_length=2000)]


class OrganizerApplicationOut(BaseModel):
    id: UUID
    user_id: UUID
    motivation: str
    status: Literal["pending", "approved", "rejected"]
    reviewed_by: UUID | None = None
    reviewed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class ApplicationApplicant(BaseModel):
    id: UUID
    email: str
    last_name: str
    first_name: str
    city: str | None = None


class OrganizerApplicationAdminOut(OrganizerApplicationOut):
    user: ApplicationApplicant


class AuditLogOut(BaseModel):
    id: int
    actor_id: UUID | None = None
    actor_name: str | None = None
    actor_email: str | None = None
    action: str
    entity_type: str
    entity_id: UUID | None = None
    data: dict[str, Any] = Field(default_factory=dict)
    ip: str | None = None
    created_at: datetime
