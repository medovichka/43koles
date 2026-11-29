# ИС «43Колеса» — backend: журнал реализации

Источник истины: `ConsensualCondensation.md` (Master Design Document v1.0), разделы 3–6, 8–10.
Этот файл обновляется после каждого этапа — по нему можно продолжить работу в новой сессии.

## Как проверять
* Зависимости: `pip install -e .[dev]`.
* Чистая логика (geo, автоматы, расчёт мест, политики, токены…) без внешних зависимостей: `pytest tests/unit`.
* Полное приложение: `source ../scripts/dev-env.sh && .venv/bin/uvicorn app.main:app --port 8000`.

## Принятые решения / отклонения от спецификации
* `errors.py` (чистый) отделён от `problem.py` (FastAPI-обработчики) — для тестируемости.
* Добавлены коды ошибок (помечены `ext` в `core/errors.py`): `unauthorized`, `invalid_token`, `unsupported_file_type`,
  `distance_in_use`, `capacity_below_registered`, `already_organizer`.
* В `routes` добавлены `grades_100m jsonb`, `max_grade_pct` (нужны для `/routes/{id}/elevation`);
  в `events` — `cancel_reason`, `published_at`; в `users` — `pd_consent_at`.
* Транзакциями управляют use-case’ы сервисного слоя (явный `commit`), а не зависимость FastAPI (поведение
  yield-зависимостей менялось между версиями FastAPI).
* Модули с PostGIS/атомарными операциями (events, routes, registrations, results, weather) используют явный
  параметризованный SQL (`text()`); простые таблицы — ORM. Схема = SQL-миграции (источник истины).
* Нечёткие дубли сообщений: `dedup_key` исходящих уведомлений = `type:event_id:user_id:version:channel`.

## Статус по этапам (раздел 10.3)

### Этап 1. Фундамент и авторизация — ✅
`core/*` (config, db, cache, security, rate_limit, errors/problem, logging, middleware, metrics, pagination, audit),
SQL-миграции (0001 схема + сиды, 0002 расширения v1.1) + Alembic, `files`, `users`, `auth`, `api_deps.py`,
`main.py`, `cli.py`, системные эндпоинты.

### Этап 2. Доска, карта, GPX и погода — ✅
- `geo/*` (haversine, gpx, elevation, simplify, analysis, brevet, locate) — чистое ядро.
- `integrations/valhalla.py` (route/match/height, polyline6), `integrations/open_meteo.py`.
- `modules/routes` (GPX-конвейер, ревизии, GeoJSON/профиль/GPX, ACP-окна), `modules/routing` (кэш 7 сут, ≤25 точек).
- `modules/weather` (Valkey→БД→Open-Meteo, stale, прогрев, алерты, снимок завершённых).
- `modules/events` (автомат статусов, фильтры, карта bbox, карточка, кабинет организатора, модерация, объявления,
  соорганизаторы, избранное, ICS, `/share/*`, `/sitemap.xml`).

### Этап 3. Заявки, результаты, уведомления, админка — ✅
- `registrations/` — `service.py`, `router.py`, `repository.py` (вкл. `organizer_item`): `register`, `cancel_mine`,
  лист ожидания FIFO, `promote_waitlist`, `cancel_future_for_user`, решения организатора, CSV, календарная подписка.
- `notifications/` — `service.py` (outbox: `enqueue_for_user`/`enqueue_for_event`/`dispatch_due`),
  `repository.py` (`outbox_stats()`), `policy.py` (ретраи 1/5/30 мин/2 ч/12 ч → `dead`), `templates.py`,
  `schemas.py`, `router.py` + `vk_router`.
- `results/` — `csv_import.py`, `matching.py`, `ranking.py` (чистое ядро) + `service.py`, `repository.py`,
  `schemas.py`, `router.py` (`preview`/`commit`/`reset`, публичные `/events/{id}/results|protocol`, `/users/me/results`).
- `admin/` — `schemas.py`, `repository.py`, `service.py`, `router.py`: модерация (`EventsService.moderate`),
  заявки организаторов (approve → `role='organizer'` + `token_version`), `/admin/users`, `/admin/audit-log`,
  `applications_router` (`POST /organizer-applications`, `/me`).
- `integrations/vk.py` — `VkChannel` (отправка) и `VkIdClient` (PKCE).

### Этап 4. Расширения — ✅
- `routing` (Valhalla client + fallback в прямые линии), `weather` (Open-Meteo + кэш).
- `workers/` — `broker.py` (Taskiq + scheduler) и `tasks.py` (outbox-диспетчер, прогрев погоды, алерты,
  напоминания, снимки, GC, purge токенов).

### Этап 5. Стабилизация — 🚧 осталось
- Интеграционные и контрактные тесты (гонка за слот, ротация refresh, IDOR, Valhalla) — не реализованы.
- `main.py` ещё использует динамическую загрузку `_register_optional_routers` (заменить на явные импорты).

## Проверки
* Импорт `app.main` и построение OpenAPI — **75 путей** (все модули подключены).
* Unit-тесты чистой логики — **205 тестов, все зелёные**.
* Не запускалось (нет Valkey/Valhalla): диспетчер outbox, маршрутизация по дорогам, интеграционные тесты.
