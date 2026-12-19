"""/auth/token: продление access-токена только для живой refresh-сессии того же пользователя."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import create_access_token, sha256_hex
from app.modules.auth.service import AuthService


class _Repo:
    def __init__(self, sessions: dict[str, UUID]) -> None:
        self.sessions = sessions          # sha256(refresh) -> user_id живой семьи

    async def live_session_owner(self, token_hash: str, now: datetime) -> UUID | None:
        return self.sessions.get(token_hash)


class _Users:
    async def to_out(self, user):  # noqa: ANN001, ANN201
        from app.modules.users.schemas import UserOut

        return UserOut(id=user.id, email="a@b.ru", last_name="И", first_name="И", middle_name=None, city=None, birth_year=None,
                       gender=None, role="athlete", email_verified=True, vk_linked=False, avatar_url=None, profile_public=True,
                       created_at=datetime.now(UTC))


def _service(sessions: dict[str, UUID]) -> AuthService:
    svc = AuthService.__new__(AuthService)
    svc.settings = get_settings()
    svc.repo = _Repo(sessions)  # type: ignore[assignment]
    svc.session = None  # type: ignore[assignment]
    svc.cache = None  # type: ignore[assignment]
    svc.users = _Users()  # type: ignore[assignment]

    async def _get(user_id):  # noqa: ANN001, ANN202
        return SimpleNamespace(id=user_id)

    svc.user_repo = SimpleNamespace(get=_get)  # type: ignore[assignment]
    return svc


def _expired_token(uid: UUID) -> str:
    s = get_settings()
    token, _ = create_access_token(user_id=str(uid), role="athlete", ver=0, key=s.jwt_secret.get_secret_value(), kid=s.jwt_kid,
                                   ttl_seconds=900, now=datetime.now(UTC) - timedelta(days=60))
    return token


@pytest.fixture
def live_state(monkeypatch):
    async def _state(session, cache, user_id):  # noqa: ANN001, ANN202
        return {"ver": 0, "role": "athlete", "blocked": False, "deleted": False, "verified": True}

    monkeypatch.setattr("app.modules.auth.service.get_auth_state", _state)


async def test_extend_rejects_token_without_live_refresh_session(live_state):
    # Утёкший access-токен (даже истёкший 2 месяца назад) больше не продлевается бессрочно:
    # нужна refresh-cookie неотозванной семьи (после выхода с устройства её нет).
    uid = uuid4()
    svc = _service({})
    with pytest.raises(AppError) as e:
        await svc.extend_access(_expired_token(uid), None)
    assert e.value.code == "token_revoked"
    with pytest.raises(AppError):
        await svc.extend_access(_expired_token(uid), "revoked-or-unknown-refresh")


async def test_extend_rejects_refresh_of_another_user(live_state):
    uid, other = uuid4(), uuid4()
    svc = _service({sha256_hex("r1"): other})
    with pytest.raises(AppError) as e:
        await svc.extend_access(_expired_token(uid), "r1")
    assert e.value.code == "token_revoked"


async def test_extend_issues_token_for_live_session(live_state):
    uid = uuid4()
    svc = _service({sha256_hex("r1"): uid})
    out = await svc.extend_access(_expired_token(uid), "r1")
    assert out.access_token and out.expires_in > 0
