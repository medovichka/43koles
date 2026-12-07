#!/usr/bin/env bash
# Мгновенно (без docker) создаёт конфиг и стили tileserver-gl.
#
# Зачем отдельный скрипт: build-tiles.sh собирает MBTiles минутами, а tileserver-gl
# падает при старте, если /data/styles или /data/config.json ещё не exist.
# Этот скрипт пишет их за миллисекунды — `docker compose up -d tiles` можно запускать
# сразу, до сборки тайлов (стили отдадутся, тайлы вернут 404, пока нет kirov.mbtiles —
# это штатно и не роняет контейнер, в отличие от отсутствующего каталога стилей).
#
# Раскладка под монтирование  ./data  →  /data  (см. лог tileserver-gl:
# "Using specified config file from /data/config.json", "styles path /data/styles"):
#   data/config.json
#   data/tiles/styles/kirov-light.json
#   data/tiles/styles/kirov-dark.json
#   data/tiles/kirov.mbtiles   (появляется после build-tiles.sh)
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p data/tiles/styles

# Конфиг tileserver-gl. Имя источника "kirov" — на него ссылаются стили через mbtiles://{kirov}.
cat > data/config.json <<'EOF'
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

# Стили MapLibre GL (векторные). Самописные, без ссылок на OSM/Carto: источник — локальный
# MBTiles, военные объекты из него уже вырезаны (см. build-tiles.sh). Имена source-layer
# (water/transportation/...) совпадают с config-kirov.json из build-tiles.sh. Атрибуций
# Leaflet/OSM не добавляем — тайлы self-hosted.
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

echo "Готово: data/config.json + data/tiles/styles/{kirov-light,kirov-dark}.json"
echo "Теперь можно: docker compose up -d tiles"
echo "Стили отдадутся сразу; тайлы — после ./scripts/build-tiles.sh (появится data/tiles/kirov.mbtiles)"
