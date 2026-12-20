import { AGENT_EXT_TABLES } from './schema';

/**
 * Generates idempotent Wave 3 forward DDL statements for evals, distilled
 * memory, knowledge docs, deep research, scheduled summaries, and external MCPs.
 */
export function buildWave3ForwardStatements(s: string): string[] {
    return [
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.evals}" (
    eval_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    title text NOT NULL,
    description text NOT NULL DEFAULT '',
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS evals_project_idx ON "${s}"."${AGENT_EXT_TABLES.evals}" (project_uuid)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.evalPrompts}" (
    prompt_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    eval_uuid uuid NOT NULL REFERENCES "${s}"."${AGENT_EXT_TABLES.evals}" (eval_uuid) ON DELETE CASCADE,
    prompt text NOT NULL,
    expected_sql text,
    expected_answer text,
    created_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS eval_prompts_eval_idx ON "${s}"."${AGENT_EXT_TABLES.evalPrompts}" (eval_uuid)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.evalRuns}" (
    run_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    eval_uuid uuid NOT NULL REFERENCES "${s}"."${AGENT_EXT_TABLES.evals}" (eval_uuid) ON DELETE CASCADE,
    model text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'running',
    total_count integer NOT NULL DEFAULT 0,
    passed_count integer NOT NULL DEFAULT 0,
    avg_score numeric NOT NULL DEFAULT 0,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz
)`,
        `CREATE INDEX IF NOT EXISTS eval_runs_eval_idx ON "${s}"."${AGENT_EXT_TABLES.evalRuns}" (eval_uuid, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.evalResults}" (
    result_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    run_uuid uuid NOT NULL REFERENCES "${s}"."${AGENT_EXT_TABLES.evalRuns}" (run_uuid) ON DELETE CASCADE,
    prompt_uuid uuid NOT NULL,
    actual_answer text NOT NULL DEFAULT '',
    actual_sql text,
    score numeric NOT NULL DEFAULT 0,
    passed boolean NOT NULL DEFAULT false,
    judge_reason text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS eval_results_run_idx ON "${s}"."${AGENT_EXT_TABLES.evalResults}" (run_uuid)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.memories}" (
    memory_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    user_uuid uuid,
    scope text NOT NULL CHECK (scope IN ('user', 'project')),
    content text NOT NULL,
    source_thread_uuid uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS memories_project_scope_idx ON "${s}"."${AGENT_EXT_TABLES.memories}" (project_uuid, scope)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.knowledgeDocs}" (
    doc_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    title text NOT NULL,
    mime_type text NOT NULL DEFAULT 'text/markdown',
    content text NOT NULL DEFAULT '',
    always_include boolean NOT NULL DEFAULT false,
    document tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(content, ''))) STORED,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS knowledge_docs_project_idx ON "${s}"."${AGENT_EXT_TABLES.knowledgeDocs}" (project_uuid)`,
        `CREATE INDEX IF NOT EXISTS knowledge_docs_fts_idx ON "${s}"."${AGENT_EXT_TABLES.knowledgeDocs}" USING gin (document)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.researchRuns}" (
    research_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    question text NOT NULL,
    plan jsonb NOT NULL DEFAULT '[]'::jsonb,
    findings jsonb NOT NULL DEFAULT '[]'::jsonb,
    report_markdown text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'completed',
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz
)`,
        `CREATE INDEX IF NOT EXISTS research_runs_project_idx ON "${s}"."${AGENT_EXT_TABLES.researchRuns}" (project_uuid, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}" (
    summary_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    title text NOT NULL,
    explore_name text,
    prompt text NOT NULL,
    cron text NOT NULL DEFAULT '0 8 * * 1-5',
    channel text NOT NULL DEFAULT 'in_app',
    last_run_at timestamptz,
    last_summary text,
    enabled boolean NOT NULL DEFAULT true,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS scheduled_summaries_project_idx ON "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}" (project_uuid)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.externalMcps}" (
    mcp_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    name text NOT NULL,
    endpoint_url text NOT NULL,
    auth_mode text NOT NULL DEFAULT 'none',
    enabled boolean NOT NULL DEFAULT true,
    last_checked_at timestamptz,
    last_status text,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (project_uuid, name)
)`,
    ];
}

/**
 * Generates reverse-order Wave 3 table drops for migration rollback.
 */
export function buildWave3RollbackStatements(s: string): string[] {
    return [
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.externalMcps}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.researchRuns}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.knowledgeDocs}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.memories}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.evalResults}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.evalRuns}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.evalPrompts}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.evals}"`,
    ];
}
