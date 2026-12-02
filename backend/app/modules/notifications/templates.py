"""Шаблоны уведомлений (чистые функции). Один и тот же текст используется для VK, e-mail и In-App."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

# тип -> (заголовок, шаблон тела). Плейсхолдеры: {title} — название события, {reason}, {detail}.
CATALOG: dict[str, tuple[str, str]] = {
    "registration_confirmed": ("Участие подтверждено", "Вы зарегистрированы на «{title}». Дистанция: {distance}. Увидимся на старте!"),
    "registration_pending": ("Заявка отправлена", "Заявка на «{title}» передана организатору. Мы сообщим о решении."),
    "registration_waitlist": ("Вы в листе ожидания", "На «{title}» мест нет — вы в листе ожидания. Если место освободится, участие подтвердится автоматически."),
    "waitlist_promoted": ("Освободилось место!", "Для вас освободилось место на «{title}». {detail}"),
    "registration_rejected": ("Заявка отклонена", "Организатор отклонил заявку на «{title}».{reason_part}"),
    "event_updated": ("Событие изменено", "В «{title}» изменились важные параметры: {fields}. Проверьте страницу события."),
    "route_changed": ("Маршрут изменён", "Организатор обновил маршрут «{title}». Скачайте актуальный GPX."),
    "event_cancelled": ("Событие отменено", "«{title}» отменено.{reason_part}"),
    "announcement": ("Объявление организатора", "«{title}»: {announcement_title}"),
    "moderation_result": ("Результат модерации", "{decision_text}"),
    "weather_alert": ("Погода на старте", "«{title}»: ожидается {threat}. Подготовьтесь к условиям."),
    "event_reminder": ("Завтра старт", "Напоминаем: завтра «{title}». Проверьте экипировку и маршрут."),
    "results_published": ("Опубликованы результаты", "Результаты «{title}» опубликованы ({kind_text})."),
    "protocol_reminder": ("Опубликуйте протокол", "«{title}» завершено, но финальный протокол ещё не опубликован."),
    "organizer_application_result": ("Заявка организатора", "{decision_text}"),
}
TYPES = tuple(CATALOG)
CHANNELS = ("vk", "email", "in_app")
# Типы, которые нельзя отключить (операционные: без них участник потеряет важную информацию)
ESSENTIAL = frozenset({"event_cancelled", "waitlist_promoted", "registration_confirmed", "registration_rejected", "moderation_result", "organizer_application_result"})


@dataclass(frozen=True)
class Rendered:
    title: str
    body: str
    link_path: str | None


class _Safe(dict[str, Any]):
    def __missing__(self, key: str) -> str:
        return ""


def _prepare(type_: str, p: dict[str, Any]) -> dict[str, Any]:
    d = dict(p)
    reason = (d.get("reason") or "").strip()
    d["reason_part"] = f" Причина: {reason}." if reason else ""
    d["fields"] = ", ".join(_FIELD_RU.get(f, f) for f in d.get("fields", [])) or "дата, место или регистрация"
    d["kind_text"] = "финальный протокол" if d.get("kind") == "final" else "предварительные"
    decision = d.get("decision")
    if type_ == "moderation_result":
        d["decision_text"] = {"approve": f"Событие «{d.get('title', '')}» опубликовано.", "reject": f"Событие «{d.get('title', '')}» отклонено.{d['reason_part']}",
                              "unpublish": f"Событие «{d.get('title', '')}» снято с публикации.{d['reason_part']}"}.get(decision, "Статус события изменён.")
    if type_ == "organizer_application_result":
        d["decision_text"] = "Заявка одобрена: теперь вам доступен кабинет организатора." if decision == "approved" else f"Заявка отклонена.{d['reason_part']}"
    return d


_FIELD_RU = {"start_at": "время старта", "end_at": "время окончания", "start_point": "место старта", "start_address": "адрес старта", "registration_deadline": "срок регистрации"}


def render(type_: str, payload: dict[str, Any]) -> Rendered:
    title_t, body_t = CATALOG.get(type_, ("Уведомление", "{title}"))
    body = " ".join(body_t.format_map(_Safe(_prepare(type_, payload))).split())
    slug = payload.get("slug")
    link = f"/events/{slug}" if slug else payload.get("link_path")
    if type_ == "results_published" and slug:
        link = f"/events/{slug}?tab=results"
    if type_ in ("organizer_application_result",):
        link = "/organizer"
    # Отклонение/снятие с публикации: организатор должен попасть в редактор своего события, а не на публичную страницу.
    if type_ == "moderation_result" and payload.get("decision") in ("reject", "unpublish") and payload.get("event_id"):
        link = f"/organizer/events/{payload['event_id']}"
    return Rendered(title_t, body, link)
