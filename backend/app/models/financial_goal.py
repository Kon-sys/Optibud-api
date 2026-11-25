import uuid
from sqlalchemy import UniqueConstraint, CheckConstraint, Column, String, BigInteger, ForeignKey, Date
from sqlalchemy.dialects.postgresql import UUID
from app.models.base import Base, TimestampMixin

class FinancialGoal(TimestampMixin, Base):
    __tablename__ = "financial_goals"

    __table_args__ = (
        UniqueConstraint("id", "household_id", name="uq_goal_household_entity"),
        CheckConstraint("target_minor BETWEEN 1 AND 999999999999", name="ck_goal_target_amount"),
    )


    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    household_id = Column(UUID(as_uuid=True), ForeignKey("households.id"), nullable=False)
    title = Column(String(120), nullable=False)
    target_minor = Column(BigInteger, nullable=False)
    target_date = Column(Date, nullable=False)
    status = Column(String(20), nullable=False, default="active")  # active, achieved, overdue, archived
    version = Column(BigInteger, nullable=False, default=1)
