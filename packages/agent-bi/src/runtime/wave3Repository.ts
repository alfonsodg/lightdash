// Distilled memory, project knowledge docs, deep research runs, scheduled
// AI summaries, and outbound MCP server registry over agent_ext.* tables.
import { toISOString, toNullableISOString } from '../db/rowMappers';
import { AGENT_EXT_TABLES, resolveSchemaName } from '../db/schema';
import type { Wave3QueryClient } from './wave3EvalRepository';

export type MemoryScope = 'project' | 'user';

export interface MemoryRecord {
    content: string;
    createdAt: string;
    memoryUuid: string;
    organizationUuid: string;
    projectUuid: string;
    scope: MemoryScope;
    sourceThreadUuid: string | null;
    updatedAt: string;
    userUuid: string | null;
}

export interface KnowledgeDocRecord {
    alwaysInclude: boolean;
    content: string;
    createdAt: string;
    createdBy: string;
    docUuid: string;
    mimeType: string;
    organizationUuid: string;
    projectUuid: string;
    title: string;
}

export interface ResearchFindingRecord {
    angle: string;
    summary: string;
}

export interface ResearchRunRecord {
    completedAt: string | null;
    createdAt: string;
    createdBy: string;
    findings: ResearchFindingRecord[];
    organizationUuid: string;
    plan: string[];
    projectUuid: string;
    question: string;
    reportMarkdown: string;
    researchUuid: string;
    status: string;
}

export interface ScheduledSummaryRecord {
    channel: string;
    createdAt: string;
    createdBy: string;
    cron: string;
    enabled: boolean;
    exploreName: string | null;
    lastRunAt: string | null;
    lastSummary: string | null;
    organizationUuid: string;
    projectUuid: string;
    prompt: string;
    summaryUuid: string;
    title: string;
    updatedAt: string;
}

export interface ExternalMcpRecord {
    authMode: string;
    createdAt: string;
    createdBy: string;
    enabled: boolean;
    endpointUrl: string;
    lastCheckedAt: string | null;
    lastStatus: string | null;
    mcpUuid: string;
    name: string;
    organizationUuid: string;
    projectUuid: string;
    updatedAt: string;
}

const mapMemory = (row: Record<string, unknown>): MemoryRecord => ({
    content: String(row.content),
    createdAt: toISOString(row.created_at),
    memoryUuid: String(row.memory_uuid),
    organizationUuid: String(row.organization_uuid),
    projectUuid: String(row.project_uuid),
    scope: row.scope === 'user' ? 'user' : 'project',
    sourceThreadUuid:
        row.source_thread_uuid === null || row.source_thread_uuid === undefined
            ? null
            : String(row.source_thread_uuid),
    updatedAt: toISOString(row.updated_at),
    userUuid:
        row.user_uuid === null || row.user_uuid === undefined
            ? null
            : String(row.user_uuid),
});

const mapKnowledgeDoc = (row: Record<string, unknown>): KnowledgeDocRecord => ({
    alwaysInclude: Boolean(row.always_include),
    content: String(row.content ?? ''),
    createdAt: toISOString(row.created_at),
    createdBy: String(row.created_by),
    docUuid: String(row.doc_uuid),
    mimeType: String(row.mime_type ?? 'text/markdown'),
    organizationUuid: String(row.organization_uuid),
    projectUuid: String(row.project_uuid),
    title: String(row.title),
});

const mapResearch = (row: Record<string, unknown>): ResearchRunRecord => ({
    completedAt: toNullableISOString(row.completed_at),
    createdAt: toISOString(row.created_at),
    createdBy: String(row.created_by),
    findings: Array.isArray(row.findings)
        ? (row.findings as ResearchFindingRecord[])
        : [],
    organizationUuid: String(row.organization_uuid),
    plan: Array.isArray(row.plan) ? row.plan.map(String) : [],
    projectUuid: String(row.project_uuid),
    question: String(row.question),
    reportMarkdown: String(row.report_markdown ?? ''),
    researchUuid: String(row.research_uuid),
    status: String(row.status ?? 'completed'),
});

const mapSchedule = (row: Record<string, unknown>): ScheduledSummaryRecord => ({
    channel: String(row.channel ?? 'in_app'),
    createdAt: toISOString(row.created_at),
    createdBy: String(row.created_by),
    cron: String(row.cron ?? '0 8 * * 1-5'),
    enabled: Boolean(row.enabled),
    exploreName:
        row.explore_name === null || row.explore_name === undefined
            ? null
            : String(row.explore_name),
    lastRunAt: toNullableISOString(row.last_run_at),
    lastSummary:
        row.last_summary === null || row.last_summary === undefined
            ? null
            : String(row.last_summary),
    organizationUuid: String(row.organization_uuid),
    projectUuid: String(row.project_uuid),
    prompt: String(row.prompt),
    summaryUuid: String(row.summary_uuid),
    title: String(row.title),
    updatedAt: toISOString(row.updated_at),
});

const mapMcp = (row: Record<string, unknown>): ExternalMcpRecord => ({
    authMode: String(row.auth_mode ?? 'none'),
    createdAt: toISOString(row.created_at),
    createdBy: String(row.created_by),
    enabled: Boolean(row.enabled),
    endpointUrl: String(row.endpoint_url),
    lastCheckedAt: toNullableISOString(row.last_checked_at),
    lastStatus:
        row.last_status === null || row.last_status === undefined
            ? null
            : String(row.last_status),
    mcpUuid: String(row.mcp_uuid),
    name: String(row.name),
    organizationUuid: String(row.organization_uuid),
    projectUuid: String(row.project_uuid),
    updatedAt: toISOString(row.updated_at),
});

export interface Wave3Store {
    createKnowledgeDoc(input: {
        alwaysInclude?: boolean;
        content: string;
        createdBy: string;
        mimeType?: string;
        organizationUuid: string;
        projectUuid: string;
        title: string;
    }): Promise<KnowledgeDocRecord>;
    createMemory(input: {
        content: string;
        organizationUuid: string;
        projectUuid: string;
        scope: MemoryScope;
        sourceThreadUuid?: string | null;
        userUuid?: string | null;
    }): Promise<MemoryRecord>;
    createScheduledSummary(input: {
        channel?: string;
        createdBy: string;
        cron?: string;
        exploreName?: string | null;
        organizationUuid: string;
        projectUuid: string;
        prompt: string;
        title: string;
    }): Promise<ScheduledSummaryRecord>;
    deleteExternalMcp(projectUuid: string, mcpUuid: string): Promise<boolean>;
    deleteKnowledgeDoc(projectUuid: string, docUuid: string): Promise<boolean>;
    deleteMemory(projectUuid: string, memoryUuid: string): Promise<boolean>;
    deleteScheduledSummary(
        projectUuid: string,
        summaryUuid: string,
    ): Promise<boolean>;
    findRelevantKnowledgeDocs(
        projectUuid: string,
        queryText: string,
        limit?: number,
    ): Promise<KnowledgeDocRecord[]>;
    listExternalMcps(projectUuid: string): Promise<ExternalMcpRecord[]>;
    listKnowledgeDocs(projectUuid: string): Promise<KnowledgeDocRecord[]>;
    listMemories(
        projectUuid: string,
        userUuid?: string | null,
    ): Promise<MemoryRecord[]>;
    listResearchRuns(projectUuid: string): Promise<ResearchRunRecord[]>;
    listScheduledSummaries(
        projectUuid: string,
    ): Promise<ScheduledSummaryRecord[]>;
    recordExternalMcpStatus(
        projectUuid: string,
        mcpUuid: string,
        status: string,
    ): Promise<ExternalMcpRecord | null>;
    recordScheduledSummaryRun(
        projectUuid: string,
        summaryUuid: string,
        summaryText: string,
    ): Promise<ScheduledSummaryRecord | null>;
    saveResearchRun(input: {
        createdBy: string;
        findings: ResearchFindingRecord[];
        organizationUuid: string;
        plan: string[];
        projectUuid: string;
        question: string;
        reportMarkdown: string;
        status: string;
    }): Promise<ResearchRunRecord>;
    upsertExternalMcp(input: {
        authMode?: string;
        createdBy: string;
        enabled?: boolean;
        endpointUrl: string;
        name: string;
        organizationUuid: string;
        projectUuid: string;
    }): Promise<ExternalMcpRecord>;
}

/**
 * Creates a unified repository for Wave 3 enterprise parity features inside `agent_ext`.
 */
export function createWave3Store(
    client: Wave3QueryClient,
    schema?: string,
): Wave3Store {
    const s = resolveSchemaName(schema);

    return {
        async listMemories(projectUuid, userUuid) {
            const { rows } = await client.query(
                `SELECT memory_uuid, organization_uuid, project_uuid, user_uuid, scope,
                        content, source_thread_uuid, created_at, updated_at
                 FROM "${s}"."${AGENT_EXT_TABLES.memories}"
                 WHERE project_uuid = $1
                   AND (scope = 'project' OR user_uuid = $2)
                 ORDER BY updated_at DESC
                 LIMIT 50`,
                [projectUuid, userUuid ?? null],
            );
            return rows.map(mapMemory);
        },

        async createMemory(input) {
            const { rows } = await client.query(
                `INSERT INTO "${s}"."${AGENT_EXT_TABLES.memories}"
                    (organization_uuid, project_uuid, user_uuid, scope, content, source_thread_uuid)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING memory_uuid, organization_uuid, project_uuid, user_uuid, scope,
                           content, source_thread_uuid, created_at, updated_at`,
                [
                    input.organizationUuid,
                    input.projectUuid,
                    input.userUuid ?? null,
                    input.scope,
                    input.content.trim(),
                    input.sourceThreadUuid ?? null,
                ],
            );
            return mapMemory(rows[0]);
        },

        async deleteMemory(projectUuid, memoryUuid) {
            const { rows } = await client.query(
                `DELETE FROM "${s}"."${AGENT_EXT_TABLES.memories}"
                 WHERE project_uuid = $1 AND memory_uuid = $2
                 RETURNING memory_uuid`,
                [projectUuid, memoryUuid],
            );
            return rows.length > 0;
        },

        async listKnowledgeDocs(projectUuid) {
            const { rows } = await client.query(
                `SELECT doc_uuid, organization_uuid, project_uuid, title, mime_type,
                        content, always_include, created_by, created_at
                 FROM "${s}"."${AGENT_EXT_TABLES.knowledgeDocs}"
                 WHERE project_uuid = $1
                 ORDER BY always_include DESC, created_at DESC`,
                [projectUuid],
            );
            return rows.map(mapKnowledgeDoc);
        },

        async findRelevantKnowledgeDocs(projectUuid, queryText, limit = 4) {
            const trimmed = queryText.trim();
            const { rows } = await client.query(
                `SELECT doc_uuid, organization_uuid, project_uuid, title, mime_type,
                        content, always_include, created_by, created_at
                 FROM "${s}"."${AGENT_EXT_TABLES.knowledgeDocs}"
                 WHERE project_uuid = $1
                   AND (
                       always_include = true
                       OR ($2 <> '' AND document @@ plainto_tsquery('simple', $2))
                   )
                 ORDER BY always_include DESC, created_at DESC
                 LIMIT $3`,
                [projectUuid, trimmed, Math.max(1, Math.min(limit, 8))],
            );
            return rows.map(mapKnowledgeDoc);
        },

        async createKnowledgeDoc(input) {
            const { rows } = await client.query(
                `INSERT INTO "${s}"."${AGENT_EXT_TABLES.knowledgeDocs}"
                    (organization_uuid, project_uuid, title, mime_type, content, always_include, created_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)
                 RETURNING doc_uuid, organization_uuid, project_uuid, title, mime_type,
                           content, always_include, created_by, created_at`,
                [
                    input.organizationUuid,
                    input.projectUuid,
                    input.title.trim(),
                    input.mimeType ?? 'text/markdown',
                    input.content,
                    input.alwaysInclude ?? false,
                    input.createdBy,
                ],
            );
            return mapKnowledgeDoc(rows[0]);
        },

        async deleteKnowledgeDoc(projectUuid, docUuid) {
            const { rows } = await client.query(
                `DELETE FROM "${s}"."${AGENT_EXT_TABLES.knowledgeDocs}"
                 WHERE project_uuid = $1 AND doc_uuid = $2
                 RETURNING doc_uuid`,
                [projectUuid, docUuid],
            );
            return rows.length > 0;
        },

        async listResearchRuns(projectUuid) {
            const { rows } = await client.query(
                `SELECT research_uuid, organization_uuid, project_uuid, question, plan,
                        findings, report_markdown, status, created_by, created_at, completed_at
                 FROM "${s}"."${AGENT_EXT_TABLES.researchRuns}"
                 WHERE project_uuid = $1
                 ORDER BY created_at DESC
                 LIMIT 20`,
                [projectUuid],
            );
            return rows.map(mapResearch);
        },

        async saveResearchRun(input) {
            const { rows } = await client.query(
                `INSERT INTO "${s}"."${AGENT_EXT_TABLES.researchRuns}"
                    (organization_uuid, project_uuid, question, plan, findings,
                     report_markdown, status, created_by, completed_at)
                 VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, now())
                 RETURNING research_uuid, organization_uuid, project_uuid, question, plan,
                           findings, report_markdown, status, created_by, created_at, completed_at`,
                [
                    input.organizationUuid,
                    input.projectUuid,
                    input.question.trim(),
                    JSON.stringify(input.plan),
                    JSON.stringify(input.findings),
                    input.reportMarkdown,
                    input.status,
                    input.createdBy,
                ],
            );
            return mapResearch(rows[0]);
        },

        async listScheduledSummaries(projectUuid) {
            const { rows } = await client.query(
                `SELECT summary_uuid, organization_uuid, project_uuid, title, explore_name,
                        prompt, cron, channel, last_run_at, last_summary, enabled,
                        created_by, created_at, updated_at
                 FROM "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}"
                 WHERE project_uuid = $1
                 ORDER BY updated_at DESC`,
                [projectUuid],
            );
            return rows.map(mapSchedule);
        },

        async createScheduledSummary(input) {
            const { rows } = await client.query(
                `INSERT INTO "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}"
                    (organization_uuid, project_uuid, title, explore_name, prompt, cron, channel, created_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 RETURNING summary_uuid, organization_uuid, project_uuid, title, explore_name,
                           prompt, cron, channel, last_run_at, last_summary, enabled,
                           created_by, created_at, updated_at`,
                [
                    input.organizationUuid,
                    input.projectUuid,
                    input.title.trim(),
                    input.exploreName ?? null,
                    input.prompt.trim(),
                    input.cron?.trim() || '0 8 * * 1-5',
                    input.channel?.trim() || 'in_app',
                    input.createdBy,
                ],
            );
            return mapSchedule(rows[0]);
        },

        async recordScheduledSummaryRun(projectUuid, summaryUuid, summaryText) {
            const { rows } = await client.query(
                `UPDATE "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}"
                 SET last_run_at = now(),
                     last_summary = $3,
                     updated_at = now()
                 WHERE project_uuid = $1 AND summary_uuid = $2
                 RETURNING summary_uuid, organization_uuid, project_uuid, title, explore_name,
                           prompt, cron, channel, last_run_at, last_summary, enabled,
                           created_by, created_at, updated_at`,
                [projectUuid, summaryUuid, summaryText],
            );
            return rows.length > 0 ? mapSchedule(rows[0]) : null;
        },

        async deleteScheduledSummary(projectUuid, summaryUuid) {
            const { rows } = await client.query(
                `DELETE FROM "${s}"."${AGENT_EXT_TABLES.scheduledSummaries}"
                 WHERE project_uuid = $1 AND summary_uuid = $2
                 RETURNING summary_uuid`,
                [projectUuid, summaryUuid],
            );
            return rows.length > 0;
        },

        async listExternalMcps(projectUuid) {
            const { rows } = await client.query(
                `SELECT mcp_uuid, organization_uuid, project_uuid, name, endpoint_url,
                        auth_mode, enabled, last_checked_at, last_status,
                        created_by, created_at, updated_at
                 FROM "${s}"."${AGENT_EXT_TABLES.externalMcps}"
                 WHERE project_uuid = $1
                 ORDER BY updated_at DESC`,
                [projectUuid],
            );
            return rows.map(mapMcp);
        },

        async upsertExternalMcp(input) {
            const { rows } = await client.query(
                `INSERT INTO "${s}"."${AGENT_EXT_TABLES.externalMcps}"
                    (organization_uuid, project_uuid, name, endpoint_url, auth_mode, enabled, created_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)
                 ON CONFLICT (project_uuid, name) DO UPDATE
                 SET endpoint_url = EXCLUDED.endpoint_url,
                     auth_mode = EXCLUDED.auth_mode,
                     enabled = EXCLUDED.enabled,
                     updated_at = now()
                 RETURNING mcp_uuid, organization_uuid, project_uuid, name, endpoint_url,
                           auth_mode, enabled, last_checked_at, last_status,
                           created_by, created_at, updated_at`,
                [
                    input.organizationUuid,
                    input.projectUuid,
                    input.name.trim(),
                    input.endpointUrl.trim(),
                    input.authMode ?? 'none',
                    input.enabled ?? true,
                    input.createdBy,
                ],
            );
            return mapMcp(rows[0]);
        },

        async recordExternalMcpStatus(projectUuid, mcpUuid, status) {
            const { rows } = await client.query(
                `UPDATE "${s}"."${AGENT_EXT_TABLES.externalMcps}"
                 SET last_checked_at = now(),
                     last_status = $3,
                     updated_at = now()
                 WHERE project_uuid = $1 AND mcp_uuid = $2
                 RETURNING mcp_uuid, organization_uuid, project_uuid, name, endpoint_url,
                           auth_mode, enabled, last_checked_at, last_status,
                           created_by, created_at, updated_at`,
                [projectUuid, mcpUuid, status],
            );
            return rows.length > 0 ? mapMcp(rows[0]) : null;
        },

        async deleteExternalMcp(projectUuid, mcpUuid) {
            const { rows } = await client.query(
                `DELETE FROM "${s}"."${AGENT_EXT_TABLES.externalMcps}"
                 WHERE project_uuid = $1 AND mcp_uuid = $2
                 RETURNING mcp_uuid`,
                [projectUuid, mcpUuid],
            );
            return rows.length > 0;
        },
    };
}
