# AGENTS — 43Колеса

Перед работой прочитайте `MAP_INDEX.md`, затем релевантный `MAP_BACKEND.md` / `MAP_FRONTEND.md` /
`MAP_INFRA.md`. Карта — оглавление проекта с назначением каждого файла; не начинайте с чтения всего кода.

Коротко:

- Стек: FastAPI (Python 3.12, async SQLAlchemy + PostGIS, Valkey, TaskIQ) + SolidJS/TypeScript/Vite
  (не React) + MapLibre GL / Valhalla / tileserver-gl. Caddy за общим Traefik.
- Требования и архитектура: `ConsensualCondensation.md` (Master Design Document, единственный источник
  истины). Расхождение кода и спеки — отмечать явно, истина в коде.
- Схема БД: `backend/migrations/sql/*.sql` (руками) + тонкая alembic-обёртка в `backend/migrations/versions/`.
  Только вперёд (expand-contract); `0001` не откатывается.
- Контракт: `backend/app/modules/*/router.py` + `schemas.py`; зеркало на клиенте —
  `frontend/src/shared/api/types.ts`. Меняете одно — обновляйте второе.
- Проверки: `cd backend && pytest tests/unit`; `cd frontend && npm test && npm run typecheck` (при
  необходимости `npm run check`, `npm run build && npm run size`).
- Не менять молча: политику координат (`[lon,lat]` в API ↔ `[lat,lng]` на карте, места конвертации —
  `frontend/src/shared/lib/coords.ts` и `features/map/MapController.ts`), схему доступа (access-токен в
  памяти + HttpOnly refresh + double-submit CSRF), сборку фронта (Docker не собирает `frontend/dist` —
  нужен `scripts/deploy.sh`), `auto_https off` в `Caddyfile` (TLS на Traefik), `build_elevation: False`
  в Valhalla.
- Нашли новый файл/слой — добавьте строку в нужный `MAP_*`. Карта должна оставаться верной.
