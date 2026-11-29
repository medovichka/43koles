# ИС «43Колеса» — памятка для агента

Веб-платформа велособытий (SolidJS + FastAPI, PostgreSQL/PostGIS). Источник истины по требованиям —
`ConsensualCondensation.md`. Журналы реализации — `backend/PROGRESS.md` и `frontend/FRONTEND_PROGRESS.md`.

## Команды

```bash
# backend (из backend/)
source ../scripts/dev-env.sh            # K43_* для локального запуска
.venv/bin/python -m pytest tests/unit -q
.venv/bin/uvicorn app.main:app --port 8000   # http://127.0.0.1:8000/api/docs

# frontend (из frontend/)
npm test                                 # node:test
npm run typecheck                        # tsc --noEmit
npm run build && npm run size            # сборка + бюджет ≤150 КБ gzip
npm run dev                              # http://localhost:5173 (прокси /api → :8000)
```

БД локально: PostgreSQL на `localhost:5432`, база `kolesa` (роль `kolesa`/`kolesa`). Кластер в
`~/.local/share/kolesa/pg` (старт: `pg_ctl -D ~/.local/share/kolesa/pg -o "-p 5432 -k /tmp" start`).

## Правила

- **Чистое ядро** (`app/geo/`, `results/csv_import.py`, `results/matching.py`, `results/ranking.py`,
  `notifications/policy.py`, `notifications/templates.py`) — без I/O, покрыто unit-тестами.
- **Межмодульное взаимодействие** — только через сервисный слой; модуль не импортирует чужой репозиторий.
- **Транзакции** — явный `commit` в use-case'ах сервисного слоя, не зависимость FastAPI.
- **PostGIS/атомарный SQL** — параметризованный `text()`; простые таблицы — ORM.
- **Миграции** — сырой SQL в `migrations/sql/`, следующая ревизия `0003` (`down_revision = "0002"`).
- Роутеры подключаются в `app/main.py` (`_register_optional_routers`); каждый модуль = `router.py → service.py → repository.py`.
- Роли: `admin ⊃ organizer ⊃ athlete ⊃ guest`; проверки — только на сервере (`app/core/principal.py`, `app/modules/events/policies.py`).
- Тексты пользователя и API-ошибки — на русском.
