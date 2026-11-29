#!/usr/bin/env bash
# ИС «43Колеса» — локальный кластер PostgreSQL+PostGIS в домашнем каталоге.
# Обходит главное ограничение машины: пакета `postgresql` (сервер) в Arch сейчас нет,
# а `postgis` из extra зависит именно от него. Docker-демон от пользователя недоступен (нужен root).
# Решение: сервер в каталог пользователя, схема — тем же SQL, что и в проде.
#
# Предпосылки (ставятся один раз, требуют root):
#   sudo pacman -S postgresql postgis
#   -- сервер postgresql нужен только ради библиотек; системный сервис не включаем и не запускаем.
set -euo pipefail

PG_BIN="${PG_BIN:-$(dirname "$(readlink -f "$(command -v postgres 2>/dev/null || echo /usr/bin/postgres)")")}"
PG_BIN="${PG_BIN:-/usr/bin}"
PG_DIR="${K43_PG_DIR:-$HOME/.local/share/kolesa/pg}"
PG_PORT="${K43_PG_PORT:-5432}"
OWNER=$(id -un)
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

[[ -x "$PG_BIN/initdb" ]] || { echo "initdb не найден в $PG_BIN (pacman -S postgresql)"; exit 1; }
[[ -f "/usr/share/postgresql/extension/postgis.control" ]] \
  || echo "ВНИМАНИЕ: postgis.control не найден — CREATE EXTENSION postgis упадёт (pacman -S postgis)"

echo "== 1/3. кластер $PG_DIR (порт $PG_PORT)"
if [[ ! -f "$PG_DIR/PG_VERSION" ]]; then
  mkdir -p "$PG_DIR"
  # trust только на localhost: кластер не слушает внешние интерфейсы.
  "$PG_BIN/initdb" -D "$PG_DIR" -U "$OWNER" --auth=trust --encoding=UTF8 --locale=C.UTF-8 >/dev/null
fi
"$PG_BIN/pg_ctl" -D "$PG_DIR" -o "-p $PG_PORT -k /tmp -c listen_addresses=localhost" \
  -l "$PG_DIR/server.log" -w start
trap 'echo "cluster left running: $PG_BIN/pg_ctl -D $PG_DIR stop"' EXIT

echo "== 2/3. роль kolesa, БД kolesa, расширения"
"$PG_BIN/psql" -h localhost -p "$PG_PORT" -U "$OWNER" -d postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname='kolesa'" \
  | grep -q 1 || "$PG_BIN/psql" -h localhost -p "$PG_PORT" -U "$OWNER" -d postgres \
  -c "CREATE ROLE kolesa LOGIN PASSWORD 'kolesa'"
# psql намеренно БЕЗ ON_ERROR_STOP: `CREATE EXTENSION IF NOT EXISTS` печатает NOTICE "already exists",
# ошибкой это не считается. Ошибкой считается отсутствие расширения в конце — проверяем запросом.
"$PG_BIN/psql" -h localhost -p "$PG_PORT" -U "$OWNER" -d postgres -f "$ROOT_DIR/scripts/local-pg-init.sql"
for ext in postgis pg_trgm citext; do
  "$PG_BIN/psql" -h localhost -p "$PG_PORT" -U kolesa -d kolesa -tAc \
    "SELECT 1 FROM pg_extension WHERE extname='$ext'" | grep -q 1 \
    || { echo "ОШИБКА: расширение $ext не установлено (нужен pacman -S postgis)"; exit 1; }
done

echo "== 3/3. готова"
echo "   старт:        $PG_BIN/pg_ctl -D $PG_DIR -o \"-p $PG_PORT -k /tmp\" -l $PG_DIR/server.log start"
echo "   стоп:         $PG_BIN/pg_ctl -D $PG_DIR stop"
echo "   psql:         psql \"postgresql://kolesa:kolesa@localhost:$PG_PORT/kolesa\""
