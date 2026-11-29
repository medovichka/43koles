"""Импорт хронометража из CSV: кодировки (UTF-8/BOM, cp1251), разделители (; , TAB), русские/английские заголовки. Чистые функции."""
from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass, field

from app.core.errors import AppError

MAX_ROWS = 5000
HEADERS = {
    "bib": {"bib", "№", "номер", "стартовый номер", "стартовый", "nr", "number", "no"},
    "name": {"name", "фио", "участник", "фамилия имя", "фамилия, имя", "participant", "спортсмен"},
    "distance": {"distance", "дистанция"},
    "gender": {"gender", "пол", "sex"},
    "category": {"category", "категория", "группа"},
    "status": {"status", "статус"},
    "time": {"time", "время", "результат", "finish", "финиш", "finish_time", "чистое время"},
}
STATUSES = {
    "finished": {"finished", "finish", "fin", "финиш", "финишировал", "зачёт", "зачет", "ok", "+"},
    "dnf": {"dnf", "сход", "сошёл", "сошел", "снят"},
    "dns": {"dns", "не стартовал", "н/с", "нс"},
    "dsq": {"dsq", "дисквалификация", "дискв", "дискв."},
    "otl": {"otl", "вне лимита", "вне лимита времени", "овер"},
}
SPLIT_RE = re.compile(r"^(split|сплит|кп|отсечка|lap|круг)\s*[\w.-]*$", re.IGNORECASE)
_TIME_RE = re.compile(r"^\s*(?:(\d{1,3}):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?\s*$")


@dataclass
class ParsedRow:
    index: int                                   # номер строки данных (с 1) — для сообщений пользователю
    name: str = ""
    bib: int | None = None
    distance: str | None = None
    gender: str | None = None
    category: str | None = None
    status: str = "finished"
    finish_time_ms: int | None = None
    splits: list[dict[str, object]] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)


@dataclass
class ParsedCsv:
    rows: list[ParsedRow]
    unknown_columns: list[str]


def decode_csv(raw: bytes) -> str:
    for enc in ("utf-8-sig", "cp1251"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    raise AppError("invalid_csv", "Не удалось определить кодировку файла (ожидается UTF-8 или Windows-1251)")


def detect_delimiter(header_line: str) -> str:
    counts = {d: header_line.count(d) for d in (";", ",", "\t")}
    best = max(counts, key=lambda d: counts[d])
    return best if counts[best] > 0 else ";"


def parse_time_ms(value: str | None) -> int | None:
    """«1:23:45.6», «23:45», «83:45,12» → мс; пусто/мусор → None."""
    if not value:
        return None
    m = _TIME_RE.match(value)
    if not m:
        return None
    h, mins, secs = int(m.group(1) or 0), int(m.group(2)), int(m.group(3))
    if secs > 59 or (m.group(1) is not None and mins > 59):
        return None
    frac = int((m.group(4) or "0").ljust(3, "0"))
    return ((h * 60 + mins) * 60 + secs) * 1000 + frac


def _norm_header(h: str) -> str:
    return re.sub(r"\s+", " ", h.strip().lower().replace("ё", "е")).strip()


def _map_status(v: str) -> str | None:
    s = v.strip().lower().replace("ё", "е")
    for key, aliases in STATUSES.items():
        if s in {a.replace("ё", "е") for a in aliases}:
            return key
    return None


def _map_gender(v: str) -> str | None:
    s = v.strip().lower()
    if s in {"m", "м", "муж", "мужской", "male"}:
        return "m"
    if s in {"f", "ж", "жен", "женский", "female"}:
        return "f"
    return None


def parse_csv(raw: bytes) -> ParsedCsv:
    text = decode_csv(raw)
    lines = text.splitlines()
    if len(lines) < 2:
        raise AppError("invalid_csv", "В файле должна быть строка заголовков и хотя бы одна строка данных")
    reader = csv.reader(io.StringIO(text), delimiter=detect_delimiter(lines[0]))
    header = next(reader)
    col: dict[str, int] = {}
    splits: list[tuple[int, str]] = []
    unknown: list[str] = []
    for i, h in enumerate(header):
        nh = _norm_header(h)
        key = next((k for k, aliases in HEADERS.items() if nh in {_norm_header(a) for a in aliases}), None)
        if key and key not in col:
            col[key] = i
        elif SPLIT_RE.match(nh):
            splits.append((i, h.strip()))
        elif nh:
            unknown.append(h.strip())
    if "name" not in col and "bib" not in col:
        raise AppError("invalid_csv", "Нужна колонка с именем (ФИО/name) или стартовым номером (№/bib)")
    rows: list[ParsedRow] = []
    for n, rec in enumerate(reader, start=1):
        if not any(c.strip() for c in rec):
            continue
        if n > MAX_ROWS:
            raise AppError("invalid_csv", f"Слишком много строк (максимум {MAX_ROWS})")
        get = lambda k: (rec[col[k]].strip() if k in col and col[k] < len(rec) else "")  # noqa: E731
        row = ParsedRow(index=n, name=re.sub(r"\s+", " ", get("name")), distance=get("distance") or None, category=get("category") or None)
        if get("bib"):
            digits = re.sub(r"\D", "", get("bib"))
            if digits and len(digits) <= 5:
                row.bib = int(digits)
            else:
                row.errors.append(f"некорректный стартовый номер «{get('bib')}»")
        if get("gender"):
            row.gender = _map_gender(get("gender"))
            if row.gender is None:
                row.errors.append(f"неизвестный пол «{get('gender')}»")
        t = get("time")
        if t:
            row.finish_time_ms = parse_time_ms(t)
            if row.finish_time_ms is None:
                row.errors.append(f"некорректное время «{t}»")
        if get("status"):
            st = _map_status(get("status"))
            if st is None:
                row.errors.append(f"неизвестный статус «{get('status')}»")
            else:
                row.status = st
        elif row.finish_time_ms is None and "time" in col:
            row.status = "dnf" if "time" in col else "finished"
        for idx, title in splits:
            if idx < len(rec) and rec[idx].strip():
                ms = parse_time_ms(rec[idx])
                if ms is None:
                    row.errors.append(f"некорректное время на отсечке «{title}»")
                else:
                    row.splits.append({"name": title, "time_ms": ms})
        if not row.name and row.bib is None:
            row.errors.append("нет ни имени, ни номера")
        if row.status != "finished" and row.finish_time_ms is not None and row.status in ("dns",):
            row.errors.append("для DNS время не указывается")
        rows.append(row)
    if not rows:
        raise AppError("invalid_csv", "В файле нет строк с данными")
    return ParsedCsv(rows, unknown)


def validate_for_kind(rows: list[ParsedRow], kind: str) -> None:
    """Для ранжируемых форматов финишировавший обязан иметь время."""
    if kind != "ranked":
        return
    for r in rows:
        if r.status == "finished" and r.finish_time_ms is None and not r.errors:
            r.errors.append("для финишировавшего нужно указать время")
