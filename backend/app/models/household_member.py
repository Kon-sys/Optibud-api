import uuid
from sqlalchemy import Index, text, Column, String, BigInteger, ForeignKey, DateTime
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.models.base import Base

class HouseholdMember(Base):
    __tablename__ = "household_members"

    __table_args__ = (
        Index("ux_member_active_user", "user_id", unique=True, postgresql_where=text("status = 'active'")),
        Index("ux_member_active_owner", "household_id", unique=True, postgresql_where=text("status = 'active' AND role = 'owner'")),
    )


    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    household_id = Column(UUID(as_uuid=True), ForeignKey("households.id"), nullable=False)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    role = Column(String(20), nullable=False, default="member") # owner, member
    status = Column(String(20), nullable=False, default="active") # active, left, removed
    joined_at = Column(DateTime(timezone=True), server_default=func.now())
    ended_at = Column(DateTime(timezone=True), nullable=True)
    version = Column(BigInteger, nullable=False, default=1)