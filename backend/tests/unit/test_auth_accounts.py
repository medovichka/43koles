"""Смена аккаунтов и разграничение ролей: карта cookie kolesa_sessions, права admin/организатор."""
from __future__ import annotations

from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.modules.auth.router import MAX_SAVED_ACCOUNTS, _parse_sessions_cookie
from app.modules.users.schemas import AdminUserCreate, AdminUserUpdate


def test_sessions_cookie_parsing_is_defensive():
    assert _parse_sessions_cookie(None) == {}
    assert _parse_sessions_cookie("") == {}
    assert _parse_sessions_cookie("not json") == {}
    assert _parse_sessions_cookie('["a"]') == {}
    assert _parse_sessions_cookie('{"u1":"t1"}') == {"u1": "t1"}
    assert _parse_sessions_cookie('{"u1":1}') == {}          # значения не строки — игнорируем


def test_saved_accounts_limit_is_bounded():
    assert 1 < MAX_SAVED_ACCOUNTS <= 10


def test_admin_cannot_assign_admin_role_via_api():
    uid = uuid4()
    with pytest.raises(ValidationError):
        AdminUserUpdate(role="admin")                       # повышение до админа через API запрещено
    assert AdminUserUpdate(role="organizer").role == "organizer"
    with pytest.raises(ValidationError):
        AdminUserCreate(email="a@b.ru", password="x" * 12, last_name="И", first_name="И", role="admin")


def test_admin_create_defaults_to_organizer():
    body = AdminUserCreate(email="Org@Example.ru", password="StrongPassword123!", last_name=" Ким ", first_name="Анна")
    assert body.role == "organizer"
    assert body.last_name == "Ким"                          # strip_whitespace
