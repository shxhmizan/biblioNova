"""Opt-in shared workflows and private profile photos."""
from alembic import op
import sqlalchemy as sa

revision = "e1b2c3d4f567"
down_revision = "d9e0f1a2b345"
branch_labels = depends_on = None


def upgrade():
    op.create_table("hub_posts",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("summary", sa.String(1000), nullable=False),
        sa.Column("workflow", sa.Text(), nullable=False),
        sa.Column("filename", sa.String(255)),
        sa.Column("file_content", sa.LargeBinary()),
        sa.Column("file_type", sa.String(100)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_hub_posts_user_id", "hub_posts", ["user_id"])
    op.create_table("profile_photos",
        sa.Column("user_id", sa.String(36), primary_key=True),
        sa.Column("content", sa.LargeBinary(), nullable=False))
    if op.get_bind().dialect.name == "postgresql":
        for table in ("hub_posts", "profile_photos"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade():
    op.drop_table("profile_photos")
    op.drop_table("hub_posts")
