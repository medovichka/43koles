"""Политики доступа к маршрутам (чистые функции, покрываются IDOR-тестами)."""
from __future__ import annotations

from typing import Any
from uuid import UUID

from app.core.principal import Principal


def can_view_route(principal: Principal | None, vis: dict[str, Any]) -> bool:
    """Публично: маршрут привязан к опубликованному/завершённому/отменённому событию. Иначе — автор, организатор/соорганизатор события, admin."""
    if vis["is_public"]:
        return True
    if principal is None:
        return False
    if principal.is_admin or principal.id == vis["created_by"]:
        return True
    return principal.id in set(vis.get("organizers") or []) or principal.id in set(vis.get("collaborators") or [])


def can_see_waypoints(principal: Principal | None, created_by: UUID | None) -> bool:
    """Поле waypoints (опорные точки редактора) — только владельцу и admin."""
    return principal is not None and (principal.is_admin or principal.id == created_by)


def can_revise_route(principal: Principal, created_by: UUID | None) -> bool:
    """Новую ревизию создаёт автор маршрута или admin."""
    return principal.is_admin or principal.id == created_by
