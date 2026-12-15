// ─── Enums ───────────────────────────────────────────────────────────────────

export type WorkflowStatus = 'draft' | 'active' | 'paused';
export type TriggerType = 'telegram' | 'email_imap' | 'webhook' | 'schedule' | 'gmail' | 'google_sheets';
export type AgentType = 'llm' | 'http_request' | 'send_telegram' | 'send_email' | 'condition' | 'transform' | 'sheets_append' | 'set_data' | 'ml_prediction';
export type CredentialType = 'telegram' | 'imap' | 'llm' | 'http' | 'smtp' | 'google_oauth';
export type RunStatus = 'queued' | 'running' | 'success' | 'failed' | 'partial';
export type StepStatus = 'pending' | 'running' | 'success' | 'failed' | 'skipped';
export type LogLevel = 'info' | 'warn' | 'error';
export type SourceType = 'trigger' | 'agent';

// ─── Entities ────────────────────────────────────────────────────────────────

export interface User {
    id: string;
    email: string;
    created_at: string;
    updated_at: string;
}

export interface Workflow {
    id: string;
    user_id: string;
    name: string;
    description: string | null;
    status: WorkflowStatus;
    last_run_at: string | null;
    created_at: string;
    updated_at: string;
}

export interface Credential {
    id: string;
    user_id: string;
    name: string;
    type: CredentialType;
    // encrypted_data jamais renvoyé au frontend
    created_at: string;
    updated_at: string;
}

export interface Trigger {
    id: string;
    workflow_id: string;
    name: string;
    type: TriggerType;
    config: Record<string, unknown>;
    credential_id: string | null;
    enabled: boolean;
    poll_interval_seconds: number;
    last_checked_at: string | null;
    cursor: string | null;
    position_x: number;
    position_y: number;
    created_at: string;
    updated_at: string;
}

export interface Agent {
    id: string;
    workflow_id: string;
    name: string;
    type: AgentType;
    instructions: string | null;
    config: Record<string, unknown>;
    credential_id: string | null;
    input_template: string | null;
    schema_output: Record<string, unknown> | null; // JSON Schema de sortie
    timeout_seconds: number;
    max_retries: number;
    enabled: boolean;
    position_x: number;
    position_y: number;
    created_at: string;
    updated_at: string;
}

export interface Edge {
    id: string;
    workflow_id: string;
    source_type: SourceType;
    source_id: string;
    target_agent_id: string;
    condition: string | null;
    sort_order: number;
    created_at: string;
    updated_at: string;
}

export interface Run {
    id: string;
    workflow_id: string;
    trigger_id: string;
    status: RunStatus;
    trigger_payload: Record<string, unknown>;
    started_at: string | null;
    finished_at: string | null;
    duration_ms: number | null;
    error_message: string | null;
    created_at: string;
    updated_at: string;
}

export interface RunStep {
    id: string;
    run_id: string;
    agent_id: string;
    status: StepStatus;
    input: Record<string, unknown> | null;
    output: Record<string, unknown> | null;
    error_message: string | null;
    attempt: number;
    started_at: string | null;
    finished_at: string | null;
    duration_ms: number | null;
    created_at: string;
    updated_at: string;
}

export interface Log {
    id: string;
    run_id: string | null;
    workflow_id: string;
    level: LogLevel;
    message: string;
    context: Record<string, unknown> | null;
    created_at: string;
}

// ─── API Response types ───────────────────────────────────────────────────────

export interface WorkflowWithDetails extends Workflow {
    triggers: Trigger[];
    agents: Agent[];
    edges: Edge[];
}

export interface ApiError {
    code: string;
    message: string;
    details?: unknown;
}

export interface PaginatedResponse<T> {
    data: T[];
    total: number;
    page: number;
    pageSize: number;
}

// ─── SSE event types ──────────────────────────────────────────────────────────

export type SSEEvent =
    | { type: 'log'; data: Log }
    | { type: 'run_update'; data: Pick<Run, 'id' | 'status' | 'finished_at' | 'duration_ms'> }
    | { type: 'step_update'; data: Pick<RunStep, 'id' | 'run_id' | 'agent_id' | 'status'> };

// ─── Monitoring ───────────────────────────────────────────────────────────────

export interface WorkflowStats {
    period: '24h' | '7d' | '30d';
    total_runs: number;
    success_runs: number;
    failed_runs: number;
    success_rate: number;
    avg_duration_ms: number;
    runs_per_day: { date: string; success: number; failed: number }[];
    agent_stats: {
        agent_id: string;
        agent_name: string;
        total_calls: number;
        failed_calls: number;
        avg_duration_ms: number;
    }[];
    /** Dernières erreurs (étape en échec ou erreur globale d'exécution), les plus récentes d'abord. */
    recent_errors?: {
        run_id: string;
        agent_name: string | null;
        message: string;
        at: string;
    }[];
}

/** Indicateurs d'un workflow pour la page d'accueil (GET /monitoring/global). */
export interface WorkflowGlobalStat {
    id: string;
    name: string;
    status: WorkflowStatus;
    last_run_at: string | null;
    total_runs: number;
    success_runs: number;
    failed_runs: number;
    success_rate: number;
    avg_duration_ms: number;
}
