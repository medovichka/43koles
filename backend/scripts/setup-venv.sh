#!/usr/bin/env bash
# ИС «43Колеса» — первичная подготовка backend: venv, зависимости, editable-установка.
# Идемпотентно: можно запускать повторно.
#
# Зачем setup.cfg: в pyproject.toml нет [build-system] и описания пакетов, а проект плоский
# (app/, migrations/, tests/) — setuptools падает с
#   "Multiple top-level packages discovered in a flat-layout".
# setup.cfg ограничивает дистрибутив пакетом app* и включает режим разработки.
set -euo pipefail
cd "$(dirname "$0")/.."

PYTHON="${PYTHON:-python3}"

echo "== 1/3. venv"
[[ -d .venv ]] || "$PYTHON" -m venv .venv
.venv/bin/python -m pip install -q --upgrade pip setuptools wheel

echo "== 2/3. зависимости ([project] + [dev] из pyproject.toml)"
.venv/bin/python - <<'PY' > /tmp/kolesa-reqs.txt
import tomllib
from pathlib import Path
data = tomllib.loads(Path("pyproject.toml").read_text(encoding="utf-8"))
print("\n".join(data["project"].get("dependencies", [])))
print("\n".join(data["project"].get("optional-dependencies", {}).get("dev", [])))
PY
.venv/bin/python -m pip install -q -r /tmp/kolesa-reqs.txt

echo "== 3/3. editable-установка"
.venv/bin/python -m pip install -q --no-deps -e .

echo
echo "backend готов. Проверка:"
echo "  source scripts/dev-env.sh && .venv/bin/python -m pytest tests/unit -q"
