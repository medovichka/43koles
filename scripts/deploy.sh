#!/usr/bin/env bash
# ИС «43Колеса» — deploy: пересобрать SPA, затем поднять/перезапустить стек.
#
# Зачем это нужно: `frontend/dist` не хранится в git (.gitignore) и НЕ собирается самим docker compose.
# Контейнер proxy монтирует ./frontend/dist как статику (read-only). Поэтому `git pull && docker compose
# up --build` обновляет только backend: код фронтенда в репозитории новый, а отдаётся старая сборка.
#
# Использование (из корня репозитория):
#   ./scripts/deploy.sh            # сборка SPA + docker compose up -d --build
#   ./scripts/deploy.sh --no-build # только перезапуск compose (frонт уже собран)
#
# Требования: node ≥ 22 и npm на хосте (там же, где запускается docker compose).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ "${1:-}" != "--no-build" ]]; then
  echo "==> Сборка фронтенда (frontend/dist)"
  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    echo "ОШИБКА: нужен node ≥ 22 и npm на этом хосте — без них frontend/dist собрать нельзя." >&2
    echo "        Установите node или соберите SPA на другой машине и положите frontend/dist сюда." >&2
    exit 1
  fi
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
  if [[ "$NODE_MAJOR" -lt 22 ]]; then
    echo "ОШИБКА: node $(node -v), требуется ≥ 22 (Vite 6 + Solid)." >&2
    exit 1
  fi
  (
    cd frontend
    # npm ci ставит ровно то, что в package-lock.json; повторный запуск дешёвый, если node_modules на месте
    npm ci --no-audit --no-fund
    npm run build
    # Проверка, что в сборке действительно новый код, а не вчерашний dist
    if grep -rq 'datetime-local' dist/assets/*.js 2>/dev/null; then
      echo "ОШИБКА: в собранных ассетах остались нативные datetime-local — сборка не та." >&2
      exit 1
    fi
  )
  echo "==> frontend/dist пересобран: $(grep -o 'assets/index-[A-Za-z0-9_-]*\.js' frontend/dist/index.html | head -1)"
fi

echo "==> docker compose up -d --build"
docker compose up -d --build

echo
echo "Готово. Проверьте, что отдаётся новая сборка:"
grep -o 'assets/index-[A-Za-z0-9_-]*\.js' frontend/dist/index.html | head -1
echo "На сайте хеш должен совпадать: curl -s https://<домен>/ | grep -o 'assets/index-[A-Za-z0-9_-]*\.js'"
echo "Если хеши разные — Caddy смотрит не на этот каталог (проверьте, из какой папки запущен compose и volume в docker-compose.yml)."
