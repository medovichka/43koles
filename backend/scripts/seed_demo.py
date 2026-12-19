"""Демо-данные для локальной разработки и проверки сценариев. НЕ для продакшена.

Идёт через настоящий REST API (организатор создаёт события и маршруты, модератор одобряет,
спортсмены регистрируются, организатор публикует протокол) — то есть сид заодно прогоняет
сквозные сценарии. Напрямую в БД делается только то, чего API не позволяет:
  * подтверждение e-mail демо-спортсменов (письма локально не уходят);
  * перенос дат «прошедших» событий в прошлое (API не даёт создать событие задним числом).

Запуск (API на :8000, БД из scripts/dev-env.sh):
    cd backend && source ../scripts/dev-env.sh
    .venv/bin/python cli.py create-admin --email admin@demo.example.org --password 'Vyatka-Moder-2026!'
    .venv/bin/python cli.py create-organizer --email org@demo.example.org --password 'Vyatka-Start-2026!'
    PYTHONPATH=. .venv/bin/python scripts/seed_demo.py

Повторный запуск добавляет события ещё раз (у слагов суффикс), пользователи переиспользуются.
"""
from __future__ import annotations

import asyncio
import io
import math
import os
import random
from datetime import UTC, datetime, timedelta

import asyncpg
import httpx

from app.core.config import get_settings
from app.core.security import create_access_token, verify_password
from cli import create_role_user

API = os.environ.get("SEED_API", "http://localhost:8000/api/v1")
DB = os.environ.get("K43_DATABASE_URL", "postgresql://kolesa:kolesa@localhost:5432/kolesa").replace("+asyncpg", "")
ADMIN = ("admin@demo.example.org", "Vyatka-Moder-2026!")
ORG = ("org@demo.example.org", "Vyatka-Start-2026!")
ATHLETE_PASSWORD = "Vyatka-Pedal-2026!"
ATHLETES = [
    ("rider@demo.example.org", "Сидорова", "Анна", "Киров", 1994, "f"),
    ("ivanov@demo.example.org", "Иванов", "Пётр", "Киров", 1988, "m"),
    ("kuzmin@demo.example.org", "Кузьмин", "Олег", "Слободской", 1979, "m"),
    ("belova@demo.example.org", "Белова", "Мария", "Кирово-Чепецк", 2001, "f"),
    ("orlov@demo.example.org", "Орлов", "Денис", "Киров", 1996, "m"),
    ("zaitseva@demo.example.org", "Зайцева", "Ольга", "Котельнич", 1985, "f"),
]

# Старты вокруг Кирова: (название места, адрес, lat, lon)
PLACES = [
    ("Парк Победы", "Киров, Октябрьский пр-т, 130", 58.5844, 49.6481),
    ("Стадион «Динамо»", "Киров, ул. Ленина, 104", 58.5950, 49.6680),
    ("Заречный парк", "Киров, Заречный парк", 58.6290, 49.6420),
    ("Набережная Грина", "Киров, наб. Грина", 58.6040, 49.6810),
    ("Слободской, Соборная площадь", "Слободской, ул. Советская", 58.7210, 50.1800),
    ("Кирово-Чепецк, ДК «Дружба»", "Кирово-Чепецк, пр-т Мира", 58.5560, 50.0440),
]

EVENTS = [
    # (заголовок, дисциплина, формат, дней от сегодня, длительность ч, место, [(дистанция, км, лимит)], режим)
    ("Кубок Вятки: шоссейная групповая гонка", "road", "race", 12, 5, 0, [("Элита, 96 км", 96, 60), ("Любители, 48 км", 48, 80)], "auto"),
    ("Гравийный марафон «Вятские увалы»", "gravel", "xc_marathon", 26, 8, 2, [("Длинная, 120 км", 120, 100), ("Короткая, 60 км", 60, None)], "auto"),
    ("Бревет 200 км «Слободской — Киров»", "road", "brevet", 40, 14, 4, [("200 км", 200, None)], "open"),
    ("МТБ-кросс в Заречном парке", "mtb", "race", 9, 4, 2, [("Мужчины, 5 кругов", 25, 40), ("Женщины, 3 круга", 15, 30)], "manual"),
    ("Вечерний групповой заезд по набережной", "road", "group_ride", 3, 2, 3, [("Темп 25 км/ч, 35 км", 35, 20)], "auto"),
    ("Критериум «Огни Октябрьского»", "road", "criterium", 55, 3, 1, [("Открытая группа", 30, 3)], "auto"),
    ("Тренировка МТБ для новичков", "mtb", "training", 6, 2, 2, [("Техника, 12 км", 12, 15)], "auto"),
    ("Гравийная разведка Чепецкого берега", "gravel", "group_ride", 75, 6, 5, [("80 км", 80, None)], "external"),
]
PAST_EVENTS = [
    ("Осенняя разделка «Вятка-ТТ»", "road", "time_trial", -45, 3, 0, [("Индивидуальная, 20 км", 20, 50)], "auto"),
    ("Кросс-кантри «Золотая осень»", "mtb", "race", -70, 5, 2, [("Открытый класс, 30 км", 30, 60)], "auto"),
]


def loop_route(lat: float, lon: float, km: float, seed: int) -> list[list[float]]:
    """Замкнутая «петля» нужной длины вокруг старта — [lon, lat] (порядок API/GeoJSON)."""
    rnd = random.Random(seed)
    r_km = km / (2 * math.pi) / 1.15
    n = max(40, int(km * 3))
    pts: list[list[float]] = []
    phase = rnd.uniform(0, 2 * math.pi)
    for i in range(n + 1):
        a = 2 * math.pi * i / n
        wob = 1 + 0.18 * math.sin(3 * a + phase) + 0.07 * math.sin(7 * a)
        dy = r_km * wob * (math.sin(a) - 0)
        dx = r_km * wob * (math.cos(a) - 1)
        pts.append([round(lon + dx / (111.32 * math.cos(math.radians(lat))), 6), round(lat + dy / 110.57, 6)])
    pts[-1] = pts[0]
    return pts


def check(r: httpx.Response) -> httpx.Response:
    if r.is_error:
        raise SystemExit(f"{r.request.method} {r.request.url} -> {r.status_code}: {r.text[:600]}")
    return r


async def login(c: httpx.AsyncClient, email: str, password: str) -> dict[str, str]:
    """Токен выпускается напрямую: /auth/login ограничен по IP, а сиду нужно ~10 входов подряд.
    Пароль всё равно проверяется — сид не обходит аутентификацию демо-аккаунтов."""
    db = await asyncpg.connect(DB)
    row = await db.fetchrow("SELECT id, role, token_version, password_hash FROM users WHERE email=$1", email)
    await db.close()
    if row is None or not await verify_password(row["password_hash"], password):
        raise SystemExit(f"нет демо-пользователя {email} или неверный пароль")
    s = get_settings()
    token, _ = create_access_token(user_id=str(row["id"]), role=row["role"], ver=row["token_version"],
                                   key=s.jwt_secret.get_secret_value(), kid=s.jwt_kid, ttl_seconds=3600)
    return {"Authorization": f"Bearer {token}"}


async def ensure_athletes(c: httpx.AsyncClient, db: asyncpg.Connection) -> list[dict[str, str]]:
    headers = []
    for email, last, first, city, year, gender in ATHLETES:
        # /auth/register ограничен по IP (rate limit) — демо-аккаунты создаём той же функцией, что cli.py
        await create_role_user("athlete", email, ATHLETE_PASSWORD, last, first)
        await db.execute("UPDATE users SET email_verified_at = coalesce(email_verified_at, now()), profile_public = true WHERE email=$1", email)
        h = await login(c, email, ATHLETE_PASSWORD)
        check(await c.patch(f"{API}/users/me", headers=h, json={"city": city, "birth_year": year, "gender": gender}))
        headers.append(h)
    return headers


async def create_event(c: httpx.AsyncClient, org: dict[str, str], admin: dict[str, str], dicts: dict, spec: tuple, n: int) -> dict:
    title, disc, fmt, days, hours, place_i, dists, mode = spec
    place, addr, lat, lon = PLACES[place_i]
    disc_id = disc
    fmt_id = fmt
    # отрицательные дни — событие создаётся в будущем и потом переносится в прошлое
    start = (datetime.now(UTC) + timedelta(days=abs(days) if days > 0 else 30)).replace(hour=6, minute=0, second=0, microsecond=0)
    body = {
        "title": title, "summary": f"{place}: старт в {start:%H:%M} по Москве (+1 ч к UTC+3 — время Кирова).",
        "description_md": (f"## О старте\n\n{title} — открытое мероприятие для любителей и спортсменов Кировской области.\n\n"
                           "## Программа\n\n- за 1 ч до старта — выдача номеров\n- за 15 мин — брифинг\n- старт и финиш — у места сбора\n\n"
                           "## Экипировка\n\nШлем обязателен. Возьмите воду, запасную камеру и фонарь, если заезд вечерний."),
        "discipline_id": disc_id, "format_id": fmt_id,
        "start_at": start.isoformat(), "end_at": (start + timedelta(hours=hours)).isoformat(), "timezone": "Europe/Kirov",
        "registration_mode": mode, "waitlist_enabled": mode in ("auto", "manual"),
        "start_point": {"lat": lat, "lon": lon}, "start_point_name": place, "start_address": addr,
        "external_url": "https://example.org/registration" if mode == "external" else None,
        "fee_note": "Бесплатно" if fmt in ("group_ride", "training") else "Стартовый взнос 500 ₽ на месте",
        "slug": None,
    }
    r = await c.post(f"{API}/organizer/events", json=body, headers=org)
    check(r)
    ev = r.json()
    distances = []
    for i, (dtitle, km, cap) in enumerate(dists):
        route = await c.post(f"{API}/organizer/routes", headers=org, json={
            "name": f"{title} — {dtitle}", "source": "manual", "coordinates": loop_route(lat, lon, km, n * 10 + i),
            "points": [{"kind": "water", "name": "Вода", "lat": lat + 0.01, "lon": lon + 0.01}] if km > 40 else [],
            "compute_acp": fmt == "brevet"})
        check(route)
        distances.append({"title": dtitle, "route_id": route.json()["id"], "capacity": cap, "time_limit_minutes": int(km * 4) if fmt == "brevet" else None})
    r = await c.put(f"{API}/organizer/events/{ev['id']}/distances", json=distances, headers=org)
    check(r)
    r = await c.post(f"{API}/organizer/events/{ev['id']}/submit", headers=org)
    check(r)
    r = await c.post(f"{API}/admin/events/{ev['id']}/approve", headers=admin, json={})
    check(r)
    full = (await c.get(f"{API}/events/{ev['slug']}")).json()
    return full


async def main() -> None:
    db = await asyncpg.connect(DB)
    async with httpx.AsyncClient(timeout=60) as c:
        admin = await login(c, *ADMIN)
        org = await login(c, *ORG)
        athletes = await ensure_athletes(c, db)
        dicts = (await c.get(f"{API}/dictionaries")).json()

        created = []
        for n, spec in enumerate(EVENTS + PAST_EVENTS):
            ev = await create_event(c, org, admin, dicts, spec, n)
            created.append((spec, ev))
            print("событие:", ev["slug"])

        # Регистрации: первые события — популярные; маленький критериум заполняется до листа ожидания
        for (spec, ev) in created:
            if spec[7] in ("external", "open"):
                continue
            dist = ev["distances"]
            for j, h in enumerate(athletes):
                if (j + len(spec[0])) % 3 == 0 and spec[3] > 0 and "Критериум" not in spec[0]:
                    continue
                d = dist[j % len(dist)]
                r = await c.post(f"{API}/events/{ev['id']}/registrations", headers=h, json={"distance_id": d["id"], "waiver_accepted": True})
                if r.status_code >= 400:
                    print("  регистрация не прошла:", r.status_code, r.json().get("detail"))

        # Избранное у основного демо-спортсмена
        for (_spec, ev) in created[:3]:
            await c.put(f"{API}/users/me/favorites/{ev['id']}", headers=athletes[0])

        # Прошедшие события: перенос дат в прошлое и протокол результатов
        for (spec, ev) in created:
            if spec[3] > 0:
                continue
            shift = timedelta(days=30 - spec[3])   # из «через 30 дней» в «spec[3] дней назад»
            await db.execute("UPDATE events SET start_at = start_at - $2::interval, end_at = end_at - $2::interval, "
                             "registration_deadline = CASE WHEN registration_deadline IS NULL THEN NULL ELSE registration_deadline - $2::interval END, "
                             "registration_opens_at = CASE WHEN registration_opens_at IS NULL THEN NULL ELSE registration_opens_at - $2::interval END "
                             "WHERE id = $1", ev["id"], shift)
            regs = (await c.get(f"{API}/organizer/events/{ev['id']}/registrations", headers=org)).json()["items"]
            rows = ["№;ФИО;Дистанция;Время;Статус"]
            for k, rg in enumerate(regs):
                bib = 101 + k
                await c.patch(f"{API}/organizer/registrations/{rg['id']}", headers=org, json={"bib_number": bib})
                name = f"{rg.get('last_name', '')} {rg.get('first_name', '')}".strip()
                status = "DNF" if k == len(regs) - 1 and k > 2 else "финиш"
                t = "" if status == "DNF" else f"{(35 + 7 * k) // 60}:{(35 + 7 * k) % 60:02d}:{(13 * k) % 60:02d}"
                rows.append(f"{bib};{name};{ev['distances'][0]['title']};{t};{status}")
            csv = ("\n".join(rows) + "\n").encode()
            pv = await c.post(f"{API}/organizer/events/{ev['id']}/results/preview", headers=org,
                              files={"file": ("results.csv", io.BytesIO(csv), "text/csv")})
            if pv.status_code >= 400:
                print("  предпросмотр протокола:", pv.status_code, pv.text[:300])
                continue
            cm = await c.post(f"{API}/organizer/events/{ev['id']}/results/commit", headers=org,
                              json={"preview_id": pv.json()["preview_id"], "kind": "final"})
            print("  протокол:", ev["slug"], cm.status_code)

        # Одно событие на модерации и одна заявка организатора — чтобы у модератора была очередь
        disc_id = dicts["disciplines"][0]["code"]
        fmt_id = dicts["event_formats"][0]["code"]
        start = datetime.now(UTC) + timedelta(days=90)
        r = await c.post(f"{API}/organizer/events", headers=org, json={
            "title": "Весенний кубок «Первая пыль»", "description_md": "Черновик, отправлен на модерацию.",
            "discipline_id": disc_id, "format_id": fmt_id, "start_at": start.isoformat(),
            "end_at": (start + timedelta(hours=4)).isoformat(), "timezone": "Europe/Kirov", "registration_mode": "auto",
            "start_point": {"lat": PLACES[1][2], "lon": PLACES[1][3]}, "start_point_name": PLACES[1][0]})
        if r.is_success:
            eid = r.json()["id"]
            await c.put(f"{API}/organizer/events/{eid}/distances", headers=org, json=[{"title": "60 км", "capacity": 50}])
            await c.post(f"{API}/organizer/events/{eid}/submit", headers=org)
        await c.post(f"{API}/organizer-applications", headers=athletes[2], json={
            "organization": "Клуб «Слободской велосипед»", "contacts": "+7 900 000-00-00", "motivation": "Проводим летние гравийные заезды."})
    await db.close()
    print("готово")


if __name__ == "__main__":
    asyncio.run(main())
