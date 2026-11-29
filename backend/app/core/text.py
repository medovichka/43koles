"""Текстовые утилиты без внешних зависимостей: транслитерация, slug, нормализация."""
from __future__ import annotations

import re
import unicodedata
from datetime import UTC, datetime

_TRANSLIT = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e", "ж": "zh", "з": "z", "и": "i",
    "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t",
    "у": "u", "ф": "f", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch", "ъ": "", "ы": "y",
    "ь": "", "э": "e", "ю": "yu", "я": "ya",
}
SLUG_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")


def utcnow() -> datetime:
    return datetime.now(UTC)


def transliterate(text: str) -> str:
    return "".join(_TRANSLIT.get(ch, ch) for ch in text.lower())


def slugify(text: str, *, max_len: int = 100, fallback: str = "event") -> str:
    s = unicodedata.normalize("NFKD", transliterate(text))
    s = re.sub(r"[^a-z0-9]+", "-", s.encode("ascii", "ignore").decode()).strip("-")
    s = s[:max_len].strip("-")
    return s or fallback


def normalize_name(value: str) -> str:
    """Нормализация ФИО для нечёткого сопоставления: lower, ё->е, схлопывание пробелов."""
    return re.sub(r"\s+", " ", value.lower().replace("ё", "е")).strip()


def clean_str(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None
