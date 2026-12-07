#!/usr/bin/env bash
# Полный цикл подготовки карты (Кировская область) для tileserver-gl (MapLibre GL) и Valhalla.
# Идемпотентен; для принудительной пересборки: ./scripts/setup-map.sh --force
#
# Заменяет разрозненные этапы: скачивание/обрезка PBF, удаление военных объектов, конфиг и стили
# tileserver-gl, сборка MBTiles, перезапуск контейнера и проверка.
#
# Структура, которую ждёт docker-compose.yml (сервис tiles): ./data/tiles:/data
#   /data/config.json  /data/styles/kirov-*.json  /data/kirov.mbtiles
set -euo pipefail
cd "$(dirname "$0")/.."

FORCE=0
[[ "${1:-}" == "--force" ]] && FORCE=1

command -v docker >/dev/null || { echo "Требуется docker" >&2; exit 1; }

# Кировская область (west,south,east,north). Должна совпадать с KIROV_BOUNDS в MapController.ts
# и помещаться в K43_ROUTING_BOUNDS (44.0,54.5,56.0,62.5).
BBOX="46.0,55.8,54.2,61.3"
SRC_URL="https://download.geofabrik.de/russia/volga-fed-district-latest.osm.pbf"
# Ищем исходник самостоятельно: любой *.osm.pbf в data/valhalla, data/osm-full или корне data.
# Уже обрезанный kirov.osm.pbf тоже подойдёт — повторная обрезка по тому же bbox безвредна.
# Исходная выгрузка кладётся в data/osm/ (по заданию), но подходит любой *.osm.pbf из data/.
SRC_PBF="data/osm/volga-fed-district-latest.osm.pbf"
mkdir -p data/osm
for f in data/valhalla/volga-fed-district-latest.osm.pbf data/osm-full/volga-fed-district-latest.osm.pbf; do
  [[ -s "$f" && ! -s "$SRC_PBF" ]] && { echo "    переношу $f → $SRC_PBF"; mv "$f" "$SRC_PBF"; }
done

find_pbf() {
  local f
  for f in data/osm/*.osm.pbf data/valhalla/kirov.osm.pbf data/valhalla/*.osm.pbf data/osm-full/*.osm.pbf data/*.osm.pbf; do
    [[ -s "$f" ]] && { echo "$f"; return 0; }
  done
  return 1
}
SRC_PBF="$(find_pbf || echo "$SRC_PBF")"
VALHALLA_PBF="data/valhalla/kirov.osm.pbf"
MBTILES="data/tiles/kirov.mbtiles"                 # внутр. контейнера: /data/kirov.mbtiles
TMP_CROP="data/tiles/kirov-oblast-crop.osm.pbf"
TMP_CLEAN="data/tiles/kirov-oblast-clean.osm.pbf"

mkdir -p data/valhalla data/tiles data/tiles/styles

echo "==> [1/5] Конфиг и стили tileserver-gl"
# Пути внутри config.json — от корня /data (туда смонтирован ./data/tiles).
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
    { "id": "waterway", "type": "line", "source": "kirov", "source-layer": "waterway", "paint": { "line-color": "$water", "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.8, 14, 4] } },
    { "id": "building", "type": "fill", "source": "kirov", "source-layer": "building", "minzoom": 13, "paint": { "fill-color": "$building" } },
    { "id": "road-path", "type": "line", "source": "kirov", "source-layer": "transportation", "filter": ["in", "class", "cycleway", "track", "path", "footway"], "paint": { "line-color": "$path", "line-dasharray": [2, 1.5], "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.8, 16, 2.2] } },
    { "id": "road-minor", "type": "line", "source": "kirov", "source-layer": "transportation", "filter": ["in", "class", "residential", "unclassified", "living_street", "service"], "paint": { "line-color": "$minor", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1, 16, 4] } },
    { "id": "road-major", "type": "line", "source": "kirov", "source-layer": "transportation", "filter": ["in", "class", "secondary", "tertiary"], "paint": { "line-color": "$major", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.9, 15, 5] } },
    { "id": "road-main", "type": "line", "source": "kirov", "source-layer": "transportation", "filter": ["in", "class", "motorway", "trunk", "primary"], "paint": { "line-color": "$main", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.0, 15, 7] } },
    { "id": "rail", "type": "line", "source": "kirov", "source-layer": "transportation", "filter": ["==", "class", "rail"], "paint": { "line-color": "$rail", "line-dasharray": [4, 4], "line-width": 1.1 } }
  ]
}
EOF
}

write_style data/tiles/styles/kirov-light.json "#f4f5f7" "#eaecef" "#d9ead3" "#e4efe0" "#d5ebd0" "#b8d9f0" "#dde1e7" "#ffffff" "#fde68a" "#fca5a5" "#cbd5e1" "#94a3b8"
write_style data/tiles/styles/kirov-dark.json  "#0f1722" "#16202e" "#132920" "#152522" "#163024" "#102a43" "#1e293b" "#2b3749" "#475569" "#64748b" "#334155" "#475569"

if [[ "$FORCE" -eq 0 && -s "$VALHALLA_PBF" && -s "$MBTILES" ]]; then
  echo "Артефакты уже готовы ($VALHALLA_PBF и $MBTILES). Для пересборки передайте --force."
  exit 0
fi

echo "==> [2/5] Скачивание выгрузки OSM (если ещё не скачана)"
echo "Исходный PBF: $SRC_PBF"
if [[ ! -s "$SRC_PBF" ]]; then
  if command -v curl >/dev/null 2>&1; then
    curl -fL -C - -o "$SRC_PBF.part" "$SRC_URL"
  elif command -v wget >/dev/null 2>&1; then
    wget -c -O "$SRC_PBF.part" "$SRC_URL"
  else
    echo "Нужен curl или wget" >&2; exit 1
  fi
  if [[ -s "$SRC_PBF.part" ]]; then
    mv "$SRC_PBF.part" "$SRC_PBF"
  elif [[ -s "$SRC_PBF" ]]; then
    :   # файл уже на месте (например, скачан вручную) — ничего не делаем
  else
    echo "Не удалось скачать $SRC_URL — положите файл в $SRC_PBF вручную" >&2
    exit 1
  fi
fi

echo "==> [3/5] Очистка кэша Valhalla, обрезка PBF и права"
# valhalla_tiles/ (распакованный каталог) от прерванного запуска заставляет Valhalla пропустить
# сборку из PBF и упасть с "Couldn't find usable tiles". valhalla_tiles.tar при этом НЕ удаляем:
# если он целый, Valhalla просто распакует его заново.
rm -rf data/valhalla/valhalla_tiles data/valhalla/valhalla.json \
       data/valhalla/elevation_data data/valhalla/*.tmp data/valhalla/duplicateways.txt
# Контейнер видит весь ./data как /data, поэтому пути внутри — абсолютные от /data.
if ! docker run --rm -v "$PWD/data:/data" iboates/osmium:latest \
      extract -b "$BBOX" "/$SRC_PBF" -o "/$TMP_CROP" --overwrite; then
  echo "osmium extract не удался — проверьте, что $SRC_PBF существует и не повреждён" >&2
  exit 1
fi

docker run --rm -v "$PWD/data:/data" iboates/osmium:latest \
  tags-filter "/$TMP_CROP" -R --invert-match \
  nwr/military nwr/landuse=military nwr/building=military nwr/building=bunker nwr/aeroway=military \
  nwr/military=base nwr/military=training_area nwr/military=airfield nwr/military=barracks \
  nwr/military=checkpoint nwr/military=danger_area nwr/military=range nwr/military=naval_base \
  nwr/man_made=bunker nwr/man_made=military nwr/military=trench \
  -o "/$TMP_CLEAN" --overwrite

# Источник может совпадать с выходом (уже готовый kirov.osm.pbf): обрезка идёт в TMP_CROP,
# поэтому исходник не пострадает. Обновляем выход атомарно.
if [[ "$SRC_PBF" == "$VALHALLA_PBF" ]]; then
  echo "    источник уже kirov.osm.pbf — обновляю его из свежего выреза"
fi
cp "$TMP_CLEAN" "$VALHALLA_PBF.tmp"
mv "$VALHALLA_PBF.tmp" "$VALHALLA_PBF"
chmod 644 "$VALHALLA_PBF"
# Контейнер valhalla работает от UID 59999 и должен распаковать/дописать граф в data/valhalla.
chmod 755 data/valhalla
if [[ "$(id -u)" == "0" ]]; then
  chown -R 59999:59999 data/valhalla
  echo "    права data/valhalla → 59999:59999"
else
  echo "    не root: права на data/valhalla не менялись (при ошибках записи запустите скрипт через sudo)"
fi

echo "==> [4/5] Сборка векторных тайлов $MBTILES (zoom 5..14)"
cat > data/tiles/config-kirov.json <<'EOF'
{
  "layers": {
    "water":          { "minzoom": 5,  "maxzoom": 14 },
    "waterway":       { "minzoom": 6,  "maxzoom": 14 },
    "landcover":      { "minzoom": 6,  "maxzoom": 14 },
    "landuse":        { "minzoom": 9,  "maxzoom": 14 },
    "park":           { "minzoom": 8,  "maxzoom": 14 },
    "building":       { "minzoom": 13, "maxzoom": 14 },
    "transportation": { "minzoom": 5,  "maxzoom": 14, "simplify_below": 13, "simplify_level": 0.0003 },
    "place":          { "minzoom": 5,  "maxzoom": 14 }
  },
  "settings": {
    "minzoom": 5,
    "maxzoom": 14,
    "basezoom": 14,
    "include_ids": false,
    "compress": "gzip",
    "name": "Kirov Oblast",
    "version": "1.1",
    "description": "Kirov Oblast without military features"
  }
}
EOF

# Lua-обработчик: второй эшелон фильтрации (релейшены, man_made=bunker/military).
cat > data/tiles/process-kirov.lua <<'EOF'
node_keys = { "place" }
function init_function() end
function exit_function() end

function relation_scan_function()
  if Find("type") == "multipolygon" then Accept() end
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
    MinZoom(place == "city" and 5 or (place == "town" and 7 or 10))
  end
end

function way_function()
  if is_military() then return end

  local highway = Find("highway")
  if highway ~= "" then
    Layer("transportation", false)
    Attribute("class", highway)
    if highway == "motorway" or highway == "trunk" or highway == "primary" then
      MinZoom(5)
    elseif highway == "secondary" or highway == "tertiary" then
      MinZoom(8)
    else
      MinZoom(11)
    end
  end

  local railway = Find("railway")
  if railway == "rail" or railway == "light_rail" then
    Layer("transportation", false)
    Attribute("class", "rail")
    MinZoom(9)
  end

  local waterway = Find("waterway")
  if waterway == "river" or waterway == "stream" or waterway == "canal" then
    Layer("waterway", false)
    Attribute("class", waterway)
    MinZoom(waterway == "river" and 6 or 11)
  end

  if IsClosed() then
    local natural = Find("natural")
    local landuse = Find("landuse")
    local leisure = Find("leisure")
    local building = Find("building")

    if natural == "water" or waterway == "riverbank" or landuse == "reservoir" or landuse == "basin" then
      Layer("water", true)
      Attribute("class", "lake")
      MinZoom(6)
    elseif natural == "wood" or landuse == "forest" then
      Layer("landcover", true)
      Attribute("class", "wood")
      MinZoom(6)
    elseif landuse == "grass" or landuse == "meadow" or natural == "grassland" then
      Layer("landcover", true)
      Attribute("class", "grass")
      MinZoom(10)
    elseif leisure == "park" or leisure == "garden" or leisure == "nature_reserve" or Find("boundary") == "national_park" then
      Layer("park", true)
      MinZoom(8)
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

# Вход в /srv (data/tiles), выход — в /out (весь data): временный файл пишем рядом с итоговым,
# чтобы запись была атомарной (mv в пределах одной файловой системы).
rm -f "$MBTILES.tmp"
# Вход — очищенный PBF, конфиг/процессор — из data/tiles, выход — data/tiles (контейнер tiles
# монтирует ./data/tiles:/data и ищет /data/kirov.mbtiles).
# --store: сброс промежуточных структур на диск — сборка области не падает по OOM
# (в контейнере с 2 ГБ памяти без --store tilemaker убивается и оставляет недособранный файл).
mkdir -p data/tiles/store
docker run --rm \
  -v "$PWD/data/tiles:/srv" \
  ghcr.io/systemed/tilemaker:master \
  --input "/srv/$(basename "$TMP_CLEAN")" \
  --output /srv/kirov.mbtiles.tmp \
  --config /srv/config-kirov.json \
  --process /srv/process-kirov.lua \
  --store /srv/store \
  --skip-integrity \
  --threads 2
rm -rf data/tiles/store

if [[ -d "$MBTILES.tmp" || ! -s "$MBTILES.tmp" ]]; then
  echo "tilemaker не создал $MBTILES.tmp — смотрите ошибки выше" >&2
  exit 1
fi
# tileserver-gl v4.10 на не-SQLite файле пишет "Not valid PMTiles file" и падает.
if command -v file >/dev/null 2>&1 && ! file -b "$MBTILES.tmp" | grep -q "SQLite"; then
  echo "ОШИБКА: $MBTILES.tmp — не SQLite/MBTiles ($(file -b "$MBTILES.tmp"))" >&2
  echo "        Скорее всего tilemaker убит по OOM. Перезапустите ./scripts/setup-map.sh --force" >&2
  exit 1
fi
mv "$MBTILES.tmp" "$MBTILES"
chmod 644 "$MBTILES"
echo "    готово: $(ls -lh "$MBTILES" | awk '{print $5}')  $MBTILES"
rm -f "$TMP_CROP" "$TMP_CLEAN"

echo "==> [5/5] Перезапуск tiles (если стек поднят) и проверка"
if docker compose ps --services --filter "status=running" 2>/dev/null | grep -qx "tiles"; then
  docker compose restart tiles
  sleep 3
  # Проверяем с хоста (порт 8080 публикуется), т.к. в образе нет wget/curl.
  STYLE_OK=0; TILE_OK=0
  for i in $(seq 1 20); do
    if curl -sf http://localhost:8080/styles/kirov-dark.json >/dev/null 2>&1; then STYLE_OK=1; break; fi
    sleep 1
  done
  [[ "$STYLE_OK" == 1 ]] && echo "OK: стиль kirov-dark.json отдаётся" || echo "!! стиль не отдаётся — docker compose logs tiles" >&2
  curl -sf -o /dev/null -H "Accept: application/x-protobuf" http://localhost:8080/data/kirov/12/2613/1220.pbf && TILE_OK=1 || true
  [[ "$TILE_OK" == 1 ]] && echo "OK: тестовый тайл 12/2613/1220.pbf отдаётся" || echo "!! тайл не отдаётся (возможно, точка вне bbox — проверьте другой z/x/y)" >&2
else
  echo "Стек не запущен — проверка пропущена (docker compose up -d tiles)."
fi

echo "Готово: $MBTILES и $VALHALLA_PBF собраны."
echo "Дальше: docker compose up -d tiles   (после смены kirov.osm.pbf: docker compose restart valhalla)"
