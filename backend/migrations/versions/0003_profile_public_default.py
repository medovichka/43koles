"""Публичные профили по умолчанию.

Revision ID: 0003
Revises: 0002
"""
from alembic import op

from migrations._sql import run_sql_file

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    run_sql_file(op.get_bind(), "0003_profile_public_default.sql")


def downgrade() -> None:
    op.execute("ALTER TABLE users ALTER COLUMN profile_public SET DEFAULT false")
