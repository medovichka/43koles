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

## 2. `docker-compose.override.yml` — подготовка данных

Два одноразовых init-сервиса в профиле `init` (в обычном `up` не поднимаются и **не блокируют** стек):

| Сервис | Образ | Что делает |
|---|---|---|
| `init-tiles` | `alpine:3.20` | `sh scripts/tiles-config.sh` — мгновенно пишет стили и конфиг tileserver-gl (см. известное расхождение с путём конфига в разделе 8). |
| `init-valhalla` | `iboates/osmium:latest` | `sh scripts/init-valhalla.sh` — готовит/обрезает `data/valhalla/kirov.osm.pbf`. |

Раньше здесь была зависимость `valhalla → init-valhalla (service_completed_successfully)`, из-за которой
падение osmium валило весь `up`. Не возвращайте: данные готовятся осознанно через `scripts/`.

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

## 4. `scripts/` — 13 скриптов

| Скрипт | Назначение | Когда запускать |
|---|---|---|
| `up.sh` | Одна команда: карта, Valhalla, БД, SPA, контейнеры. Флаги `--rebuild-map`, `--rebuild-valhalla`, `--with-admin`, `--fast`. Шаги идемпотентны. | первый запуск, обычный перезапуск |
| `deploy.sh` | `npm ci && npm run build` в `frontend/`, затем `docker compose up -d --build`. Без `--no-build` — только перезапуск. | после `git pull` (иначе отдаётся старая SPA) |
| `bootstrap.sh` | Хостовый fallback подготовки `data/tiles` + `data/valhalla/kirov.osm.pbf` без init-контейнеров. | старый docker-compose v1, закрытая сеть у контейнеров |
| `dev-env.sh` | `source`: env для запуска без Docker (localhost вместо db/cache, файлы и БД в `$HOME`). | локальная разработка бэкенда |
| `local-pg-init.sh` | Кластер PostgreSQL+PostGIS в домашнем каталоге (в Arch нет сервера `postgresql`, Docker недоступен). | локальная БД без Docker |
| `local-pg-init.sql` | Идемпотентная подготовка роли/БД `kolesa`, схемы, прав (запуск от суперпользователя). | вместе с предыдущим |
| `setup-map.sh` | Полный цикл карты: скачать/обрезать PBF, удалить военные объекты, конфиг+стили tileserver-gl, собрать MBTiles, перезапустить `tiles`, проверить. `--force`. | пересборка тайлов |
| `build-tiles.sh` | Автономная сборка `kirov.mbtiles` + стилей через tilemaker (конфиг и Lua создаёт сам). `FORCE=1` — пересобрать этапы. | нужен нестандартный вырез/стиль |
| `tiles-config.sh` | За миллисекунды пишет стили `data/tiles/styles/*.json` и конфиг (tileserver-gl падает без каталога стилей). **Известный баг:** конфиг пишется в `data/config.json`, а compose монтирует `./data/tiles:/data` и ждёт `data/tiles/config.json`; верный путь пишут `setup-map.sh`/`build-tiles.sh`. | перед первым `up`, внутри `init-tiles` |
| `init-valhalla.sh` | Готовит `kirov.osm.pbf` (~135 МБ) через osmium внутри контейнера; идемпотентен. | подготовка графа, внутри `init-valhalla` |
| `valhalla-up.sh` | Локальная Valhalla через rootless **podman** (без Docker/root), граф собран из `kirov.osm.pbf`. | dev-маршрутизация без Docker |
| `valhalla-down.sh` | Остановить/удалить `kolesa-valhalla`; граф остаётся. | — |
| `valhalla-fix-elevation.sh` | Лечение «Corrupt elevation data»: удалить битые `.hgt` из `elevation_data`, пересобрать тайлы; `--dry-run`. | высоты стали 0 / ошибка `/height` |

Порядок подготовки карты: `setup-map.sh` (или `up.sh`) → `data/tiles/kirov.mbtiles` + `config.json` +
`styles/` → контейнер `tiles`; параллельно `valhalla-up.sh`/`init-valhalla.sh` → `data/valhalla/`.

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
# первый запуск на сервере
./scripts/up.sh --with-admin

# обновление кода (обязательно оба шага)
git pull
./scripts/deploy.sh

# только перезапуск, без пересборки
./scripts/deploy.sh --no-build

# данные карты
./scripts/setup-map.sh --force      # тайлы/PBF
./scripts/valhalla-up.sh            # граф маршрутизации (podman, локально)

# диагностика
docker compose logs -f api worker scheduler proxy
curl -s 127.0.0.1:8080/healthz      # тайлы
docker compose run --rm api python cli.py check-health
```

## 8. Инфраструктурные грабли (проверены на практике)

- `frontend/dist` не собирается Docker'ом: после `git pull` без `deploy.sh` фронт старый.
- `api` наружу не публикуется; отладка снаружи — временно раскомментировать `ports: 127.0.0.1:8091:8000`.
  В шапке `docker-compose.yml` про это остался устаревший текст.
- Два TLS-слоя (Traefik + standalone Caddy) = цикл редиректов; `auto_https off` обязателен за Traefik.
- `/fonts/*` нужно проксировать отдельно от `/tiles/*`.
- `scripts/tiles-config.sh` кладёт конфиг в `data/config.json`, хотя `tiles` монтирует `./data/tiles:/data`
  и читает `/data/config.json` = `data/tiles/config.json` (в git лежит правильный). Перед `up` проверяйте
  `ls data/tiles/config.json`; воспроизвести конфиг — `scripts/setup-map.sh` или `build-tiles.sh`.
- Valhalla-том **не** монтировать `:ro`; `build_elevation: False` — иначе старт графа может зависнуть.
- PostGIS-тег не поднимать без миграции данных: у 18-го другой путь каталога данных.
- init-сервисы в профиле `init`: `docker compose --profile init run --rm init-valhalla`.
- `traefik_net` может отсутствовать на свежей машине — сначала поднять `~/repos/multi_traefik`.
- Секреты: `K43_JWT_SECRET` короче 32 байт приложение не примет; ротация — через `K43_JWT_PREVIOUS_KEYS`.
