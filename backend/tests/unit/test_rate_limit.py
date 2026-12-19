"""Ключ rate limit: лимиты by_user считаются по пользователю, а не по общему IP."""
from __future__ import annotations

from uuid import uuid4

from starlette.requests import Request

from app.core.config import get_settings
from app.core.rate_limit import request_identity
from app.core.security import create_access_token


def _request(headers: dict[str, str] | None = None, ip: str = "10.0.0.1") -> Request:
    raw = [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()]
    return Request({"type": "http", "method": "POST", "path": "/api/v1/routing/route", "headers": raw,
                    "client": (ip, 1234), "query_string": b"", "state": {}})


def _token(uid: str) -> str:
    s = get_settings()
    token, _ = create_access_token(user_id=uid, role="organizer", ver=0, key=s.jwt_secret.get_secret_value(),
                                   kid=s.jwt_kid, ttl_seconds=600)
    return token


def test_by_user_limit_uses_token_subject_before_auth_dependency_ran():
    # dependencies=[rate_limited(..., by_user=True)] выполняются раньше аутентификации эндпоинта:
    # request.state.user_id ещё пуст, и раньше все организаторы за одним NAT/прокси делили один лимит.
    uid = str(uuid4())
    req = _request({"Authorization": f"Bearer {_token(uid)}"})
    assert request_identity(req, by_user=True) == f"u:{uid}"


def test_by_user_limit_falls_back_to_ip_for_invalid_or_missing_token():
    assert request_identity(_request({"Authorization": "Bearer garbage"}), by_user=True) == "10.0.0.1"
    assert request_identity(_request(), by_user=True) == "10.0.0.1"


def test_ip_limit_ignores_token():
    req = _request({"Authorization": f"Bearer {_token(str(uuid4()))}"}, ip="10.0.0.2")
    assert request_identity(req, by_user=False) == "10.0.0.2"
