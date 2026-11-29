"""Сопоставление строк протокола с заявками: по номеру → по имени (порядок слов не важен) → нечётко. Чистые функции."""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from difflib import SequenceMatcher

from app.core.text import normalize_name
from app.modules.results.csv_import import ParsedRow

FUZZY_THRESHOLD = 0.86


@dataclass(frozen=True)
class RegCandidate:
    id: uuid.UUID
    user_id: uuid.UUID
    bib: int | None
    name: str                 # «Фамилия Имя Отчество» как в профиле
    distance_id: uuid.UUID
    distance_title: str


@dataclass(frozen=True)
class Match:
    row: int
    registration_id: uuid.UUID | None
    user_id: uuid.UUID | None
    distance_id: uuid.UUID | None
    method: str | None        # bib | name | fuzzy | None
    score: float


def name_key(name: str) -> str:
    return " ".join(sorted(normalize_name(name).replace(".", " ").replace(",", " ").split()))


def name_score(a: str, b: str) -> float:
    ka, kb = name_key(a), name_key(b)
    if not ka or not kb:
        return 0.0
    if ka == kb:
        return 1.0
    ta, tb = set(ka.split()), set(kb.split())
    if ta <= tb or tb <= ta:                      # «Иванов Иван» ⊂ «Иванов Иван Петрович»
        return 0.95 if min(len(ta), len(tb)) >= 2 else 0.0
    return SequenceMatcher(None, ka, kb).ratio()


def resolve_distance(title: str | None, distances: dict[uuid.UUID, str]) -> uuid.UUID | None:
    if title:
        t = title.strip().casefold()
        for did, name in distances.items():
            if name.strip().casefold() == t:
                return did
        return None
    return next(iter(distances)) if len(distances) == 1 else None


def match_rows(rows: list[ParsedRow], regs: list[RegCandidate], distances: dict[uuid.UUID, str], threshold: float = FUZZY_THRESHOLD) -> list[Match]:
    """Каждая заявка используется не более одного раза; сначала точные совпадения, затем жадно по убыванию схожести."""
    used: set[uuid.UUID] = set()
    result: dict[int, Match] = {}
    # 1) номер
    by_bib = {r.bib: r for r in regs if r.bib is not None}
    for row in rows:
        reg = by_bib.get(row.bib) if row.bib is not None else None
        # Номер старта уникален внутри события (event_registrations_bib_uq): дополнительных проверок имени не нужно.
        if reg and reg.id not in used:
            used.add(reg.id)
            result[row.index] = Match(row.index, reg.id, reg.user_id, reg.distance_id, "bib", 1.0)
    # 2) имя / нечёткое — жадно по лучшим парам
    pairs: list[tuple[float, int, RegCandidate]] = []
    for row in rows:
        if row.index in result or not row.name:
            continue
        row_dist = resolve_distance(row.distance, distances) if row.distance else None
        for reg in regs:
            if reg.id in used or (row_dist is not None and reg.distance_id != row_dist):
                continue
            s = name_score(row.name, reg.name)
            if s >= threshold:
                pairs.append((s, row.index, reg))
    for score, idx, reg in sorted(pairs, key=lambda p: (-p[0], p[1])):
        if idx in result or reg.id in used:
            continue
        used.add(reg.id)
        result[idx] = Match(idx, reg.id, reg.user_id, reg.distance_id, "name" if score >= 0.999 else "fuzzy", round(score, 3))
    # 3) без заявки: дистанция — из файла или единственная
    out: list[Match] = []
    for row in rows:
        m = result.get(row.index)
        if m is None:
            m = Match(row.index, None, None, resolve_distance(row.distance, distances), None, 0.0)
        out.append(m)
    return out
