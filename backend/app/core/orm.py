"""Базовый класс декларативных моделей SQLAlchemy 2 (схема управляется SQL-миграциями)."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import DateTime
from sqlalchemy.dialects.postgresql import INET, JSONB
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    type_annotation_map = {  # noqa: RUF012
        datetime: DateTime(timezone=True),
        dict[str, Any]: JSONB,
        dict: JSONB,
    }


__all__ = ["INET", "JSONB", "Base"]
