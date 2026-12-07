#!/usr/bin/env bash
# ИС «43Колеса» — ОДНА команда для поднятия всего: карта, Valhalla, база, SPA, контейнеры.
#
#   ./scripts/up.sh                  # обычный запуск (карта/граф собираются, только если их нет)
#   ./scripts/up.sh --rebuild-map    # принудительно пересобрать тайлы и PBF
#   ./scripts/up.sh --rebuild-valhalla  # пересобрать граф Valhalla
#   ./scripts/up.sh --with-admin     # то же + создать администратора (пароль спросит)
#   ./scripts/up.sh --fast           # без пересборки backend-образа и SPA (только перезапуск)
#
# Шаги идемпотентны: повторный запуск ничего лишнего не пересобирает.
set -euo pipefail
cd "$(dirname "$0")/.."

REBUILD_MAP=0; REBUILD_VALHALLA=0; WITH_ADMIN=0; FAST=0
for a in "$@"; do
  case "$a" in
    --rebuild-map) REBUILD_MAP=1 ;;
    --rebuild-valhalla) REBUILD_VALHALLA=1 ;;
    --with-admin) WITH_ADMIN=1 ;;
    --fast) FAST=1 ;;
    -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
    *) echo "Неизвестный флаг: $a (см. --help)" >&2; exit 2 ;;
  esac
done

step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*" >&2; }

# ── 0. Проверка окружения ───────────────────────────────────────────────────
step "[0/7] Проверка окружения"
command -v docker >/dev/null || { echo "Нужен docker" >&2; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Нужен docker compose v2" >&2; exit 1; }
[[ -f backend/.env ]] || { warn "Нет backend/.env — скопируйте backend/.env.example и заполните"; exit 1; }

# Киров + ~7 км: тот же bbox, что в KIROV_BOUNDS (frontend/src/features/map/MapController.ts)
mkdir -p data/valhalla data/tiles/styles
SRC_PBF="$(find data/valhalla -maxdepth 1 -name '*.osm.pbf' -type f 2>/dev/null | sort | head -n 1 || true)"
[[ -n "$SRC_PBF" ]] || warn "В data/valhalla/ нет *.osm.pbf — setup-map.sh попробует скачать выгрузку (~1 ГБ)"
du -sh data 2>/dev/null | awk '{print "    данные в data/: "$1}' || true

# ── 1. Карта: PBF + стили + тайлы ───────────────────────────────────────────
step "[1/7] Карта (PBF, стили, тайлы)"
if [[ $REBUILD_MAP -eq 1 || ! -s data/tiles/kirov.mbtiles ]]; then
  FLAG=""; [[ $REBUILD_MAP -eq 1 ]] && FLAG="--force"
  ./scripts/setup-map.sh $FLAG
else
  echo "    data/tiles/kirov.mbtiles уже есть — пропускаю (--rebuild-map для пересборки)"
fi

# ── 2. Valhalla: только данные, БЕЗ второго контейнера ──────────────────────
# ВАЖНО: Valhalla живёт в docker compose (сервис valhalla, api ходит на http://valhalla:8002).
# scripts/valhalla-up.sh поднимает ОТДЕЛЬНЫЙ podman-контейнер kolesa-valhalla на 127.0.0.1:8002 —
# это только для локального uvicorn без Docker. Из up.sh его вызывать нельзя: два контейнера
# начинают одновременно писать в один data/valhalla (valhalla_tiles, file_hashes) и падают.
step "[2/7] Valhalla (данные графа)"
if [[ $REBUILD_VALHALLA -eq 1 ]]; then
  echo "    очищаю граф — соберётся заново в compose-контейнере"
  rm -rf data/valhalla/valhalla_tiles data/valhalla/valhalla_tiles.tar \
         data/valhalla/valhalla.json data/valhalla/file_hashes.txt data/valhalla/elevation_data
fi
# Убираем возможный дубль от старого запуска valhalla-up.sh — иначе он держит порт и каталог
if command -v podman >/dev/null 2>&1; then
  podman rm -f kolesa-valhalla >/dev/null 2>&1 && echo "    удалён дубль podman-контейнера kolesa-valhalla" || true
fi
if [[ -s data/valhalla/kirov.osm.pbf ]]; then
  echo "    data/valhalla/kirov.osm.pbf есть — граф соберёт/переиспользует compose-сервис valhalla"
else
  warn "Нет data/valhalla/kirov.osm.pbf — сначала ./scripts/setup-map.sh"
fi

# ── 3. База и кэш ───────────────────────────────────────────────────────────
step "[3/7] База данных и кэш"
docker compose up -d db cache
echo "    жду готовности БД..."
for i in $(seq 1 60); do
  docker compose exec -T db pg_isready -U "${POSTGRES_USER:-kolesa}" >/dev/null 2>&1 && break
  sleep 1
done

# ── 4. Миграции ─────────────────────────────────────────────────────────────
step "[4/7] Миграции БД"
docker compose run --rm migrate

# ── 5. Сборка SPA и запуск стека ────────────────────────────────────────────
step "[5/7] SPA и контейнеры"
if [[ $FAST -eq 1 ]]; then
  docker compose up -d
else
  ./scripts/deploy.sh
fi

# ── 6. Проверки ─────────────────────────────────────────────────────────────
step "[6/7] Проверка"
HEALTH=""; for i in $(seq 1 60); do
  HEALTH="$(curl -sf http://127.0.0.1:${API_PORT:-8000}/healthz 2>/dev/null || true)"
  [[ -n "$HEALTH" ]] && break; sleep 1
done
if [[ -n "$HEALTH" ]]; then
  echo "    healthz: $HEALTH"
else
  warn "healthz не ответил на 127.0.0.1:${API_PORT:-8000} — смотрите: docker compose logs --tail=50 api"
fi
if docker compose exec -T api python -c "import urllib.request;print(urllib.request.urlopen('http://valhalla:8002/status',timeout=3).read().decode())" 2>/dev/null | grep -q version; then
  echo "    valhalla: /status отвечает (api → valhalla:8002)"
else
  warn "valhalla: /status не отвечает — docker compose logs -f valhalla (сборка графа 1–3 мин)"
fi
if curl -sf -o /dev/null http://localhost:8080/styles/kirov-dark.json 2>/dev/null; then
  echo "    тайлы: стиль kirov-dark.json отдаётся"
else
  warn "tileserver-gl не ответил на localhost:8080 (порт может быть не опубликован — это нормально для compose без портов)"
fi
docker compose ps

# ── 7. Админ (по желанию) ───────────────────────────────────────────────────
step "[7/7] Администратор"
if [[ $WITH_ADMIN -eq 1 ]]; then
  read -rp "  E-mail администратора: " ADMIN_EMAIL
  read -rsp "  Пароль (мин. 10 символов): " ADMIN_PASS; echo
  docker compose exec -T api python cli.py create-admin --email "$ADMIN_EMAIL" --password "$ADMIN_PASS"
else
  echo "    пропущено; создать: docker compose exec api python cli.py create-admin --email … --password …"
fi

echo
echo "✅ Готово. Дальше: проверить сайт, войти в /admin."
echo "   Логи: docker compose logs -f api"
