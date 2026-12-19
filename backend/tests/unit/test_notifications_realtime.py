"""Реал-тайм уведомлений (SSE): публикация сигнала в Valkey и освобождение ресурсов потока."""
from __future__ import annotations

from app.modules.notifications import service as notif


def test_pub_client_is_created_without_name_error(monkeypatch):
    # Раньше _get_pub_redis() падал с NameError (get_settings не импортирован), исключение глушилось
    # в _publish_users — и SSE-сигналы «есть новое уведомление» не отправлялись никогда.
    monkeypatch.setattr(notif, "_pub_client", None)
    client = notif._get_pub_redis()
    assert client is not None
    assert notif._get_pub_redis() is client      # один клиент на процесс
    monkeypatch.setattr(notif, "_pub_client", None)
