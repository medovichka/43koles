# MAP_INFRA — Docker, Caddy/Traefik, скрипты, `data/`

Всё, что не код приложения: как стек собирается, куда смотрит прокси, откуда берутся карта и граф
маршрутизации, чем деплоить. Код: `MAP_BACKEND.md`, `MAP_FRONTEND.md`; сводка: `MAP_INDEX.md`.

---

## 1. `docker-compose.yml` — рабочий стек

Внешний контур: **общий Traefik** из `~/repos/multi_traefik` терминирует TLS и публикует 80/443;
этот проект отдаёт HTTP-контейнер `proxy` (Caddy) в сеть `traefik_net` с ярлыками Traefik.
Ничего, кроме Traefik, наружу не публикуется.

| Сервис | Образ / команда | Роль | Порты / тома |
|---|---|---|---|
| `db` | `postgis/postgis:16-3.4` | PostgreSQL + PostGIS. Тег закреплён: в 18-м каталог данных `/var/lib/postgresql` без `/data`, старый volume «теряется». | volume `pgdata`; наружу не публикуется |
| `cache` | `valkey/valkey:8-alpine` | кэш, rate-limit, pub/sub для SSE, брокер TaskIQ. `--save "" --appendonly no --maxmemory 128mb --maxmemory-policy allkeys-lru` | не публикуется |
| `valhalla` | `ghcr.io/gis-ops/.../valhalla:latest` | маршрутизация, map matching, покрытие. `volumes: ./data/valhalla:/custom_files` (**без `:ro`** — образ пишет `file_hashes.txt`). `use_tiles_ignore_pbf: False`, `build_elevation: False` (SRTM-скачивание виснет; высоты — через Open-Meteo/DEM). | `valhalla:8002` внутри сети |
| `tiles` | `maptiler/tileserver-gl:v4.10.0` | self-hosted векторные тайлы (`kirov.mbtiles`) + стили `kirov-light`/`kirov-dark`. | `127.0.0.1:8080:8080` (только локальная проверка), `./data/tiles:/data:ro` |
| `migrate` | `build: ./backend`, `alembic upgrade head` | одноразовый прогон SQL-миграций; `restart: "no"`. | — |
| `api` | `uvicorn app.main:app --workers 2 --proxy-headers` | HTTP API. Порт 8091 в файле **закомментирован** (в шапке файла остался устаревший комментарий, что он публикуется). | `files_data:/var/lib/kolesa/files` |
| `worker` | `taskiq worker app.workers.broker:broker app.workers.tasks` | доставка outbox, напоминания, прогрев погоды, cleanup. | `files_data` |
| `scheduler` | `taskiq scheduler ...` | расписание тех же задач. | — |
| `proxy` | `caddy:latest` | SPA + reverse proxy `/api`, `/files`, `/tiles`, `/fonts`, SSE; `SITE_ADDRESS=":80"` (`auto_https off`). | `./Caddyfile`, `./frontend/dist:/srv/frontend:ro`, `files_data:ro`, `caddy_data`, `caddy_config`; сеть `traefik_net` + ярлыки Traefik |

Сети/тома: `traefik_net` — **external** (создаёт `multi_traefik`); тома `pgdata`, `files_data`,
`caddy_data`, `caddy_config`.

Ярлыки Traefik (в `proxy`): роутеры `kolesa-http` (entrypoint `web`, только для HTTP-01) и `kolesa`
(`websecure`, `tls.certresolver=le`), сервис `kolesa` → порт 80 контейнера.

## 2. `docker-compose.override.yml`

Пустой (`services: {}`): подготовка данных полностью вынесена в `scripts/up.sh`. Раньше здесь были
init-сервисы `init-tiles`/`init-valhalla` и зависимость `valhalla → init-valhalla
(service_completed_successfully)`, из-за которой падение osmium валило весь `up`. Теперь
`docker compose up` поднимает только стек и не зависит от подготовки карты.

## 3. Caddy

### `Caddyfile` (рабочий)

- `auto_https off`, `admin off`, слушает `:80` (TLS — на Traefik).
- Заголовки: `nosniff`, `X-Frame-Options DENY`, `Referrer-Policy`, `Permissions-Policy`.
- `/healthz`, `/readyz`, `/metrics` → 404 снаружи (только внутренняя сеть).
- `/api/v1/users/me/notifications/stream` — SSE с `flush_interval -1` (без буферизации).
- `/api/*`, `/share/*`, `/sitemap.xml` → `api:8000`; `/files/*` — статика из `/var/lib/kolesa/files`
  (`CSP default-src 'none'`); `/fonts/*` → `tiles:8080` **без** префикса `/tiles` (tileserver-gl переписывает
  URL глифов, иначе вместо подписей уходит SPA); `/tiles/*` → `tiles:8080` с `handle_path`.
- Fallback — SPA `try_files {path} /index.html` + `precompressed br gzip` (brotli даёт `vite-plugin-compression2`).

### `Caddyfile.standalone` (резерв)

Если общего Traefik нет: Caddy сам держит 80/443, выпускает LE для `43kolesa.vanek2006.ru`, добавляет HSTS.
Использовать **вместо** рабочего, не вместе: два TLS-слоя дают `ERR_TOO_MANY_REDIRECTS`.
При переключении раскомментируйте порты `proxy` в `docker-compose.yml` и уберите ярлыки Traefik.

## 4. `scripts/` — один скрипт подъёма

| Скрипт | Назначение | Когда запускать |
|---|---|---|
| `deploy-big-map.sh` | Только карта: `up.sh --map-only --rebuild-map --rebuild-valhalla` + сборка SPA; bbox по умолчанию `44.0,54.5,56.0,61.7` (~×2 по площади), переопределяется `K43_MAP_BBOX`. | обновление покрытия карты |
| `up.sh` | **Единственная команда на сервере**: готовит данные (PBF → обрезка/osmium → шрифты → стили/конфиг → MBTiles tilemaker → граф Valhalla), собирает SPA, поднимает БД/кэш/миграции/api/worker/scheduler/valhalla/tiles/proxy и проверяет стек. Флаги: `--rebuild-map`, `--rebuild-valhalla`, `--map-only`, `--with-admin`, `--fast`. BBOX — `K43_MAP_BBOX` (по умолчанию `44.0,54.5,56.0,61.7`). Шаги идемпотентны. `DATA_SRC=/путь/к/data` — долить данные rsync'ом с другой машины. | первый запуск, обычный перезапуск, после `git pull` |
| `dev-env.sh` | `source`: env для запуска без Docker (localhost вместо db/cache, файлы и БД в `$HOME`). | локальная разработка бэкенда |
| `local-pg-init.sh` + `.sql` | Кластер PostgreSQL+PostGIS в домашнем каталоге (без Docker). | локальная БД без Docker |

Остальные скрипты (`setup-map`, `build-tiles`, `tiles-config`, `init-valhalla`, `bootstrap`,
`valhalla-up/down/fix-elevation`, `deploy`) удалены — их шаги перенесены в `up.sh`.

Что делает `up.sh` по порядку:

1. Проверяет окружение (docker/compose, backend/.env, node ≥ 22, сеть `traefik_net`).
2. Если задан `DATA_SRC` — rsync'ит отсутствующие `data/valhalla/` и `data/tiles/`.
3. Карта: если нет `data/tiles/kirov.mbtiles` или `data/valhalla/kirov.osm.pbf` — находит/скачивает
   исходный PBF, обрезает osmium'ом по bbox `46.0,55.8,54.2,61.3`, вырезает военные объекты,
   качает шрифты Noto Sans, пишет `data/tiles/config.json` и стили `kirov-light/dark.json`,
   собирает MBTiles через tilemaker (`--threads 2 --store`, ~1–3 мин), проставляет metadata.bounds.
4. Valhalla: `docker compose up -d valhalla` и ожидание `/status` (граф собирается при первом старте, 1–3 мин).
5. `db` + `cache` → `migrate` (`alembic upgrade head`).
6. SPA: `npm ci && npm run build` в `frontend/` (без `--fast`).
7. `docker compose up -d --build` (без `--fast`) и проверки: api healthy, api→valhalla, стиль и
   тестовый тайл `12/2613/1220.pbf`, ответ сайта по HTTPS через Traefik.
8. `--with-admin` — создание администратора через CLI.

## 5. `data/` — сгенерированные данные (почти всё в `.gitignore`)

```
data/
├─ valhalla/           граф Valhalla (135 МБ kirov.osm.pbf, valhalla_tiles.tar ~65 МБ,
│                      admin_data/ timezone_data/ elevation_data/, valhalla.json)
├─ tiles/              kirov.mbtiles + styles/, config.json  ← в git только config.json и styles/*.json
└─ osm-full/           полный OSM-вырез (кэш исходников)
```

Правила `.gitignore`: `data/*` игнорируется, кроме `data/tiles/config.json` и `data/tiles/styles/*.json`.
Никогда не коммитьте `.mbtiles`, `.pbf`, `.tar` — они воспроизводимы скриптами.

## 6. Env и секреты

| Файл | Кто читает | Коммитится |
|---|---|---|
| `backend/.env` | `env_file` для `migrate`, `api`, `worker`, `scheduler`; локальный запуск | нет |
| `backend/.env.example` | шаблон: `K43_ENV`, `K43_DATABASE_URL`, `K43_VALKEY_URL`, `K43_JWT_SECRET` + `K43_JWT_KID` + `K43_JWT_PREVIOUS_KEYS`, `K43_PUBLIC_BASE_URL`, SMTP, VK, лимиты, `K43_ROUTING_BOUNDS` | да |
| `frontend/.env` / `.env.example` | `VITE_DEV_API`, `VITE_TILE_URL`, `VITE_TILE_ATTRIBUTION`, `VITE_VK_*` | `.env` — нет |
| `scripts/dev-env.sh` | экспорт dev-переменных для запуска без Docker | да (dev-only значения) |

Любая `K43_<NAME>` может быть задана файлом: `K43_<NAME>_FILE=/run/secrets/<name>` (`core/config.py`).
Секреты в git не коммитим; происходит ротация JWT — старые ключи в `K43_JWT_PREVIOUS_KEYS` (kid → ключ).

## 7. Типовой цикл

```bash
# первый запуск на сервере (всё по очереди: данные → SPA → стек → проверки)
./scripts/up.sh --with-admin

# обновление кода — те же одни ворота (данные переиспользуются, SPA и backend пересобираются)
git pull
./scripts/up.sh

# только перезапуск, без пересборки SPA/образов
./scripts/up.sh --fast

# пересобрать данные
./scripts/up.sh --rebuild-map       # MBTiles/PBF
./scripts/up.sh --rebuild-valhalla  # граф Valhalla
DATA_SRC=/mnt/Dev/repos/43koles/data ./scripts/up.sh   # долить data/ с другой машины

# диагностика
docker compose logs -f api worker scheduler proxy
curl -s 127.0.0.1:8080/styles/kirov-dark/style.json   # тайлы
docker compose run --rm api python cli.py check-health
```

## 8. Инфраструктурные грабли (проверены на практике)

- `frontend/dist` не собирается Docker'ом: его собирает `./scripts/up.sh` (`npm ci && npm run build`).
- `api` наружу не публикуется; отладка снаружи — временно раскомментировать `ports: 127.0.0.1:8091:8000`.
  В шапке `docker-compose.yml` про это остался устаревший текст.
- Два TLS-слоя (Traefik + standalone Caddy) = цикл редиректов; `auto_https off` обязателен за Traefik.
- `/fonts/*` нужно проксировать отдельно от `/tiles/*`.
- Конфиг и стили tileserver-gl лежат в `data/tiles/config.json` и `data/tiles/styles/*.json` (в git —
  только `config.json`; стили пишет `up.sh`); `tiles` монтирует `./data/tiles:/data`.
- Данные (`data/valhalla`, `data/tiles/*.mbtiles`, `fonts/`) в git не входят: на новом сервере `up.sh`
  их соберёт/скачает сам, или `DATA_SRC=/путь/к/data ./scripts/up.sh` дольёт rsync'ом.
- Valhalla-том **не** монтировать `:ro`; `build_elevation: False` — иначе старт графа может зависнуть.
- PostGIS-тег не поднимать без миграции данных: у 18-го другой путь каталога данных.
- `traefik_net` может отсутствовать на свежей машине — сначала поднять `~/repos/multi_traefik`.
- Секреты: `K43_JWT_SECRET` короче 32 байт приложение не примет; ротация — через `K43_JWT_PREVIOUS_KEYS`.
