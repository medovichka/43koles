"""Выгрузка списка участников в CSV: UTF-8 BOM, разделитель «;», защита от CSV/формульной инъекции."""
from __future__ import annotations

import csv
import io
from collections.abc import Iterable, Sequence
from typing import Any

HEADER = ["№", "Фамилия", "Имя", "Отчество", "Год рождения", "Пол", "Город", "E-mail", "Дистанция", "Статус",
          "Стартовый номер", "Комментарий", "Дата заявки (UTC)"]
STATUS_RU = {"pending": "На рассмотрении", "confirmed": "Подтверждена", "waitlist": "Лист ожидания",
             "cancelled": "Отменена", "rejected": "Отклонена"}
GENDER_RU = {"m": "М", "f": "Ж"}
_DANGEROUS = ("=", "+", "-", "@", "\t", "\r")


def safe_cell(value: Any) -> str:
    """Нейтрализует формулы Excel/LibreOffice: ячейка, начинающаяся с = + - @ TAB CR, получает префикс-апостроф."""
    if value is None:
        return ""
    text = str(value).replace("\n", " ").replace("\r", " ")
    return "'" + text if text.startswith(_DANGEROUS) else text


def build_csv(rows: Iterable[dict[str, Any]]) -> bytes:
    out = io.StringIO(newline="")
    writer = csv.writer(out, delimiter=";", quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n")
    writer.writerow(HEADER)
    for i, r in enumerate(rows, 1):
        cells: Sequence[Any] = [
            i, r["last_name"], r["first_name"], r.get("middle_name"), r.get("birth_year"), GENDER_RU.get(r.get("gender") or "", ""),
            r.get("city"), r.get("email"), r.get("distance_title"), STATUS_RU.get(r["status"], r["status"]), r.get("bib_number"),
            r.get("note"), r["created_at"].strftime("%Y-%m-%d %H:%M") if r.get("created_at") else ""]
        writer.writerow([safe_cell(c) for c in cells])
    return b"\xef\xbb\xbf" + out.getvalue().encode("utf-8")
