"""Единый слой авторизации ресурсов «событие» (чистые функции; покрыты IDOR-тестами).

Владение: organizer_id == user.id, либо запись в event_collaborators (co_organizer | timer).
Admin — только модерация: чтение непубличных событий и заявок, без прав редактирования.
"""
from __future__ import annotations

from enum import StrEnum
from uuid import UUID

from app.core.principal import Principal

PUBLIC_STATUSES = frozenset({"published", "completed", "cancelled"})


class Cap(StrEnum):
    VIEW_PRIVATE = "view_private"            # видеть непубличное событие (черновик, модерация, отклонённое)
    EDIT = "edit"                            # правка карточки, дистанций, обложки; submit/cancel; объявления
    MANAGE_REGISTRATIONS = "manage_registrations"
    VIEW_REGISTRATIONS = "view_registrations"
    ENTER_RESULTS = "enter_results"
    DELETE = "delete"
    MANAGE_COLLABORATORS = "manage_collaborators"


def capabilities(principal: Principal | None, organizer_id: UUID, collab_role: str | None) -> frozenset[Cap]:
    if principal is None:
        return frozenset()
    if principal.is_admin:
        # Модерация: админ видит непубличные события и заявки, но не ведёт кабинет организатора
        # (без EDIT / CREATE / MANAGE_*): правка и ведение событий — задача organizer.
        return frozenset({Cap.VIEW_PRIVATE, Cap.VIEW_REGISTRATIONS})
    if principal.id == organizer_id:
        return frozenset(Cap)
    if collab_role == "co_organizer":
        return frozenset({Cap.VIEW_PRIVATE, Cap.EDIT, Cap.MANAGE_REGISTRATIONS, Cap.VIEW_REGISTRATIONS, Cap.ENTER_RESULTS})
    if collab_role == "timer":
        return frozenset({Cap.VIEW_PRIVATE, Cap.VIEW_REGISTRATIONS, Cap.ENTER_RESULTS})
    return frozenset()


def can_view_event(principal: Principal | None, status: str, organizer_id: UUID, collab_role: str | None) -> bool:
    """Чужие черновики — неотличимы от несуществующих (404)."""
    return status in PUBLIC_STATUSES or Cap.VIEW_PRIVATE in capabilities(principal, organizer_id, collab_role)


def has_cap(principal: Principal | None, cap: Cap, organizer_id: UUID, collab_role: str | None) -> bool:
    return cap in capabilities(principal, organizer_id, collab_role)
