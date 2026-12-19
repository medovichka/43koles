"""PATCH /users/me: поля NOT NULL нельзя очистить — 422 вместо IntegrityError (500)."""
from __future__ import annotations

from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.core.errors import AppError
from app.modules.users.service import UsersService


class _Session:
    committed = False

    async def commit(self) -> None:
        self.committed = True


@pytest.mark.parametrize("field", ["last_name", "first_name", "profile_public"])
async def test_update_me_rejects_null_for_not_null_columns(field):
    svc = UsersService.__new__(UsersService)
    svc.session = _Session()  # type: ignore[assignment]
    user = SimpleNamespace(last_name="Иванов", first_name="Иван", profile_public=True)

    async def _active(user_id):  # noqa: ANN001, ANN202
        return user

    svc._get_active = _active  # type: ignore[method-assign]
    with pytest.raises(AppError) as e:
        await svc.update_me(uuid4(), {field: None})
    assert e.value.code == "validation_error"
    assert getattr(user, field) is not None and not svc.session.committed  # type: ignore[attr-defined]
