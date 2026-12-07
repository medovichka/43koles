#!/usr/bin/env bash
# ИС «43Колеса» — локальная Valhalla (rootless podman, без Docker и без root).
#
# Что делает: поднимает контейнер с уже собранным графом из data/valhalla/kirov.osm.pbf.
# Если графа нет — контейнер соберёт его сам (1–3 минуты на регион Киров + 7 км).
#
# Замена Leaflet/OSM-тайлов на MapLibre GL: Valhalla остаётся как есть (роутинг по OSM-графу),
# но область графа урезана до Киров + 7 км — совпадает с границами тайлов и камеры (MapController.ts).
# Военные объекты из графа тоже удалены (см. шаг 2): они не должны попадать в маршруты.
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

# Киров + 7 км. Должен совпадать с BBOX в build-tiles.sh и KIROV_BOUNDS в MapController.ts,
# иначе роутер будет знать дороги за пределами видимой карты.
BBOX="49.551,58.540,49.789,58.667"   # Киров + ~7 км: единый bbox со setup-map.sh и KIROV_BOUNDS

command -v podman >/dev/null || { echo "podman не установлен: sudo pacman -S podman"; exit 1; }
mkdir -p "$DATA"

# Если исходник есть, но ещё не обрезан до Киров + 7 км и не очищен от военных объектов —
# сделаем это здесь (один раз). Имя kirov.osm.pbf — то, что ждёт docker-valhalla.
prepare_pbf() {
  local src=""

  # 1) уже подготовленный файл — ничего не делаем
  if [[ -f "$DATA/kirov.osm.pbf" ]]; then
    return 0
  fi

  # 2) ищем любой *.osm.pbf в data/valhalla (кроме kirov.osm.pbf, которого нет)
  src="$(find "$DATA" -maxdepth 1 -name '*.osm.pbf' -type f 2>/dev/null | sort | head -n 1 || true)"
  if [[ -z "$src" ]]; then
    echo "Нет $DATA/kirov.osm.pbf и нет исходного *.osm.pbf для обрезки — положите выгрузку (geofabrik/bbbike)" >&2
    exit 1
  fi
  echo "→ подготавливаю kirov.osm.pbf из $src (обрезка до Киров + 7 км, удаление военных объектов)"

  # osmium есть в docker-valhalla, но проще через отдельный образ, чтобы не запускать
  # сборку графа ради обрезки. Если docker недоступен — используем host-osmium при наличии.
  if command -v osmium >/dev/null 2>&1; then
    osmium extract -b "$BBOX" "$src" -o "$DATA/kirov-crop.osm.pbf" --overwrite
    osmium tags-filter "$DATA/kirov-crop.osm.pbf" -R --invert-match \
      nwr/military nwr/landuse=military nwr/building=military nwr/building=bunker nwr/aeroway=military \
      nwr/military=base nwr/military=training_area nwr/military=airfield nwr/military=barracks \
      nwr/military=checkpoint nwr/military=danger_area nwr/military=range nwr/military=naval_base \
      nwr/man_made=bunker nwr/man_made=military nwr/military=trench \
      -o "$DATA/kirov.osm.pbf" --overwrite
    rm -f "$DATA/kirov-crop.osm.pbf"
  elif command -v docker >/dev/null 2>&1; then
    docker run --rm -v "$DATA:/data" iboates/osmium:latest \
      extract -b "$BBOX" "/data/$(basename "$src")" -o "/data/kirov-crop.osm.pbf" --overwrite
    docker run --rm -v "$DATA:/data" iboates/osmium:latest \
      tags-filter "/data/kirov-crop.osm.pbf" -R --invert-match \
      nwr/military nwr/landuse=military nwr/building=military nwr/building=bunker nwr/aeroway=military \
      nwr/military=base nwr/military=training_area nwr/military=airfield nwr/military=barracks \
      nwr/military=checkpoint nwr/military=danger_area nwr/military=range nwr/military=naval_base \
      nwr/man_made=bunker nwr/man_made=military nwr/military=trench \
      -o "/data/kirov.osm.pbf" --overwrite
    rm -f "$DATA/kirov-crop.osm.pbf"
  else
    echo "Нужен osmium (локально или через docker) для подготовки kirov.osm.pbf" >&2
    exit 1
  fi
  echo "✅ kirov.osm.pbf готов (Киров + 7 км, без военных объектов)"
}

prepare_pbf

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
