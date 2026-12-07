#!/usr/bin/env bash
# Починка битых тайлов высот Valhalla («Corrupt elevation data: /custom_files/elevation_data/*.hgt»).
#
# Причина: SRTM-файл скачался не полностью/повреждён (обрыв сети или ошибка на зеркале). Valhalla
# кэширует его в data/valhalla/elevation_data и продолжает падать при чтении, поэтому /height
# возвращает ошибку и набор высоты = 0. Исправление: удалить только эти .hgt и пересобрать тайлы —
# при следующем запуске Valhalla скачает их заново. Маршруты (valhalla_tiles*) не затрагиваются.
#
# Использование:
#   ./scripts/valhalla-fix-elevation.sh          # удалить битые высоты и перезапустить Valhalla
#   ./scripts/valhalla-fix-elevation.sh --dry-run
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/data/valhalla"
ELEV="$DATA/elevation_data"
DRY=0
[[ "${1:-}" == "--dry-run" ]] && DRY=1

if [[ ! -d "$ELEV" ]]; then
  echo "Каталога $ELEV нет — высоты ещё не скачивались (нечего чинить)."
  [[ "$DRY" == 1 ]] || echo "Высоты считает бэкенд через Open-Meteo; включать build_elevation у Valhalla не нужно."
  exit 0
fi

# SRTM .hgt: ровно 2·3601² или 2·1201² байт (1″ или 3″). Любой другой размер — обрезанный файл.
bad=0
while IFS= read -r -d '' f; do
  size=$(stat -c %s "$f")
  if [[ "$size" -ne 25934402 && "$size" -ne 2884802 ]]; then
    echo "битый: $(basename "$f") ($size байт)"
    bad=$((bad + 1))
    [[ "$DRY" == 1 ]] || rm -f "$f"
  fi
done < <(find "$ELEV" -type f -name '*.hgt' -print0)

echo "Проверено: битых файлов — $bad"
[[ "$DRY" == 1 || "$bad" -eq 0 ]] && exit 0

# Вспомогательные кэши высот (last_run/elevation_*.json) тоже пересоздадутся
rm -f "$DATA/file_hashes.txt" 2>/dev/null || true

# Перезапускаем ТОТ планировщик, в котором реально работает Valhalla — иначе поднимется второй
# экземпляр (podman) на том же каталоге и они будут драться за файлы.
if docker compose ps --services --filter "status=running" 2>/dev/null | grep -qx valhalla; then
  echo "→ compose: перезапускаю сервис valhalla"
  docker compose restart valhalla
elif command -v podman >/dev/null 2>&1 && podman container exists kolesa-valhalla 2>/dev/null; then
  echo "→ podman: перезапускаю kolesa-valhalla"
  podman restart kolesa-valhalla
else
  echo "→ Valhalla не запущена в compose; поднимаю локальный контейнер"
  "$ROOT/scripts/valhalla-up.sh"
fi
