# ИС «43Колеса» — локальный запуск (без Docker)

Репозиторий рассчитан на Docker Compose + Caddy, но в нём **нет** `docker-compose.yml`,
`Caddyfile` и `.env` — только приложение. Ниже собран рабочий локальный путь.

## 0. Что уже подготовлено

| Файл | Назначение |
|---|---|
| `backend/setup.cfg` | чинит `pip install -e .` (в `pyproject.toml` нет `[build-system]` и списка пакетов) |
| `backend/scripts/setup-venv.sh` | venv + все зависимости из `pyproject.toml` + editable-установка |
| `scripts/dev-env.sh` | переменные окружения (localhost вместо `db`/`cache`, файлы в `$HOME`) |
| `scripts/local-pg-init.sh` | локальный кластер PostgreSQL+PostGIS без системного сервиса |
| `scripts/local-pg-init.sql` | роль `kolesa`/пароль `kolesa`, БД, расширения |

## Используемые данные и библиотеки

Атрибуции живут здесь, а не в интерфейсе (футер/панель погоды их больше не показывают):

- Данные погоды и модель рельефа (fallback): [Open-Meteo.com](https://open-meteo.com/) (лицензия CC BY 4.0)
- Картографические данные: © участники OpenStreetMap (ODbL)
- Маршрутизация и профили высот: Valhalla
- Карты и графики в интерфейсе: Leaflet, Leaflet.markercluster, uPlot

### Self-hosted тайлы карты

Публичные тайлы OSM/Carto не используются: стандартный стиль рисует `landuse=military` / `military=*`.
Тайлы области «Киров + ~20 км» собираются из `data/valhalla/kirov.osm.pbf` скриптом
`scripts/build-tiles.sh` (osmium `tags-filter --invert-match nwr/military …` + tilemaker) в
`data/tiles/kirov.mbtiles` и раздаются контейнером `tiles` (tileserver-gl, конфиг
`data/tiles/config.json`, стили `kirov-light` / `kirov-dark`). Caddy проксирует `/tiles/*` → `tiles:8080`.
Переопределить адрес тайлов можно через `VITE_TILE_URL`.

### Быстрая смена аккаунтов

До 5 вошедших аккаунтов хранятся в браузере как HttpOnly-cookie `kolesa_sessions` (карта
`{user_id: refresh_token}`); JS токены не видит, пароли не сохраняются. Список и переключение —
`GET /api/v1/auth/accounts` и `POST /api/v1/auth/switch` (ротация refresh-токена + CSRF),
в интерфейсе — меню пользователя → «Сменить аккаунт» / «Добавить аккаунт».

### Высоты маршрутов

Valhalla в `docker-compose.yml` запускается с `build_elevation: "True"` (SRTM/DEM). Если высоты
недоступны, бэкенд берёт их из Open-Meteo Elevation API (`/v1/elevation`) — набор высоты и
`grades_100m` считаются в обоих случаях.

## 1. Один раз: сервер БД и PostGIS

```bash
sudo pacman -S postgresql postgis      # системный сервис postgresql НЕ включаем
./scripts/local-pg-init.sh             # кластер в ~/.local/share/kolesa/pg, порт 5432
```

Скрипт печатает команды `pg_ctl start` / `pg_ctl stop` — кластер остаётся запущенным.

Альтернатива без pacman: `sudo usermod -aG docker $USER`, перелогин, затем
`docker run -d --name kolesa-db -p 5432:5432 -e POSTGRES_USER=kolesa -e POSTGRES_PASSWORD=kolesa -e POSTGRES_DB=kolesa postgis/postgis:16-3.4`
и `psql "postgresql://kolesa:kolesa@localhost:5432/kolesa" -c "CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS citext;"`.

## 2. Backend

```bash
cd backend
./scripts/setup-venv.sh
source ../scripts/dev-env.sh
alembic upgrade head                         # 80 + 7 SQL-инструкций схемы
.venv/bin/python -m pytest tests/unit -q     # 172 теста
.venv/bin/python cli.py create-admin --email admin@example.com --password 'ИзменитеМеня123'
.venv/bin/uvicorn app.main:app --reload --port 8000
```

Проверка: `curl -s localhost:8000/readyz` → `{"status":"degraded","checks":{"db":true,"cache":false,"valhalla":false}}`.
Документация API: <http://localhost:8000/api/docs>.

`cache=false` — Valkey не запущен (кэш и точный rate limit отключаются, API работает).
`valhalla=false` — маршрутизация по дорогам недоступна, `/api/v1/routing/*` отвечает 503.

## 3. Frontend

> **Деплой на сервер:** `frontend/dist` не хранится в git и не собирается `docker compose up --build`.
> Контейнер `proxy` монтирует уже собранный `./frontend/dist` (read-only), поэтому после `git pull`
> нужно пересобрать SPA: `./scripts/deploy.sh` (сборка + compose) или вручную
> `cd frontend && npm ci && npm run build`, затем `docker compose up -d --build`.
> Без этого backend обновится, а на сайте останется старая сборка фронтенда.

```bash
cd frontend
npm install
npx playwright install chromium                     # синтакс-проверка tsx-компонентов (см. ниже)
npm test                                            # 63 теста на node:test
npm install-scripts approve esbuild                 # npm откладывает postinstall esbuild
npm run dev                                         # http://localhost:5173, /api → :8000
```

## 4. Известные поломки, которые видны сразу

| Что | Симптом | Причина / фикс |
|---|---|---|
| `pip install -e .` | `Multiple top-level packages discovered` | уже обойдено через `backend/setup.cfg` |
| `npm run typecheck` | 14 ошибок было, 6 осталось в `src/` | `@types/node` добавлен; остальные 6 — типизация Solid/Leaflet (см. ниже). Синтаксис — `npm run check` |
| `registrations`/`results`/`notifications`/`admin` | нет в `/api/docs` | нет `router.py`/`service.py`, `main.py` их молча пропускает |
| `/api/v1/events` без БД | 500 | запросы к БД падают — ожидаемо до `alembic upgrade head` |
| Редактор маршрутов, кабинеты организатора/админа | «Раздел в разработке» | страницы-заглушки по 13 строк |
| Письма подтверждения e-mail | не приходят | `K43_SMTP_HOST` пуст |
| `python cli.py create-admin` | может упасть на Python 3.15 | проект заявляет `>=3.12`; проверено на 3.15.2 |

### Синтакс-проверка TS/TSX (`npm run check`)

`tsc --noEmit` на Solid-коде отдаёт 6 ошибок типизации (MapController/Leaflet, EventPage, HomePage, Chip,
Icon, editor.test.ts) — полная типизация пока красная. Синтаксис и разрешение импортов проверяются
парсером esbuild (тот же, что у Vite), без типов:

```bash
cd frontend && npm run check     # 89 файлов, ошибок: 0 (проверено)
```
