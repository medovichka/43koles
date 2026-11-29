"""UUID v7 (хронологическая локальность B-tree)."""
from __future__ import annotations

import uuid

try:
    from uuid_utils.compat import uuid7 as _uuid7
except ImportError:  # pragma: no cover - fallback для окружений без uuid-utils
    import os
    import time

    def _uuid7() -> uuid.UUID:
        ms = int(time.time() * 1000)
        rand = int.from_bytes(os.urandom(10), "big")
        value = (ms & ((1 << 48) - 1)) << 80 | 0x7 << 76 | ((rand >> 62) & 0xFFF) << 64 | 0x2 << 62 | (rand & ((1 << 62) - 1))
        return uuid.UUID(int=value)


def new_id() -> uuid.UUID:
    return _uuid7()
