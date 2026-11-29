"""Журнал аудита (audit_log): единая точка записи из сервисов (в той же транзакции, что и изменение)."""
from __future__ import annotations

import json
import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import redact


async def write_audit(
    session: AsyncSession, *, actor_id: uuid.UUID | None, action: str, entity_type: str,
    entity_id: uuid.UUID | None = None, data: dict[str, Any] | None = None, ip: str | None = None,
) -> None:
    await session.execute(
        text("""INSERT INTO audit_log (actor_id, action, entity_type, entity_id, data, ip)
                VALUES (:actor, :action, :etype, :eid, CAST(:data AS jsonb), CAST(:ip AS inet))"""),
        {"actor": actor_id, "action": action, "etype": entity_type, "eid": entity_id,
         "data": json.dumps(redact(data or {}), ensure_ascii=False, default=str), "ip": ip},
    )
