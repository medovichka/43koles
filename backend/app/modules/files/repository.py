from __future__ import annotations

import uuid

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.files.models import FileRecord


class FileRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def add(self, rec: FileRecord) -> FileRecord:
        self.session.add(rec)
        await self.session.flush()
        return rec

    async def get(self, file_id: uuid.UUID) -> FileRecord | None:
        return await self.session.get(FileRecord, file_id)

    async def find_duplicate(self, owner_id: uuid.UUID, kind: str, sha256: str) -> FileRecord | None:
        stmt = select(FileRecord).where(
            FileRecord.owner_id == owner_id, FileRecord.kind == kind, FileRecord.sha256 == sha256).limit(1)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def delete(self, rec: FileRecord) -> None:
        await self.session.delete(rec)
        await self.session.flush()

    async def orphans(self, older_than_hours: int = 24, limit: int = 500) -> list[FileRecord]:
        """Файлы без ссылок из users/events/routes/protocols (для ночной очистки)."""
        sql = text("""
            SELECT f.id FROM files f
             WHERE f.created_at < now() - make_interval(hours => :h)
               AND NOT EXISTS (SELECT 1 FROM users u WHERE u.avatar_file_id = f.id)
               AND NOT EXISTS (SELECT 1 FROM events e WHERE e.cover_file_id = f.id)
               AND NOT EXISTS (SELECT 1 FROM routes r WHERE r.gpx_file_id = f.id)
               AND NOT EXISTS (SELECT 1 FROM event_protocols p WHERE p.file_id = f.id)
             LIMIT :lim""")
        ids = [row[0] for row in (await self.session.execute(sql, {"h": older_than_hours, "lim": limit})).all()]
        if not ids:
            return []
        return list((await self.session.execute(select(FileRecord).where(FileRecord.id.in_(ids)))).scalars())
