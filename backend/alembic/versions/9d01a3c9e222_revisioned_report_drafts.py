"""revisioned editable report drafts"""
from alembic import op
import sqlalchemy as sa

revision = "9d01a3c9e222"
down_revision = "64024a28c99b"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("reports", sa.Column("title", sa.String(500), nullable=True))
    op.add_column("reports", sa.Column("author", sa.String(255), nullable=True))
    op.add_column("reports", sa.Column("content", sa.JSON(), nullable=True))
    op.add_column("reports", sa.Column("included_sections", sa.JSON(), nullable=True))
    op.add_column("reports", sa.Column("revision", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("reports", sa.Column("pdf_revision", sa.Integer(), nullable=True))
    op.add_column("reports", sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True))

def downgrade():
    for name in ["updated_at", "pdf_revision", "revision", "included_sections", "content", "author", "title"]:
        op.drop_column("reports", name)
