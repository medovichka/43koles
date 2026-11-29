from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field


class ResultRowOut(BaseModel):
    id: UUID
    distance_id: UUID
    rank_overall: int | None = None
    rank_gender: int | None = None
    participant_name: str
    bib_number: int | None = None
    gender: str | None = None
    category: str | None = None
    status: str
    finish_time_ms: int | None = None
    splits: list[dict[str, Any]] | None = None


class DistanceSummaryOut(BaseModel):
    id: UUID
    title: str
    distance_km: float | None = None
    finishers: int = 0


class ResultsOut(BaseModel):
    result_kind: Literal["ranked", "pass_fail", "participation"]
    protocol_status: Literal["final", "preliminary"] | None = None
    distances: list[DistanceSummaryOut]
    items: list[ResultRowOut]
    next_cursor: str | None = None
    has_more: bool = False


class ProtocolOut(BaseModel):
    id: UUID
    kind: Literal["final", "preliminary"]
    url: str | None = None
    published_at: datetime


class MyResultEvent(BaseModel):
    slug: str
    title: str
    start_at: datetime
    timezone: str


class MyResultItem(ResultRowOut):
    event: MyResultEvent
    distance_title: str


class PreviewMatch(BaseModel):
    registration_id: UUID
    name: str
    method: str
    score: float


class PreviewRow(BaseModel):
    row: int
    bib: int | None = None
    name: str
    distance: str | None = None
    distance_id: UUID | None = None
    gender: str | None = None
    category: str | None = None
    status: str
    finish_time_ms: int | None = None
    splits: list[dict[str, Any]] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    matched: PreviewMatch | None = None


class UnmatchedRegistration(BaseModel):
    registration_id: UUID
    name: str
    bib: int | None = None
    distance_id: UUID
    distance_title: str


class PreviewSummary(BaseModel):
    total: int
    matched: int
    unmatched: int
    with_errors: int
    finished: int


class PreviewOut(BaseModel):
    preview_id: UUID
    filename: str | None
    result_kind: str
    summary: PreviewSummary
    rows: list[PreviewRow]
    distances: list[dict[str, Any]]
    unmatched_registrations: list[UnmatchedRegistration]
    unknown_columns: list[str] = Field(default_factory=list)


class OverrideIn(BaseModel):
    row: int = Field(ge=1)
    registration_id: UUID | None = None
    distance_id: UUID | None = None
    unlink: bool = Field(default=False, description="true — не связывать строку ни с какой заявкой")


class ResultsCommitIn(BaseModel):
    preview_id: UUID
    kind: Literal["preliminary", "final"]
    overrides: list[OverrideIn] = Field(default_factory=list, max_length=5000)
    mark_missing_as_dns: bool = Field(default=False, description="Подтверждённые заявки без строки в протоколе получат статус DNS")


class CommitOut(BaseModel):
    kind: str
    results_count: int
    matched_count: int
