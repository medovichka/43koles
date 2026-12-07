#!/bin/sh
# Идемпотентная подготовка data/valhalla/kirov.osm.pbf для контейнера valhalla.
#
# Проблема, которую решает: контейнер valhalla падает при старте с
# "No local PBF files ... Nothing to do", если в /custom_files (хост: data/valhalla/)
# нет .osm.pbf. Этот скрипт скачивает выгрузку, режет до Киров+7км и вырезает военные
# объекты — ровно то, что раньше требовалось делать вручную через valhalla-up.sh.
#
# Запускается внутри контейнера init-valhalla (образ iboates/osmium:latest — в нём есть
# osmium; alpine-база даёт busybox wget). Скрипт на POSIX sh, чтобы работать под busybox.
#
# Идемпотентность: если data/valhalla/kirov.osm.pbf уже есть и ненулевой — выходим сразу.
# Скачанный источник (volga-fed-district-latest.osm.pbf) кешируется для повторных запусков.
#
# bbox и набор военных тегов ИДЕНТИЧНЫ build-tiles.sh — чтобы тайлы и граф покрыывали
# одну и ту же область и оба были без военных объектов.
set -eu

cd "$(dirname "$0")/.."

DATA_VALHALLA="data/valhalla"
mkdir -p "$DATA_VALHALLA"

OUT="$DATA_VALHALLA/kirov.osm.pbf"

# 0. Идемпотентность.
if [ -s "$OUT" ]; then
  echo "init-valhalla: $OUT уже существует ($(du -h "$OUT" | cut -f1)), пропуск."
  exit 0
fi

SRC="$DATA_VALHALLA/volga-fed-district-latest.osm.pbf"
URL="https://download.geofabrik.de/russia/volga-fed-district-latest.osm.pbf"

# 1. Скачать исходную выгрузку (сотни МБ; кешируем, повторно не тянем).
if [ ! -s "$SRC" ]; then
  echo "init-valhalla: скачиваю $URL ..."
  if command -v wget >/dev/null 2>&1; then
    wget -O "$SRC.part" "$URL"
  elif command -v curl >/dev/null 2>&1; then
    curl -fL -o "$SRC.part" "$URL"
  else
    echo "init-valhalla: ни wget, ни curl не найдены в образе — поставьте один из них" >&2
    exit 1
  fi
  mv "$SRC.part" "$SRC"
  echo "init-valhalla: скачано $(du -h "$SRC" | cut -f1)"
fi

# 2. Обрезка до Киров + 7 км. bbox = minx,miny,maxx,maxy. Должен совпадать с build-tiles.sh
#    и с KIROV_BOUNDS во фронтенде (MapController.ts), иначе роутер и карта разойдутся.
BBOX="49.551,58.540,49.789,58.667"   # Киров + ~7 км: единый bbox со setup-map.sh и KIROV_BOUNDS
CROP="$DATA_VALHALLA/kirov-7km.osm.pbf"
echo "init-valhalla: обрезка до bbox $BBOX ..."
osmium extract -b "$BBOX" "$SRC" -o "$CROP" --overwrite

# 3. Удаление военных объектов (тот же набор тегов, что в build-tiles.sh — двойная защита
#    не нужна, но единый фильтр гарантирует, что граф и тайлы согласованы по составу).
echo "init-valhalla: фильтрация военных объектов ..."
osmium tags-filter "$CROP" -R --invert-match \
  nwr/military nwr/landuse=military nwr/building=military nwr/building=bunker nwr/aeroway=military \
  nwr/military=base nwr/military=training_area nwr/military=airfield nwr/military=barracks \
  nwr/military=checkpoint nwr/military=danger_area nwr/military=range nwr/military=naval_base \
  nwr/man_made=bunker nwr/man_made=military nwr/military=trench \
  -o "$OUT" --overwrite

rm -f "$CROP"

echo "init-valhalla: готово — $OUT ($(du -h "$OUT" | cut -f1))"
echo "init-valhalla: контейнер valhalla соберёт routing tiles при старте (5–10 мин, см. его логи)."
