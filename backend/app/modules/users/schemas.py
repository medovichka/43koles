from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
OptName = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]
Gender = Literal["m", "f"]
Role = Literal["athlete", "organizer", "admin"]


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    email: EmailStr
    last_name: str
    first_name: str
    middle_name: str | None = None
    city: str | None = None
    birth_year: int | None = None
    gender: Gender | None = None
    role: Role
    email_verified: bool
    vk_linked: bool
    avatar_url: str | None = None
    profile_public: bool
    created_at: datetime


class UserUpdate(BaseModel):
    """PATCH: поля, не переданные клиентом, не меняются (exclude_unset)."""
    model_config = ConfigDict(extra="forbid")
    last_name: Name | None = None
    first_name: Name | None = None
    middle_name: OptName | None = None
    city: OptName | None = None
    birth_year: int | None = Field(default=None, ge=1900, le=2100)
    gender: Gender | None = None
    profile_public: bool | None = None


class DeleteAccountIn(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    anonymize_results: bool = False


class AdminUserOut(UserOut):
    blocked_at: datetime | None = None
    deleted_at: datetime | None = None


# Роли, которые администратор может назначать из веб-интерфейса: администраторов создают только из CLI,
# поэтому роль admin недоступна ни при создании, ни при смене роли через API.
AssignableRole = Literal["athlete", "organizer"]


class AdminUserCreate(BaseModel):
    """Создание аккаунта администратором: по умолчанию организатор."""
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    last_name: Name
    first_name: Name
    middle_name: OptName | None = None
    city: OptName | None = None
    role: AssignableRole = "organizer"


class AdminUserUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: AssignableRole | None = None   # роль admin из API назначать нельзя
    blocked: bool | None = None


class StatsTotals(BaseModel):
    starts: int = 0
    finishes: int = 0
    total_km: float = 0.0
    total_ascent_m: int = 0
    avg_distance_km: float | None = None


class StatsYear(StatsTotals):
    season_year: int


class StatsDiscipline(StatsTotals):
    discipline_id: str
    title: str


class StatsMonth(BaseModel):
    month: int
    starts: int
    finishes: int
    km: float


class StatsOut(BaseModel):
    year: int | None
    totals: StatsTotals
    starts_per_month: float
    monthly: list[StatsMonth]
    by_year: list[StatsYear]
    by_discipline: list[StatsDiscipline]
