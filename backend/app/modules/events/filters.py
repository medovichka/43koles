"""Фильтры публичных списков событий: сборка WHERE только из статических фрагментов и bind-параметров (без SQLAlchemy)."""
from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any

from app.modules.events import domain

PUBLIC = "e.status IN ('published', 'completed', 'cancelled')"


@dataclass
class EventFilters:
    disciplines: list[str] = field(default_factory=list)
    formats: list[str] = field(default_factory=list)
    phases: list[str] = field(default_factory=list)
    archived: bool | None = False
    date_from: datetime | None = None
    date_to: datetime | None = None
    distance_min: float | None = None
    distance_max: float | None = None
    ascent_min: int | None = None
    ascent_max: int | None = None
    surface: str | None = None
    registration_open: bool = False
    has_free_slots: bool = False
    favorites_only: bool = False
    organizer_id: uuid.UUID | None = None
    q: str | None = None
    bbox: tuple[float, float, float, float] | None = None   # w, s, e, n
    sort: str = "start_asc"


def prefix_tsquery(q: str) -> str | None:
    """Безопасный префиксный tsquery из свободного текста: только буквы/цифры, AND, 'слово:*'."""
    tokens = [t for t in re.findall(r"[\w]+", q.lower()) if len(t) >= 2][:6]
    return " & ".join(f"{t}:*" for t in tokens) or None


def build_where(f: EventFilters, now: datetime, user_id: uuid.UUID | None) -> tuple[list[str], dict[str, Any]]:
    where, p = [PUBLIC], {"now": now}
    if f.archived is not None:
        where.append(domain.archived_predicate(f.archived))
    if f.disciplines:
        where.append("e.discipline_id = ANY(CAST(:disc AS text[]))")
        p["disc"] = f.disciplines
    if f.formats:
        where.append("e.format_id = ANY(CAST(:fmt AS text[]))")
        p["fmt"] = f.formats
    if f.phases:
        where.append(domain.phases_predicate(f.phases))
    if f.registration_open:
        where.append(domain.PHASE_SQL["registration_open"])
    if f.date_from:
        where.append("e.start_at >= :dfrom")
        p["dfrom"] = f.date_from
    if f.date_to:
        where.append("e.start_at < :dto")
        p["dto"] = f.date_to
    if f.q and (tsq := prefix_tsquery(f.q)):
        where.append("e.search @@ to_tsquery('russian', :tsq)")
        p["tsq"] = tsq
    route_conds: list[str] = []
    if f.distance_min is not None:
        route_conds.append("r.distance_km >= :dmin")
        p["dmin"] = Decimal(str(f.distance_min))
    if f.distance_max is not None:
        route_conds.append("r.distance_km <= :dmax")
        p["dmax"] = Decimal(str(f.distance_max))
    if f.ascent_min is not None:
        route_conds.append("r.ascent_m >= :amin")
        p["amin"] = f.ascent_min
    if f.ascent_max is not None:
        route_conds.append("r.ascent_m <= :amax")
        p["amax"] = f.ascent_max
    if f.surface in ("asphalt", "compacted", "gravel"):   # «преобладает»: доля >= 50%
        route_conds.append(f"COALESCE((r.surface_breakdown ->> '{f.surface}')::numeric, 0) >= 0.5")  # noqa: S608 - значение из белого списка
    if route_conds:
        where.append("EXISTS (SELECT 1 FROM event_distances d2 JOIN routes r ON r.id = d2.route_id "
                     f"WHERE d2.event_id = e.id AND {' AND '.join(route_conds)})")
    if f.has_free_slots:
        where.append("EXISTS (SELECT 1 FROM event_distances d3 WHERE d3.event_id = e.id AND "
                     "(d3.capacity IS NULL OR d3.registered_count < d3.capacity))")
    if f.favorites_only:
        where.append("EXISTS (SELECT 1 FROM favorite_events fe WHERE fe.event_id = e.id AND fe.user_id = :uid)")
        p["uid"] = user_id
    if f.organizer_id:
        where.append("e.organizer_id = :org")
        p["org"] = f.organizer_id
    if f.bbox:
        # Событие на карте видно, если в кадр попадает точка старта ИЛИ линия маршрута: иначе
        # при смещении камеры от маркера старта событие пропадало из ответа вместе с preview_routes.
        where.append(
            "(e.start_point && ST_MakeEnvelope(:bb_w, :bb_s, :bb_e, :bb_n, 4326) "
            "OR EXISTS (SELECT 1 FROM event_distances d_bb "
            "JOIN routes r_bb ON r_bb.id = d_bb.route_id "
            "WHERE d_bb.event_id = e.id "
            "AND r_bb.geometry && ST_MakeEnvelope(:bb_w, :bb_s, :bb_e, :bb_n, 4326) "
            "AND ST_Intersects(r_bb.geometry, ST_MakeEnvelope(:bb_w, :bb_s, :bb_e, :bb_n, 4326))))"
        )
        p.update(bb_w=f.bbox[0], bb_s=f.bbox[1], bb_e=f.bbox[2], bb_n=f.bbox[3])
    return where, p


def parse_bbox(value: str) -> tuple[float, float, float, float]:
    """'w,s,e,n' -> (w, s, e, n). Бросает AppError(invalid_bbox)."""
    from app.core.errors import AppError

    try:
        w, s, e, n = (float(x) for x in value.split(","))
    except ValueError as exc:
        raise AppError("invalid_bbox", "bbox должен иметь вид west,south,east,north (числа)") from exc
    if not (-180 <= w < e <= 180 and -90 <= s < n <= 90):
        raise AppError("invalid_bbox", "bbox вне допустимых границ или west >= east / south >= north")
    return w, s, e, n
