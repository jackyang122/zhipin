from datetime import date, datetime, timezone
from typing import Any, Optional

from core.database import Base
from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column


class ScheduledTasks(Base):
    __tablename__ = 'scheduled_tasks'
    __table_args__ = {"extend_existing": True}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, nullable=False, autoincrement=True)
    uid: Mapped[str] = mapped_column(String, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    instruction: Mapped[str] = mapped_column(Text, nullable=False)
    expert_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    auto_route: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    schedule_type: Mapped[str] = mapped_column(String, nullable=False)
    schedule_time: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    weekdays: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    interval_hours: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    cron: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    timezone: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    enabled: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    job_id: Mapped[Optional[str]] = mapped_column(String, nullable=True, index=True)
    callback_token: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    schedule_error: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    last_run_at: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    last_run_status: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    created_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True, default=lambda: datetime.now(timezone.utc))
    updated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
