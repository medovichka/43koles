"""Расширения v1.1: event_announcements, event_collaborators, in_app_notifications.

Revision ID: 0002
Revises: 0001
"""
from alembic import op

from migrations._sql import run_sql_file

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    run_sql_file(op.get_bind(), "0002_extensions_v11.sql")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS in_app_notifications")
    op.execute("DROP TABLE IF EXISTS event_collaborators")
    op.execute("DROP TABLE IF EXISTS event_announcements")
