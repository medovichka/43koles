"""Расчёт мест и «зачтённых» километров по протоколу. Чистые функции."""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

_BIG = 10**9


@dataclass(frozen=True)
class RankInput:
    key: int
    distance_id: Any
    gender: str | None
    status: str
    finish_time_ms: int | None
    bib: int | None
    name: str


def assign_ranks(items: Sequence[RankInput], kind: str) -> dict[int, tuple[int | None, int | None]]:
    """ranked: места внутри дистанции по времени (финишировавшие); ничья разрешается детерминированно (время, номер, имя) —
    уникальность (distance_id, rank_overall) требуется схемой БД. Для pass_fail/participation мест нет."""
    out: dict[int, tuple[int | None, int | None]] = {i.key: (None, None) for i in items}
    if kind != "ranked":
        return out
    by_dist: dict[Any, list[RankInput]] = {}
    for it in items:
        if it.status == "finished" and it.finish_time_ms is not None:
            by_dist.setdefault(it.distance_id, []).append(it)
    for group in by_dist.values():
        ordered = sorted(group, key=lambda x: (x.finish_time_ms, x.bib if x.bib is not None else _BIG, x.name.casefold()))
        gender_counter: dict[str | None, int] = {}
        for pos, it in enumerate(ordered, start=1):
            g = None
            if it.gender in ("m", "f"):
                gender_counter[it.gender] = gender_counter.get(it.gender, 0) + 1
                g = gender_counter[it.gender]
            out[it.key] = (pos, g)
    return out


def credited(status: str, distance_km: float | None, ascent_m: int | None) -> tuple[float | None, int | None]:
    """В статистику участника (v_user_stats_yearly) попадает полная дистанция и набор только за финиш."""
    if status != "finished" or distance_km is None:
        return None, None
    return round(float(distance_km), 2), int(ascent_m or 0)
