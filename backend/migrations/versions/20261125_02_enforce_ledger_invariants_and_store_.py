"""enforce ledger invariants and store imports

Revision ID: 20261125_02
Revises: 20261125_01
Create Date: 2026-11-25 19:17:57.551194

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '20261125_02'
down_revision: Union[str, Sequence[str], None] = '20261125_01'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('pipeline_runs',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('kind', sa.String(length=40), nullable=False),
    sa.Column('status', sa.String(length=20), nullable=False),
    sa.Column('statistics', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('analytics_snapshots',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('household_id', sa.UUID(), nullable=False),
    sa.Column('month', sa.String(length=7), nullable=False),
    sa.Column('data_version', sa.BigInteger(), nullable=False),
    sa.Column('metrics', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['household_id'], ['households.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('household_id', 'month', name='uq_analytics_snapshot_period')
    )
    op.create_table('import_batches',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('household_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('source', sa.String(length=50), nullable=False),
    sa.Column('delimiter', sa.String(length=1), nullable=False),
    sa.Column('status', sa.String(length=20), nullable=False),
    sa.Column('raw_csv', sa.Text(), nullable=True),
    sa.Column('mapping', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('report', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['household_id'], ['households.id'], ),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_import_batches_household_id'), 'import_batches', ['household_id'], unique=False)
    op.create_unique_constraint('uq_budget_category', 'budget_category_limits', ['budget_id', 'category_id'])
    op.create_unique_constraint('uq_budget_household_month', 'budgets', ['household_id', 'month'])
    op.create_unique_constraint('uq_goal_household_entity', 'financial_goals', ['id', 'household_id'])
    op.create_foreign_key('fk_contribution_goal_scope', 'goal_contributions', 'financial_goals', ['goal_id', 'household_id'], ['id', 'household_id'])
    op.create_index('ux_member_active_owner', 'household_members', ['household_id'], unique=True, postgresql_where=sa.text("status = 'active' AND role = 'owner'"))
    op.create_index('ux_member_active_user', 'household_members', ['user_id'], unique=True, postgresql_where=sa.text("status = 'active'"))
    op.create_index('ix_tx_active_scope_date', 'transactions', ['household_id', 'operation_date', 'id'], unique=False, postgresql_where=sa.text('deleted_at IS NULL'))
    op.create_unique_constraint('uq_tx_household_entity', 'transactions', ['id', 'household_id'])
    op.create_index('ux_tx_external_source', 'transactions', ['household_id', 'source', 'external_id'], unique=True, postgresql_where=sa.text('external_id IS NOT NULL'))
    op.create_foreign_key('fk_tx_original_scope', 'transactions', 'transactions', ['original_transaction_id', 'household_id'], ['id', 'household_id'])
    op.create_check_constraint('ck_tx_amount_range', 'transactions', 'amount_minor BETWEEN 1 AND 999999999999')
    op.create_check_constraint('ck_tx_currency', 'transactions', "currency = 'BYN'")
    op.create_check_constraint('ck_tx_type', 'transactions', "type IN ('income', 'expense', 'refund', 'transfer')")
    op.create_check_constraint('ck_tx_refund_original', 'transactions', "(type = 'refund') = (original_transaction_id IS NOT NULL)")
    op.create_check_constraint('ck_budget_currency', 'budgets', "currency = 'BYN'")
    op.create_check_constraint('ck_budget_total_limit', 'budgets', 'total_limit_minor BETWEEN 1 AND 999999999999')
    op.create_check_constraint('ck_budget_planned_income', 'budgets', 'planned_income_minor BETWEEN 0 AND 999999999999')
    op.create_check_constraint('ck_category_limit_amount', 'budget_category_limits', 'limit_minor BETWEEN 1 AND 999999999999')
    op.create_check_constraint('ck_goal_target_amount', 'financial_goals', 'target_minor BETWEEN 1 AND 999999999999')
    op.create_check_constraint('ck_contribution_amount', 'goal_contributions', 'signed_amount_minor <> 0 AND signed_amount_minor BETWEEN -999999999999 AND 999999999999')


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint('ck_contribution_amount', 'goal_contributions', type_="check")
    op.drop_constraint('ck_goal_target_amount', 'financial_goals', type_="check")
    op.drop_constraint('ck_category_limit_amount', 'budget_category_limits', type_="check")
    op.drop_constraint('ck_budget_planned_income', 'budgets', type_="check")
    op.drop_constraint('ck_budget_total_limit', 'budgets', type_="check")
    op.drop_constraint('ck_budget_currency', 'budgets', type_="check")
    op.drop_constraint('ck_tx_refund_original', 'transactions', type_="check")
    op.drop_constraint('ck_tx_type', 'transactions', type_="check")
    op.drop_constraint('ck_tx_currency', 'transactions', type_="check")
    op.drop_constraint('ck_tx_amount_range', 'transactions', type_="check")
    op.drop_constraint('fk_tx_original_scope', 'transactions', type_='foreignkey')
    op.drop_index('ux_tx_external_source', table_name='transactions', postgresql_where=sa.text('external_id IS NOT NULL'))
    op.drop_constraint('uq_tx_household_entity', 'transactions', type_='unique')
    op.drop_index('ix_tx_active_scope_date', table_name='transactions', postgresql_where=sa.text('deleted_at IS NULL'))
    op.drop_index('ux_member_active_user', table_name='household_members', postgresql_where=sa.text("status = 'active'"))
    op.drop_index('ux_member_active_owner', table_name='household_members', postgresql_where=sa.text("status = 'active' AND role = 'owner'"))
    op.drop_constraint('fk_contribution_goal_scope', 'goal_contributions', type_='foreignkey')
    op.drop_constraint('uq_goal_household_entity', 'financial_goals', type_='unique')
    op.drop_constraint('uq_budget_household_month', 'budgets', type_='unique')
    op.drop_constraint('uq_budget_category', 'budget_category_limits', type_='unique')
    op.drop_index(op.f('ix_import_batches_household_id'), table_name='import_batches')
    op.drop_table('import_batches')
    op.drop_table('analytics_snapshots')
    op.drop_table('pipeline_runs')
