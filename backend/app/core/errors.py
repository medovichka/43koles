"""Доменные исключения и реестр кодов ошибок (чистый модуль, без FastAPI).

HTTP-представление RFC 9457 (application/problem+json) — в app/core/problem.py."""
from __future__ import annotations

from typing import Any

TYPE_BASE = "https://43kolesa.ru/errors/"

# code -> (HTTP status, заголовок). Справочник кодов — раздел 6.2 (+ помеченные «ext» расширения).
ERRORS: dict[str, tuple[int, str]] = {
    # 400
    "invalid_cursor": (400, "Некорректный курсор пагинации"),
    "invalid_bbox": (400, "Некорректная область bbox"),
    "invalid_csv": (400, "Некорректный CSV-файл"),
    "invalid_token": (400, "Недействительный или просроченный токен"),  # ext
    # 401
    "invalid_credentials": (401, "Неверный e-mail или пароль"),
    "unauthorized": (401, "Требуется авторизация"),  # ext
    "token_expired": (401, "Срок действия токена истёк"),
    "token_revoked": (401, "Токен отозван"),
    "refresh_reuse_detected": (401, "Обнаружено повторное использование refresh-токена"),
    # 403
    "forbidden": (403, "Недостаточно прав"),
    "email_not_verified": (403, "E-mail не подтверждён"),
    "user_blocked": (403, "Учётная запись заблокирована"),
    "csrf_failed": (403, "Проверка CSRF не пройдена"),
    "not_event_owner": (403, "Вы не являетесь организатором события"),
    # 404
    "not_found": (404, "Не найдено"),
    # 409
    "email_already_exists": (409, "E-mail уже зарегистрирован"),
    "slug_conflict": (409, "Адрес события (slug) уже занят"),
    "already_registered": (409, "Вы уже зарегистрированы на это событие"),
    "capacity_exceeded": (409, "Нет свободных мест"),
    "registration_closed": (409, "Регистрация закрыта"),
    "registration_not_open": (409, "Регистрация ещё не открыта"),
    "invalid_status_transition": (409, "Недопустимый переход статуса"),
    "bib_already_taken": (409, "Стартовый номер уже занят"),
    "organizer_application_pending": (409, "Заявка на статус организатора уже подана"),
    "final_protocol_exists": (409, "Финальный протокол уже опубликован"),
    "vk_already_linked": (409, "Этот аккаунт VK уже привязан"),
    "distance_in_use": (409, "Дистанция используется (есть заявки или результаты)"),  # ext
    "capacity_below_registered": (409, "Лимит не может быть меньше числа заявок"),  # ext
    "already_organizer": (409, "Вы уже являетесь организатором"),  # ext
    # 413 / 415
    "file_too_large": (413, "Файл слишком большой"),
    "unsupported_file_type": (415, "Неподдерживаемый тип файла"),  # ext
    # 422
    "validation_error": (422, "Ошибка валидации"),
    "weak_password": (422, "Слишком слабый пароль"),
    "gpx_parse_error": (422, "Не удалось разобрать GPX"),
    "gpx_jump_detected": (422, "В треке обнаружен «скачок» координат"),
    "route_out_of_bounds": (422, "Точка вне обслуживаемой области"),
    "too_many_waypoints": (422, "Слишком много опорных точек"),
    "event_requires_distance": (422, "У события должна быть хотя бы одна дистанция"),
    "waiver_required": (422, "Необходимо принять регламент и дисклеймер"),
    # 429
    "rate_limit_exceeded": (429, "Слишком много запросов"),
    # 5xx
    "internal_error": (500, "Внутренняя ошибка сервера"),
    "routing_unavailable": (503, "Сервис маршрутизации недоступен"),
    "weather_unavailable": (503, "Сервис погоды недоступен"),
    "service_unavailable": (503, "Сервис временно недоступен"),
}


class AppError(Exception):
    """Доменное исключение; code обязан быть в ERRORS."""

    def __init__(
        self,
        code: str,
        detail: str | None = None,
        *,
        errors: list[dict[str, Any]] | None = None,
        headers: dict[str, str] | None = None,
        extra: dict[str, Any] | None = None,
    ) -> None:
        if code not in ERRORS:
            raise KeyError(f"unknown error code: {code}")
        self.code = code
        self.status, self.title = ERRORS[code]
        self.detail = detail
        self.errors = errors or []
        self.headers = headers or {}
        self.extra = extra or {}
        super().__init__(f"{code}: {detail}" if detail else code)


def not_found(what: str = "Объект") -> AppError:
    return AppError("not_found", f"{what} не найден")


def validation_error(field: str, message: str, code: str = "invalid") -> AppError:
    return AppError("validation_error", message, errors=[{"field": field, "code": code, "message": message}])
