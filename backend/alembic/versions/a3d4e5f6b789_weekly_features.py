"""Weekly allowances and server-owned analysis feature snapshots."""
from alembic import op
import sqlalchemy as sa

revision = "a3d4e5f6b789"
down_revision = "f2c3d4e5a678"
branch_labels = depends_on = None


def upgrade():
    op.alter_column("billing_usage", "month", new_column_name="week")
    # Old YYYY-MM rows remain archived; new YYYYWww keys cannot collide with them.
    op.add_column("sessions", sa.Column("analysis_features", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("sessions", "analysis_features")
    op.alter_column("billing_usage", "week", new_column_name="month")
