from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class InAppOut(BaseModel):
    id: UUID
    type: str
    title: str
    body: str
    link_url: str | None = None
    read_at: datetime | None = None
    created_at: datetime


class MarkReadIn(BaseModel):
    ids: list[UUID] | None = Field(default=None, max_length=200, description="Пусто/не задано — отметить все")


class UnreadOut(BaseModel):
    count: int


class SettingItem(BaseModel):
    channel: Literal["vk", "email", "in_app"]
    type: str = Field(default="*", max_length=64, description="'*' — все типы")
    enabled: bool


class SettingsIn(BaseModel):
    items: list[SettingItem] = Field(max_length=100)


class VkLinkOut(BaseModel):
    code: str
    expires_at: datetime
    bot_url: str | None = None
