"""Определение типа файла по magic bytes (расширение и Content-Type клиента не доверяются)."""
from __future__ import annotations


def detect_image_type(data: bytes) -> str | None:
    if data[:3] == b"\xff\xd8\xff":
        return "jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def looks_like_gpx(data: bytes) -> bool:
    head = data[:2048].lstrip(b"\xef\xbb\xbf \t\r\n")
    return head.startswith(b"<?xml") or head.startswith(b"<gpx")


def looks_like_csv(data: bytes) -> bool:
    """Текстовый файл без NUL-байтов, декодируемый как UTF-8 (с BOM) или cp1251."""
    if b"\x00" in data[:4096]:
        return False
    for enc in ("utf-8-sig", "cp1251"):
        try:
            data[:65536].decode(enc)
            return True
        except UnicodeDecodeError:
            continue
    return False
