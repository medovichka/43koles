#!/usr/bin/env bash
# ИС «43Колеса» — локальная Valhalla (rootless podman, без Docker и без root).
#
# Что делает: поднимает контейнер с уже собранным графом из data/valhalla/kirov.osm.pbf.
# Если графа нет — контейнер соберёт его сам (5–10 минут, см. README_LOCAL_VALHALLA.md).
#
# Использование:
#   ./scripts/valhalla-up.sh          # запустить
#   ./scripts/valhalla-down.sh        # остановить
#   podman logs -f kolesa-valhalla    # логи
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/data/valhalla"
NAME=kolesa-valhalla
PORT="${VALHALLA_PORT:-8002}"

command -v podman >/dev/null || { echo "podman не установлен: sudo pacman -S podman"; exit 1; }
mkdir -p "$DATA"
[[ -f "$DATA/kirov.osm.pbf" ]] || {
  echo "Нет $DATA/kirov.osm.pbf — сначала вырежь регион (см. README_LOCAL_VALHALLA.md)"; exit 1; }

podman rm -f "$NAME" >/dev/null 2>&1 || true

echo "→ запускаю $NAME на 127.0.0.1:$PORT"
podman run -d --name "$NAME" \
  -p "127.0.0.1:$PORT:8002" \
  -v "$DATA:/custom_files" \
  -e serve_tiles=True \
  -e build_elevation=True \
  -e build_admins=True \
  -e build_time_zones=True \
  ghcr.io/gis-ops/docker-valhalla/valhalla:latest >/dev/null

echo "→ жду готовности /status (до 180 с)"
for i in $(seq 1 60); do
  if curl -sf "http://127.0.0.1:$PORT/status" >/dev/null 2>&1; then
    echo "✅ Valhalla готова: http://127.0.0.1:$PORT/status"
    curl -s "http://127.0.0.1:$PORT/status"; echo
    exit 0
  fi
  sleep 3
done
echo "❌ не поднялась за 180 с. Логи:"; podman logs "$NAME" 2>&1 | tail -30; exit 1
