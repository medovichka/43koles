from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import SmallInteger, String, func
from sqlalchemy.dialects.postgresql import CITEXT
from sqlalchemy.orm import Mapped, mapped_column

from app.core.ids import new_id
from app.core.orm import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=new_id)
    email: Mapped[str] = mapped_column(CITEXT, unique=True)
    password_hash: Mapped[str]
    last_name: Mapped[str]
    first_name: Mapped[str]
    middle_name: Mapped[str | None]
    city: Mapped[str | None]
    birth_year: Mapped[int | None] = mapped_column(SmallInteger)
    gender: Mapped[str | None] = mapped_column(String(1))
    role: Mapped[str] = mapped_column(String, default="athlete", server_default="athlete")
    email_verified_at: Mapped[datetime | None]
    vk_user_id: Mapped[int | None]
    avatar_file_id: Mapped[uuid.UUID | None]
    profile_public: Mapped[bool] = mapped_column(default=False, server_default="false")
    pd_consent_at: Mapped[datetime | None]
    token_version: Mapped[int] = mapped_column(default=0, server_default="0")
    blocked_at: Mapped[datetime | None]
    deleted_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now())
