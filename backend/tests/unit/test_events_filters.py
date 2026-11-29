"""Построение WHERE для фильтров доски: только bind-параметры, предикаты фазы, защита от инъекций."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime

import pytest

from app.modules.events.filters import EventFilters, build_where, prefix_tsquery

NOW = datetime(2026, 7, 1, tzinfo=UTC)


def test_prefix_tsquery_is_injection_safe():
    assert prefix_tsquery("Кубок Вятки") == "кубок:* & вятки:*"
    assert prefix_tsquery("a b") is None
    evil = prefix_tsquery("x'); DROP TABLE events; -- | & !")
    assert evil is not None and ";" not in evil and "'" not in evil and "--" not in evil and "|" not in evil and "!" not in evil
    assert len(prefix_tsquery("один два три четыре пять шесть семь восемь").split(" & ")) == 6


def test_default_board_filter():
    where, p = build_where(EventFilters(), NOW, None)
    assert where[0].startswith("e.status IN") and "NOT (e.status = 'completed'" in where[1] and p == {"now": NOW}


def test_all_filters_use_bind_parameters_only():
    f = EventFilters(disciplines=["road"], formats=["race"], phases=["registration_open"], date_from=NOW, date_to=NOW,
                     distance_min=50, distance_max=120, ascent_min=100, ascent_max=2000, surface="gravel", has_free_slots=True,
                     favorites_only=True, organizer_id=uuid.uuid4(), q="кубок", bbox=(40, 55, 55, 60), registration_open=True)
    where, p = build_where(f, NOW, uuid.uuid4())
    sql = " AND ".join(where)
    for name in ("disc", "fmt", "dfrom", "dto", "dmin", "dmax", "amin", "amax", "tsq", "uid", "org", "bb_w", "bb_n"):
        assert f":{name}" in sql and name in p, name
    assert "road" not in sql and "кубок" not in sql                       # значения не подставляются в SQL
    assert "'gravel'" in sql                                               # единственное — ключ из белого списка
    assert "ST_MakeEnvelope" in sql and "e.search @@ to_tsquery('russian', :tsq)" in sql


def test_surface_not_in_whitelist_is_ignored():
    where, _ = build_where(EventFilters(surface="x'; DROP TABLE routes;--"), NOW, None)
    assert "DROP" not in " ".join(where)


def test_unknown_phase_rejected():
    from app.core.errors import AppError
    with pytest.raises(AppError):
        build_where(EventFilters(phases=["evil"]), NOW, None)


def test_archived_none_removes_archive_filter():
    where, _ = build_where(EventFilters(archived=None), NOW, None)
    assert len(where) == 1
