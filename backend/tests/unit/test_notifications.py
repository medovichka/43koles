from __future__ import annotations

from datetime import timedelta

import pytest

from app.core.security import new_link_code
from app.modules.notifications.policy import (
    SettingRow, channel_enabled, classify_vk_error, dedup_key, extract_link_code, resolve_channels, retry_delay,
)
from app.modules.notifications.templates import CATALOG, ESSENTIAL, render


def test_every_template_renders_without_unfilled_placeholders():
    payload = {"title": "Кубок Вятки", "slug": "kubok", "distance": "100 км", "reason": "погода", "fields": ["start_at"], "announcement_title": "Смена места",
               "threat": "вероятность осадков до 80%", "detail": "Подтвердите участие.", "decision": "approve", "kind": "final"}
    for t in CATALOG:
        r = render(t, payload)
        assert r.title and r.body and "{" not in r.body and "}" not in r.body, t


def test_render_specifics_and_links():
    r = render("event_cancelled", {"title": "Гонка", "slug": "gonka", "reason": "шторм"})
    assert r.body == "«Гонка» отменено. Причина: шторм." and r.link_path == "/events/gonka"
    assert render("event_cancelled", {"title": "Гонка", "slug": "g"}).body == "«Гонка» отменено."
    assert render("event_updated", {"title": "X", "slug": "x", "fields": ["start_at", "start_point"]}).body.endswith("время старта, место старта. Проверьте страницу события.")
    assert render("results_published", {"title": "X", "slug": "x", "kind": "preliminary"}).link_path == "/events/x?tab=results"
    assert "отклонено. Причина: нет описания." in render("moderation_result", {"title": "X", "decision": "reject", "reason": "нет описания"}).body
    assert render("organizer_application_result", {"decision": "approved"}).link_path == "/organizer"
    assert render("unknown_type", {"title": "T"}).body == "T"


def test_retry_schedule():
    assert [retry_delay(n) for n in range(0, 7)] == [None, timedelta(minutes=1), timedelta(minutes=5), timedelta(minutes=30), timedelta(hours=2), timedelta(hours=12), None]


def test_channel_resolution_priority():
    rows = [SettingRow("vk", "*", False), SettingRow("vk", "event_reminder", True), SettingRow("email", "announcement", False)]
    assert not channel_enabled(rows, "vk", "announcement")             # канал целиком выключен
    assert channel_enabled(rows, "vk", "event_reminder")               # точная настройка важнее '*'
    assert not channel_enabled(rows, "email", "announcement") and channel_enabled(rows, "email", "event_reminder")
    assert channel_enabled([], "vk", "anything")                       # по умолчанию включено
    assert channel_enabled([SettingRow("in_app", "*", False)], "in_app", "event_cancelled")   # существенное нельзя отключить в In-App
    assert not channel_enabled([SettingRow("in_app", "*", False)], "in_app", "announcement")


def test_resolve_channels_respects_contacts():
    assert resolve_channels([], "announcement", has_vk=False, email_verified=False) == ["in_app"]
    assert resolve_channels([], "announcement", has_vk=True, email_verified=True) == ["vk", "email", "in_app"]
    assert resolve_channels([SettingRow("email", "*", False)], "announcement", has_vk=True, email_verified=True) == ["vk", "in_app"]


def test_dedup_key_and_link_code():
    assert dedup_key("route_changed", "e1", "u1", "v2", "vk") == "route_changed:e1:u1:v2:vk" and dedup_key("x", None, "u", "1", "email") == "x:-:u:1:email"
    assert extract_link_code("привет! мой код k43-ab3cde, спасибо") == "K43-AB3CDE"
    assert extract_link_code("K43-ABCDEF0") is None and extract_link_code("K43-IIIIII") is None and extract_link_code("") is None
    for _ in range(50):
        assert extract_link_code(f"код {new_link_code()}") is not None             # генератор и разборщик согласованы


@pytest.mark.parametrize("code,kind", [(901, "denied"), (902, "denied"), (6, "retry"), (9, "retry"), (100, "permanent"), (5, "permanent")])
def test_vk_error_classification(code, kind):
    assert classify_vk_error(code) == kind


def test_essential_types_exist():
    assert ESSENTIAL <= set(CATALOG)


# ── insert_in_app: один INSERT … unnest вместо executemany ──
def test_in_app_insert_is_single_statement_not_executemany() -> None:
    """Регресс: список параметров в execute() — executemany, у него RETURNING не возвращает строк
    (ResourceClosedError → 500 при публикации протокола для ≥ 2 участников)."""
    import asyncio
    import uuid as _uuid

    from app.modules.notifications.repository import NotificationRepository, in_app_columns

    rows = [{"id": _uuid.uuid4(), "user_id": _uuid.uuid4(), "type": "results_published", "title": f"t{i}", "body": None,
             "link": "/events/x", "dedup": f"k{i}"} for i in range(3)]
    cols = in_app_columns(rows)
    assert cols["user_ids"] == [r["user_id"] for r in rows] and cols["dedups"] == ["k0", "k1", "k2"]

    calls: list[object] = []

    class _Res:
        def all(self) -> list[tuple[object]]:
            return [(r["user_id"],) for r in rows[:2]]   # третий — дубликат по dedup_key

    class _Session:
        async def execute(self, _stmt: object, params: object) -> _Res:
            calls.append(params)
            return _Res()

    got = asyncio.run(NotificationRepository(_Session()).insert_in_app(rows))  # type: ignore[arg-type]
    assert len(calls) == 1 and isinstance(calls[0], dict), "параметры должны идти одним словарём, не списком"
    assert got == {rows[0]["user_id"], rows[1]["user_id"]}
