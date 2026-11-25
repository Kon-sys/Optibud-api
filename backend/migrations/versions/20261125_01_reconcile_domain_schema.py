"""reconcile domain schema

Revision ID: 20261125_01
Revises: bba7dd3efa69
Create Date: 2026-11-25 19:00:11.719979

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '20261125_01'
down_revision: Union[str, Sequence[str], None] = 'bba7dd3efa69'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('outbox_events',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('event_type', sa.String(length=100), nullable=False),
    sa.Column('event_version', sa.Integer(), nullable=False),
    sa.Column('aggregate_id', sa.UUID(), nullable=False),
    sa.Column('household_id', sa.UUID(), nullable=True),
    sa.Column('correlation_id', sa.UUID(), nullable=True),
    sa.Column('payload', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('status', sa.String(length=20), nullable=False),
    sa.Column('occurred_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('delivered_at', sa.DateTime(timezone=True), nullable=True),
    sa.CheckConstraint("status IN ('pending', 'delivered')", name='ck_outbox_status'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_outbox_pending', 'outbox_events', ['status', 'occurred_at'], unique=False)
    op.create_table('change_log',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('household_id', sa.UUID(), nullable=False),
    sa.Column('seq', sa.BigInteger(), nullable=False),
    sa.Column('entity_type', sa.String(length=50), nullable=False),
    sa.Column('entity_id', sa.UUID(), nullable=False),
    sa.Column('action', sa.String(length=20), nullable=False),
    sa.Column('entity_version', sa.BigInteger(), nullable=False),
    sa.Column('payload', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("action IN ('create', 'update', 'delete')", name='ck_change_log_action'),
    sa.ForeignKeyConstraint(['household_id'], ['households.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('household_id', 'seq', name='uq_change_log_household_seq')
    )
    op.create_table('consumed_entity_ids',
    sa.Column('household_id', sa.UUID(), nullable=False),
    sa.Column('entity_type', sa.String(length=50), nullable=False),
    sa.Column('entity_id', sa.UUID(), nullable=False),
    sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['household_id'], ['households.id'], ),
    sa.PrimaryKeyConstraint('household_id', 'entity_type', 'entity_id')
    )
    op.create_table('history_months',
    sa.Column('household_id', sa.UUID(), nullable=False),
    sa.Column('month', sa.Date(), nullable=False),
    sa.Column('completeness', sa.String(length=20), nullable=False),
    sa.Column('confirmed_by', sa.UUID(), nullable=True),
    sa.Column('confirmed_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('version', sa.BigInteger(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("completeness IN ('complete', 'partial', 'unknown')", name='ck_history_completeness'),
    sa.ForeignKeyConstraint(['confirmed_by'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['household_id'], ['households.id'], ),
    sa.PrimaryKeyConstraint('household_id', 'month')
    )
    op.create_table('household_profile_snapshots',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('household_id', sa.UUID(), nullable=False),
    sa.Column('adults_count', sa.Integer(), nullable=False),
    sa.Column('children_count', sa.Integer(), nullable=False),
    sa.Column('region_code', sa.String(length=50), nullable=True),
    sa.Column('income_band', sa.String(length=50), nullable=True),
    sa.Column('valid_from', sa.DateTime(timezone=True), nullable=False),
    sa.Column('valid_to', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['household_id'], ['households.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_household_profile_snapshots_household_id'), 'household_profile_snapshots', ['household_id'], unique=False)
    op.create_table('invitations',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('household_id', sa.UUID(), nullable=False),
    sa.Column('email_normalized', sa.String(length=254), nullable=False),
    sa.Column('token_hash', sa.String(length=64), nullable=False),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('status', sa.String(length=20), nullable=False),
    sa.Column('created_by', sa.UUID(), nullable=True),
    sa.Column('accepted_by', sa.UUID(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('version', sa.BigInteger(), nullable=False),
    sa.CheckConstraint("status IN ('pending', 'accepted', 'cancelled', 'revoked', 'expired')", name='ck_invitations_status'),
    sa.ForeignKeyConstraint(['accepted_by'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['created_by'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['household_id'], ['households.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('token_hash')
    )
    op.create_index(op.f('ix_invitations_household_id'), 'invitations', ['household_id'], unique=False)
    op.create_index('uq_invitations_pending_pair', 'invitations', ['household_id', 'email_normalized'], unique=True, postgresql_where=sa.text("status = 'pending'"), sqlite_where=sa.text("status = 'pending'"))
    op.create_table('notifications',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('household_id', sa.UUID(), nullable=True),
    sa.Column('event_key', sa.String(length=200), nullable=False),
    sa.Column('type', sa.String(length=50), nullable=False),
    sa.Column('payload', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('read_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['household_id'], ['households.id'], ),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('user_id', 'event_key', name='uq_notifications_user_event')
    )
    op.create_index(op.f('ix_notifications_user_id'), 'notifications', ['user_id'], unique=False)
    op.create_table('sessions',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('session_secret_hash', sa.String(length=64), nullable=False),
    sa.Column('csrf_secret_hash', sa.String(length=64), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('last_seen_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('idle_expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('absolute_expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('revoked_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('device_label', sa.String(length=120), nullable=True),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('session_secret_hash')
    )
    op.create_index(op.f('ix_sessions_user_id'), 'sessions', ['user_id'], unique=False)
    op.create_table('sync_operations',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('household_id', sa.UUID(), nullable=False),
    sa.Column('operation_id', sa.UUID(), nullable=False),
    sa.Column('request_hash', sa.String(length=64), nullable=False),
    sa.Column('result', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('processed_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['household_id'], ['households.id'], ),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('user_id', 'household_id', 'operation_id', name='uq_sync_operations_key')
    )
    op.create_index(op.f('ix_sync_operations_processed_at'), 'sync_operations', ['processed_at'], unique=False)
    op.create_table('user_tokens',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('purpose', sa.String(length=30), nullable=False),
    sa.Column('token_hash', sa.String(length=64), nullable=False),
    sa.Column('payload', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('used_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("purpose IN ('verify_email', 'password_reset', 'email_change')", name='ck_user_tokens_purpose'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('token_hash')
    )
    op.create_index(op.f('ix_user_tokens_user_id'), 'user_tokens', ['user_id'], unique=False)
    op.create_table('category_rules',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('household_id', sa.UUID(), nullable=True),
    sa.Column('match_type', sa.String(length=20), nullable=False),
    sa.Column('pattern', sa.String(length=120), nullable=False),
    sa.Column('category_id', sa.UUID(), nullable=False),
    sa.Column('priority', sa.Integer(), nullable=False),
    sa.Column('version', sa.BigInteger(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("match_type IN ('equals', 'contains', 'starts_with')", name='ck_category_rules_match_type'),
    sa.ForeignKeyConstraint(['category_id'], ['categories.id'], ),
    sa.ForeignKeyConstraint(['household_id'], ['households.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_category_rules_household_id'), 'category_rules', ['household_id'], unique=False)
    op.create_table('forecast_categories',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('forecast_id', sa.UUID(), nullable=False),
    sa.Column('category_id', sa.UUID(), nullable=False),
    sa.Column('predicted_minor', sa.BigInteger(), nullable=False),
    sa.Column('lower_minor', sa.BigInteger(), nullable=True),
    sa.Column('upper_minor', sa.BigInteger(), nullable=True),
    sa.ForeignKeyConstraint(['category_id'], ['categories.id'], ),
    sa.ForeignKeyConstraint(['forecast_id'], ['forecasts.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_forecast_categories_forecast_id'), 'forecast_categories', ['forecast_id'], unique=False)
    op.create_table('recommendation_feedback',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('recommendation_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('action', sa.String(length=20), nullable=False),
    sa.ForeignKeyConstraint(['recommendation_id'], ['recommendations.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('recommendation_id', 'user_id', 'action', name='uq_recommendation_feedback_user_action')
    )
    op.create_index(op.f('ix_recommendation_feedback_recommendation_id'), 'recommendation_feedback', ['recommendation_id'], unique=False)
    op.create_index(op.f('ix_recommendation_feedback_user_id'), 'recommendation_feedback', ['user_id'], unique=False)
    op.create_table('anomaly_feedback',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('anomaly_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('label', sa.String(length=20), nullable=False),
    sa.ForeignKeyConstraint(['anomaly_id'], ['anomalies.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('anomaly_id', 'user_id', name='uq_anomaly_feedback_user')
    )
    op.create_index(op.f('ix_anomaly_feedback_anomaly_id'), 'anomaly_feedback', ['anomaly_id'], unique=False)
    op.create_index(op.f('ix_anomaly_feedback_user_id'), 'anomaly_feedback', ['user_id'], unique=False)
    op.add_column('anomalies', sa.Column('category_id', sa.UUID(), nullable=True))
    op.add_column('anomalies', sa.Column('period_start', sa.Date(), nullable=True))
    op.add_column('anomalies', sa.Column('period_end', sa.Date(), nullable=True))
    op.add_column('anomalies', sa.Column('dedup_key', sa.String(length=200), nullable=True))
    op.execute("UPDATE anomalies SET dedup_key = 'legacy:' || id::text")
    op.alter_column('anomalies', 'dedup_key', nullable=False)
    op.create_unique_constraint('uq_anomalies_dedup_key', 'anomalies', ['dedup_key'])
    op.create_foreign_key('fk_anomalies_category', 'anomalies', 'categories', ['category_id'], ['id'])
    op.add_column('audit_events', sa.Column('household_id', sa.UUID(), nullable=True))
    op.add_column('audit_events', sa.Column('details', postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.create_foreign_key('fk_audit_event_household', 'audit_events', 'households', ['household_id'], ['id'])
    op.add_column('financial_goals', sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False))
    op.add_column('financial_goals', sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False))
    op.add_column('forecasts', sa.Column('status', sa.String(length=20), server_default=sa.text("'current'"), nullable=False))
    op.alter_column('forecasts', 'status', server_default=None)
    op.add_column('forecasts', sa.Column('interval_level', sa.Float(), nullable=True))
    op.add_column('forecasts', sa.Column('history_start', sa.Date(), nullable=True))
    op.add_column('forecasts', sa.Column('history_end', sa.Date(), nullable=True))
    op.add_column('households', sa.Column('version', sa.BigInteger(), server_default=sa.text('1'), nullable=False))
    op.alter_column('households', 'version', server_default=None)
    op.add_column('transactions', sa.Column('import_batch_id', sa.UUID(), nullable=True))
    op.add_column('transactions', sa.Column('categorization_method', sa.String(length=20), server_default=sa.text("'none'"), nullable=False))
    op.alter_column('transactions', 'categorization_method', server_default=None)
    op.add_column('transactions', sa.Column('category_confidence', sa.Numeric(precision=5, scale=4), nullable=True))
    op.add_column('transactions', sa.Column('category_model_version', sa.String(length=50), nullable=True))
    op.add_column('users', sa.Column('locale', sa.String(length=10), server_default=sa.text("'ru'"), nullable=False))
    op.alter_column('users', 'locale', server_default=None)
    op.add_column('users', sa.Column('notification_preferences', postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'::jsonb"), nullable=False))
    op.alter_column('users', 'notification_preferences', server_default=None)
    op.add_column('users', sa.Column('terms_version', sa.String(length=50), nullable=True))
    op.add_column('users', sa.Column('terms_accepted_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('users', 'terms_accepted_at')
    op.drop_column('users', 'terms_version')
    op.drop_column('users', 'notification_preferences')
    op.drop_column('users', 'locale')
    op.drop_column('transactions', 'category_model_version')
    op.drop_column('transactions', 'category_confidence')
    op.drop_column('transactions', 'categorization_method')
    op.drop_column('transactions', 'import_batch_id')
    op.drop_column('households', 'version')
    op.drop_column('forecasts', 'history_end')
    op.drop_column('forecasts', 'history_start')
    op.drop_column('forecasts', 'interval_level')
    op.drop_column('forecasts', 'status')
    op.drop_column('financial_goals', 'updated_at')
    op.drop_column('financial_goals', 'created_at')
    op.drop_constraint('fk_audit_event_household', 'audit_events', type_='foreignkey')
    op.drop_column('audit_events', 'details')
    op.drop_column('audit_events', 'household_id')
    op.drop_constraint('fk_anomalies_category', 'anomalies', type_='foreignkey')
    op.drop_constraint('uq_anomalies_dedup_key', 'anomalies', type_='unique')
    op.drop_column('anomalies', 'dedup_key')
    op.drop_column('anomalies', 'period_end')
    op.drop_column('anomalies', 'period_start')
    op.drop_column('anomalies', 'category_id')
    op.drop_index(op.f('ix_anomaly_feedback_user_id'), table_name='anomaly_feedback')
    op.drop_index(op.f('ix_anomaly_feedback_anomaly_id'), table_name='anomaly_feedback')
    op.drop_table('anomaly_feedback')
    op.drop_index(op.f('ix_recommendation_feedback_user_id'), table_name='recommendation_feedback')
    op.drop_index(op.f('ix_recommendation_feedback_recommendation_id'), table_name='recommendation_feedback')
    op.drop_table('recommendation_feedback')
    op.drop_index(op.f('ix_forecast_categories_forecast_id'), table_name='forecast_categories')
    op.drop_table('forecast_categories')
    op.drop_index(op.f('ix_category_rules_household_id'), table_name='category_rules')
    op.drop_table('category_rules')
    op.drop_index(op.f('ix_user_tokens_user_id'), table_name='user_tokens')
    op.drop_table('user_tokens')
    op.drop_index(op.f('ix_sync_operations_processed_at'), table_name='sync_operations')
    op.drop_table('sync_operations')
    op.drop_index(op.f('ix_sessions_user_id'), table_name='sessions')
    op.drop_table('sessions')
    op.drop_index(op.f('ix_notifications_user_id'), table_name='notifications')
    op.drop_table('notifications')
    op.drop_index('uq_invitations_pending_pair', table_name='invitations', postgresql_where=sa.text("status = 'pending'"), sqlite_where=sa.text("status = 'pending'"))
    op.drop_index(op.f('ix_invitations_household_id'), table_name='invitations')
    op.drop_table('invitations')
    op.drop_index(op.f('ix_household_profile_snapshots_household_id'), table_name='household_profile_snapshots')
    op.drop_table('household_profile_snapshots')
    op.drop_table('history_months')
    op.drop_table('consumed_entity_ids')
    op.drop_table('change_log')
    op.drop_index('ix_outbox_pending', table_name='outbox_events')
    op.drop_table('outbox_events')
