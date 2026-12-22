#!/usr/bin/env bash
# ИС «43Колеса» — ЕДИНСТВЕННАЯ команда: готовит данные карты, собирает SPA, поднимает
# весь стек (БД, кэш, миграции, api, worker, scheduler, valhalla, tiles, proxy) и проверяет его.
#
#   ./scripts/up.sh                    # полный цикл (идемпотентно: готовое не пересобирается)
#   ./scripts/up.sh --rebuild-map      # принудительно пересобрать тайлы (MBTiles)
#   ./scripts/up.sh --rebuild-valhalla # принудительно удалить граф Valhalla (соберётся заново)
#   ./scripts/up.sh --map-only         # только карта (PBF, тайлы, граф Valhalla), без БД/SPA/остального стека
#   ./scripts/up.sh --with-admin       # + создать администратора (e-mail/пароль спросит)
#   ./scripts/up.sh --fast             # без пересборки backend-образа и SPA (только перезапуск)
#
# Требования: docker с compose v2, node >= 22, python3 (для правки метаданных MBTiles),
# curl/wget. Если файлов данных нет — они скачиваются (PBF ~750 МБ, шрифты ~10 МБ).
#
# Данные, которые использует стек (всё в ./data, в git не входит):
#   data/tiles/kirov.mbtiles          векторные тайлы (tileserver-gl)
#   data/tiles/styles/*.json, config.json, fonts/   стили, конфиг, глифы
#   data/valhalla/kirov.osm.pbf       PBF для Valhalla (bbox 44.0,54.5,56.0,61.7, ~×2 по площади)
#   data/valhalla/valhalla_tiles.tar, valhalla.json, admin_data/, timezone_data/   граф
#   data/valhalla/elevation_data/     SRTM .hgt (1°×1° тайлы высот)
#
# Любой из этих каталогов можно скоприровать с другой машины: положите каталоги в ./data
# (или запустите скрипт с DATA_SRC=/путь/к/data — он сам дольёт недостающее через rsync).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

REBUILD_MAP=0; REBUILD_VALHALLA=0; WITH_ADMIN=0; FAST=0; MAP_ONLY=0
for a in "$@"; do
  case "$a" in
    --rebuild-map) REBUILD_MAP=1 ;;
    --rebuild-valhalla) REBUILD_VALHALLA=1 ;;
    --map-only) MAP_ONLY=1 ;;
    --with-admin) WITH_ADMIN=1 ;;
    --fast) FAST=1 ;;
    -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
    *) echo "Неизвестный флаг: $a (см. --help)" >&2; exit 2 ;;
  esac
done

# Увеличенное покрытие (west,south,east,north), примерно ×2 по площади к старой области.
# Должен совпадать с KIROV_BOUNDS (frontend/src/features/map/MapController.ts) и входить в K43_ROUTING_BOUNDS.
BBOX="${K43_MAP_BBOX:-44.0,54.5,56.0,61.7}"
SRC_URL="https://download.geofabrik.de/russia/volga-fed-district-latest.osm.pbf"
FONTS_URL="https://github.com/openmaptiles/fonts/releases/download/v2.0/noto-sans.zip"
VALHALLA_IMAGE="ghcr.io/gis-ops/docker-valhalla/valhalla:latest"
OSMIUM_IMAGE="iboates/osmium:latest"
TILEMAKER_IMAGE="ghcr.io/systemed/tilemaker:master"

step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*" >&2; }
die()  { printf '\033[1;31mОШИБКА: %s\033[0m\n' "$*" >&2; exit 1; }

# ── Окружение ───────────────────────────────────────────────────────────────
step "[0/7] Проверка окружения"
command -v docker >/dev/null || die "нужен docker"
docker compose version >/dev/null 2>&1 || die "нужен docker compose v2"
[[ -f backend/.env ]] || die "нет backend/.env — скопируйте backend/.env.example и заполните"
if [[ $FAST -eq 0 ]]; then
  command -v node >/dev/null && command -v npm >/dev/null || die "нужен node >= 22 и npm (frontend/dist не собирается Docker'ом)"
  [[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ]] || die "нужен node >= 22 (Vite 6 + Solid)"
fi
docker network inspect traefik_net >/dev/null 2>&1 \
  || die "нет сети traefik_net — сначала поднимите общий Traefik (~/repos/multi_traefik)"
docker info >/dev/null 2>&1 || die "docker daemon недоступен"

mkdir -p data/valhalla data/tiles/styles data/tiles/fonts

# ── 1. Данные можно долить с другой машины ─────────────────────────────────
# DATA_SRC=/путь/к/data (например, смонтированный диск: /mnt/Dev/repos/43koles/data) —
# rsync переносит отсутствующие файлы; на медленном канале лучше скопировать каталоги заранее.
if [[ -n "${DATA_SRC:-}" && -d "$DATA_SRC" ]]; then
  command -v rsync >/dev/null || die "для DATA_SRC нужен rsync"
  step "[1/7] Данные из $DATA_SRC"
  rsync -a --ignore-existing --exclude 'osm-full' "$DATA_SRC/valhalla/" data/valhalla/ 2>/dev/null || true
  rsync -a --ignore-existing "$DATA_SRC/tiles/" data/tiles/ 2>/dev/null || true
fi

# ── 2. Данные карты: PBF, шрифты, стили, тайлы ───────────────────────────────
# В git данных нет (data/* в .gitignore), поэтому свежий клон их не имеет: их либо доливает
# DATA_SRC (шаг 1), либо скрипт скачивает и собирает сам.
find_pbf() {
  local f
  for f in data/osm/*.osm.pbf data/osm-full/*.osm.pbf data/valhalla/*.osm.pbf data/*.osm.pbf; do
    [[ -s "$f" ]] && { echo "$f"; return 0; }
  done
  return 1
}

ensure_fonts() {
  if ! ls data/tiles/fonts/*/ >/dev/null 2>&1; then
    echo "    скачиваю шрифты Noto Sans (с кириллицей)..."
    curl -fL --retry 3 -o data/tiles/fonts/noto-sans.zip "$FONTS_URL"
    python3 -c "import zipfile; zipfile.ZipFile('data/tiles/fonts/noto-sans.zip').extractall('data/tiles/fonts')"
    rm -f data/tiles/fonts/noto-sans.zip
  fi
}

# Конфиг и стили tileserver-gl (каталог /data = ./data/tiles). Пишем каждый запуск:
# tileserver-gl падает без каталога стилей, а в git они не лежат.
ensure_config_styles() {
  cat > data/tiles/config.json <<'EOF_CFG'
{
  "options": { "paths": { "styles": "/data/styles", "mbtiles": "/data", "fonts": "/data/fonts" } },
  "styles": {
    "kirov-light": { "style": "kirov-light.json" },
    "kirov-dark":  { "style": "kirov-dark.json" }
  },
  "data": { "kirov": { "mbtiles": "kirov.mbtiles" } }
}
EOF_CFG
  write_style() {
    local file="$1" bg="$2" landuse="$3" wood="$4" grass="$5" park="$6" water="$7" building="$8" minor="$9" path="${10}" major="${11}" main="${12}" rail="${13}"
    cat > "$file" <<EOF_STYLE
{
  "version": 8,
  "name": "$(basename "$file" .json)",
  "glyphs": "/tiles/fonts/{fontstack}/{range}.pbf",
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
    { "id": "rail", "type": "line", "source": "kirov", "source-layer": "transportation", "filter": ["==", "class", "rail"], "paint": { "line-color": "$rail", "line-dasharray": [4, 4], "line-width": 1.1 } },
    { "id": "place-city", "type": "symbol", "source": "kirov", "source-layer": "place", "minzoom": 6,
      "filter": ["in", ["get", "class"], ["literal", ["city", "town"]]],
      "layout": { "text-field": ["get", "name"], "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 6, 12, 12, 17], "text-anchor": "bottom" },
      "paint": { "text-color": "#ffffff", "text-halo-color": "#000000", "text-halo-width": 2 } },
    { "id": "place-village", "type": "symbol", "source": "kirov", "source-layer": "place", "minzoom": 9,
      "filter": ["in", ["get", "class"], ["literal", ["village", "hamlet", "suburb"]]],
      "layout": { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 11 },
      "paint": { "text-color": "#ffffff", "text-halo-color": "#000000", "text-halo-width": 1.6 } },
    { "id": "road-labels", "type": "symbol", "source": "kirov", "source-layer": "transportation", "minzoom": 13,
      "filter": ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified"]]],
      "layout": { "symbol-placement": "line", "text-field": ["coalesce", ["get", "name"], ""], "text-font": ["Noto Sans Regular"], "text-size": 10, "symbol-spacing": 350 },
      "paint": { "text-color": "#ffffff", "text-halo-color": "#000000", "text-halo-width": 1.4 } },
    { "id": "poi-labels", "type": "symbol", "source": "kirov", "source-layer": "poi", "minzoom": 13,
      "layout": { "text-field": ["coalesce", ["get", "name"], ""], "text-font": ["Noto Sans Regular"], "text-size": 10, "text-anchor": "top", "text-optional": true, "text-max-width": 9 },
      "paint": { "text-color": "#ffffff", "text-halo-color": "#000000", "text-halo-width": 1.3 } }
  ]
}
EOF_STYLE
  }
  write_style data/tiles/styles/kirov-light.json "#f4f5f7" "#eaecef" "#d9ead3" "#e4efe0" "#d5ebd0" "#b8d9f0" "#dde1e7" "#ffffff" "#fde68a" "#fca5a5" "#cbd5e1" "#94a3b8"
  write_style data/tiles/styles/kirov-dark.json  "#0f1722" "#16202e" "#132920" "#152522" "#163024" "#102a43" "#1e293b" "#2b3749" "#475569" "#64748b" "#334155" "#475569"
}

ensure_fonts
ensure_config_styles

if [[ $REBUILD_MAP -eq 1 ]]; then
  echo "    --rebuild-map: удаляю data/tiles/kirov.mbtiles"
  rm -f data/tiles/kirov.mbtiles
fi
if [[ -s data/tiles/kirov.mbtiles && -s data/valhalla/kirov.osm.pbf ]]; then
  echo "    kirov.mbtiles и kirov.osm.pbf уже есть — пропускаю карту (--rebuild-map для пересборки)"
else
  step "[1/7] Карта: PBF, шрифты, стили, тайлы"
  # 2a. Исходный PBF (обрезка до BBOX; полный volga-fed-district ~750 МБ)
  SRCD="data/osm"; mkdir -p "$SRCD"
  PBF_FULL="$SRCD/volga-fed-district-latest.osm.pbf"
  for f in data/osm-full/volga-fed-district-latest.osm.pbf data/valhalla/volga-fed-district-latest.osm.pbf; do
    [[ -s "$f" && ! -s "$PBF_FULL" ]] && { echo "    переношу $f → $PBF_FULL"; mv "$f" "$PBF_FULL"; }
  done
  SRC_PBF="$(find_pbf || true)"
  if [[ -z "$SRC_PBF" ]]; then
    echo "    скачиваю $SRC_URL ..."
    if command -v curl >/dev/null; then curl -fL --retry 3 -C - -o "$PBF_FULL.part" "$SRC_URL"
    else wget -c -O "$PBF_FULL.part" "$SRC_URL"; fi
    mv "$PBF_FULL.part" "$PBF_FULL"
    SRC_PBF="$PBF_FULL"
  fi
  echo "    исходный PBF: $SRC_PBF ($(du -h "$SRC_PBF" | awk '{print $1}'))"

  # 2d. Обрезка PBF до области + удаление военных объектов (общие для тайлов и Valhalla)
  TMP_CROP="data/tiles/kirov-crop.osm.pbf"; TMP_CLEAN="data/tiles/kirov-clean.osm.pbf"
  echo "    обрезка PBF до bbox $BBOX via osmium..."
  docker pull -q "$OSMIUM_IMAGE" >/dev/null 2>&1 || true
  SRC_REL="$(echo "$SRC_PBF" | sed 's#^data/##')"
  CROP_REL="$(echo "$TMP_CROP" | sed 's#^data/##')"
  CLEAN_REL="$(echo "$TMP_CLEAN" | sed 's#^data/##')"
  docker run --rm -v "$PWD/data:/data" "$OSMIUM_IMAGE" \
    extract -b "$BBOX" "/data/$SRC_REL" -o "/data/$CROP_REL" --overwrite
  docker run --rm -v "$PWD/data:/data" "$OSMIUM_IMAGE" \
    tags-filter "/data/$CROP_REL" -R --invert-match \
    nwr/military nwr/landuse=military nwr/building=military nwr/building=bunker nwr/aeroway=military \
    nwr/military=base nwr/military=training_area nwr/military=airfield nwr/military=barracks \
    nwr/military=checkpoint nwr/military=danger_area nwr/military=range nwr/military=naval_base \
    nwr/man_made=bunker nwr/man_made=military nwr/military=trench \
    -o "/data/$CLEAN_REL" --overwrite
  # kirov.osm.pbf для Valhalla — тот же очищенный вырез
  cp "$TMP_CLEAN" data/valhalla/kirov.osm.pbf.tmp && mv data/valhalla/kirov.osm.pbf.tmp data/valhalla/kirov.osm.pbf
  chmod 644 data/valhalla/kirov.osm.pbf
  chmod 755 data/valhalla
  [[ "$(id -u)" == "0" ]] && chown -R 59999:59999 data/valhalla 2>/dev/null || true

  # 2e. Сборка MBTiles через tilemaker
  cat > data/tiles/config-kirov.json <<'EOF'
{
  "layers": {
    "water":          { "minzoom": 5,  "maxzoom": 16 },
    "waterway":       { "minzoom": 6,  "maxzoom": 16 },
    "landcover":      { "minzoom": 6,  "maxzoom": 16 },
    "landuse":        { "minzoom": 9,  "maxzoom": 16 },
    "park":           { "minzoom": 8,  "maxzoom": 16 },
    "building":       { "minzoom": 13, "maxzoom": 16 },
    "transportation": { "minzoom": 5,  "maxzoom": 16, "simplify_below": 13, "simplify_level": 0.0003 },
    "place":          { "minzoom": 5,  "maxzoom": 16 },
    "poi":            { "minzoom": 13, "maxzoom": 16 }
  },
  "settings": {
    "minzoom": 5, "maxzoom": 16, "basezoom": 16,
    "include_ids": false, "compress": "gzip",
    "name": "Kirov Oblast", "version": "1.1",
    "description": "Kirov Oblast without military features"
  }
}
EOF
  cat > data/tiles/process-kirov.lua <<'EOF'
node_keys = { "place", "shop", "amenity", "tourism", "leisure", "healthcare" }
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
    Layer("place", false); Attribute("class", place); Attribute("name", Find("name"))
    MinZoom(place == "city" and 5 or (place == "town" and 7 or 10)); return
  end
  local name = Find("name")
  if name ~= "" then
    local kind = ""
    local shop = Find("shop"); local amenity = Find("amenity")
    local tourism = Find("tourism"); local leisure = Find("leisure")
    local healthcare = Find("healthcare")
    if shop ~= "" then kind = "shop"
    elseif amenity == "fuel" then kind = "fuel"
    elseif amenity == "cafe" or amenity == "restaurant" or amenity == "fast_food" then kind = "food"
    elseif amenity == "pharmacy" or healthcare ~= "" then kind = "pharmacy"
    elseif amenity == "bank" or amenity == "atm" then kind = "bank"
    elseif amenity == "parking" then kind = "parking"
    elseif amenity == "hospital" or amenity == "clinic" then kind = "hospital"
    elseif amenity == "school" or amenity == "kindergarten" or amenity == "college" or amenity == "university" then kind = "education"
    elseif tourism == "hotel" or tourism == "guest_house" or tourism == "hostel" then kind = "hotel"
    elseif leisure == "sports_centre" or leisure == "fitness_centre" or leisure == "stadium" then kind = "sport"
    elseif amenity == "bicycle_repair_station" or shop == "bicycle" then kind = "bike"
    end
    if kind ~= "" then Layer("poi", false); Attribute("class", kind); Attribute("name", name); MinZoom(13) end
  end
end
function way_function()
  if is_military() then return end
  local highway = Find("highway")
  if highway ~= "" then
    Layer("transportation", false); Attribute("class", highway); Attribute("name", Find("name"))
    if highway == "motorway" or highway == "trunk" or highway == "primary" then MinZoom(5)
    elseif highway == "secondary" or highway == "tertiary" then MinZoom(8)
    else MinZoom(11) end
  end
  local railway = Find("railway")
  if railway == "rail" or railway == "light_rail" then
    Layer("transportation", false); Attribute("class", "rail"); MinZoom(9)
  end
  local waterway = Find("waterway")
  if waterway == "river" or waterway == "stream" or waterway == "canal" then
    Layer("waterway", false); Attribute("class", waterway); MinZoom(waterway == "river" and 6 or 11)
  end
  if IsClosed() then
    local natural = Find("natural"); local landuse = Find("landuse")
    local leisure = Find("leisure"); local building = Find("building")
    if natural == "water" or waterway == "riverbank" or landuse == "reservoir" or landuse == "basin" then
      Layer("water", true); Attribute("class", "lake"); MinZoom(6)
    elseif natural == "wood" or landuse == "forest" then
      Layer("landcover", true); Attribute("class", "wood"); MinZoom(6)
    elseif landuse == "grass" or landuse == "meadow" or natural == "grassland" then
      Layer("landcover", true); Attribute("class", "grass"); MinZoom(10)
    elseif leisure == "park" or leisure == "garden" or leisure == "nature_reserve" or Find("boundary") == "national_park" then
      Layer("park", true); MinZoom(8)
    elseif landuse == "residential" or landuse == "commercial" or landuse == "industrial" or landuse == "retail" then
      Layer("landuse", true); Attribute("class", landuse); MinZoom(9)
    elseif building ~= "" and building ~= "no" then
      Layer("building", true); MinZoom(13)
    end
  end
end
EOF
  rm -rf data/tiles/kirov.mbtiles data/tiles/store
  mkdir -p data/tiles/store
  docker pull -q "$TILEMAKER_IMAGE" >/dev/null 2>&1 || true
  echo "    сборка kirov.mbtiles (tilemaker, zoom 5..14, ~1-3 мин)..."
  docker run --rm -v "$PWD/data/tiles:/srv" "$TILEMAKER_IMAGE" \
    --input "/srv/$(basename "$TMP_CLEAN")" --output /srv/kirov.mbtiles \
    --config /srv/config-kirov.json --process /srv/process-kirov.lua \
    --store /srv/store --skip-integrity --threads 2
  rm -rf data/tiles/store
  [[ -s data/tiles/kirov.mbtiles && ! -d data/tiles/kirov.mbtiles ]] || die "tilemaker не создал data/tiles/kirov.mbtiles"
  if command -v file >/dev/null 2>&1 && ! file -b data/tiles/kirov.mbtiles | grep -q SQLite; then
    rm -f data/tiles/kirov.mbtiles; die "kirov.mbtiles не SQLite (вероятно OOM tilemaker), повторите запуск"
  fi
  chmod 644 data/tiles/kirov.mbtiles
  # metadata.bounds/center: tilemaker пишет 0,0,0,0
  python3 - data/tiles/kirov.mbtiles "$BBOX" <<'PY'
import sqlite3, sys
path, bbox = sys.argv[1], sys.argv[2]
w, s_, e, n = bbox.split(",")
db = sqlite3.connect(path)
db.execute("UPDATE metadata SET value=? WHERE name='bounds'", (f"{w},{s_},{e},{n}",))
db.execute("UPDATE metadata SET value=? WHERE name='center'", (f"{(float(w)+float(e))/2:.4f},{(float(s_)+float(n))/2:.4f},9",))
db.commit(); db.close()
print("    metadata.bounds =", bbox)
PY
  rm -f "$TMP_CROP" "$TMP_CLEAN"
  echo "    готово: $(ls -lh data/tiles/kirov.mbtiles | awk '{print $5}') data/tiles/kirov.mbtiles"
fi

# ── 3. Valhalla: данные графа ───────────────────────────────────────────────
step "[2/7] Valhalla (данные графа)"
if [[ $REBUILD_VALHALLA -eq 1 ]]; then
  echo "    --rebuild-valhalla: удаляю граф — соберётся заново"
  rm -rf data/valhalla/valhalla_tiles data/valhalla/valhalla_tiles.tar \
         data/valhalla/valhalla.json data/valhalla/file_hashes.txt
fi
# Поднимаем compose-сервис valhalla отдельно: он соберёт граф из kirov.osm.pbf при первом старте
# (1–3 мин) и поднимется на valhalla:8002. Служебные файлы уже лежат в данных — их использует.
[[ -s data/valhalla/kirov.osm.pbf ]] || die "нет data/valhalla/kirov.osm.pbf (запустите без --fast или подготовьте карту)"
[[ "$(id -u)" == "0" ]] && chown -R 59999:59999 data/valhalla 2>/dev/null || true
docker compose up -d valhalla >/dev/null 2>&1 || docker compose up -d valhalla
echo "    жду /status valhalla (до 240 с, при первом старте собирается граф)..."
VALHALLA_OK=0
for i in $(seq 1 80); do
  if docker compose exec -T valhalla curl -sf http://localhost:8002/status >/dev/null 2>&1; then VALHALLA_OK=1; break; fi
  sleep 3
done
if [[ $VALHALLA_OK -eq 1 ]]; then
  echo "    valhalla: /status отвечает"
else
  warn "valhalla не ответила за 240 с — docker compose logs --tail=80 valhalla"
fi

if [[ $MAP_ONLY -eq 1 ]]; then
  step "Перезапуск tiles с новой картой"
  docker compose up -d --force-recreate tiles >/dev/null 2>&1 || docker compose up -d --force-recreate tiles
  echo "    tiles: пересоздан с новым kirov.mbtiles"
  echo "    покрытие: $BBOX"
  docker compose ps tiles valhalla
  exit 0
fi

# ── 4. База и кэш ───────────────────────────────────────────────────────────
step "[3/7] База данных и кэш"
docker compose up -d db cache
echo "    жду готовности БД..."
# healthcheck db только «принимает соединения»: во время первой инициализации (initdb + расширения) он может
# сработать раньше, чем сервер начнёт отвечать на TCP — а контейнер migrate стартует сразу после healthy.
# Поэтому ждём именно живое TCP-соединение внутри сети compose (pg_isready с -h 127.0.0.1) и потом один раз
# прогоняем миграции; при гонке старта повторяем с паузой.
db_ready=0
for i in $(seq 1 60); do
  if docker compose exec -T db pg_isready -h 127.0.0.1 -p 5432 -U "${POSTGRES_USER:-kolesa}" >/dev/null 2>&1; then db_ready=1; break; fi
  sleep 1
done
[[ $db_ready -eq 1 ]] || die "БД не ответила за 60 с — docker compose logs --tail=50 db"

step "[4/7] Миграции БД"
# миграция — идемпотентный `alembic upgrade head`: при гонке старта контейнера БД повторяем до 3 раз
MIGRATE_OK=0
for attempt in 1 2 3; do
  if docker compose run --rm migrate; then MIGRATE_OK=1; break; fi
  echo "    попытка миграции $attempt не удалась, повтор через 3 с..." >&2
  sleep 3
done
[[ $MIGRATE_OK -eq 1 ]] || die "миграции не применились — docker compose logs --tail=80 db"

# ── 6. SPA ──────────────────────────────────────────────────────────────────
step "[5/7] Сборка SPA (frontend/dist)"
if [[ $FAST -eq 1 ]]; then
  [[ -d frontend/dist && -n "$(ls frontend/dist 2>/dev/null)" ]] || die "нет frontend/dist, а --fast не пересобирает"
  echo "    --fast: frontend/dist уже есть — пропускаю сборку"
else
  ( cd frontend && npm ci --no-audit --no-fund && npm run build )
fi
dist_js="$(grep -o 'assets/index-[A-Za-z0-9_-]*\.js' frontend/dist/index.html | head -1)"
echo "    SPA: ${dist_js:-???}"

# ── 7. Стек ─────────────────────────────────────────────────────────────────
step "[5/7] Запуск контейнеров"
if [[ $FAST -eq 1 ]]; then
  docker compose up -d
else
  docker compose up -d --build
fi

# ── 8. Проверки ─────────────────────────────────────────────────────────────
step "[6/7] Проверка стека"
API_HC="$(docker compose ps -q api 2>/dev/null | head -1)"
if [ -n "$API_HC" ]; then
  # healthcheck самого контейнера api (docker inspect → state.Health.Status)
  for i in $(seq 1 60); do
    st="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$API_HC" 2>/dev/null || true)"
    [ "$st" = "healthy" ] && break
    sleep 2
  done
  if [ "$st" = "healthy" ]; then echo "    api: healthy"; else warn "api: статус $st — docker compose logs --tail=50 api"; fi
else
  warn "контейнер api не запущен"
fi
# /healthz доступен только внутри сети compose; Caddy его режет снаружи намеренно.
if docker compose exec -T api python -c "import urllib.request;print(urllib.request.urlopen('http://valhalla:8002/status',timeout=3).read().decode())" 2>/dev/null | grep -q version; then
  echo "    valhalla: /status отвечает (api → valhalla:8002)"
else
  warn "valhalla: /status не отвечает — docker compose logs --tail=50 valhalla (сборка графа 1–3 мин)"
fi
if curl -sf -o /dev/null http://127.0.0.1:8080/styles/kirov-dark/style.json 2>/dev/null; then
  echo "    tiles: стиль kirov-dark/style.json отдаётся"
else
  warn "tiles: kirov-dark/style.json не отдаётся на 127.0.0.1:8080 — docker compose logs --tail=50 tiles"
fi
TILE_X=2613; TILE_Y=1220   # центр Кирова на z12
if curl -sf -o /dev/null -H "Accept: application/x-protobuf" "http://127.0.0.1:8080/data/kirov/12/$TILE_X/$TILE_Y.pbf"; then
  echo "    tiles: тайл 12/$TILE_X/$TILE_Y отдаётся"
else
  warn "tiles: тестовый тайл 12/$TILE_X/$TILE_Y не отдался"
fi
dom="$(grep -o 'traefik.http.routers.kolesa.rule=Host([^)]*)' docker-compose.yml | head -1 | sed 's/.*Host(//; s/)//; s/`//g')"
if [ -n "$dom" ] && curl -sf -o /dev/null -m 10 "https://$dom/" 2>/dev/null; then
  echo "    https://$dom/ отвечает"
else
  warn "https://${dom:-<домен>}/ не ответил (Traefik/сеть traefik_net?)"
fi
docker compose ps

# ── 9. Админ — по желанию ───────────────────────────────────────────────────
step "[7/7] Администратор"
if [[ $WITH_ADMIN -eq 1 ]]; then
  read -rp "  E-mail администратора: " ADMIN_EMAIL
  read -rsp "  Пароль (мин. 10 символов): " ADMIN_PASS; echo
  docker compose exec -T api python cli.py create-admin --email "$ADMIN_EMAIL" --password "$ADMIN_PASS"
else
  echo "    пропущено; создать: docker compose exec api python cli.py create-admin --email … --password …"
fi

echo
echo "Сайт: https://${dom:-<домен>}/   Логи: docker compose logs -f api"
