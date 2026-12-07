#!/usr/bin/env bash
# Хостовый fallback самозагрузки: подготавливает data/styles + data/valhalla/kirov.osm.pbf
# на самой машине, без init-контейнеров из docker-compose.override.yml.
#
# Когда использовать:
#   • compose-версия без condition: service_completed_successfully (старый docker-compose v1),
#   • или контейнеры init-* не могут выйти в сеть (прокси/файрвол), а хост может,
#   • или вы просто предпочитаете готовить данные до `docker compose up`.
#
# Требования на хосте: docker (для osmium в init-valhalla) и bash.
# Идемпотентен: повторный запуск пропускает уже готовые артефакты.
#
# После этого скрипта: docker compose up -d  (tiles и valhalla стартуют чисто).
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> [1/2] tiles-config.sh: data/config.json + data/styles/"
./scripts/tiles-config.sh

echo "==> [2/2] init-valhalla.sh: data/valhalla/kirov.osm.pbf"
# init-valhalla.sh рассчитан на запуск ВНУТРИ образа с osmium. На хосте osmium обычно
# отсутствует — поэтому прогоняем его в контейнере iboates/osmium (тот же образ, что и в
# override), монтируя корень проекта. Скрипт сам идемпотентен.
docker run --rm -v "$PWD:/work" -w /work --entrypoint sh \
  iboates/osmium:latest scripts/init-valhalla.sh

echo ""
echo "Готово. Теперь: docker compose up -d"
