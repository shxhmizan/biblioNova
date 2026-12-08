"""Plans, single-use vouchers and Stripe subscription state."""
from alembic import op
import sqlalchemy as sa

revision = "f2c3d4e5a678"
down_revision = "e1b2c3d4f567"
branch_labels = depends_on = None


def upgrade():
    op.create_table("billing_accounts",
        sa.Column("owner", sa.String(80), primary_key=True),
        sa.Column("customer_id", sa.String(255), unique=True),
        sa.Column("subscription_id", sa.String(255), unique=True),
        sa.Column("subscription_plan", sa.String(20)),
        sa.Column("subscription_status", sa.String(40)),
        sa.Column("subscription_until", sa.DateTime(timezone=True)),
        sa.Column("cancel_at_period_end", sa.Boolean(), nullable=False),
        sa.Column("voucher_plan", sa.String(20)),
        sa.Column("voucher_until", sa.DateTime(timezone=True)))
    op.create_table("billing_usage",
        sa.Column("owner", sa.String(80), primary_key=True),
        sa.Column("month", sa.String(7), primary_key=True),
        *[sa.Column(name, sa.Integer(), nullable=False) for name in
          ("analyses", "reports", "redemption_attempts", "checkouts")])
    op.create_table("plan_vouchers",
        sa.Column("code_hash", sa.String(64), primary_key=True),
        sa.Column("plan", sa.String(20), nullable=False),
        sa.Column("days", sa.Integer(), nullable=False),
        sa.Column("redeem_before", sa.DateTime(timezone=True), nullable=False),
        sa.Column("claimed_by", sa.String(80)),
        sa.Column("claimed_at", sa.DateTime(timezone=True)))
    op.create_table("billing_events",
        sa.Column("id", sa.String(255), primary_key=True),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=False))
    if op.get_bind().dialect.name == "postgresql":
        for name in ("billing_accounts", "billing_usage", "plan_vouchers", "billing_events"):
            op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")


def downgrade():
    for name in ("billing_events", "plan_vouchers", "billing_usage", "billing_accounts"):
        op.drop_table(name)
