"""Store explanation facts and income forecasts."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "20261125_03"
down_revision = "20261125_02"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("forecasts", sa.Column("predicted_income_minor", sa.BigInteger(), nullable=True))
    op.add_column("recommendations", sa.Column("category_id", sa.UUID(), nullable=True))
    op.add_column("recommendations", sa.Column("goal_id", sa.UUID(), nullable=True))
    op.add_column("recommendations", sa.Column("facts", postgresql.JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False))
    op.alter_column("recommendations", "facts", server_default=None)
    op.create_foreign_key("fk_recommendation_category", "recommendations", "categories", ["category_id"], ["id"])
    op.create_foreign_key("fk_recommendation_goal", "recommendations", "financial_goals", ["goal_id"], ["id"])


def downgrade():
    op.drop_constraint("fk_recommendation_goal", "recommendations", type_="foreignkey")
    op.drop_constraint("fk_recommendation_category", "recommendations", type_="foreignkey")
    for field in ("facts", "goal_id", "category_id"):
        op.drop_column("recommendations", field)
    op.drop_column("forecasts", "predicted_income_minor")
