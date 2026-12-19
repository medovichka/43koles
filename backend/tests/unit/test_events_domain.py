"""Автомат статусов, фазы, правила правок и политики доступа (включая IDOR)."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from app.core.errors import AppError
from app.core.principal import Principal
from app.modules.events import domain as d
from app.modules.events.policies import Cap, can_view_event, capabilities, has_cap
from app.modules.routes.policies import can_revise_route, can_see_waypoints, can_view_route

NOW = datetime(2026, 7, 1, 12, 0, tzinfo=UTC)
H = timedelta(hours=1)


# ───────── автомат статусов ─────────
@pytest.mark.parametrize("status,action,new", [
    ("draft", "submit", "pending_review"), ("rejected", "submit", "pending_review"),
    ("pending_review", "approve", "published"), ("pending_review", "reject", "rejected"),
    ("published", "unpublish", "draft"), ("published", "cancel", "cancelled"), ("published", "complete", "completed"),
])
def test_valid_transitions(status, action, new):
    assert d.transition(status, action) == new


@pytest.mark.parametrize("status,action", [
    ("draft", "approve"), ("draft", "cancel"), ("completed", "unpublish"), ("cancelled", "submit"),
    ("rejected", "approve"), ("published", "submit"), ("pending_review", "cancel"), ("completed", "cancel"),
])
def test_invalid_transitions_raise_409(status, action):
    with pytest.raises(AppError) as e:
        d.transition(status, action)
    assert e.value.code == "invalid_status_transition" and e.value.status == 409


def test_terminal_states_have_no_exits():
    assert not [k for k in d.TRANSITIONS if k[0] in ("completed", "cancelled")]


# ───────── правила правок ─────────
def test_draft_and_rejected_fully_editable():
    assert d.check_edit("draft", {"title", "discipline_id", "start_at"}) == set()
    assert d.check_edit("rejected", {"format_id"}) == set()


def test_pending_review_locked_and_final_states_locked():
    for status in ("pending_review", "completed", "cancelled"):
        with pytest.raises(AppError) as e:
            d.check_edit(status, {"summary"})
        assert e.value.code == "invalid_status_transition"


def test_published_descriptive_edit_is_free_critical_is_reported():
    assert d.check_edit("published", {"summary", "fee_note", "description_md", "external_url"}) == set()
    assert d.check_edit("published", {"summary", "start_at", "registration_deadline"}) == {"start_at", "registration_deadline"}
    with pytest.raises(AppError):
        d.check_edit("published", {"discipline_id"})
    with pytest.raises(AppError):
        d.check_edit("published", {"registration_mode"})


# ───────── фазы ─────────
def phase(status="published", start=NOW + 48 * H, end=NOW + 50 * H, opens=None, deadline=None):
    return d.compute_phase(status=status, start_at=start, end_at=end, registration_opens_at=opens, registration_deadline=deadline, now=NOW)


def test_phases():
    assert phase() == "registration_open"
    assert phase(opens=NOW + H) == "registration_soon"
    assert phase(opens=NOW - H) == "registration_open"
    assert phase(deadline=NOW - H) == "registration_closed"
    assert phase(start=NOW - H, end=NOW + H) == "in_progress"
    assert phase(start=NOW - 3 * H, end=NOW - H) == "finished"
    assert phase(status="completed") == "finished"
    assert phase(status="cancelled", start=NOW - 3 * H, end=NOW - H) == "cancelled"


def test_phase_filter_sql_covers_every_phase_and_rejects_unknown():
    assert set(d.PHASE_SQL) == set(d.PHASES)
    assert ":now" in d.phases_predicate(["registration_open", "in_progress"]) and " OR " in d.phases_predicate(["registration_open", "in_progress"])
    with pytest.raises(AppError) as e:
        d.phases_predicate(["nope"])
    assert e.value.code == "validation_error"
    assert d.archived_predicate(True) != d.archived_predicate(False)


def test_date_validation():
    assert d.validate_dates(start_at=NOW, end_at=NOW + H, opens_at=None, deadline=NOW - H) == []
    codes = {e["code"] for e in d.validate_dates(start_at=NOW, end_at=NOW, opens_at=NOW - H, deadline=NOW + H)}
    assert codes == {"before_start", "after_start"}
    assert d.validate_dates(start_at=NOW, end_at=NOW + H, opens_at=NOW - H, deadline=NOW - 2 * H)[0]["code"] == "after_deadline"


@pytest.mark.parametrize("kw,expected", [
    (dict(mode="auto", status="published", opens_at=None, deadline=None, start_at=NOW + H), None),
    (dict(mode="open", status="published", opens_at=None, deadline=None, start_at=NOW + H), None),
    (dict(mode="external", status="published", opens_at=None, deadline=None, start_at=NOW + H), "registration_not_open"),
    (dict(mode="auto", status="draft", opens_at=None, deadline=None, start_at=NOW + H), "registration_closed"),
    (dict(mode="auto", status="published", opens_at=NOW + H, deadline=None, start_at=NOW + 5 * H), "registration_not_open"),
    (dict(mode="auto", status="published", opens_at=None, deadline=NOW - H, start_at=NOW + 5 * H), "registration_closed"),
    (dict(mode="auto", status="published", opens_at=None, deadline=None, start_at=NOW - H), "registration_closed"),
])
def test_registration_window(kw, expected):
    assert d.registration_window_state(now=NOW, **kw) == expected


# ───────── политики событий (IDOR) ─────────
OWNER, STRANGER, ADMIN, CO, TIMER = (Principal(uuid4(), r) for r in ("organizer", "organizer", "admin", "athlete", "athlete"))


def test_stranger_cannot_see_foreign_draft_but_sees_public():
    for st in ("draft", "pending_review", "rejected"):
        assert not can_view_event(None, st, OWNER.id, None)
        assert not can_view_event(STRANGER, st, OWNER.id, None)
        assert can_view_event(OWNER, st, OWNER.id, None) and can_view_event(ADMIN, st, OWNER.id, None)
        assert can_view_event(CO, st, OWNER.id, "co_organizer") and can_view_event(TIMER, st, OWNER.id, "timer")
    for st in ("published", "completed", "cancelled"):
        assert can_view_event(None, st, OWNER.id, None)


def test_capability_matrix():
    assert capabilities(None, OWNER.id, None) == frozenset()
    assert capabilities(STRANGER, OWNER.id, None) == frozenset()
    assert capabilities(OWNER, OWNER.id, None) == frozenset(Cap)
    # admin — только модерация: видит непубличное и заявки, но не ведёт кабинет организатора
    assert capabilities(ADMIN, OWNER.id, None) == frozenset({Cap.VIEW_PRIVATE, Cap.VIEW_REGISTRATIONS})
    co = capabilities(CO, OWNER.id, "co_organizer")
    assert Cap.EDIT in co and Cap.MANAGE_REGISTRATIONS in co and Cap.ENTER_RESULTS in co
    assert Cap.DELETE not in co and Cap.MANAGE_COLLABORATORS not in co
    timer = capabilities(TIMER, OWNER.id, "timer")
    assert timer == {Cap.VIEW_PRIVATE, Cap.VIEW_REGISTRATIONS, Cap.ENTER_RESULTS}
    assert not has_cap(TIMER, Cap.EDIT, OWNER.id, "timer") and not has_cap(STRANGER, Cap.ENTER_RESULTS, OWNER.id, None)
    assert not has_cap(Principal(OWNER.id, "athlete"), Cap.DELETE, uuid4(), None)   # чужое событие — даже с тем же id роли нет


# ───────── политики маршрутов ─────────
def test_route_visibility():
    vis_private = {"is_public": False, "created_by": OWNER.id, "organizers": [OWNER.id], "collaborators": [CO.id]}
    assert not can_view_route(None, vis_private) and not can_view_route(STRANGER, vis_private)
    assert can_view_route(OWNER, vis_private) and can_view_route(ADMIN, vis_private) and can_view_route(CO, vis_private)
    assert can_view_route(None, {**vis_private, "is_public": True})
    # опорные точки маршрута видны всем: публичная карта события рисует точки как редактор
    assert can_see_waypoints(OWNER, OWNER.id) and can_see_waypoints(ADMIN, OWNER.id)
    assert can_see_waypoints(STRANGER, OWNER.id) and can_see_waypoints(None, OWNER.id)
    assert can_revise_route(OWNER, OWNER.id) and can_revise_route(ADMIN, OWNER.id) and not can_revise_route(STRANGER, OWNER.id)


def test_unchanged_instant_in_other_offset_is_not_an_edit():
    # Форма шлёт время в поясе события (+03:00), БД возвращает UTC: это не изменение критического поля.
    from datetime import UTC, datetime, timedelta, timezone

    from app.modules.events.service import EventsService

    utc = datetime(2027, 5, 1, 7, 0, tzinfo=UTC)
    msk = datetime(2027, 5, 1, 10, 0, tzinfo=timezone(timedelta(hours=3)))
    assert EventsService._same(utc, msk)
    assert not EventsService._same(utc, msk + timedelta(minutes=1))
    assert EventsService._same(None, None) and not EventsService._same(None, utc)
