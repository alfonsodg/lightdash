import { AGENT_EXT_TABLES } from './schema';

/**
 * Generates idempotent Wave 4 forward DDL statements:
 * - thread_attachments (#15)
 * - external_mcps.auth_header_env (#12)
 * - scheduled_summaries target_url, delivery_status, last_delivery_error, next_run_at (#13)
 */
export function buildWave4ForwardStatements(s: string): string[] {
    return [
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.externalMcps}" ADD COLUMN IF NOT EXISTS auth_header_env text`,
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}" ADD COLUMN IF NOT EXISTS target_url text`,
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}" ADD COLUMN IF NOT EXISTS delivery_status text`,
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}" ADD COLUMN IF NOT EXISTS last_delivery_error text`,
        `ALTER TABLE "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}" ADD COLUMN IF NOT EXISTS next_run_at timestamptz`,
        `CREATE TABLE IF NOT EXISTS "${s}"."${AGENT_EXT_TABLES.threadAttachments}" (
    attachment_uuid uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    thread_uuid uuid NOT NULL REFERENCES "${s}"."${AGENT_EXT_TABLES.threads}" (thread_uuid) ON DELETE CASCADE,
    organization_uuid uuid NOT NULL,
    project_uuid uuid NOT NULL,
    uploaded_by uuid NOT NULL,
    filename text NOT NULL,
    mime_type text NOT NULL,
    size_bytes integer NOT NULL DEFAULT 0,
    extracted_text text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
)`,
        `CREATE INDEX IF NOT EXISTS thread_attachments_thread_idx ON "${s}"."${AGENT_EXT_TABLES.threadAttachments}" (thread_uuid, created_at DESC)`,
    ];
}

/**
 * Generates reverse-order Wave 4 table drops for migration rollback.
 */
export function buildWave4RollbackStatements(s: string): string[] {
    return [
        `DROP TABLE IF EXISTS "${s}"."${AGENT_EXT_TABLES.threadAttachments}"`,
    ];
}
