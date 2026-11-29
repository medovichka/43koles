from __future__ import annotations

from datetime import UTC, datetime, timedelta, timezone

from app.modules.events.ics import CRLF, build_calendar, escape_text, fold_line, utc_stamp

MSK = timezone(timedelta(hours=3))
EV = {"id": "0195a3f0-0000-7000-8000-000000000001", "slug": "kubok-vyatki", "title": "Кубок Вятки, этап 1; шоссе",
      "summary": "Групповая гонка\nСтарт в 10:00", "start_at": datetime(2026, 7, 4, 10, 0, tzinfo=MSK),
      "end_at": datetime(2026, 7, 4, 15, 0, tzinfo=MSK), "status": "published", "lat": 58.6035, "lon": 49.6680,
      "start_point_name": "Кирово-Чепецк", "start_address": "ул. Ленина, 1", "updated_at": datetime(2026, 6, 1, tzinfo=UTC)}


def test_escape_text():
    assert escape_text("a;b,c\\d\ne") == "a\\;b\\,c\\\\d\\ne"


def test_fold_respects_75_octets_and_utf8():
    line = "SUMMARY:" + "Я" * 100
    folded = fold_line(line)
    parts = folded.split(CRLF)
    assert all(len(p.encode()) <= 75 for p in parts) and all(p.startswith(" ") for p in parts[1:])
    assert "".join([parts[0]] + [p[1:] for p in parts[1:]]) == line          # без потерь, символы не разорваны
    assert fold_line("short") == "short"


def test_utc_conversion():
    assert utc_stamp(EV["start_at"]) == "20260704T070000Z"


def test_calendar_structure():
    ics = build_calendar([EV], "https://43kolesa.ru").decode()
    assert ics.startswith("BEGIN:VCALENDAR\r\n") and ics.endswith("END:VCALENDAR\r\n") and "\n" not in ics.replace("\r\n", "")
    assert "UID:0195a3f0-0000-7000-8000-000000000001@43kolesa.ru" in ics
    assert "DTSTART:20260704T070000Z" in ics and "DTEND:20260704T120000Z" in ics
    assert "GEO:58.603500;49.668000" in ics and "STATUS:CONFIRMED" in ics and "URL:https://43kolesa.ru/events/kubok-vyatki" in ics
    assert "\\;" in ics and "BEGIN:VALARM" in ics
    assert "STATUS:CANCELLED" in build_calendar([{**EV, "status": "cancelled"}], "https://x").decode()
