"""Unit-тесты ядра: токены, CSRF, пароли, курсоры, редакция логов, slug, SQL-сплиттер."""
from __future__ import annotations

import base64
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.core.errors import ERRORS, AppError
from app.core.logging import REDACTED, redact
from app.core.pagination import clamp_limit, decode_cursor, encode_cursor
from app.core.security import (
    constant_time_equals, create_access_token, csrf_valid, decode_access_token, new_link_code,
    new_opaque_token, origin_allowed, sha256_hex, validate_password_strength,
)
from app.core.text import SLUG_RE, normalize_name, slugify

KEYS = {"k1": "a" * 40, "k0": "b" * 40}


def test_every_error_code_has_valid_status():
    for code, (status, title) in ERRORS.items():
        assert 400 <= status <= 599 and title, code


def test_unknown_error_code_rejected():
    with pytest.raises(KeyError):
        AppError("no_such_code")


def test_access_token_roundtrip_and_claims():
    token, exp = create_access_token(user_id="u1", role="organizer", ver=3, key=KEYS["k1"], kid="k1", ttl_seconds=900)
    claims = decode_access_token(token, KEYS)
    assert (claims.sub, claims.role, claims.ver) == ("u1", "organizer", 3)
    assert claims.exp == int(exp.timestamp())


def test_access_token_expired():
    now = datetime.now(UTC)
    token, _ = create_access_token(user_id="u", role="athlete", ver=0, key=KEYS["k1"], kid="k1", ttl_seconds=60, now=now)
    with pytest.raises(AppError) as e:
        decode_access_token(token, KEYS, now=now + timedelta(seconds=61))
    assert e.value.code == "token_expired"


def test_access_token_key_rotation():
    token, _ = create_access_token(user_id="u", role="athlete", ver=0, key=KEYS["k0"], kid="k0", ttl_seconds=60)
    assert decode_access_token(token, KEYS).sub == "u"            # старый ключ ещё принимается
    with pytest.raises(AppError) as e:
        decode_access_token(token, {"k1": KEYS["k1"]})            # ключ выведен из ротации
    assert e.value.code == "unauthorized"


def test_access_token_tampered_signature_rejected():
    token, _ = create_access_token(user_id="u", role="admin", ver=0, key=KEYS["k1"], kid="k1", ttl_seconds=60)
    head, payload, sig = token.split(".")
    forged = ".".join([head, base64.urlsafe_b64encode(b'{"sub":"u","role":"admin","ver":0,"jti":"x","exp":9999999999}').rstrip(b"=").decode(), sig])
    with pytest.raises(AppError):
        decode_access_token(forged, KEYS)
    with pytest.raises(AppError):
        decode_access_token("garbage", KEYS)


def test_alg_none_rejected():
    import jwt
    forged = jwt.encode({"sub": "u", "role": "admin", "ver": 0, "jti": "j", "exp": 9999999999}, key="", algorithm="none", headers={"kid": "k1"})
    with pytest.raises(AppError):
        decode_access_token(forged, KEYS)


def test_csrf_double_submit():
    assert csrf_valid("abc", "abc")
    assert not csrf_valid("abc", "abd")
    assert not csrf_valid(None, "abc") and not csrf_valid("abc", None) and not csrf_valid("", "")


@pytest.mark.parametrize("origin,referer,ok", [
    ("https://43kolesa.ru", None, True),
    ("https://43kolesa.ru/", None, True),
    ("https://evil.example", None, False),
    (None, "https://43kolesa.ru/events/1", True),
    (None, "https://43kolesa.ru.evil.example/x", False),
    (None, None, False),
])
def test_origin_check(origin, referer, ok):
    assert origin_allowed(origin, referer, ["https://43kolesa.ru"]) is ok


def test_tokens_are_unique_and_hashable():
    a, b = new_opaque_token(), new_opaque_token()
    assert a != b and len(sha256_hex(a)) == 64
    code = new_link_code()
    assert code.startswith("K43-") and len(code) == 10
    assert constant_time_equals("x", "x") and not constant_time_equals("x", "y")


@pytest.mark.parametrize("pw", ["short1", "password123", "qwertyuiop", "aaaaaaaaaaaa", "ivanov.ivan1"])
def test_weak_passwords_rejected(pw):
    with pytest.raises(AppError) as e:
        validate_password_strength(pw, email="ivanov.ivan1@mail.ru", names=("Иванов",))
    assert e.value.code == "weak_password"


def test_strong_password_ok():
    validate_password_strength("Velo-Sipед-9271!x", email="a@b.ru")


def test_cursor_roundtrip_and_validation():
    token = encode_cursor(["2026-07-01T10:00:00+00:00", "0195a3f0-0000-7000-8000-000000000001"])
    assert "=" not in token
    assert decode_cursor(token, 2) == ["2026-07-01T10:00:00+00:00", "0195a3f0-0000-7000-8000-000000000001"]
    assert decode_cursor(None, 2) is None
    for bad in ("!!!", encode_cursor([1]), base64.urlsafe_b64encode(b'{"a":1}').decode()):
        with pytest.raises(AppError) as e:
            decode_cursor(bad, 2)
        assert e.value.code == "invalid_cursor"


def test_limit_clamped():
    assert clamp_limit(None) == 20 and clamp_limit(0) == 1 and clamp_limit(1000) == 100 and clamp_limit(50) == 50


def test_redaction():
    out = redact({"password": "x", "nested": {"refresh_token": "y", "ok": 1}, "h": "Authorization: Bearer abc.def", "l": [{"csrf": "z"}]})
    assert out["password"] == REDACTED and out["nested"]["refresh_token"] == REDACTED
    assert out["nested"]["ok"] == 1 and "abc.def" not in out["h"] and out["l"][0]["csrf"] == REDACTED


@pytest.mark.parametrize("title,expected", [
    ("Кубок Вятки 2026", "kubok-vyatki-2026"),
    ("Щёлково — Ёж", "shchelkovo-ezh"),
    ("  !!! ", "event"),
    ("MTB Marathon «Кировские леса»", "mtb-marathon-kirovskie-lesa"),
])
def test_slugify(title, expected):
    s = slugify(title)
    assert s == expected and SLUG_RE.match(s)


def test_normalize_name():
    assert normalize_name("  Петров   Алёна ") == "петров алена"


def test_sql_splitter_keeps_dollar_blocks_and_comments():
    import sys
    sys.path.insert(0, ".")
    from migrations._sql import split_sql
    script = Path("migrations/sql/0001_schema.sql").read_text(encoding="utf-8")
    stmts = split_sql(script)
    assert len(stmts) > 60
    for s in stmts:
        assert s.count("$$") in (0, 2), s[:80]
        assert "--" not in s.split("'")[0]            # комментарии вырезаны
    s = split_sql("SELECT 'a;b'; /* x; */ SELECT $f$ a; b $f$; -- tail; \nSELECT 3")
    assert s == ["SELECT 'a;b'", "SELECT $f$ a; b $f$", "SELECT 3"]
