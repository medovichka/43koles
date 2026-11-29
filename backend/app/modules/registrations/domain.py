"""Предметная логика заявок без БД: статусы, переходы организатора, учёт слотов."""
from __future__ import annotations

from app.core.errors import AppError

ACTIVE = frozenset({"pending", "confirmed", "waitlist"})
SLOT_HOLDING = frozenset({"pending", "confirmed"})     # registered_count = число таких заявок
TERMINAL = frozenset({"cancelled", "rejected"})

# Допустимые решения организатора (текущий -> новый)
ORGANIZER_TRANSITIONS = frozenset({
    ("pending", "confirmed"), ("waitlist", "confirmed"),      # waitlist -> confirmed требует свободного слота
    ("pending", "rejected"), ("waitlist", "rejected"), ("confirmed", "rejected"),
})


def holds_slot(status: str) -> bool:
    return status in SLOT_HOLDING


def initial_status(registration_mode: str) -> str:
    """Статус заявки, получившей слот: manual -> pending (ждёт решения организатора), остальные -> confirmed."""
    return "pending" if registration_mode == "manual" else "confirmed"


def promoted_status(registration_mode: str) -> str:
    """Статус участника листа ожидания при освобождении слота (счётчик слотов не меняется)."""
    return initial_status(registration_mode)


def check_organizer_transition(current: str, new: str) -> None:
    if (current, new) not in ORGANIZER_TRANSITIONS:
        raise AppError("invalid_status_transition", f"Заявку в статусе «{current}» нельзя перевести в «{new}»")


def needs_slot_claim(current: str, new: str) -> bool:
    """Заявка из листа ожидания, подтверждаемая организатором, должна атомарно занять слот."""
    return current == "waitlist" and new == "confirmed"


def frees_slot(current: str, new: str) -> bool:
    """После перехода слот освобождается (и должен быть передан листу ожидания / возвращён в пул)."""
    return holds_slot(current) and not holds_slot(new)


def can_user_cancel(status: str) -> bool:
    return status in ACTIVE
