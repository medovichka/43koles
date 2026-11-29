"""Загрузка сырых SQL-миграций.

asyncpg не допускает несколько команд в одном подготовленном выражении, поэтому файл
разбивается на отдельные statements с учётом строк, комментариев и dollar-quoting ($$...$$).
"""
from __future__ import annotations

from pathlib import Path

SQL_DIR = Path(__file__).parent / "sql"


def split_sql(script: str) -> list[str]:
    statements: list[str] = []
    buf: list[str] = []
    i, n = 0, len(script)
    in_squote = False
    dollar_tag: str | None = None
    while i < n:
        ch = script[i]
        nxt = script[i : i + 2]
        if dollar_tag is not None:
            if script.startswith(dollar_tag, i):
                buf.append(dollar_tag)
                i += len(dollar_tag)
                dollar_tag = None
            else:
                buf.append(ch)
                i += 1
            continue
        if in_squote:
            buf.append(ch)
            if ch == "'":
                if script[i + 1 : i + 2] == "'":  # экранированная кавычка ''
                    buf.append("'")
                    i += 1
                else:
                    in_squote = False
            i += 1
            continue
        if nxt == "--":  # строчный комментарий — пропускаем
            j = script.find("\n", i)
            i = n if j == -1 else j
            continue
        if nxt == "/*":
            j = script.find("*/", i + 2)
            i = n if j == -1 else j + 2
            continue
        if ch == "'":
            in_squote = True
            buf.append(ch)
            i += 1
            continue
        if ch == "$":
            j = i + 1
            while j < n and (script[j].isalnum() or script[j] == "_"):
                j += 1
            if j < n and script[j] == "$":
                dollar_tag = script[i : j + 1]
                buf.append(dollar_tag)
                i = j + 1
                continue
        if ch == ";":
            stmt = "".join(buf).strip()
            if stmt:
                statements.append(stmt)
            buf = []
            i += 1
            continue
        buf.append(ch)
        i += 1
    tail = "".join(buf).strip()
    if tail:
        statements.append(tail)
    return statements


def run_sql_file(bind, name: str) -> None:  # noqa: ANN001 - sqlalchemy Connection
    script = (SQL_DIR / name).read_text(encoding="utf-8")
    for stmt in split_sql(script):
        bind.exec_driver_sql(stmt)
