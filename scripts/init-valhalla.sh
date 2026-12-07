#!/bin/sh
# Подготовка data/valhalla/kirov.osm.pbf (Киров + ~7 км, без военных объектов).
# Рассчитан на запуск ВНУТРИ контейнера iboates/osmium:latest (он же смонтирован на /work).
# Ручной запуск:  docker compose run --rm init-valhalla
# Или с хоста:    ./scripts/valhalla-up.sh      (сам вызывает этот же пайплайн)
#
# Идемпотентно: если kirov.osm.pbf уже есть и непустой — выходим с 0.
set -eu

# В контейнере скрипт лежит в /work/scripts; на хосте — тоже. Корень = /work (или репозиторий).
ROOT="${WORKDIR:-/work}"
[ -d "$ROOT" ] || ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

DATA="data/valhalla"          # внутри контейнера: /work/data/valhalla
OUT="$DATA/kirov.osm.pbf"
SRC="$DATA/volga-fed-district-latest.osm.pbf"
CROP="$DATA/kirov-crop.osm.pbf"
URL="https://download.geofabrik.de/russia/volga-fed-district-latest.osm.pbf"
BBOX="49.551,58.540,49.789,58.667"   # Киров + ~7 км: единый bbox с build-tiles.sh и KIROV_BOUNDS

mkdir -p "$DATA"

if [ -s "$OUT" ]; then
  echo "init-valhalla: $OUT уже есть ($(wc -c <"$OUT") байт) — пропуск."
  exit 0
fi

# 1. Исходная выгрузка: уже лежит в data/valhalla или скачиваем.
if [ ! -s "$SRC" ]; then
  ALT="$(ls "$DATA"/*.osm.pbf 2>/dev/null | grep -v 'kirov.osm.pbf' | head -n 1 || true)"
  if [ -n "$ALT" ]; then
    SRC="$ALT"
    echo "init-valhalla: использую найденный файл $SRC"
  else
    echo "init-valhalla: скачиваю $URL ..."
    if command -v curl >/dev/null 2>&1; then
      curl -fL --retry 3 -o "$SRC.part" "$URL"
    elif command -v wget >/dev/null 2>&1; then
      wget -O "$SRC.part" "$URL"
    else
      echo "init-valhalla: нет ни curl, ни wget — положите PBF в $DATA вручную" >&2
      exit 1
    fi
    mv "$SRC.part" "$SRC"
  fi
fi

# 2. Обрезка. Аргументы строятся так, чтобы не зависеть от парсинга bbox в разных версиях osmium.
echo "init-valhalla: обрезка до $BBOX ..."
osmium extract --bbox "$BBOX" --strategy complete_ways --overwrite -o "$CROP" "$SRC"

# 3. Удаление военных объектов (тот же набор тегов, что в build-tiles.sh).
echo "init-valhalla: фильтрация военных объектов ..."
osmium tags-filter "$CROP" -R --invert-match \
  nwr/military nwr/landuse=military nwr/building=military nwr/building=bunker nwr/aeroway=military \
  nwr/military=base nwr/military=training_area nwr/military=airfield nwr/military=barracks \
  nwr/military=checkpoint nwr/military=danger_area nwr/military=range nwr/military=naval_base \
  nwr/man_made=bunker nwr/man_made=military nwr/military=trench \
  --overwrite -o "$OUT"

rm -f "$CROP"

if [ ! -s "$OUT" ]; then
  echo "init-valhalla: не удалось создать $OUT" >&2
  exit 1
fi
echo "init-valhalla: готово — $OUT ($(wc -c <"$OUT") байт). Граф соберёт контейнер valhalla при старте."
