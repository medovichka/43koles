"""Безопасная обработка изображений: проверка, EXIF-поворот, обрезка, перекодирование в WebP (без метаданных)."""
from __future__ import annotations

import io
from dataclasses import dataclass

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.errors import AppError
from app.modules.files.magic import detect_image_type

Image.MAX_IMAGE_PIXELS = 40_000_000  # защита от decompression bomb (>~6500×6500 px — ошибка)

AVATAR_SIZE = (512, 512)
COVER_SIZE = (1600, 900)


@dataclass(frozen=True)
class ProcessedImage:
    data: bytes
    width: int
    height: int


def process_image(raw: bytes, *, target: tuple[int, int], crop: bool = True, quality: int = 82) -> ProcessedImage:
    if detect_image_type(raw) is None:
        raise AppError("unsupported_file_type", "Допустимы изображения JPEG, PNG и WebP")
    try:
        with Image.open(io.BytesIO(raw)) as probe:
            probe.verify()
        with Image.open(io.BytesIO(raw)) as img:
            img = ImageOps.exif_transpose(img)
            img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
            if crop:
                img = ImageOps.fit(img, target, method=Image.Resampling.LANCZOS)
            else:
                img.thumbnail(target, Image.Resampling.LANCZOS)
            out = io.BytesIO()
            img.save(out, format="WEBP", quality=quality, method=4)  # метаданные (EXIF/ICC) не переносятся
            return ProcessedImage(out.getvalue(), img.width, img.height)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, SyntaxError, ValueError) as exc:
        raise AppError("unsupported_file_type", "Файл повреждён или не является изображением") from exc
