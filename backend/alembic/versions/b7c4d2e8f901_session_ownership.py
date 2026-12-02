"""Account ownership and private guest analysis runs.

Revision ID: b7c4d2e8f901
Revises: a4e0d6b1f333
"""
from alembic import op
import sqlalchemy as sa

revision = "b7c4d2e8f901"
down_revision = "a4e0d6b1f333"
branch_labels = None
depends_on = None

TABLES = ("sessions", "agent_events", "analysis_results", "reports", "chat_messages")


def upgrade():
    op.add_column("sessions", sa.Column("user_id", sa.String(36), nullable=True))
    op.add_column("sessions", sa.Column("guest_token_hash", sa.String(64), nullable=True))
    op.create_index("ix_sessions_user_id", "sessions", ["user_id"])
    if op.get_context().dialect.name == "postgresql":
        # The browser only uses Supabase Auth. All application data goes through FastAPI.
        for table in TABLES:
            op.execute(f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY')


def downgrade():
    op.drop_index("ix_sessions_user_id", table_name="sessions")
    op.drop_column("sessions", "guest_token_hash")
    op.drop_column("sessions", "user_id")
