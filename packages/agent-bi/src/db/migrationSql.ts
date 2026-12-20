import {
    AGENT_EXT_MIGRATION_VERSION,
    AGENT_EXT_TABLES,
    CATALOG_EMBEDDING_DIMENSIONS,
    resolveSchemaName,
} from './schema';
import {
    buildWave3ForwardStatements,
    buildWave3RollbackStatements,
} from './wave3MigrationSql';
import {
    buildWave4ForwardStatements,
    buildWave4RollbackStatements,
} from './wave4MigrationSql';

// Forward + rollback SQL for the isolated extension schema. Every statement
// is idempotent so a partial run can be safely retried.
export function buildForwardStatements(schema?: string): string[] {
    const s = resolveSchemaName(schema);
    return [
        `SET LOCAL lock_timeout = '60s'`,
        `CREATE SCHEMA IF NOT EXISTS "${s}"`,
        `CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`,
        `CREATE EXTENSION IF NOT EXISTS "vector"`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.migrations}" (
    version text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.threads}" (
    thread_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_uuid uuid NOT NULL,
    created_by uuid,
    title text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS threads_organization_uuid_idx ON "${s}"."${AGENT_EXT_TABLES.threads}" (organization_uuid)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.messages}" (
    message_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    thread_uuid uuid NOT NULL REFERENCES "${s}"."${AGENT_EXT_TABLES.threads}" (thread_uuid) ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('user', 'assistant', 'system', 'tool')),
    content text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS messages_thread_uuid_idx ON "${s}"."${AGENT_EXT_TABLES.messages}" (thread_uuid)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.skills}" (
    skill_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    slug text NOT NULL UNIQUE,
    version text NOT NULL DEFAULT '1',
    manifest jsonb NOT NULL DEFAULT '{}'::jsonb,
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.auditLogs}" (
    audit_log_id bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    actor_uuid uuid,
    action text NOT NULL,
    entity_type text NOT NULL DEFAULT '',
    entity_uuid uuid,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON "${s}"."${AGENT_EXT_TABLES.auditLogs}" (entity_type, entity_uuid)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.catalogIndex}" (
    catalog_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_uuid uuid NOT NULL,
    resource_type text NOT NULL,
    resource_uuid uuid NOT NULL,
    content text NOT NULL DEFAULT '',
    explore_name text,
    table_name text,
    field_name text,
    field_kind text,
    embedding vector(${CATALOG_EMBEDDING_DIMENSIONS}),
    document tsvector,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (project_uuid, resource_type, resource_uuid)
)`,
        `CREATE INDEX IF NOT EXISTS catalog_index_embedding_idx ON "${s}"."${AGENT_EXT_TABLES.catalogIndex}" USING hnsw (embedding vector_cosine_ops)`,
        `CREATE INDEX IF NOT EXISTS catalog_index_document_idx ON "${s}"."${AGENT_EXT_TABLES.catalogIndex}" USING gin (document)`,
        `CREATE INDEX IF NOT EXISTS catalog_index_project_idx ON "${s}"."${AGENT_EXT_TABLES.catalogIndex}" (project_uuid)`,
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.catalogIndex}" ADD COLUMN IF NOT EXISTS explore_name text`,
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.catalogIndex}" ADD COLUMN IF NOT EXISTS table_name text`,
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.catalogIndex}" ADD COLUMN IF NOT EXISTS field_name text`,
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.catalogIndex}" ADD COLUMN IF NOT EXISTS field_kind text`,
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.threads}" ADD COLUMN IF NOT EXISTS project_uuid uuid`,
        `CREATE INDEX IF NOT EXISTS threads_project_uuid_idx ON "${s}"."${AGENT_EXT_TABLES.threads}" (project_uuid)`,
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.skills}" ADD COLUMN IF NOT EXISTS project_uuid uuid`,
        `CREATE INDEX IF NOT EXISTS skills_project_uuid_idx ON "${s}"."${AGENT_EXT_TABLES.skills}" (project_uuid)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.viewConfigs}" (
    config_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    scope text NOT NULL,
    config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_by uuid,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (project_uuid, scope)
)`,
        `CREATE INDEX IF NOT EXISTS view_configs_project_idx ON "${s}"."${AGENT_EXT_TABLES.viewConfigs}" (project_uuid)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.templates}" (
    template_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    created_by uuid NOT NULL,
    visibility text NOT NULL CHECK (visibility IN ('personal', 'project')) DEFAULT 'personal',
    title text NOT NULL,
    category text NOT NULL DEFAULT 'mine',
    badge text NOT NULL DEFAULT 'Personal',
    description text NOT NULL DEFAULT '',
    tags jsonb NOT NULL DEFAULT '[]'::jsonb,
    spec_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS templates_project_idx ON "${s}"."${AGENT_EXT_TABLES.templates}" (project_uuid)`,
        `CREATE INDEX IF NOT EXISTS templates_creator_idx ON "${s}"."${AGENT_EXT_TABLES.templates}" (created_by)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.templateFavorites}" (
    user_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    template_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_uuid, project_uuid, template_id)
)`,
        `CREATE INDEX IF NOT EXISTS template_favorites_project_user_idx ON "${s}"."${AGENT_EXT_TABLES.templateFavorites}" (project_uuid, user_uuid)`,
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.threads}" ADD COLUMN IF NOT EXISTS pinned_at timestamptz`,
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.messages}" ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.messageFeedback}" (
    message_uuid uuid NOT NULL REFERENCES "${s}"."${AGENT_EXT_TABLES.messages}" (message_uuid) ON DELETE CASCADE,
    user_uuid uuid NOT NULL,
    rating text NOT NULL CHECK (rating IN ('up', 'down')),
    comment text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (message_uuid, user_uuid)
)`,
        `CREATE INDEX IF NOT EXISTS message_feedback_message_idx ON "${s}"."${AGENT_EXT_TABLES.messageFeedback}" (message_uuid)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.verifiedAnswers}" (
    verified_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    question text NOT NULL,
    explore_name text,
    metric_query_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    compiled_sql text,
    chart_config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    answer_summary text NOT NULL DEFAULT '',
    verified_by uuid NOT NULL,
    document tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(question, '') || ' ' || coalesce(explore_name, '') || ' ' || coalesce(answer_summary, ''))) STORED,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS verified_answers_project_idx ON "${s}"."${AGENT_EXT_TABLES.verifiedAnswers}" (project_uuid)`,
        `CREATE INDEX IF NOT EXISTS verified_answers_document_idx ON "${s}"."${AGENT_EXT_TABLES.verifiedAnswers}" USING gin (document)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.agents}" (
    agent_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    slug text NOT NULL,
    name text NOT NULL,
    description text NOT NULL DEFAULT '',
    instructions text NOT NULL DEFAULT '',
    allowed_explores jsonb NOT NULL DEFAULT '[]'::jsonb,
    is_default boolean NOT NULL DEFAULT false,
    version integer NOT NULL DEFAULT 1,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (project_uuid, slug)
)`,
        `CREATE INDEX IF NOT EXISTS agents_project_idx ON "${s}"."${AGENT_EXT_TABLES.agents}" (project_uuid)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.agentInstructionVersions}" (
    version_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    agent_uuid uuid NOT NULL REFERENCES "${s}"."${AGENT_EXT_TABLES.agents}" (agent_uuid) ON DELETE CASCADE,
    version integer NOT NULL,
    instructions text NOT NULL DEFAULT '',
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (agent_uuid, version)
)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.threadShares}" (
    share_token text PRIMARY KEY,
    thread_uuid uuid NOT NULL REFERENCES "${s}"."${AGENT_EXT_TABLES.threads}" (thread_uuid) ON DELETE CASCADE,
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz
)`,
        `CREATE INDEX IF NOT EXISTS thread_shares_thread_idx ON "${s}"."${AGENT_EXT_TABLES.threadShares}" (thread_uuid)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.usageLogs}" (
    usage_id bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    thread_uuid uuid,
    user_uuid uuid,
    model text NOT NULL DEFAULT '',
    prompt_tokens integer NOT NULL DEFAULT 0,
    completion_tokens integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS usage_logs_org_idx ON "${s}"."${AGENT_EXT_TABLES.usageLogs}" (organization_uuid, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.orgSettings}" (
    organization_uuid uuid PRIMARY KEY,
    capability_toggles jsonb NOT NULL DEFAULT '{}'::jsonb,
    default_model text,
    llm_endpoint text,
    updated_by uuid,
    updated_at timestamptz NOT NULL DEFAULT now()
)`,
        ...buildWave3ForwardStatements(s),
        ...buildWave4ForwardStatements(s),
        `INSERT INTO "${s}"."${AGENT_EXT_TABLES.migrations}" (version) VALUES ('${AGENT_EXT_MIGRATION_VERSION}') ON CONFLICT (version) DO NOTHING`,
    ];
}

// Real reversal: removes this version's tables and ledger row, and keeps the
// schema and extensions because later versions may still need them.
export function buildRollbackStatements(schema?: string): string[] {
    const s = resolveSchemaName(schema);
    return [
        `SET LOCAL lock_timeout = '60s'`,
        `DELETE FROM "${s}"."${AGENT_EXT_TABLES.migrations}" WHERE version = '${AGENT_EXT_MIGRATION_VERSION}'`,
        ...buildWave4RollbackStatements(s),
        ...buildWave3RollbackStatements(s),
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.orgSettings}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.usageLogs}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.threadShares}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.agentInstructionVersions}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.agents}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.verifiedAnswers}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.messageFeedback}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.templateFavorites}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.templates}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.viewConfigs}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.catalogIndex}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.auditLogs}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.skills}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.messages}"`,
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.threads}"`,
    ];
}
