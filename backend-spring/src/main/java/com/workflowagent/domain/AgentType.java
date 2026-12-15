package com.workflowagent.domain;

/** Valeurs identiques à l'enum PostgreSQL créée par Prisma. */
public enum AgentType {
    llm, http_request, send_telegram, send_email, condition, transform, sheets_append, set_data, ml_prediction;

    /** Un step « agent » appelle un LLM ; tous les autres types sont des « actions ». */
    public String kind() {
        return this == llm ? "agent" : "action";
    }
}
