from __future__ import annotations

from datetime import UTC, datetime

import pytest

from app.core.errors import AppError
from app.modules.registrations import domain as d
from app.modules.registrations.csv_export import HEADER, build_csv, safe_cell


def test_initial_and_promoted_status_by_mode():
    assert d.initial_status("auto") == "confirmed" and d.initial_status("open") == "confirmed"
    assert d.initial_status("manual") == "pending" and d.promoted_status("manual") == "pending" and d.promoted_status("auto") == "confirmed"


@pytest.mark.parametrize("cur,new,ok", [
    ("pending", "confirmed", True), ("waitlist", "confirmed", True), ("pending", "rejected", True), ("waitlist", "rejected", True),
    ("confirmed", "rejected", True), ("confirmed", "pending", False), ("confirmed", "confirmed", False),
    ("cancelled", "confirmed", False), ("rejected", "confirmed", False), ("pending", "waitlist", False), ("pending", "cancelled", False),
])
def test_organizer_transitions(cur, new, ok):
    if ok:
        d.check_organizer_transition(cur, new)
    else:
        with pytest.raises(AppError) as e:
            d.check_organizer_transition(cur, new)
        assert e.value.code == "invalid_status_transition"


def test_slot_accounting_rules():
    assert d.holds_slot("pending") and d.holds_slot("confirmed") and not d.holds_slot("waitlist")
    assert d.needs_slot_claim("waitlist", "confirmed") and not d.needs_slot_claim("pending", "confirmed")
    assert d.frees_slot("confirmed", "rejected") and d.frees_slot("pending", "rejected") and d.frees_slot("pending", "cancelled")
    assert not d.frees_slot("waitlist", "rejected") and not d.frees_slot("pending", "confirmed")
    assert d.can_user_cancel("waitlist") and not d.can_user_cancel("cancelled")


@pytest.mark.parametrize("raw,safe", [("=1+1", "'=1+1"), ("+7999", "'+7999"), ("-5", "'-5"), ("@SUM(A1)", "'@SUM(A1)"),
                                      ("\tcmd", "'\tcmd"), ("Иванов", "Иванов"), (None, ""), (12, "12"), ("a\nb", "a b")])
def test_csv_injection_neutralised(raw, safe):
    assert safe_cell(raw) == safe


def test_csv_format_bom_semicolon_and_escaping():
    row = {"last_name": "=HYPERLINK(\"http://x\")", "first_name": "Анна;Мария", "middle_name": None, "birth_year": 1990, "gender": "f",
           "city": "Киров", "email": "a@b.ru", "distance_title": "100 км", "status": "confirmed", "bib_number": 7,
           "note": "Хочу \"быстро\"", "created_at": datetime(2026, 7, 1, 12, 30, tzinfo=UTC)}
    raw = build_csv([row])
    assert raw.startswith(b"\xef\xbb\xbf")
    text = raw.decode("utf-8-sig")
    lines = text.split("\r\n")
    assert lines[0] == ";".join(HEADER)
    assert "'=HYPERLINK" in lines[1] and '"Анна;Мария"' in lines[1] and "Подтверждена" in lines[1] and ";Ж;" in lines[1]
    import csv, io
    parsed = list(csv.reader(io.StringIO(text), delimiter=";"))
    assert parsed[1][2] == "Анна;Мария" and parsed[1][11] == 'Хочу "быстро"' and parsed[1][12] == "2026-07-01 12:30"
