-- Migration 005: Ambient Digests & Continuous Evaluation Telemetry (v4 & v5)

CREATE TABLE IF NOT EXISTS ambient_digests (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES teams(id),
    week_id TEXT NOT NULL UNIQUE,
    digest_markdown TEXT NOT NULL,
    sources_cited TEXT[] NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'DRAFT',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS eval_metrics (
    id SERIAL PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES teams(id),
    eval_suite TEXT NOT NULL,
    recall_at_k NUMERIC,
    citation_faithfulness NUMERIC,
    pass_at_k NUMERIC,
    latency_p95_ms INT,
    recorded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
