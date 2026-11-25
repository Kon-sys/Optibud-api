import uuid
from sqlalchemy import CheckConstraint, ForeignKeyConstraint, Index, UniqueConstraint, text, Column, String, BigInteger, Numeric, Date, ForeignKey, DateTime
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.models.base import Base

class Transaction(Base):
    __tablename__ = "transactions"

    __table_args__ = (
        CheckConstraint("amount_minor BETWEEN 1 AND 999999999999", name="ck_tx_amount_range"),
        CheckConstraint("currency = 'BYN'", name="ck_tx_currency"),
        CheckConstraint("type IN ('income', 'expense', 'refund', 'transfer')", name="ck_tx_type"),
        CheckConstraint("(type = 'refund') = (original_transaction_id IS NOT NULL)", name="ck_tx_refund_original"),
        UniqueConstraint("id", "household_id", name="uq_tx_household_entity"),
        ForeignKeyConstraint(["original_transaction_id", "household_id"], ["transactions.id", "transactions.household_id"], name="fk_tx_original_scope"),
        Index("ux_tx_external_source", "household_id", "source", "external_id", unique=True,
              postgresql_where=text("external_id IS NOT NULL")),
        Index("ix_tx_active_scope_date", "household_id", "operation_date", "id", postgresql_where=text("deleted_at IS NULL")),
    )


    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    household_id = Column(UUID(as_uuid=True), ForeignKey("households.id"), nullable=False, index=True)
    author_user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    type = Column(String(20), nullable=False) # income, expense, refund, transfer
    amount_minor = Column(BigInteger, nullable=False) # Сумма в копейках
    currency = Column(String(3), nullable=False, default="BYN")
    operation_date = Column(Date, nullable=False, index=True)
    category_id = Column(UUID(as_uuid=True), ForeignKey("categories.id"), nullable=True, index=True)
    merchant = Column(String(120), nullable=True)
    description = Column(String(500), nullable=True)
    source = Column(String(50), nullable=False, default="manual")
    external_id = Column(String(255), nullable=True)
    import_batch_id = Column(UUID(as_uuid=True), nullable=True)
    categorization_method = Column(String(20), nullable=False, default="none")
    category_confidence = Column(Numeric(5, 4), nullable=True)
    category_model_version = Column(String(50), nullable=True)
    original_transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id"), nullable=True)
    version = Column(BigInteger, nullable=False, default=1)
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    author = relationship("User", foreign_keys=[author_user_id], lazy="selectin")

    @property
    def author_display_name(self) -> str:
        return self.author.display_name if self.author is not None else "Удалённый участник"
