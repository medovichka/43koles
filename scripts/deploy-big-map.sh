#!/usr/bin/env bash
# Деплой карты увеличенного покрытия (~×2 по площади) без пересборки БД/API/остального стека.
#
#   ./scripts/deploy-big-map.sh                 # собрать карту и граф Valhalla для BIG_BBOX, обновить SPA
#   K43_MAP_BBOX=44.0,54.5,56.0,61.7 ./scripts/deploy-big-map.sh   # свой bbox
#
# Что делает: PBF-вырезка → вырезка военных объектов → kirov.mbtiles → граф Valhalla →
# перезапуск только tiles/valhalla → сборка SPA (в нём зашиты границы этой карты).
# Требования те же, что у up.sh: docker compose v2, node >= 22, python3, curl/wget.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

BIG_BBOX="${K43_MAP_BBOX:-44.0,54.5,56.0,61.7}"

echo "==> Деплой большой карты: bbox $BIG_BBOX"
K43_MAP_BBOX="$BIG_BBOX" ./scripts/up.sh --map-only --rebuild-map --rebuild-valhalla

echo
echo "==> Сборка SPA с новыми границами карты"
( cd frontend && npm ci --no-audit --no-fund && npm run build )

echo
echo "Готово: карта $BIG_BBOX задеплоена, SPA пересобран."
echo "Проверка: https://$(grep -o 'traefik.http.routers.kolesa.rule=Host([^)]*)' docker-compose.yml | head -1 | sed 's/.*Host(//; s/)//; s/`//g')/"
