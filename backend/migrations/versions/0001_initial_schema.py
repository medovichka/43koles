"""Начальная схема (19 таблиц, PostGIS, сиды справочников).

Revision ID: 0001
Revises:
"""
from alembic import op

from migrations._sql import run_sql_file

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    run_sql_file(op.get_bind(), "0001_schema.sql")


def downgrade() -> None:
    # Начальная схема откатывается только полным пересозданием БД (expand–contract: назад не ходим).
    raise RuntimeError("0001 не откатывается: восстановите БД из бэкапа")
