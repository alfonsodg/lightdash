// Governance, thread sharing/cloning, token usage, and org settings repository
// over agent_ext.* tables.
import crypto from 'crypto';
import { toISOString } from '../db/rowMappers';

export interface GovernanceQueryClient {
    query(
        text: string,
        params?: unknown[],
    ): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface ThreadShareRecord {
    createdAt: string;
    createdBy: string;
    organizationUuid: string;
    projectUuid: string;
    revokedAt: string | null;
    shareToken: string;
    threadUuid: string;
}

export interface UsageSummaryRecord {
    completionTokens: number;
    model: string;
    promptTokens: number;
    turns: number;
}

export interface OrgGovernanceSettings {
    capabilityToggles: Record<string, boolean>;
    defaultModel: string | null;
    llmEndpoint: string | null;
    organizationUuid: string;
    updatedAt: string;
    updatedBy: string | null;
}

export interface AuditLogViewRecord {
    action: string;
    actorUuid: string | null;
    auditLogId: number;
    createdAt: string;
    entityType: string;
    entityUuid: string | null;
    metadata: Record<string, unknown>;
}

export interface AdminFeedbackViewRecord {
    comment: string;
    createdAt: string;
    messageContent: string;
    messageUuid: string;
    rating: 'down' | 'up';
    threadTitle: string;
    threadUuid: string;
    userUuid: string;
}

const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};

/** Creates a governance repository for thread shares, cloning, usage, audit, and org settings. */
export const createGovernanceStore = (db: GovernanceQueryClient) => ({
    /** Creates a shareable token link for an accessible thread. */
    createThreadShare: async (input: {
        createdBy: string;
        organizationUuid: string;
        projectUuid: string;
        threadUuid: string;
    }): Promise<ThreadShareRecord> => {
        const token = crypto.randomBytes(16).toString('hex');
        const { rows } = await db.query(
            `INSERT INTO "agent_ext"."thread_shares" (share_token, thread_uuid, organization_uuid, project_uuid, created_by)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING share_token, thread_uuid, organization_uuid, project_uuid, created_by, created_at, revoked_at`,
            [
                token,
                input.threadUuid,
                input.organizationUuid,
                input.projectUuid,
                input.createdBy,
            ],
        );
        const row = rows[0] ?? {};
        return {
            createdAt: toISOString(row.created_at),
            createdBy: String(row.created_by ?? ''),
            organizationUuid: String(row.organization_uuid ?? ''),
            projectUuid: String(row.project_uuid ?? ''),
            revokedAt: row.revoked_at ? toISOString(row.revoked_at) : null,
            shareToken: String(row.share_token ?? token),
            threadUuid: String(row.thread_uuid ?? ''),
        };
    },
    /** Revokes an active thread share link. */
    revokeThreadShare: async (
        organizationUuid: string,
        shareToken: string,
    ): Promise<boolean> => {
        const { rows } = await db.query(
            `UPDATE "agent_ext"."thread_shares" SET revoked_at = now() WHERE organization_uuid = $1 AND share_token = $2 AND revoked_at IS NULL RETURNING share_token`,
            [organizationUuid, shareToken],
        );
        return rows.length > 0;
    },
    /** Loads a shared thread snapshot if the token is valid and not revoked. */
    getSharedThread: async (
        organizationUuid: string,
        shareToken: string,
    ): Promise<{
        messages: Array<{
            content: string;
            createdAt: string;
            messageUuid: string;
            metadata?: Record<string, unknown>;
            role: string;
        }>;
        projectUuid: string;
        threadUuid: string;
        title: string;
    } | null> => {
        const shareRes = await db.query(
            `SELECT s.thread_uuid, s.project_uuid, t.title
             FROM "agent_ext"."thread_shares" s
             INNER JOIN "agent_ext"."threads" t ON t.thread_uuid = s.thread_uuid
             WHERE s.organization_uuid = $1 AND s.share_token = $2 AND s.revoked_at IS NULL`,
            [organizationUuid, shareToken],
        );
        const shareRow = shareRes.rows[0];
        if (!shareRow) return null;
        const threadUuid = String(shareRow.thread_uuid);
        const msgRes = await db.query(
            `SELECT message_uuid, role, content, metadata, created_at FROM "agent_ext"."messages" WHERE thread_uuid = $1 ORDER BY created_at ASC`,
            [threadUuid],
        );
        return {
            messages: msgRes.rows.map((r) => ({
                content: String(r.content ?? ''),
                createdAt: toISOString(r.created_at),
                messageUuid: String(r.message_uuid ?? ''),
                metadata: asRecord(r.metadata),
                role: String(r.role ?? 'assistant'),
            })),
            projectUuid: String(shareRow.project_uuid ?? ''),
            threadUuid,
            title: String(shareRow.title ?? ''),
        };
    },
    /** Persists token usage for a completed agent turn. */
    recordUsage: async (input: {
        completionTokens: number;
        model: string;
        organizationUuid: string;
        projectUuid: string;
        promptTokens: number;
        threadUuid?: string;
        userUuid?: string;
    }): Promise<void> => {
        await db.query(
            `INSERT INTO "agent_ext"."usage_logs" (organization_uuid, project_uuid, thread_uuid, user_uuid, model, prompt_tokens, completion_tokens)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
                input.organizationUuid,
                input.projectUuid,
                input.threadUuid ?? null,
                input.userUuid ?? null,
                input.model.slice(0, 120),
                Math.max(0, Math.round(input.promptTokens)),
                Math.max(0, Math.round(input.completionTokens)),
            ],
        );
    },
    /** Aggregates token usage by model for an organization. */
    getUsageSummary: async (
        organizationUuid: string,
    ): Promise<UsageSummaryRecord[]> => {
        const { rows } = await db.query(
            `SELECT model, COUNT(*)::int AS turns, COALESCE(SUM(prompt_tokens), 0)::int AS prompt_tokens, COALESCE(SUM(completion_tokens), 0)::int AS completion_tokens
             FROM "agent_ext"."usage_logs"
             WHERE organization_uuid = $1
             GROUP BY model
             ORDER BY turns DESC`,
            [organizationUuid],
        );
        return rows.map((r) => ({
            completionTokens: Number(r.completion_tokens ?? 0),
            model: String(r.model ?? 'default'),
            promptTokens: Number(r.prompt_tokens ?? 0),
            turns: Number(r.turns ?? 0),
        }));
    },
    /** Lists recent audit log entries for org admins. */
    listAuditLogs: async (limit = 100): Promise<AuditLogViewRecord[]> => {
        const { rows } = await db.query(
            `SELECT audit_log_id, actor_uuid, action, entity_type, entity_uuid, metadata, created_at
             FROM "agent_ext"."audit_logs"
             ORDER BY created_at DESC
             LIMIT $1`,
            [Math.min(Math.max(limit, 1), 250)],
        );
        return rows.map((r) => ({
            action: String(r.action ?? ''),
            actorUuid: typeof r.actor_uuid === 'string' ? r.actor_uuid : null,
            auditLogId: Number(r.audit_log_id ?? 0),
            createdAt: toISOString(r.created_at),
            entityType: String(r.entity_type ?? ''),
            entityUuid:
                typeof r.entity_uuid === 'string' ? r.entity_uuid : null,
            metadata: asRecord(r.metadata),
        }));
    },
    /** Lists recent thumbs-up/down feedback entries across a project for admins. */
    listProjectFeedback: async (
        organizationUuid: string,
        projectUuid: string,
        limit = 100,
    ): Promise<AdminFeedbackViewRecord[]> => {
        const { rows } = await db.query(
            `SELECT f.message_uuid, f.user_uuid, f.rating, f.comment, f.created_at, m.content AS message_content, t.thread_uuid, t.title AS thread_title
             FROM "agent_ext"."message_feedback" f
             INNER JOIN "agent_ext"."messages" m ON m.message_uuid = f.message_uuid
             INNER JOIN "agent_ext"."threads" t ON t.thread_uuid = m.thread_uuid
             WHERE t.organization_uuid = $1 AND t.project_uuid = $2
             ORDER BY f.updated_at DESC
             LIMIT $3`,
            [organizationUuid, projectUuid, Math.min(Math.max(limit, 1), 200)],
        );
        return rows.map((r) => ({
            comment: String(r.comment ?? ''),
            createdAt: toISOString(r.created_at),
            messageContent: String(r.message_content ?? '').slice(0, 240),
            messageUuid: String(r.message_uuid ?? ''),
            rating: r.rating === 'down' ? 'down' : 'up',
            threadTitle: String(r.thread_title ?? ''),
            threadUuid: String(r.thread_uuid ?? ''),
            userUuid: String(r.user_uuid ?? ''),
        }));
    },
    /** Loads persisted org governance settings (capability toggles, default model). */
    getOrgSettings: async (
        organizationUuid: string,
    ): Promise<OrgGovernanceSettings | null> => {
        const { rows } = await db.query(
            `SELECT organization_uuid, capability_toggles, default_model, llm_endpoint, updated_by, updated_at
             FROM "agent_ext"."org_settings"
             WHERE organization_uuid = $1`,
            [organizationUuid],
        );
        const row = rows[0];
        if (!row) return null;
        const rawToggles = asRecord(row.capability_toggles);
        const capabilityToggles: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(rawToggles)) {
            if (typeof v === 'boolean') {
                capabilityToggles[k] = v;
            }
        }
        return {
            capabilityToggles,
            defaultModel:
                typeof row.default_model === 'string'
                    ? row.default_model
                    : null,
            llmEndpoint:
                typeof row.llm_endpoint === 'string' ? row.llm_endpoint : null,
            organizationUuid: String(row.organization_uuid ?? organizationUuid),
            updatedAt: toISOString(row.updated_at),
            updatedBy:
                typeof row.updated_by === 'string' ? row.updated_by : null,
        };
    },
    /** Upserts persisted org governance settings. */
    upsertOrgSettings: async (input: {
        capabilityToggles: Record<string, boolean>;
        defaultModel?: string | null;
        llmEndpoint?: string | null;
        organizationUuid: string;
        updatedBy: string;
    }): Promise<OrgGovernanceSettings> => {
        const { rows } = await db.query(
            `INSERT INTO "agent_ext"."org_settings" (organization_uuid, capability_toggles, default_model, llm_endpoint, updated_by)
             VALUES ($1, $2::jsonb, $3, $4, $5)
             ON CONFLICT (organization_uuid) DO UPDATE SET
               capability_toggles = EXCLUDED.capability_toggles,
               default_model = EXCLUDED.default_model,
               llm_endpoint = EXCLUDED.llm_endpoint,
               updated_by = EXCLUDED.updated_by,
               updated_at = now()
             RETURNING organization_uuid, capability_toggles, default_model, llm_endpoint, updated_by, updated_at`,
            [
                input.organizationUuid,
                JSON.stringify(input.capabilityToggles),
                input.defaultModel?.trim() || null,
                input.llmEndpoint?.trim() || null,
                input.updatedBy,
            ],
        );
        const row = rows[0] ?? {};
        return {
            capabilityToggles: input.capabilityToggles,
            defaultModel:
                typeof row.default_model === 'string'
                    ? row.default_model
                    : null,
            llmEndpoint:
                typeof row.llm_endpoint === 'string' ? row.llm_endpoint : null,
            organizationUuid: input.organizationUuid,
            updatedAt: toISOString(row.updated_at),
            updatedBy: input.updatedBy,
        };
    },
});

export type GovernanceStore = ReturnType<typeof createGovernanceStore>;
