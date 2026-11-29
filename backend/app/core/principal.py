"""Субъект запроса и иерархия ролей: admin ⊃ organizer ⊃ athlete ⊃ guest. Чистый модуль."""
from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

ROLE_LEVEL: dict[str, int] = {"guest": 0, "athlete": 1, "organizer": 2, "admin": 3}


@dataclass(frozen=True)
class Principal:
    id: UUID
    role: str
    email_verified: bool = False

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    def has_role(self, minimum: str) -> bool:
        return ROLE_LEVEL.get(self.role, 0) >= ROLE_LEVEL[minimum]


def role_at_least(role: str | None, minimum: str) -> bool:
    return ROLE_LEVEL.get(role or "guest", 0) >= ROLE_LEVEL[minimum]
