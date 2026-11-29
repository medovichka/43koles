"""FileStorage (порт) + LocalVolumeStorage. S3StorageAdapter подключается без правок бизнес-логики."""
from __future__ import annotations

import asyncio
import os
import uuid
from pathlib import Path
from typing import Protocol


class FileStorage(Protocol):
    async def save(self, key: str, data: bytes) -> None: ...
    async def read(self, key: str) -> bytes: ...
    async def delete(self, key: str) -> None: ...
    def url_for(self, key: str) -> str: ...


def make_storage_key(kind: str, ext: str) -> str:
    """Случайное имя без привязки к пользовательскому: <kind>/<2 hex>/<uuid4hex>.<ext>."""
    token = uuid.uuid4().hex
    return f"{kind}/{token[:2]}/{token}.{ext.lstrip('.')}"


class LocalVolumeStorage:
    def __init__(self, base_dir: Path, url_prefix: str = "/files") -> None:
        self.base = Path(base_dir).resolve()
        self.url_prefix = url_prefix.rstrip("/")

    def _path(self, key: str) -> Path:
        path = (self.base / key).resolve()
        if self.base not in path.parents:  # защита от path traversal
            raise ValueError("invalid storage key")
        return path

    def _write(self, key: str, data: bytes) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + f".{uuid.uuid4().hex[:6]}.tmp")
        tmp.write_bytes(data)
        os.chmod(tmp, 0o640)
        os.replace(tmp, path)  # атомарная публикация

    async def save(self, key: str, data: bytes) -> None:
        await asyncio.to_thread(self._write, key, data)

    async def read(self, key: str) -> bytes:
        return await asyncio.to_thread(self._path(key).read_bytes)

    async def delete(self, key: str) -> None:
        def _rm() -> None:
            self._path(key).unlink(missing_ok=True)

        await asyncio.to_thread(_rm)

    def url_for(self, key: str) -> str:
        return f"{self.url_prefix}/{key}"


_storage: FileStorage | None = None


def get_storage() -> FileStorage:
    global _storage
    if _storage is None:
        from app.core.config import get_settings

        s = get_settings()
        _storage = LocalVolumeStorage(s.storage_dir, s.files_url_prefix)
    return _storage
