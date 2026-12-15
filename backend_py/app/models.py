"""
SQLAlchemy models — FlowForge
"""
import uuid
from datetime import datetime
from sqlalchemy import (
    Column, String, Boolean, Integer, Float,
    DateTime, ForeignKey, Text, JSON, Enum as SAEnum
)
from sqlalchemy.orm import relationship
from .database import Base
import enum


def _uuid():
    return str(uuid.uuid4())


# ── Enums ─────────────────────────────────────────────────────────────────────

class WorkflowStatus(str, enum.Enum):
    draft = "draft"
    active = "active"
    paused = "paused"


class TriggerType(str, enum.Enum):
    manual = "manual"
    webhook = "webhook"
    schedule = "schedule"
    gmail = "gmail"
    telegram = "telegram"
    email_imap = "email_imap"


class NodeType(str, enum.Enum):
    # Triggers
    manual = "manual"
    webhook = "webhook"
    schedule = "schedule"
    gmail = "gmail"
    telegram = "telegram"
    email_imap = "email_imap"
    # Actions
    http_request = "http_request"
    send_email = "send_email"
    send_telegram = "send_telegram"
    condition = "condition"
    set_data = "set_data"
    transform = "transform"
    sheets_append = "sheets_append"
    ml_prediction = "ml_prediction"


class CredentialType(str, enum.Enum):
    telegram = "telegram"
    imap = "imap"
    smtp = "smtp"
    llm = "llm"
    http = "http"
    google_oauth = "google_oauth"


class RunStatus(str, enum.Enum):
    queued = "queued"
    running = "running"
    success = "success"
    failed = "failed"
    partial = "partial"


class StepStatus(str, enum.Enum):
    pending = "pending"
    running = "running"
    success = "success"
    failed = "failed"
    skipped = "skipped"


class LogLevel(str, enum.Enum):
    info = "info"
    warn = "warn"
    error = "error"


# ── Models ────────────────────────────────────────────────────────────────────

class User(Base):
    __tablename__ = "users"

    id = Column(String, primary_key=True, default=_uuid)
    email = Column(String, unique=True, nullable=False, index=True)
    password_hash = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    workflows = relationship("Workflow", back_populates="user", cascade="all, delete-orphan")
    credentials = relationship("Credential", back_populates="user", cascade="all, delete-orphan")


class Workflow(Base):
    __tablename__ = "workflows"

    id = Column(String, primary_key=True, default=_uuid)
    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    status = Column(SAEnum(WorkflowStatus), default=WorkflowStatus.draft, nullable=False)
    last_run_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    user = relationship("User", back_populates="workflows")
    nodes = relationship("WorkflowNode", back_populates="workflow", cascade="all, delete-orphan")
    edges = relationship("WorkflowEdge", back_populates="workflow", cascade="all, delete-orphan")
    runs = relationship("Run", back_populates="workflow", cascade="all, delete-orphan")
    logs = relationship("Log", back_populates="workflow", cascade="all, delete-orphan")


class WorkflowNode(Base):
    """Unified node model — triggers and actions share the same table."""
    __tablename__ = "workflow_nodes"

    id = Column(String, primary_key=True, default=_uuid)
    workflow_id = Column(String, ForeignKey("workflows.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(200), nullable=False)
    node_type = Column(String, nullable=False)   # NodeType enum value
    config = Column(JSON, nullable=False, default=dict)
    credential_id = Column(String, ForeignKey("credentials.id", ondelete="SET NULL"), nullable=True)
    is_trigger = Column(Boolean, default=False, nullable=False)
    enabled = Column(Boolean, default=True, nullable=False)
    position_x = Column(Float, default=100.0)
    position_y = Column(Float, default=100.0)
    # For polling triggers
    poll_interval_seconds = Column(Integer, default=60)
    cursor = Column(String, nullable=True)
    last_checked_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    workflow = relationship("Workflow", back_populates="nodes")
    credential = relationship("Credential")
    source_edges = relationship("WorkflowEdge", foreign_keys="WorkflowEdge.source_node_id", back_populates="source_node", cascade="all, delete-orphan")
    target_edges = relationship("WorkflowEdge", foreign_keys="WorkflowEdge.target_node_id", back_populates="target_node", cascade="all, delete-orphan")
    run_steps = relationship("RunStep", back_populates="node", cascade="all, delete-orphan")


class WorkflowEdge(Base):
    __tablename__ = "workflow_edges"

    id = Column(String, primary_key=True, default=_uuid)
    workflow_id = Column(String, ForeignKey("workflows.id", ondelete="CASCADE"), nullable=False)
    source_node_id = Column(String, ForeignKey("workflow_nodes.id", ondelete="CASCADE"), nullable=False)
    target_node_id = Column(String, ForeignKey("workflow_nodes.id", ondelete="CASCADE"), nullable=False)
    condition = Column(String, nullable=True)   # "true" | "false" | None
    sort_order = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)

    workflow = relationship("Workflow", back_populates="edges")
    source_node = relationship("WorkflowNode", foreign_keys=[source_node_id], back_populates="source_edges")
    target_node = relationship("WorkflowNode", foreign_keys=[target_node_id], back_populates="target_edges")


class ProcessedEvent(Base):
    __tablename__ = "processed_events"

    id = Column(String, primary_key=True, default=_uuid)
    node_id = Column(String, ForeignKey("workflow_nodes.id", ondelete="CASCADE"), nullable=False)
    external_id = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        __import__("sqlalchemy").UniqueConstraint("node_id", "external_id", name="uq_processed_event"),
    )


class Credential(Base):
    __tablename__ = "credentials"

    id = Column(String, primary_key=True, default=_uuid)
    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(200), nullable=False)
    cred_type = Column(String, nullable=False)   # CredentialType value
    encrypted_data = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    user = relationship("User", back_populates="credentials")


class Run(Base):
    __tablename__ = "runs"

    id = Column(String, primary_key=True, default=_uuid)
    workflow_id = Column(String, ForeignKey("workflows.id", ondelete="CASCADE"), nullable=False)
    trigger_node_id = Column(String, ForeignKey("workflow_nodes.id", ondelete="SET NULL"), nullable=True)
    status = Column(SAEnum(RunStatus), default=RunStatus.queued, nullable=False)
    trigger_payload = Column(JSON, nullable=False, default=dict)
    started_at = Column(DateTime, nullable=True)
    finished_at = Column(DateTime, nullable=True)
    duration_ms = Column(Integer, nullable=True)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    workflow = relationship("Workflow", back_populates="runs")
    steps = relationship("RunStep", back_populates="run", cascade="all, delete-orphan")
    logs = relationship("Log", back_populates="run")


class RunStep(Base):
    __tablename__ = "run_steps"

    id = Column(String, primary_key=True, default=_uuid)
    run_id = Column(String, ForeignKey("runs.id", ondelete="CASCADE"), nullable=False)
    node_id = Column(String, ForeignKey("workflow_nodes.id", ondelete="SET NULL"), nullable=True)
    status = Column(SAEnum(StepStatus), default=StepStatus.pending, nullable=False)
    input_data = Column(JSON, nullable=True)
    output_data = Column(JSON, nullable=True)
    error_message = Column(Text, nullable=True)
    attempt = Column(Integer, default=1)
    started_at = Column(DateTime, nullable=True)
    finished_at = Column(DateTime, nullable=True)
    duration_ms = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    run = relationship("Run", back_populates="steps")
    node = relationship("WorkflowNode", back_populates="run_steps")


class Log(Base):
    __tablename__ = "logs"

    id = Column(String, primary_key=True, default=_uuid)
    workflow_id = Column(String, ForeignKey("workflows.id", ondelete="CASCADE"), nullable=False)
    run_id = Column(String, ForeignKey("runs.id", ondelete="SET NULL"), nullable=True)
    level = Column(SAEnum(LogLevel), default=LogLevel.info, nullable=False)
    message = Column(Text, nullable=False)
    context = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    workflow = relationship("Workflow", back_populates="logs")
    run = relationship("Run", back_populates="logs")
