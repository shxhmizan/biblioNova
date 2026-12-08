import uuid
from datetime import UTC, datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(UTC)


class BillingAccount(Base):
    __tablename__ = "billing_accounts"

    owner: Mapped[str] = mapped_column(String(80), primary_key=True)
    customer_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    subscription_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    subscription_plan: Mapped[str | None] = mapped_column(String(20))
    subscription_status: Mapped[str | None] = mapped_column(String(40))
    subscription_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_at_period_end: Mapped[bool] = mapped_column(default=False)
    voucher_plan: Mapped[str | None] = mapped_column(String(20))
    voucher_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class BillingUsage(Base):
    __tablename__ = "billing_usage"

    owner: Mapped[str] = mapped_column(String(80), primary_key=True)
    week: Mapped[str] = mapped_column(String(7), primary_key=True)
    analyses: Mapped[int] = mapped_column(Integer, default=0)
    reports: Mapped[int] = mapped_column(Integer, default=0)
    redemption_attempts: Mapped[int] = mapped_column(Integer, default=0)
    checkouts: Mapped[int] = mapped_column(Integer, default=0)


class PlanVoucher(Base):
    __tablename__ = "plan_vouchers"

    code_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    plan: Mapped[str] = mapped_column(String(20))
    days: Mapped[int] = mapped_column(Integer)
    redeem_before: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    claimed_by: Mapped[str | None] = mapped_column(String(80))
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class BillingEvent(Base):
    __tablename__ = "billing_events"

    id: Mapped[str] = mapped_column(String(255), primary_key=True)
    processed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class AnalysisSession(Base):
    """A single upload + goal + analysis run. Maps to the thesis concept of a 'session'."""

    __tablename__ = "sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    guest_token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    name: Mapped[str] = mapped_column(String(255))
    filename: Mapped[str] = mapped_column(String(255))
    goal: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(32), default="uploaded")
    # upload path:         uploaded -> needs_clarification | running -> completed | failed
    # agentic_search path: awaiting_selection -> needs_clarification | uploaded -> (same as above)

    raw_bib: Mapped[str] = mapped_column(Text)
    corpus_stats: Mapped[dict] = mapped_column(JSON, default=dict)
    parsed_records: Mapped[list] = mapped_column(JSON, default=list)

    # How this session's corpus was assembled — "upload" (default, existing
    # rows backfilled to this) or "agentic_search" (Data Acquisition agent).
    acquisition_mode: Mapped[str] = mapped_column(String(32), default="upload")
    search_query: Mapped[str | None] = mapped_column(Text, nullable=True)
    sources_used: Mapped[list | None] = mapped_column(JSON, nullable=True)
    results_retrieved: Mapped[int | None] = mapped_column(Integer, nullable=True)
    results_selected: Mapped[int | None] = mapped_column(Integer, nullable=True)

    analysis_features: Mapped[list | None] = mapped_column(JSON, nullable=True)
    routing_decision: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    executive_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )

    events: Mapped[list["AgentEvent"]] = relationship(
        back_populates="session", cascade="all, delete-orphan"
    )
    results: Mapped[list["AnalysisResult"]] = relationship(
        back_populates="session", cascade="all, delete-orphan"
    )
    report: Mapped["Report | None"] = relationship(
        back_populates="session", cascade="all, delete-orphan", uselist=False
    )
    chat_messages: Mapped[list["ChatMessage"]] = relationship(
        back_populates="session", cascade="all, delete-orphan"
    )

    @property
    def is_saved(self) -> bool:
        return self.user_id is not None


class AgentEvent(Base):
    """Structured progress event, persisted for the live progress screen and thesis evaluation."""

    __tablename__ = "agent_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(ForeignKey("sessions.id"))
    event_type: Mapped[str] = mapped_column(String(32))
    # agent_started | agent_skipped | tool_discovered | tool_called | agent_completed
    agent_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    session: Mapped[AnalysisSession] = relationship(back_populates="events")


class AnalysisResult(Base):
    """Structured JSON output produced by one agent for one session."""

    __tablename__ = "analysis_results"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(ForeignKey("sessions.id"))
    agent_name: Mapped[str] = mapped_column(String(64))
    result_json: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    session: Mapped[AnalysisSession] = relationship(back_populates="results")


class Report(Base):
    """Editable, revisioned report draft and its cached reviewed PDF."""

    __tablename__ = "reports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(ForeignKey("sessions.id"), unique=True)
    # ``content`` deliberately contains presentation text only.  Source analysis
    # data remains immutable in AnalysisResult and is never edited through a report.
    title: Mapped[str | None] = mapped_column(String(500), nullable=True)
    author: Mapped[str | None] = mapped_column(String(255), nullable=True)
    content: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    included_sections: Mapped[list | None] = mapped_column(JSON, nullable=True)
    revision: Mapped[int] = mapped_column(Integer, default=1)
    pdf_bytes: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    page_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    pdf_revision: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )

    session: Mapped[AnalysisSession] = relationship(back_populates="report")


class ChatMessage(Base):
    """One turn of the read-only, analysis-grounded chat for a session."""

    __tablename__ = "chat_messages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(ForeignKey("sessions.id"))
    role: Mapped[str] = mapped_column(String(16))  # "user" | "assistant"
    content: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    session: Mapped[AnalysisSession] = relationship(back_populates="chat_messages")

# Import after legacy models so both API and Alembic register proposal tables.
from app.reporting.models import (  # noqa: E402,F401
    ReportProject, ReportRevision, ReportPaper, ReportPassage, ReportFile, ReportJob, ReportScheduler,
)


class HubPost(Base):
    """An explicitly published workflow; never references a private analysis."""

    __tablename__ = "hub_posts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(36), index=True)
    title: Mapped[str] = mapped_column(String(200))
    summary: Mapped[str] = mapped_column(String(1000))
    workflow: Mapped[str] = mapped_column(Text)
    filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    file_content: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    file_type: Mapped[str | None] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class ProfilePhoto(Base):
    __tablename__ = "profile_photos"
    user_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    content: Mapped[bytes] = mapped_column(LargeBinary)
