"""allow a report draft before its first PDF export

Revision ID: a4e0d6b1f333
Revises: 9d01a3c9e222
"""
from alembic import op
import sqlalchemy as sa

revision = "a4e0d6b1f333"
down_revision = "9d01a3c9e222"
branch_labels = None
depends_on = None

def upgrade():
    op.alter_column("reports", "pdf_bytes", existing_type=sa.LargeBinary(), nullable=True)
    op.alter_column("reports", "page_count", existing_type=sa.Integer(), nullable=True)

def downgrade():
    op.alter_column("reports", "page_count", existing_type=sa.Integer(), nullable=False)
    op.alter_column("reports", "pdf_bytes", existing_type=sa.LargeBinary(), nullable=False)
