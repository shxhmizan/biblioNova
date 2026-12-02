"""Persist conversational report runs without changing historical approvals."""
from alembic import op
import sqlalchemy as sa
revision = "d9e0f1a2b345"
down_revision = "c8d9e0f1a234"
branch_labels = depends_on = None


def upgrade():
    op.create_table("report_runs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("project_id", sa.String(36), sa.ForeignKey("report_projects.id"), nullable=False),
        sa.Column("request_key", sa.String(64), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("instruction", sa.Text(), nullable=False),
        sa.Column("context", sa.JSON(), nullable=False),
        sa.Column("active_job_id", sa.String(36)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("project_id", "request_key"))
    op.create_table("report_messages",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("project_id", sa.String(36), sa.ForeignKey("report_projects.id"), nullable=False),
        sa.Column("run_id", sa.String(36), sa.ForeignKey("report_runs.id")),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("project_id", "sequence"))
    op.create_table("report_questions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("project_id", sa.String(36), sa.ForeignKey("report_projects.id"), nullable=False),
        sa.Column("run_id", sa.String(36), sa.ForeignKey("report_runs.id"), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("optional", sa.Integer(), nullable=False),
        sa.Column("suggestions", sa.JSON(), nullable=False),
        sa.Column("answer", sa.Text()),
        sa.Column("resolved_decision", sa.JSON(), nullable=False))
    for table in ("report_runs", "report_messages", "report_questions"):
        op.create_index(f"ix_{table}_project_id", table, ["project_id"])
        if op.get_bind().dialect.name == "postgresql":
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade():
    for table in ("report_questions", "report_messages", "report_runs"):
        op.drop_table(table)
