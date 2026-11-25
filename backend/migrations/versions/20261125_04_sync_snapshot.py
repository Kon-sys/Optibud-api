"""Persist short-lived consistent offline snapshots."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "20261125_04"
down_revision = "20261125_03"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("offline_snapshots",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("household_id", sa.UUID(), sa.ForeignKey("households.id"), nullable=False),
        sa.Column("user_id", sa.UUID(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("membership_version", sa.BigInteger(), nullable=False),
        sa.Column("sequence", sa.BigInteger(), nullable=False),
        sa.Column("entries", JSONB(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_offline_snapshots_expires_at", "offline_snapshots", ["expires_at"])


def downgrade():
    op.drop_index("ix_offline_snapshots_expires_at", table_name="offline_snapshots")
    op.drop_table("offline_snapshots")
