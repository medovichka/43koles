"""Загрузка и хранение файлов: magic bytes, лимиты, перекодирование изображений, дедупликация по sha256."""
from __future__ import annotations

import logging
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import sha256_hex
from app.integrations.storage import FileStorage, make_storage_key
from app.modules.files.images import AVATAR_SIZE, COVER_SIZE, process_image
from app.modules.files.magic import looks_like_csv, looks_like_gpx
from app.modules.files.models import FileRecord
from app.modules.files.repository import FileRepository

log = logging.getLogger(__name__)


class FileService:
    def __init__(self, session: AsyncSession, storage: FileStorage, settings: Settings) -> None:
        self.repo = FileRepository(session)
        self.storage = storage
        self.settings = settings

    def url(self, rec: FileRecord | None) -> str | None:
        return self.storage.url_for(rec.storage_key) if rec else None

    async def url_by_id(self, file_id: uuid.UUID | None) -> str | None:
        if file_id is None:
            return None
        return self.url(await self.repo.get(file_id))

    @staticmethod
    def _check_size(raw: bytes, limit: int) -> None:
        if len(raw) > limit:
            raise AppError("file_too_large", f"Максимальный размер файла — {limit // (1024 * 1024)} МБ")
        if not raw:
            raise AppError("validation_error", "Пустой файл")

    async def _persist(self, *, owner_id: uuid.UUID | None, kind: str, raw: bytes, mime: str, ext: str,
                       original_name: str | None, dedupe: bool = False) -> FileRecord:
        digest = sha256_hex(raw)
        if dedupe and owner_id is not None:
            existing = await self.repo.find_duplicate(owner_id, kind, digest)
            if existing is not None:
                return existing
        key = make_storage_key(kind, ext)
        await self.storage.save(key, raw)   # файл на диске раньше строки в БД: сироты чистит GC
        rec = FileRecord(owner_id=owner_id, kind=kind, storage_key=key, original_name=(original_name or "")[:255] or None,
                         mime=mime, size_bytes=len(raw), sha256=digest)
        return await self.repo.add(rec)

    async def store_avatar(self, owner_id: uuid.UUID, raw: bytes, name: str | None) -> FileRecord:
        self._check_size(raw, self.settings.max_image_bytes)
        img = process_image(raw, target=AVATAR_SIZE, crop=True)
        return await self._persist(owner_id=owner_id, kind="avatar", raw=img.data, mime="image/webp", ext="webp", original_name=name)

    async def store_cover(self, owner_id: uuid.UUID, raw: bytes, name: str | None) -> FileRecord:
        self._check_size(raw, self.settings.max_image_bytes)
        img = process_image(raw, target=COVER_SIZE, crop=True)
        return await self._persist(owner_id=owner_id, kind="cover", raw=img.data, mime="image/webp", ext="webp", original_name=name)

    async def store_gpx(self, owner_id: uuid.UUID, raw: bytes, name: str | None) -> FileRecord:
        self._check_size(raw, self.settings.max_gpx_bytes)
        if not looks_like_gpx(raw):
            raise AppError("gpx_parse_error", "Файл не похож на GPX (ожидается XML)")
        return await self._persist(owner_id=owner_id, kind="gpx", raw=raw, mime="application/gpx+xml", ext="gpx",
                                   original_name=name, dedupe=True)

    async def store_protocol(self, owner_id: uuid.UUID, raw: bytes, name: str | None) -> FileRecord:
        self._check_size(raw, self.settings.max_csv_bytes)
        if not looks_like_csv(raw):
            raise AppError("invalid_csv", "Файл протокола должен быть текстовым CSV")
        return await self._persist(owner_id=owner_id, kind="protocol", raw=raw, mime="text/csv", ext="csv",
                                   original_name=name, dedupe=True)

    async def read(self, rec: FileRecord) -> bytes:
        return await self.storage.read(rec.storage_key)

    async def delete(self, rec: FileRecord) -> None:
        key = rec.storage_key
        await self.repo.delete(rec)
        try:
            await self.storage.delete(key)
        except OSError:
            log.warning("storage_delete_failed", extra={"key": key})
