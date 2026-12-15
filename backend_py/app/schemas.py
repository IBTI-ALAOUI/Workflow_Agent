"""
Pydantic schemas — request/response for all API endpoints.
"""
from __future__ import annotations
from typing import Any, Dict, List, Optional
from datetime import datetime
from pydantic import BaseModel, EmailStr, field_validator
import enum


# ── Auth ──────────────────────────────────────────────────────────────────────

class RegisterRequest(BaseModel):
    email: EmailStr
    password: str

    @field_validator("password")
    @classmethod
    def password_min_length(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("Le mot de passe doit contenir au moins 8 caractères")
        return v


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    token: str
    user: UserOut


class UserOut(BaseModel):
    id: str
    email: str
    created_at: datetime

    class Config:
        from_attributes = True


# ── Workflows ─────────────────────────────────────────────────────────────────

class WorkflowCreate(BaseModel):
    name: str
    description: Optional[str] = None


class WorkflowUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    status: Optional[str] = None


class WorkflowOut(BaseModel):
    id: str
    user_id: str
    name: str
    description: Optional[str]
    status: str
    last_run_at: Optional[datetime]
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class WorkflowWithDetails(WorkflowOut):
    nodes: List[NodeOut] = []
    edges: List[EdgeOut] = []


# ── Nodes ─────────────────────────────────────────────────────────────────────

class NodeCreate(BaseModel):
    name: str
    node_type: str
    config: Dict[str, Any] = {}
    credential_id: Optional[str] = None
    is_trigger: bool = False
    enabled: bool = True
    position_x: float = 100.0
    position_y: float = 100.0
    poll_interval_seconds: int = 60


class NodeUpdate(BaseModel):
    name: Optional[str] = None
    config: Optional[Dict[str, Any]] = None
    credential_id: Optional[str] = None
    enabled: Optional[bool] = None
    position_x: Optional[float] = None
    position_y: Optional[float] = None
    poll_interval_seconds: Optional[int] = None


class NodeOut(BaseModel):
    id: str
    workflow_id: str
    name: str
    node_type: str
    config: Dict[str, Any]
    credential_id: Optional[str]
    is_trigger: bool
    enabled: bool
    position_x: float
    position_y: float
    poll_interval_seconds: int
    cursor: Optional[str]
    last_checked_at: Optional[datetime]
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


# ── Edges ─────────────────────────────────────────────────────────────────────

class EdgeCreate(BaseModel):
    source_node_id: str
    target_node_id: str
    condition: Optional[str] = None
    sort_order: int = 0


class EdgeOut(BaseModel):
    id: str
    workflow_id: str
    source_node_id: str
    target_node_id: str
    condition: Optional[str]
    sort_order: int

    class Config:
        from_attributes = True


# ── Save Graph (atomic) ───────────────────────────────────────────────────────

class NodeInGraph(BaseModel):
    id: Optional[str] = None
    name: str
    node_type: str
    config: Dict[str, Any] = {}
    credential_id: Optional[str] = None
    is_trigger: bool = False
    enabled: bool = True
    position_x: float = 100.0
    position_y: float = 100.0
    poll_interval_seconds: int = 60


class EdgeInGraph(BaseModel):
    source_node_id: str   # may be temp ID like "new_0"
    target_node_id: str
    condition: Optional[str] = None
    sort_order: int = 0


class SaveGraphRequest(BaseModel):
    nodes: List[NodeInGraph]
    edges: List[EdgeInGraph]


# ── Credentials ───────────────────────────────────────────────────────────────

class CredentialCreate(BaseModel):
    name: str
    cred_type: str
    data: Dict[str, Any]


class CredentialOut(BaseModel):
    id: str
    user_id: str
    name: str
    cred_type: str
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class GoogleStatusOut(BaseModel):
    id: str
    name: str
    google_email: Optional[str]
    has_refresh_token: bool
    expires_at: str
    is_expired: bool
    updated_at: datetime


# ── Runs ──────────────────────────────────────────────────────────────────────

class RunOut(BaseModel):
    id: str
    workflow_id: str
    trigger_node_id: Optional[str]
    status: str
    trigger_payload: Dict[str, Any]
    started_at: Optional[datetime]
    finished_at: Optional[datetime]
    duration_ms: Optional[int]
    error_message: Optional[str]
    created_at: datetime

    class Config:
        from_attributes = True


class RunStepOut(BaseModel):
    id: str
    run_id: str
    node_id: Optional[str]
    status: str
    input_data: Optional[Dict[str, Any]]
    output_data: Optional[Dict[str, Any]]
    error_message: Optional[str]
    attempt: int
    started_at: Optional[datetime]
    finished_at: Optional[datetime]
    duration_ms: Optional[int]

    class Config:
        from_attributes = True


class RunWithSteps(RunOut):
    steps: List[RunStepOut] = []


# ── Logs ──────────────────────────────────────────────────────────────────────

class LogOut(BaseModel):
    id: str
    workflow_id: str
    run_id: Optional[str]
    level: str
    message: str
    context: Optional[Dict[str, Any]]
    created_at: datetime

    class Config:
        from_attributes = True


# ── Stats ─────────────────────────────────────────────────────────────────────

class RunsPerDay(BaseModel):
    date: str
    success: int
    failed: int


class NodeStat(BaseModel):
    node_id: str
    node_name: str
    total_calls: int
    failed_calls: int
    avg_duration_ms: int


class WorkflowStats(BaseModel):
    period: str
    total_runs: int
    success_runs: int
    failed_runs: int
    success_rate: int
    avg_duration_ms: int
    runs_per_day: List[RunsPerDay]
    node_stats: List[NodeStat]


# ── ML ────────────────────────────────────────────────────────────────────────

class MLPredictRequest(BaseModel):
    features: List[float]


class MLPredictResponse(BaseModel):
    prediction: str
    probability: float
    label: str


# Fix forward refs
WorkflowWithDetails.model_rebuild()
TokenResponse.model_rebuild()
