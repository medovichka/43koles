"""Общие схемы ответов: курсорная страница {items, next_cursor, has_more}."""
from __future__ import annotations

from collections.abc import Callable, Sequence
from typing import Generic, TypeVar

from pydantic import BaseModel

from app.core.pagination import encode_cursor

T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    items: list[T]
    next_cursor: str | None = None
    has_more: bool = False


def build_page(rows: Sequence[T], limit: int, cursor_of: Callable[[T], Sequence[object]]) -> Page[T]:
    """rows: до limit+1 строк (лишняя нужна для has_more); cursor_of(row) -> значения курсора."""
    has_more = len(rows) > limit
    items = list(rows[:limit])
    next_cursor = encode_cursor(cursor_of(items[-1])) if has_more and items else None
    return Page[T](items=items, next_cursor=next_cursor, has_more=has_more)
