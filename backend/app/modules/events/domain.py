"""Предметная логика событий без БД: конечный автомат статусов, фаза, правила правок опубликованного события."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from app.core.errors import AppError

STATUSES = ("draft", "pending_review", "published", "rejected", "completed", "cancelled")

# (текущий статус, действие) -> новый статус (раздел 5.2)
TRANSITIONS: dict[tuple[str, str], str] = {
    ("draft", "submit"): "pending_review",
    ("rejected", "submit"): "pending_review",
    ("pending_review", "approve"): "published",
    ("pending_review", "reject"): "rejected",
    ("pending_review", "unpublish"): "draft",
    ("published", "unpublish"): "draft",
    ("published", "cancel"): "cancelled",
    ("published", "complete"): "completed",
}

CRITICAL_FIELDS = frozenset({"start_at", "end_at", "start_point", "start_address", "registration_deadline"})
DESCRIPTIVE_FIELDS = frozenset({"summary", "description_md", "fee_note", "external_url"})
# Для опубликованного события дополнительно допустимы (без повторной модерации):
PUBLISHED_EXTRA_EDITABLE = frozenset({"title", "start_point_name", "waitlist_enabled", "registration_opens_at"})
PUBLISHED_EDITABLE = CRITICAL_FIELDS | DESCRIPTIVE_FIELDS | PUBLISHED_EXTRA_EDITABLE
# Статусы, в которых правка полей разрешена
FULLY_EDITABLE = frozenset({"draft", "rejected"})


def transition(status: str, action: str) -> str:
    try:
        return TRANSITIONS[(status, action)]
    except KeyError:
        raise AppError("invalid_status_transition",
                       f"Действие «{action}» недопустимо для события в статусе «{status}»") from None


def check_edit(status: str, changed_fields: set[str]) -> set[str]:
    """Проверяет допустимость правки. Возвращает множество изменённых КРИТИЧНЫХ полей (для audit + уведомления)."""
    if status in FULLY_EDITABLE:
        return set()
    if status == "pending_review":
        raise AppError("invalid_status_transition", "Событие на модерации: редактирование заблокировано")
    if status in ("completed", "cancelled"):
        raise AppError("invalid_status_transition", f"Событие в статусе «{status}» нельзя редактировать")
    # published
    forbidden = changed_fields - PUBLISHED_EDITABLE
    if forbidden:
        raise AppError("invalid_status_transition",
                       "Поля нельзя менять у опубликованного события (снимите с публикации): " + ", ".join(sorted(forbidden)))
    return changed_fields & CRITICAL_FIELDS


def compute_phase(*, status: str, start_at: datetime, end_at: datetime, registration_opens_at: datetime | None,
                  registration_deadline: datetime | None, now: datetime) -> str:
    """Python-зеркало SQL-функции event_phase(e)."""
    if status == "cancelled":
        return "cancelled"
    if status == "completed" or end_at <= now:
        return "finished"
    if start_at <= now:
        return "in_progress"
    if registration_deadline is not None and registration_deadline <= now:
        return "registration_closed"
    if registration_opens_at is not None and registration_opens_at > now:
        return "registration_soon"
    return "registration_open"


PHASES = ("registration_soon", "registration_open", "registration_closed", "in_progress", "finished", "cancelled")

# Фильтры фазы транслируются в предикаты по индексируемым колонкам (а не в вызов event_phase()).
_OPEN_BASE = ("e.status = 'published' AND e.start_at > :now AND "
              "(e.registration_deadline IS NULL OR e.registration_deadline > :now)")
PHASE_SQL: dict[str, str] = {
    "cancelled": "e.status = 'cancelled'",
    "finished": "(e.status <> 'cancelled' AND (e.status = 'completed' OR e.end_at <= :now))",
    "in_progress": "(e.status = 'published' AND e.start_at <= :now AND e.end_at > :now)",
    "registration_closed": ("(e.status = 'published' AND e.start_at > :now AND "
                            "e.registration_deadline IS NOT NULL AND e.registration_deadline <= :now)"),
    "registration_soon": f"({_OPEN_BASE} AND e.registration_opens_at IS NOT NULL AND e.registration_opens_at > :now)",
    "registration_open": f"({_OPEN_BASE} AND (e.registration_opens_at IS NULL OR e.registration_opens_at <= :now))",
}


def phases_predicate(phases: list[str]) -> str:
    unknown = [p for p in phases if p not in PHASE_SQL]
    if unknown:
        raise AppError("validation_error", f"Неизвестная фаза: {unknown[0]}",
                       errors=[{"field": "phase", "code": "invalid_phase", "message": unknown[0]}])
    return "(" + " OR ".join(PHASE_SQL[p] for p in phases) + ")"


def archived_predicate(archived: bool) -> str:
    cond = "(e.status = 'completed' OR e.end_at <= :now)"
    return cond if archived else f"NOT {cond}"


def validate_dates(*, start_at: datetime, end_at: datetime, opens_at: datetime | None, deadline: datetime | None) -> list[dict[str, Any]]:
    errors: list[dict[str, Any]] = []
    if end_at <= start_at:
        errors.append({"field": "end_at", "code": "before_start", "message": "Окончание должно быть позже старта"})
    if deadline is not None and deadline > start_at:
        errors.append({"field": "registration_deadline", "code": "after_start", "message": "Дедлайн регистрации не может быть позже старта"})
    if opens_at is not None and deadline is not None and opens_at >= deadline:
        errors.append({"field": "registration_opens_at", "code": "after_deadline", "message": "Открытие регистрации должно быть раньше дедлайна"})
    return errors


def registration_window_state(*, mode: str, status: str, opens_at: datetime | None, deadline: datetime | None,
                              start_at: datetime, now: datetime) -> str | None:
    """None — регистрация возможна; иначе код ошибки: registration_closed | registration_not_open."""
    if status != "published":
        return "registration_closed"
    if mode == "external":
        return "registration_not_open"
    if start_at <= now or (deadline is not None and deadline <= now):
        return "registration_closed"
    if opens_at is not None and opens_at > now:
        return "registration_not_open"
    return None
