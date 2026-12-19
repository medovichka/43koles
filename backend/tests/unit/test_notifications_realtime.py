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


class _FakeSession:
    def __init__(self) -> None:
        self.closed = False

    async def close(self) -> None:
        self.closed = True


async def test_sse_stream_releases_db_session_before_streaming():
    # Аутентификация (principal_optional) могла взять соединение из пула; yield-зависимость сессии
    # закрывается только после окончания ответа, т.е. для SSE — через часы. Поток обязан отпустить его сразу.
    from uuid import uuid4

    from fastapi.responses import StreamingResponse

    from app.core.config import get_settings
    from app.core.principal import Principal
    from app.modules.notifications.router import notifications_stream

    session = _FakeSession()
    resp = await notifications_stream(None, Principal(uuid4(), "athlete", True), get_settings(), session)  # type: ignore[arg-type]
    assert isinstance(resp, StreamingResponse)
    assert session.closed
