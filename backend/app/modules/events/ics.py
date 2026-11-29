"""iCalendar (RFC 5545) без внешних зависимостей: экранирование, folding по октетам, UTC."""
from __future__ import annotations

from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any

PRODID = "-//43Kolesa//Calendar 1.0//RU"
CRLF = "\r\n"


def escape_text(value: str) -> str:
    return (value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
            .replace("\r\n", "\\n").replace("\n", "\\n").replace("\r", "\\n"))


def fold_line(line: str) -> str:
    """Строки ≤ 75 октетов; продолжение начинается с пробела. Многобайтовые символы не разрываются."""
    raw = line.encode("utf-8")
    if len(raw) <= 75:
        return line
    parts: list[str] = []
    current = b""
    limit = 75
    for ch in line:
        b = ch.encode("utf-8")
        if len(current) + len(b) > limit:
            parts.append(current.decode("utf-8"))
            current, limit = b"", 74          # на продолжении 1 октет занимает ведущий пробел
        current += b
    parts.append(current.decode("utf-8"))
    return (CRLF + " ").join(parts)


def utc_stamp(ts: datetime) -> str:
    return ts.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def vevent(e: dict[str, Any], base_url: str, *, now: datetime | None = None) -> list[str]:
    """e: id, slug, title, summary, start_at, end_at, status, lat, lon, start_point_name, start_address, updated_at."""
    url = f"{base_url.rstrip('/')}/events/{e['slug']}"
    location = ", ".join(x for x in (e.get("start_point_name"), e.get("start_address")) if x)
    description = "\n".join(x for x in (e.get("summary"), url) if x)
    lines = [
        "BEGIN:VEVENT",
        f"UID:{e['id']}@43kolesa.ru",
        f"DTSTAMP:{utc_stamp(now or e.get('updated_at') or datetime.now(UTC))}",
        f"DTSTART:{utc_stamp(e['start_at'])}",
        f"DTEND:{utc_stamp(e['end_at'])}",
        f"SUMMARY:{escape_text(e['title'])}",
        f"DESCRIPTION:{escape_text(description)}",
        f"URL:{url}",
        f"STATUS:{'CANCELLED' if e.get('status') == 'cancelled' else 'CONFIRMED'}",
    ]
    if location:
        lines.append(f"LOCATION:{escape_text(location)}")
    if e.get("lat") is not None and e.get("lon") is not None:
        lines.append(f"GEO:{e['lat']:.6f};{e['lon']:.6f}")
    lines += ["BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-P1D", f"DESCRIPTION:{escape_text('Завтра: ' + e['title'])}", "END:VALARM", "END:VEVENT"]
    return lines


def build_calendar(events: Iterable[dict[str, Any]], base_url: str, *, name: str = "43Колеса", now: datetime | None = None) -> bytes:
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", f"PRODID:{PRODID}", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
             f"X-WR-CALNAME:{escape_text(name)}"]
    for e in events:
        lines += vevent(e, base_url, now=now)
    lines.append("END:VCALENDAR")
    return (CRLF.join(fold_line(line) for line in lines) + CRLF).encode("utf-8")
