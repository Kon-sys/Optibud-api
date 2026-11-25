import uuid

from sqlalchemy import BigInteger, Column, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID

from app.core.utils import utcnow
from app.models.base import Base, JSONType


class ImportBatch(Base):
    __tablename__ = "import_batches"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    household_id = Column(UUID(as_uuid=True), ForeignKey("households.id"), nullable=False, index=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    source = Column(String(50), nullable=False)
    delimiter = Column(String(1), nullable=False)
    status = Column(String(20), nullable=False, default="preview")
    raw_csv = Column(Text, nullable=True)
    mapping = Column(JSONType, nullable=False, default=dict)
    report = Column(JSONType, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AnalyticsSnapshot(Base):
    __tablename__ = "analytics_snapshots"
    __table_args__ = (UniqueConstraint("household_id", "month", name="uq_analytics_snapshot_period"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    household_id = Column(UUID(as_uuid=True), ForeignKey("households.id"), nullable=False)
    month = Column(String(7), nullable=False)
    data_version = Column(BigInteger, nullable=False)
    metrics = Column(JSONType, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class PipelineRun(Base):
    __tablename__ = "pipeline_runs"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    kind = Column(String(40), nullable=False)
    status = Column(String(20), nullable=False)
    statistics = Column(JSONType, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    finished_at = Column(DateTime(timezone=True))


class OfflineSnapshot(Base):
    __tablename__ = "offline_snapshots"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    household_id = Column(UUID(as_uuid=True), ForeignKey("households.id"), nullable=False)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    membership_version = Column(BigInteger, nullable=False)
    sequence = Column(BigInteger, nullable=False)
    entries = Column(JSONType, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False, index=True)
