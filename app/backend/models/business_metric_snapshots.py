from datetime import date, datetime, timezone
from typing import Any, Optional

from core.database import Base
from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column


class BusinessMetricSnapshots(Base):
    __tablename__ = 'business_metric_snapshots'
    __table_args__ = {"extend_existing": True}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, nullable=False, autoincrement=True)
    stat_date: Mapped[str] = mapped_column(String, nullable=False)
    conversations: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    converted: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    answers: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    knowledge_hits: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    deliverables: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    resolved: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    presale_usage: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    aftersale_usage: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True, default=lambda: datetime.now(timezone.utc))
    updated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
