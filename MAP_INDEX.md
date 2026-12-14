# 43Колеса — карта проекта (точка входа)

Проект: ИС «43Колеса» — календарь велособытий Кировской области (шоссе/МТБ/гравий):
афиша, карта, страница события, регистрация, результаты, маршруты, погода, уведомления,
кабинет организатора и админка.

Этот файл — оглавление разметки. Дальше по системам:

| Файл | Что внутри |
|---|---|
| `MAP_INDEX.md` (этот) | обзор, сквозной путь запроса, матрица «фича → файлы», рецепты «что скинуть в чат» |
| `MAP_BACKEND.md` | каждый файл `backend/`: ядро, geo, интеграции, 11 модулей, миграции, тесты |
| `MAP_FRONTEND.md` | каждый файл `frontend/`: app, shared, features, pages, тесты, конфиги |
| `MAP_INFRA.md` | docker-compose, Caddy/Traefik, 13 скриптов, `data/`, env, деплой |
| `AGENTS.md` | короткая инструкция для агентов: что читать первым и где истина |

Состояние карты: ветка `master`, коммит `c564554` (2026-12-13). При крупных правках структуры
обновляйте соответствующий MAP-файл — карта бесполезна, если врёт.

---

## 1. Источники истины (читать в этом порядке)

| Документ | Роль |
|---|---|
| `ConsensualCondensation.md` (125 КБ) | Master Design Document v1.0: ТЗ + архитектура + схема БД + REST API v1 + стек. **Единственный источник истины по требованиям.** Разделы цитируются в коде («раздел 5.3», «раздел 7.5»). |
| `backend/migrations/sql/*.sql` | Фактическая схема БД (19 + 3 таблицы). DDL руками, alembic-версии — обёртки. |
| `backend/app/modules/*/router.py` + `schemas.py` | Фактический HTTP-контракт `/api/v1`. |
| `frontend/src/shared/api/types.ts` | Рукописное зеркало контракта на клиенте. |
| `backend/PROGRESS.md`, `FRONTEND_PROGRESS.md`, `frontend/FRONTEND_PROGRESS.md` | Журналы реализации по этапам: что уже сделано, чем проверялось. Полезно как «история решений». |
| `RUN_LOCAL.md`, `README_LOCAL_VALHALLA.md` | Локальный запуск без Docker (хостовая Postgres, podman-Valhalla). |

Если документ и код расходятся — истина в коде, но расхождение стоит отметить в чате явно.

---

## 2. Стек

- **Backend**: Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2 async + asyncpg, PostgreSQL 16 + PostGIS,
  Valkey (Redis-совместимый) для кэша/rate-limit, TaskIQ (worker + scheduler), Alembic, argon2id + JWT HS256,
  uvicorn. Модульный монолит: `app/modules/<домен>/{router,service,repository,schemas,domain}.py`.
- **Frontend**: SolidJS + TypeScript + Vite, Tailwind (CSS-переменные вместо `dark:`), @solidjs/router,
  TanStack Query (solid-query), Kobalte (a11y-примитивы), MapLibre GL (карта), uPlot (профиль высот), Valibot.
- **Гео/карты**: Valhalla (маршрутизация по OSM + map matching), tileserver-gl + MBTiles (self-hosted тайлы
  Киров + ~7 км), Open-Meteo (погода и fallback высот).
- **Edge**: Caddy проекта (SPA + reverse proxy) → общий Traefik из `~/repos/multi_traefik` (TLS/LE).

Важно: фронтенд — **SolidJS, не React**. Нет `useState`, нет `key`, нет `useEffect` с deps; реактивность
через сигналы (`createSignal`, `createMemo`, `createEffect`), списки через `<For>`, условия через `<Show>/<Switch>`.

---

## 3. Сквозной путь запроса

```
Браузер
  └─ frontend/src/pages/<Page>.tsx
       └─ features/<домен>/api.ts        (createQuery/createMutation, ключи из shared/api/keys.ts)
            └─ shared/api/session.ts     (единственный экземпляр клиента, access_token в памяти)
                 └─ shared/api/client.ts (fetch, 401 → silent refresh, RFC 9457 → ApiError)
                      │  /api/v1/...
                      ▼
Traefik (TLS, labels в docker-compose.yml) → Caddy (Caddyfile: SPA, /api, /files, /tiles, /fonts, SSE)
  └─ api:8000  backend/app/main.py
       └─ modules/<домен>/router.py      HTTP, зависимости из app/api_deps.py, ошибки через core/problem.py
            └─ service.py                 бизнес-правила, транзакция, аудит, уведомления
                 ├─ domain.py / logic.py  чистые правила (тестируются unit-тестами без БД)
                 ├─ policies.py           авторизация ресурса (IDOR-тесты)
                 ├─ repository.py         SQL (SQLAlchemy Core/ORM, PostGIS)
                 └─ integrations/*        Valhalla, Open-Meteo, SMTP, VK, файловое хранилище
                      └─ PostgreSQL+PostGIS / Valkey / outbox-очередь
                           └─ worker/scheduler (TaskIQ): dispatch_outbox, напоминания, прогрев погоды, cleanup
```

Правило слоёв: router не содержит бизнес-логики, repository не знает про HTTP, чистые правила
(`domain.py`, `logic.py`, `filters.py`, `geo/`, `results/*`) не ходят в БД — поэтому и покрыты unit-тестами.

---

## 4. Верхний уровень репозитория

```
43koles/
├─ backend/                  FastAPI-приложение, миграции, тесты, CLI  → MAP_BACKEND.md
├─ frontend/                 SPA SolidJS, тесты, скрипты сборки      → MAP_FRONTEND.md
├─ scripts/                  13 скриптов запуска/сборки данных (12 sh + 1 sql) → MAP_INFRA.md
├─ data/                     сгенерированные данные: valhalla/, tiles/, osm-full/ (почти всё в .gitignore)
├─ docker-compose.yml        стек: db, cache, valhalla, tiles, migrate, api, worker, scheduler, proxy
├─ docker-compose.override.yml  init-сервисы подготовки карты (не блокируют стек)
├─ Caddyfile                 рабочая конфигурация за общим Traefik
├─ Caddyfile.standalone      резервный вариант: Caddy сам терминирует TLS на 80/443
├─ ConsensualCondensation.md спека (источник истины)
├─ FRONTEND_PROGRESS.md, RUN_LOCAL.md, README_LOCAL_VALHALLA.md  документация/журналы
└─ MAP_*.md, AGENTS.md       эта разметка
```

Артефакты, которых нет в git (не ищите их в истории): `frontend/dist/` (SPA собирается
`scripts/deploy.sh`), `frontend/node_modules/`, `frontend/src/shared/api/schema.d.ts`,
`backend/.venv/`, `data/*` (кроме `data/tiles/config.json` и стилей), `*.env`.

---

## 5. Матрица «фича → файлы»

Колонки: где UI, где API, где правила/данные, где инфраструктура.

| Фича | Frontend | Backend | Инфра/данные |
|---|---|---|---|
| Афиша, фильтры, архив | `pages/HomePage.tsx`, `pages/ArchivePage.tsx`, `features/events-board/*` | `modules/events/{router,service,repository,schemas,filters,domain}.py` | — |
| Страница события | `pages/EventPage.tsx`, `features/event-page/*` | `modules/events/*`, `modules/routes/*` | — |
| Регистрация, лист ожидания | `features/registration/*`, `features/profile/RegistrationsTab.tsx` | `modules/registrations/*` | — |
| Результаты/протоколы | `features/results/*`, `pages/OrganizerEventPage.tsx` | `modules/results/*` | — |
| Погода события | `features/event-page/{WeatherPanel.tsx,api.ts}` | `modules/weather/*`, `integrations/open_meteo.py` | Open-Meteo (внешний) |
| Карта событий | `features/map/*`, `HomePage.tsx`, `shared/lib/coords.ts` | `modules/events/router.py` (`/events/map`), `schemas.MapOut` | `data/tiles/`, `scripts/{setup-map,build-tiles,tiles-config}.sh`, compose `tiles` |
| Редактор маршрута, GPX | `pages/RouteEditorPage.tsx`, `features/route-editor/*`, `features/elevation-chart/*` | `modules/routes/*`, `modules/routing/*`, `geo/*`, `integrations/valhalla.py` | `data/valhalla/`, `scripts/valhalla-*.sh`, `init-valhalla.sh` |
| Вход, сессии, VK ID | `shared/api/{client,session}.ts`, `pages/auth/*`, `features/auth/*` | `modules/auth/*`, `core/security.py`, `core/rate_limit.py` | `backend/.env` (JWT, SMTP, VK) |
| Профиль, статистика | `pages/MePage.tsx`, `features/profile/*` | `modules/users/*` | — |
| Уведомления (in-app, email, VK) | `features/profile/NotificationsTab.tsx`, `Shell.tsx` (SSE) | `modules/notifications/*`, `integrations/{email,vk}.py`, `workers/*` | Valkey pub/sub, SMTP, VK API |
| Кабинет организатора | `pages/OrganizerPage.tsx`, `pages/OrganizerEventPage.tsx`, `features/organizer/*` | `modules/events/*`, `modules/registrations/*`, `modules/results/*` | — |
| Модерация, админка | `pages/AdminPage.tsx` | `modules/admin/*`, `modules/events/domain.py` (автомат статусов) | — |
| Дизайн, тема, a11y | `shared/styles/{tokens,index}.css`, `tailwind.config.ts`, `shared/ui/*` | — | — |
| Деплой, прокси, TLS | — | — | `docker-compose*.yml`, `Caddyfile*`, `scripts/{up,deploy,bootstrap}.sh` |

---

## 6. Рецепты: что скинуть в чат, чтобы изменить часть

Минимальный набор — обычно 3–6 файлов. Если задача про поведение API, к файлам модуля всегда
добавляйте `backend/app/modules/<модуль>/*` целиком (router+service+schemas+repository+domain) и
`frontend/src/shared/api/types.ts`.

| Хочу | Скинуть |
|---|---|
| Поменять поля/валидацию события | `backend/app/modules/events/{domain,schemas,service,repository}.py`, `backend/tests/unit/test_events_domain.py`, `frontend/src/features/organizer/event-form.ts`, `frontend/src/shared/api/types.ts` |
| Добавить фильтр на доску | `backend/app/modules/events/filters.py`, `.../schemas.py`, `frontend/src/features/events-board/{filters.ts,FiltersPanel.tsx}`, `frontend/src/shared/api/types.ts` |
| Поправить карточку события/афишу | `frontend/src/features/events-board/{EventCardView,EventTimeline}.tsx`, `backend/app/modules/events/schemas.py` |
| Изменить логику регистрации/слоты/лист ожидания | `backend/app/modules/registrations/{domain,service,repository,router}.py`, `backend/tests/unit/test_registrations_domain.py`, `frontend/src/features/registration/{state.ts,RegistrationCard.tsx}` |
| Разбор/импорт протокола результатов | `backend/app/modules/results/{csv_import,matching,ranking,service}.py`, `backend/tests/unit/test_results_logic.py`, `frontend/src/features/results/*` |
| Погода: окно, порог, сводка | `backend/app/modules/weather/{logic,service,repository}.py`, `backend/app/integrations/open_meteo.py`, `backend/tests/unit/test_weather_logic.py`, `frontend/src/features/event-page/{WeatherPanel.tsx,api.ts}` |
| Карта: зум, границы, слои, тайлы | `frontend/src/features/map/{MapController.ts,layers.ts,MapView.tsx,api.ts}`, `frontend/src/shared/lib/coords.ts`, `backend/app/modules/events/router.py` (`events_map`), `scripts/{setup-map.sh,tiles-config.sh}`, `data/tiles/config.json` |
| Маршрутизация/редактор маршрута | `backend/app/modules/routing/*`, `backend/app/integrations/valhalla.py`, `backend/app/modules/routes/*`, `frontend/src/features/route-editor/*`, `frontend/src/pages/RouteEditorPage.tsx` |
| Профиль высот/уклоны | `backend/app/geo/{elevation,analysis,simplify}.py`, `frontend/src/features/elevation-chart/*`, `backend/tests/unit/test_geo.py` |
| Вход/сессии/пароли | `backend/app/modules/auth/*`, `backend/app/core/{security,rate_limit}.py`, `frontend/src/shared/api/{client,session}.ts`, `frontend/src/pages/auth/*` |
| Тексты писем/уведомлений | `backend/app/modules/notifications/templates.py`, `backend/app/modules/auth/mail.py`, `backend/tests/unit/test_notifications.py` |
| Ретраи/каналы уведомлений | `backend/app/modules/notifications/{policy,service,repository}.py`, `backend/app/workers/tasks.py` |
| Модерация/права/роли | `backend/app/modules/events/{domain,policies}.py`, `backend/app/modules/admin/*`, `backend/app/core/principal.py`, `frontend/src/app/guards.tsx` |
| Тема/токены/UI-кит | `frontend/src/shared/styles/{tokens,index}.css`, `frontend/tailwind.config.ts`, `frontend/src/shared/ui/*`, `frontend/tests/{tokens,styles}.test.ts` |
| Деплой/прокси/порты | `docker-compose.yml`, `docker-compose.override.yml`, `Caddyfile`, `scripts/{up,deploy}.sh`, `MAP_INFRA.md` |
| Схема БД: новая таблица/колонка | `backend/migrations/sql/0002_extensions_v11.sql` (+ новый `0003_*.sql` и обёртка в `migrations/versions/`), `backend/app/core/orm.py`, модель модуля (`models.py`), `backend/migrations/_sql.py` |

Уровни контекста для длинного чата:
1. **Точечный** (1 фича, ~5 файлов) — по таблице выше.
2. **Модуль** (`backend/app/modules/<домен>/` + его unit-тест + кусок `types.ts`) — когда меняются правила и контракт.
3. **Сквозной** (+ `ConsensualCondensation.md` раздел по теме, `MAP_*`) — новая фича с нуля.

---

## 7. Как проверять (без запуска всего стека)

| Что | Команда | Где |
|---|---|---|
| Чистая логика бэкенда | `pytest tests/unit` (из `backend/`, нужен `pip install -e .[dev]`) | `backend/tests/unit/*` |
| Один модуль | `pytest tests/unit/test_results_logic.py -q` | там же |
| Линт/типы бэкенда | `ruff check .`, `mypy app` | `backend/` |
| Чистая логика фронта | `npm test` (node:test + strip-types) | `frontend/tests/*` |
| Типы фронта | `npm run typecheck` | `frontend/` |
| Синтаксис всех ts/tsx | `npm run check` (esbuild) | `frontend/` |
| Бюджет бандла | `npm run build && npm run size` (лимит 150 КБ gzip) | `frontend/` |
| Полный стек | `./scripts/up.sh` | корень |

`tests/integration/` и `tests/contract/` существуют как пакеты, но тестов в них пока нет — не пугайтесь.

---

## 8. Ловушки, в которые уже наступали

- **Координаты**: в API/GeoJSON порядок `[lon, lat]`, в MapLibre/Leaflet-подобном фасаде `[lat, lng]`.
  Единственные места перестановки — `frontend/src/shared/lib/coords.ts` и граница `features/map/MapController.ts`.
- **`frontend/dist` не собирается Docker'ом**: контейнер `proxy` монтирует готовый `./frontend/dist`.
  После `git pull` без `./scripts/deploy.sh` отдаётся старая SPA.
- **Два TLS-слоя**: `Caddyfile` рассчитан на общий Traefik (`auto_https off`, слушает `:80`);
  `Caddyfile.standalone` — только если Traefik нет. Смешать = `ERR_TOO_MANY_REDIRECTS`.
- **`/fonts/*` без `/tiles`**: tileserver-gl переписывает URL глифов в абсолютный путь, поэтому в Caddy
  отдельный `handle /fonts/*` — иначе вместо подписей улиц уходит SPA.
- **Valhalla не собирает высоты** (`build_elevation: False`): SRTM-скачивание виснет/падает; высоты идут
  через Open-Meteo, при наличии DEM — из Valhalla. Битые `.hgt` лечатся `scripts/valhalla-fix-elevation.sh`.
- **PostGIS-тег закреплён** (`postgis/postgis:16-3.4`): в 18-м каталог данных другой, старый volume «теряется».
- **Аутентификация**: access-токен только в памяти (в `localStorage` — лишь копия для F5), refresh —
  HttpOnly-cookie + double-submit CSRF (`X-CSRF-Token` из cookie `kolesa_csrf`). Не «упрощайте» до cookie-only.
- **Пагинация курсорная** (`core/pagination.py`, `{items, next_cursor, has_more}`), не offset.
- **SQL-миграции пишутся руками** в `migrations/sql/`, alembic-ревизия — обёртка `run_sql_file`;
  `0001` не откатывается (`downgrade` бросает ошибку). Новые изменения — только expand-миграцией вперёд.
- **Порты**: наружу ничего не публикуется, кроме Traefik (80/443). `api` доступен только внутри сети
  compose; в заголовке `docker-compose.yml` остался устаревший комментарий про публикацию `127.0.0.1:8091` —
  в самом файле порт закомментирован.
- **Слой `proxy` — единственный Caddy**; ярлыки Traefik (`traefik.http.services.kolesa...port=80`) живут
  в `docker-compose.yml`, сеть `traefik_net` — external (создаётся `~/repos/multi_traefik`).

---

## 9. Как поддерживать эту карту

1. Добавили файл/модуль — строка в соответствующем `MAP_*` (назначение + «когда трогать»).
2. Поменяли контракт (`router.py`/`schemas.py`/`types.ts`) — обновите таблицу фичи в разделе 5 и рецепт в 6.
3. Поменяли инфраструктуру — `MAP_INFRA.md` и раздел 8 здесь.
4. Расхождение кода и спеки — запишите это в `PROGRESS.md`, а не только в чат.
