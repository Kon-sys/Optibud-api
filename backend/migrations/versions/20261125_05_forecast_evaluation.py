"""Store rolling-origin evaluation and income forecast intervals."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "20261125_05"
down_revision = "20261125_04"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("forecasts", sa.Column("evaluation", JSONB(), nullable=True))
    op.add_column("forecasts", sa.Column("income_lower_minor", sa.BigInteger(), nullable=True))
    op.add_column("forecasts", sa.Column("income_upper_minor", sa.BigInteger(), nullable=True))


def downgrade():
    for column in ("income_upper_minor", "income_lower_minor", "evaluation"):
        op.drop_column("forecasts", column)
