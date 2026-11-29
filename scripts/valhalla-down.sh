#!/usr/bin/env bash
# Остановить локальную Valhalla (контейнер и граф в data/valhalla сохраняются).
set -euo pipefail
podman stop kolesa-valhalla 2>/dev/null && podman rm -f kolesa-valhalla >/dev/null 2>&1
echo "Valhalla остановлена. Граф остался в data/valhalla/valhalla_tiles.tar — следующий запуск мгновенный."
