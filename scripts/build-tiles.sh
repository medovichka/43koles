#!/usr/bin/env bash
# Полностью автономная сборка self-hosted тайлов «Киров + 7 км» без военных объектов.
#
# Замена Leaflet → MapLibre GL: тайлы остаются векторными (PBF), но отдаются в стиле
# MapLibre (kirov-light.json / kirov-dark.json) с прямым URL тайлов (tiles.mbtiles).
# MapLibre GL рендерит тайлы через WebGL — это задействует GPU сервера (GTX 750).
#
# Источник: data/valhalla/kirov.osm.pbf. Результат: data/tiles/kirov.mbtiles + стили
# data/tiles/styles/kirov-light.json / kirov-dark.json + data/tiles/config.json (tileserver-gl).
# Всё, что нужно tilemaker (конфиг и Lua-обработчик), скрипт создаёт сам — внешних shapefile нет.
#
# Требуется docker. Запуск: ./scripts/build-tiles.sh  (пересобрать часть этапов: FORCE=1)
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p data/tiles/styles

# Исходный PBF берём из data/valhalla/ (там его ждёт Valhalla): подойдёт любая выгрузка,
# включая volga-fed-district-latest.osm.pbf — границы всё равно обрежем до Киров + 7 км.
PBF_IN="$(find data/valhalla -maxdepth 1 -name '*.osm.pbf' -type f 2>/dev/null | sort | head -n 1 || true)"
if [[ -z "$PBF_IN" ]]; then
  echo "Не найден *.osm.pbf в data/valhalla/ — положите туда выгрузку (geofabrik/bbbike)" >&2
  exit 1
fi
echo "Исходный PBF: $PBF_IN"

PBF_CROP="data/tiles/kirov-7km.osm.pbf"
PBF_CLEAN="data/tiles/kirov-clean.osm.pbf"

# 1. Обрезка до Киров + 7 км.
#    Центр Кирова: 58.6035 N, 49.6679 E. 7 км ≈ 0.063° широты, ~0.117° долготы (на 58.6° N).
#    bbox = minx,miny,maxx,maxy = 49.551,58.540,49.789,58.667. Должен совпадать с
#    KIROV_BOUNDS во фронтенде (MapController.ts), иначе камера и тайлы разойдутся.
BBOX="49.551,58.540,49.789,58.667"   # Киров + ~7 км: единый bbox со setup-map.sh и KIROV_BOUNDS
docker run --rm -v "$PWD/data:/data" iboates/osmium:latest \
  extract -b "$BBOX" "/$PBF_IN" -o "/$PBF_CROP" --overwrite

# 2. Удаление военных объектов по тегам (обычные улицы не трогает).
#    Двойная защита: osmium tags-filter режет на уровне PBF, а Lua-обработчик tilemaker
#    дропает всё, что проскочило (на случай релейшенов-мультиполигонов с military=*).
docker run --rm -v "$PWD/data:/data" iboates/osmium:latest \
  tags-filter "/$PBF_CROP" -R --invert-match \
  nwr/military nwr/landuse=military nwr/building=military nwr/building=bunker nwr/aeroway=military \
  nwr/military=base nwr/military=training_area nwr/military=airfield nwr/military=barracks \
  nwr/military=checkpoint nwr/military=danger_area nwr/military=range nwr/military=naval_base \
  nwr/man_made=bunker nwr/man_made=military nwr/military=trench \
  -o "/$PBF_CLEAN" --overwrite

# 3. Автономный конфиг tilemaker (без внешних coastline/landcover shapefile).
#    Файлы перезаписываются при каждом запуске: старая команда могла оставить в data/tiles/
#    config-openmaptiles.json из документации tilemaker — его здесь больше нет.
cat > data/tiles/config-kirov.json <<'EOF'
{
  "layers": {
    "water":          { "minzoom": 8,  "maxzoom": 14 },
    "waterway":       { "minzoom": 8,  "maxzoom": 14 },
    "landcover":      { "minzoom": 8,  "maxzoom": 14 },
    "landuse":        { "minzoom": 9,  "maxzoom": 14 },
    "park":           { "minzoom": 9,  "maxzoom": 14 },
    "building":       { "minzoom": 13, "maxzoom": 14 },
    "transportation": { "minzoom": 6,  "maxzoom": 14, "simplify_below": 13, "simplify_level": 0.0003 },
    "place":          { "minzoom": 6,  "maxzoom": 14 }
  },
  "settings": {
    "minzoom": 8,
    "maxzoom": 14,
    "basezoom": 14,
    "include_ids": false,
    "compress": "gzip",
    "name": "Kirov",
    "version": "1.0",
    "description": "Kirov + 7km without military features"
  }
}
EOF

# 4. Автономный Lua-обработчик tilemaker с жёсткой фильтрацией military=*
#    (второй эшелон после osmium — ловит релейшены и теги, добавленные позже).
cat > data/tiles/process-kirov.lua <<'EOF'
node_keys = { "place" }

function init_function() end
function exit_function() end

function relation_scan_function()
  if Find("type") == "multipolygon" then
    Accept()
  end
end

local function is_military()
  return Find("military") ~= ""
    or Find("landuse") == "military"
    or Find("building") == "military"
    or Find("building") == "bunker"
    or Find("aeroway") == "military"
    or Find("man_made") == "bunker"
    or Find("man_made") == "military"
end

function node_function()
  if is_military() then return end
  local place = Find("place")
  if place ~= "" then
    Layer("place", false)
    Attribute("class", place)
    Attribute("name", Find("name"))
    MinZoom(place == "city" and 6 or (place == "town" and 9 or 11))
  end
end

function way_function()
  if is_military() then return end

  local highway = Find("highway")
  if highway ~= "" then
    Layer("transportation", false)
    Attribute("class", highway)
    if highway == "motorway" or highway == "trunk" or highway == "primary" then
      MinZoom(6)
    elseif highway == "secondary" or highway == "tertiary" then
      MinZoom(9)
    else
      MinZoom(11)
    end
  end

  local railway = Find("railway")
  if railway == "rail" or railway == "light_rail" then
    Layer("transportation", false)
    Attribute("class", "rail")
    MinZoom(10)
  end

  local waterway = Find("waterway")
  if waterway == "river" or waterway == "stream" or waterway == "canal" then
    Layer("waterway", false)
    Attribute("class", waterway)
    MinZoom(waterway == "river" and 8 or 11)
  end

  if IsClosed() then
    local natural = Find("natural")
    local landuse = Find("landuse")
    local leisure = Find("leisure")
    local building = Find("building")

    if natural == "water" or waterway == "riverbank" or landuse == "reservoir" or landuse == "basin" then
      Layer("water", true)
      Attribute("class", "lake")
      MinZoom(8)
    elseif natural == "wood" or landuse == "forest" then
      Layer("landcover", true)
      Attribute("class", "wood")
      MinZoom(8)
    elseif landuse == "grass" or landuse == "meadow" or natural == "grassland" then
      Layer("landcover", true)
      Attribute("class", "grass")
      MinZoom(10)
    elseif leisure == "park" or leisure == "garden" or leisure == "nature_reserve" or Find("boundary") == "national_park" then
      Layer("park", true)
      MinZoom(9)
    elseif landuse == "residential" or landuse == "commercial" or landuse == "industrial" or landuse == "retail" then
      Layer("landuse", true)
      Attribute("class", landuse)
      MinZoom(9)
    elseif building ~= "" and building ~= "no" then
      Layer("building", true)
      MinZoom(13)
    end
  end
end
EOF

# 5. Сборка MBTiles.
# • --threads 2 обязателен: без него tilemaker поднимает все потоки хоста и на региональной
#   выгрузке контейнер убивается OOM, оставляя недособранный файл.
# • Контейнер пишет от root — после сборки возвращаем файл пользователю, иначе tileserver-gl
#   не сможет его прочитать и упадёт с ENOENT.
rm -f data/tiles/kirov.mbtiles
docker run --rm -v "$PWD/data/tiles:/srv" ghcr.io/systemed/tilemaker:master \
  --input /srv/kirov-clean.osm.pbf \
  --output /srv/kirov.mbtiles \
  --config /srv/config-kirov.json \
  --process /srv/process-kirov.lua \
  --threads 2

if [[ ! -s data/tiles/kirov.mbtiles ]]; then
  echo "tilemaker не создал data/tiles/kirov.mbtiles — смотрите ошибки выше" >&2
  exit 1
fi
chmod 644 data/tiles/kirov.mbtiles 2>/dev/null || true

# 6. Конфиг tileserver-gl (светлый и тёмный стиль MapLibre).
#    Источник данных называется "kirov" — на него ссылаются стили через mbtiles://{kirov}.
cat > data/tiles/config.json <<'EOF'
{
  "options": { "paths": { "styles": "/data/styles", "mbtiles": "/data" } },
  "styles": {
    "kirov-light": { "style": "kirov-light.json" },
    "kirov-dark":  { "style": "kirov-dark.json" }
  },
  "data": {
    "kirov": { "mbtiles": "kirov.mbtiles" }
  }
}
EOF

# 7. Стили MapLibre GL (векторные). Каждый стиль самописный, без ссылок на OSM/Carto:
#    источник — локальный MBTiles, военные объекты из него уже вырезаны.
#    Имена слоёв (water/transportation/...) совпадают с config-kirov.json — это и есть
#    source-layer внутри MBTiles. Никаких атрибуций Leaflet/OSM не добавляем.
write_style() {
  local file="$1" bg="$2" landuse="$3" wood="$4" grass="$5" park="$6" water="$7" building="$8" minor="$9" path="${10}" major="${11}" main="${12}" rail="${13}"
  cat > "$file" <<EOF
{
  "version": 8,
  "name": "$(basename "$file" .json)",
  "sources": { "kirov": { "type": "vector", "url": "mbtiles://{kirov}" } },
  "layers": [
    { "id": "bg", "type": "background", "paint": { "background-color": "$bg" } },
    { "id": "landuse", "type": "fill", "source": "kirov", "source-layer": "landuse", "paint": { "fill-color": "$landuse" } },
    { "id": "wood", "type": "fill", "source": "kirov", "source-layer": "landcover", "filter": ["==", "class", "wood"], "paint": { "fill-color": "$wood" } },
    { "id": "grass", "type": "fill", "source": "kirov", "source-layer": "landcover", "filter": ["==", "class", "grass"], "paint": { "fill-color": "$grass" } },
    { "id": "park", "type": "fill", "source": "kirov", "source-layer": "park", "paint": { "fill-color": "$park" } },
    { "id": "water", "type": "fill", "source": "kirov", "source-layer": "water", "paint": { "fill-color": "$water" } },
    { "id": "waterway", "type": "line", "source": "kirov", "source-layer": "waterway", "paint": { "line-color": "$water", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1, 14, 4] } },
    { "id": "building", "type": "fill", "source": "kirov", "source-layer": "building", "minzoom": 13, "paint": { "fill-color": "$building" } },
    { "id": "road-path", "type": "line", "source": "kirov", "source-layer": "transportation", "filter": ["in", "class", "cycleway", "track", "path", "footway"], "paint": { "line-color": "$path", "line-dasharray": [2, 1.5], "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.8, 16, 2.2] } },
    { "id": "road-minor", "type": "line", "source": "kirov", "source-layer": "transportation", "filter": ["in", "class", "residential", "unclassified", "living_street", "service"], "paint": { "line-color": "$minor", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1, 16, 4] } },
    { "id": "road-major", "type": "line", "source": "kirov", "source-layer": "transportation", "filter": ["in", "class", "secondary", "tertiary"], "paint": { "line-color": "$major", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1, 15, 5] } },
    { "id": "road-main", "type": "line", "source": "kirov", "source-layer": "transportation", "filter": ["in", "class", "motorway", "trunk", "primary"], "paint": { "line-color": "$main", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.5, 15, 7] } },
    { "id": "rail", "type": "line", "source": "kirov", "source-layer": "transportation", "filter": ["==", "class", "rail"], "paint": { "line-color": "$rail", "line-dasharray": [4, 4], "line-width": 1.2 } }
  ]
}
EOF
}

write_style data/tiles/styles/kirov-light.json "#f4f5f7" "#eaecef" "#d9ead3" "#e4efe0" "#d5ebd0" "#b8d9f0" "#dde1e7" "#ffffff" "#fde68a" "#fca5a5" "#cbd5e1" "#94a3b8"
write_style data/tiles/styles/kirov-dark.json  "#0f1722" "#16202e" "#132920" "#152522" "#163024" "#102a43" "#1e293b" "#2b3749" "#475569" "#64748b" "#334155" "#475569"

# 8. Промежуточные PBF можно удалять: они нужны только для сборки
rm -f "$PBF_CROP" "$PBF_CLEAN"

echo "Готово: data/tiles/kirov.mbtiles и стили MapLibre созданы."
echo "Запуск: docker compose up -d tiles   (tileserver-gl перечитывает каталог при старте)"
echo "Проверка стиля:  curl -s http://tiles:8080/styles/kirov-light.json | head -c 200"
echo "Проверка тайла:  curl -sI http://tiles:8080/data/kirov/12/2613/1220.pbf"
echo "                ожидается HTTP 200 и Content-Type: application/x-protobuf"
