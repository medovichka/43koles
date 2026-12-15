# 43Колеса

Информационная система для сопровождения велосипедных мероприятий Кировской области:
афиша и карта событий, карточка события, регистрация участников, маршруты и профиль высот,
погода на время старта, протоколы результатов, личный кабинет спортсмена, кабинет организатора
и панель модератора.

## Стек

| Слой | Технологии |
|---|---|
| Backend | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2 async, asyncpg, PostgreSQL 16 + PostGIS, Valkey, TaskIQ, Alembic |
| Frontend | SolidJS, TypeScript, Vite, TanStack Query, Kobalte, MapLibre GL, uPlot, Valibot |
| Карта | Valhalla (маршрутизация), tileserver-gl + MBTiles (тайлы Киров + ~7 км) |
| Инфраструктура | Docker Compose, Caddy за общим Traefik, один скрипт `scripts/up.sh` |

## Быстрый старт

Требования: Docker с Compose, Node.js ≥ 22, Python 3.12 (для запуска без Docker).

```bash
git clone https://github.com/medovichka/43koles.git
cd 43koles
cp backend/.env.example backend/.env        # заполнить секреты
./scripts/up.sh --with-admin                # карта, Valhalla, БД, SPA, контейнеры
```

После обновления кода — те же одни ворота (пересоберёт SPA и backend, данные переиспользует):

```bash
git pull
./scripts/up.sh
```

Локальный запуск без Docker описан в `RUN_LOCAL.md` и `README_LOCAL_VALHALLA.md`.

## Структура

```
backend/     FastAPI-приложение, миграции, тесты, CLI
frontend/    SPA SolidJS, тесты, конфиги сборки
scripts/     up.sh (запуск, деплой, подготовка карты и Valhalla), dev-env/local-pg
data/        сгенерированные тайлы и граф маршрутизации (в git не входят)
docker-compose.yml, Caddyfile, Caddyfile.standalone
ConsensualCondensation.md   мастер-документ: ТЗ, архитектура, БД, API
MAP_INDEX.md, MAP_BACKEND.md, MAP_FRONTEND.md, MAP_INFRA.md   карта проекта
```

## Переменные окружения

`backend/.env` создаётся из `backend/.env.example`: `K43_DATABASE_URL`, `K43_VALKEY_URL`,
`K43_JWT_SECRET` (≥ 32 байт), SMTP и VK-реквизиты, лимиты и границы региона.
Секреты в git не коммитятся; поддерживается чтение из файла через `K43_<NAME>_FILE`.

## Проверки

```bash
cd backend && .venv/bin/python -m pytest tests/unit -q   # 209 тестов
cd backend && ruff check . && mypy app

cd frontend && npm test                                  # 71 тест
cd frontend && npm run typecheck && npm run build
cd frontend && npm run size                              # бюджет стартового JS 150 КБ gzip
```

## Документация

- `ConsensualCondensation.md` — требования и архитектура (единственный источник истины).
- `MAP_INDEX.md` — точка входа в карту кода и рецепты «какие файлы смотреть».
- `RUN_LOCAL.md` — запуск без Docker.
- `backend/PROGRESS.md`, `FRONTEND_PROGRESS.md` — журналы реализации.

## Лицензия

Учебный проект, ВятГУ, кафедра ЭВМ. Внешние картографические данные — OpenStreetMap
(ODbL), погода — Open-Meteo.
