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


async def test_delete_me_clears_cookies_with_configured_domain_and_forgets_account():
    import json

    from app.core.config import get_settings
    from app.core.principal import Principal
    from app.modules.users.router import delete_me
    from app.modules.users.schemas import DeleteAccountIn

    class _Svc:
        async def delete_account(self, *args):  # noqa: ANN002, ANN202
            return None

    uid, other = uuid4(), uuid4()
    settings = get_settings().model_copy(update={"cookie_domain": "43kolesa.example"})
    bag = json.dumps({str(uid): "r-deleted", str(other): "r-other"})
    resp = await delete_me(DeleteAccountIn(password="x"), SimpleNamespace(client=None), Principal(uid, "athlete", True),  # type: ignore[arg-type]
                           _Svc(), settings, bag)  # type: ignore[arg-type]
    cookies = [v.decode() for k, v in resp.raw_headers if k == b"set-cookie"]
    refresh = next(c for c in cookies if c.startswith("kolesa_refresh="))
    assert "Domain=43kolesa.example" in refresh and "Max-Age=0" in refresh
    sessions = next(c for c in cookies if c.startswith("kolesa_sessions="))
    assert str(uid) not in sessions and str(other) in sessions
