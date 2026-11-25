import uuid
from sqlalchemy import UniqueConstraint, CheckConstraint, Column, String, BigInteger, ForeignKey, Boolean
from sqlalchemy.dialects.postgresql import UUID
from app.models.base import Base

class BudgetCategoryLimit(Base):
    __tablename__ = "budget_category_limits"

    __table_args__ = (
        UniqueConstraint("budget_id", "category_id", name="uq_budget_category"),
        CheckConstraint("limit_minor BETWEEN 1 AND 999999999999", name="ck_category_limit_amount"),
    )


    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    budget_id = Column(UUID(as_uuid=True), ForeignKey("budgets.id"), nullable=False)
    category_id = Column(UUID(as_uuid=True), ForeignKey("categories.id"), nullable=False)
    limit_minor = Column(BigInteger, nullable=False)