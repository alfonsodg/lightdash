// Wave 4 (#12-#15) repository extensions over agent_ext.*:
// thread_attachments, scheduled summary delivery state, and MCP runtime fields.
import { toISOString, toNullableISOString } from '../db/rowMappers';
import { AGENT_EXT_TABLES, resolveSchemaName } from '../db/schema';
import type { Wave3QueryClient } from './wave3EvalRepository';

export interface ThreadAttachmentRecord {
    attachmentUuid: string;
    createdAt: string;
    extractedText: string;
    filename: string;
    mimeType: string;
    organizationUuid: string;
    projectUuid: string;
    sizeBytes: number;
    threadUuid: string;
    uploadedBy: string;
}

export interface ScheduledDeliveryTarget {
    channel: string;
    createdBy: string;
    cron: string;
    deliveryStatus: string | null;
    enabled: boolean;
    exploreName: string | null;
    lastDeliveryError: string | null;
    lastRunAt: string | null;
    lastSummary: string | null;
    nextRunAt: string | null;
    organizationUuid: string;
    projectUuid: string;
    prompt: string;
    summaryUuid: string;
    targetUrl: string | null;
    title: string;
}

export interface ExternalMcpRuntimeConfig {
    authHeaderEnv: string | null;
    authMode: string;
    enabled: boolean;
    endpointUrl: string;
    mcpUuid: string;
    name: string;
    projectUuid: string;
}

const mapAttachment = (row: Record<string, unknown>): ThreadAttachmentRecord => ({
    attachmentUuid: String(row.attachment_uuid),
    createdAt: toISOString(row.created_at),
    extractedText: String(row.extracted_text ?? ''),
    filename: String(row.filename),
    mimeType: String(row.mime_type),
    organizationUuid: String(row.organization_uuid),
    projectUuid: String(row.project_uuid),
    sizeBytes: Number(row.size_bytes ?? 0),
    threadUuid: String(row.thread_uuid),
    uploadedBy: String(row.uploaded_by),
});

const mapScheduleDelivery = (
    row: Record<string, unknown>,
): ScheduledDeliveryTarget => ({
    channel: String(row.channel ?? 'in_app'),
    createdBy: String(row.created_by),
    cron: String(row.cron ?? '0 8 * * 1-5'),
    deliveryStatus:
        row.delivery_status === null || row.delivery_status === undefined
            ? null
            : String(row.delivery_status),
    enabled: Boolean(row.enabled),
    exploreName:
        row.explore_name === null || row.explore_name === undefined
            ? null
            : String(row.explore_name),
    lastDeliveryError:
        row.last_delivery_error === null ||
        row.last_delivery_error === undefined
            ? null
            : String(row.last_delivery_error),
    lastRunAt: toNullableISOString(row.last_run_at),
    lastSummary:
        row.last_summary === null || row.last_summary === undefined
            ? null
            : String(row.last_summary),
    nextRunAt: toNullableISOString(row.next_run_at),
    organizationUuid: String(row.organization_uuid),
    projectUuid: String(row.project_uuid),
    prompt: String(row.prompt),
    summaryUuid: String(row.summary_uuid),
    targetUrl:
        row.target_url === null || row.target_url === undefined
            ? null
            : String(row.target_url),
    title: String(row.title),
});

const mapMcpRuntime = (
    row: Record<string, unknown>,
): ExternalMcpRuntimeConfig => ({
    authHeaderEnv:
        row.auth_header_env === null || row.auth_header_env === undefined
            ? null
            : String(row.auth_header_env),
    authMode: String(row.auth_mode ?? 'none'),
    enabled: Boolean(row.enabled),
    endpointUrl: String(row.endpoint_url),
    mcpUuid: String(row.mcp_uuid),
    name: String(row.name),
    projectUuid: String(row.project_uuid),
});

export interface Wave4Store {
    createThreadAttachment(input: {
        extractedText: string;
        filename: string;
        mimeType: string;
        organizationUuid: string;
        projectUuid: string;
        sizeBytes: number;
        threadUuid: string;
        uploadedBy: string;
    }): Promise<ThreadAttachmentRecord>;
    deleteThreadAttachment(
        projectUuid: string,
        threadUuid: string,
        attachmentUuid: string,
    ): Promise<boolean>;
    getScheduledDeliveryTarget(
        projectUuid: string,
        summaryUuid: string,
    ): Promise<ScheduledDeliveryTarget | null>;
    listEnabledExternalMcps(
        projectUuid: string,
    ): Promise<ExternalMcpRuntimeConfig[]>;
    listEnabledScheduledDeliveries(): Promise<ScheduledDeliveryTarget[]>;
    listThreadAttachments(
        projectUuid: string,
        threadUuid: string,
    ): Promise<ThreadAttachmentRecord[]>;
    recordScheduledDeliveryStatus(input: {
        deliveryStatus: string;
        lastDeliveryError?: string | null;
        nextRunAt?: string | null;
        projectUuid: string;
        summaryUuid: string;
    }): Promise<void>;
    updateExternalMcpRuntimeAuth(
        projectUuid: string,
        mcpUuid: string,
        authHeaderEnv: string | null,
    ): Promise<void>;
    updateScheduledTargetUrl(
        projectUuid: string,
        summaryUuid: string,
        targetUrl: string | null,
    ): Promise<void>;
}

/**
 * Creates a Wave 4 repository for thread attachments, scheduled delivery metadata,
 * and external MCP runtime credentials (`auth_header_env`).
 */
export function createWave4Store(
    client: Wave3QueryClient,
    schema?: string,
): Wave4Store {
    const s = resolveSchemaName(schema);

    return {
        async listThreadAttachments(projectUuid, threadUuid) {
            const { rows } = await client.query(
                `SELECT attachment_uuid, thread_uuid, organization_uuid, project_uuid,
                        uploaded_by, filename, mime_type, size_bytes, extracted_text, created_at
                 FROM "${s}"."${AGENT_EXT_TABLES.threadAttachments}"
                 WHERE project_uuid = $1 AND thread_uuid = $2
                 ORDER BY created_at DESC
                 LIMIT 10`,
                [projectUuid, threadUuid],
            );
            return rows.map(mapAttachment);
        },

        async createThreadAttachment(input) {
            const { rows } = await client.query(
                `INSERT INTO "${s}"."${AGENT_EXT_TABLES.threadAttachments}"
                    (thread_uuid, organization_uuid, project_uuid, uploaded_by,
                     filename, mime_type, size_bytes, extracted_text)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 RETURNING attachment_uuid, thread_uuid, organization_uuid, project_uuid,
                           uploaded_by, filename, mime_type, size_bytes, extracted_text, created_at`,
                [
                    input.threadUuid,
                    input.organizationUuid,
                    input.projectUuid,
                    input.uploadedBy,
                    input.filename.slice(0, 200),
                    input.mimeType.slice(0, 100),
                    input.sizeBytes,
                    input.extractedText.slice(0, 24_000),
                ],
            );
            return mapAttachment(rows[0]);
        },

        async deleteThreadAttachment(projectUuid, threadUuid, attachmentUuid) {
            const { rows } = await client.query(
                `DELETE FROM "${s}"."${AGENT_EXT_TABLES.threadAttachments}"
                 WHERE project_uuid = $1 AND thread_uuid = $2 AND attachment_uuid = $3
                 RETURNING attachment_uuid`,
                [projectUuid, threadUuid, attachmentUuid],
            );
            return rows.length > 0;
        },

        async listEnabledExternalMcps(projectUuid) {
            const { rows } = await client.query(
                `SELECT mcp_uuid, project_uuid, name, endpoint_url, auth_mode,
                        auth_header_env, enabled
                 FROM "${s}"."${AGENT_EXT_TABLES.externalMcps}"
                 WHERE project_uuid = $1 AND enabled = true
                 ORDER BY name ASC`,
                [projectUuid],
            );
            return rows.map(mapMcpRuntime);
        },

        async updateExternalMcpRuntimeAuth(projectUuid, mcpUuid, authHeaderEnv) {
            await client.query(
                `UPDATE "${s}"."${AGENT_EXT_TABLES.externalMcps}"
                 SET auth_header_env = $3, updated_at = now()
                 WHERE project_uuid = $1 AND mcp_uuid = $2`,
                [projectUuid, mcpUuid, authHeaderEnv],
            );
        },

        async listEnabledScheduledDeliveries() {
            const { rows } = await client.query(
                `SELECT summary_uuid, organization_uuid, project_uuid, title, explore_name,
                        prompt, cron, channel, target_url, delivery_status,
                        last_delivery_error, last_run_at, last_summary, next_run_at,
                        enabled, created_by
                 FROM "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}"
                 WHERE enabled = true`,
            );
            return rows.map(mapScheduleDelivery);
        },

        async getScheduledDeliveryTarget(projectUuid, summaryUuid) {
            const { rows } = await client.query(
                `SELECT summary_uuid, organization_uuid, project_uuid, title, explore_name,
                        prompt, cron, channel, target_url, delivery_status,
                        last_delivery_error, last_run_at, last_summary, next_run_at,
                        enabled, created_by
                 FROM "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}"
                 WHERE project_uuid = $1 AND summary_uuid = $2`,
                [projectUuid, summaryUuid],
            );
            return rows.length > 0 ? mapScheduleDelivery(rows[0]) : null;
        },

        async updateScheduledTargetUrl(projectUuid, summaryUuid, targetUrl) {
            await client.query(
                `UPDATE "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}"
                 SET target_url = $3, updated_at = now()
                 WHERE project_uuid = $1 AND summary_uuid = $2`,
                [projectUuid, summaryUuid, targetUrl],
            );
        },

        async recordScheduledDeliveryStatus(input) {
            await client.query(
                `UPDATE "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}"
                 SET delivery_status = $3,
                     last_delivery_error = $4,
                     next_run_at = $5,
                     updated_at = now()
                 WHERE project_uuid = $1 AND summary_uuid = $2`,
                [
                    input.projectUuid,
                    input.summaryUuid,
                    input.deliveryStatus,
                    input.lastDeliveryError ?? null,
                    input.nextRunAt ?? null,
                ],
            );
        },
    };
}
