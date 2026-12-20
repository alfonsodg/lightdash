// Verified Answers / Golden SQL repository over agent_ext.verified_answers.
// Editors can promote trusted BI query results into reusable few-shot examples
// retrieved via full-text search for future agent turns.
import { toISOString } from '../db/rowMappers';

export interface VerifiedAnswerQueryClient {
    query(
        text: string,
        params?: unknown[],
    ): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface VerifiedAnswerRecord {
    answerSummary: string;
    chartConfigJson: Record<string, unknown>;
    compiledSql: string | null;
    createdAt: string;
    exploreName: string | null;
    metricQueryJson: Record<string, unknown>;
    organizationUuid: string;
    projectUuid: string;
    question: string;
    updatedAt: string;
    verifiedBy: string;
    verifiedUuid: string;
}

const COLUMNS =
    'verified_uuid, organization_uuid, project_uuid, question, explore_name, metric_query_json, compiled_sql, chart_config_json, answer_summary, verified_by, created_at, updated_at';

const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};

const toRecord = (row: Record<string, unknown>): VerifiedAnswerRecord => ({
    answerSummary:
        typeof row.answer_summary === 'string' ? row.answer_summary : '',
    chartConfigJson: asRecord(row.chart_config_json),
    compiledSql:
        typeof row.compiled_sql === 'string' ? row.compiled_sql : null,
    createdAt: toISOString(row.created_at),
    exploreName:
        typeof row.explore_name === 'string' ? row.explore_name : null,
    metricQueryJson: asRecord(row.metric_query_json),
    organizationUuid: String(row.organization_uuid ?? ''),
    projectUuid: String(row.project_uuid ?? ''),
    question: typeof row.question === 'string' ? row.question : '',
    updatedAt: toISOString(row.updated_at),
    verifiedBy: String(row.verified_by ?? ''),
    verifiedUuid: String(row.verified_uuid ?? ''),
});

/** Creates a repository for managing and retrieving project Verified Answers. */
export const createVerifiedAnswerStore = (db: VerifiedAnswerQueryClient) => ({
    /** Lists all verified answers for a project ordered newest-first. */
    list: async (
        projectUuid: string,
        limit = 50,
    ): Promise<VerifiedAnswerRecord[]> => {
        const { rows } = await db.query(
            `SELECT ${COLUMNS} FROM "agent_ext"."verified_answers" WHERE project_uuid = $1 ORDER BY updated_at DESC LIMIT $2`,
            [projectUuid, Math.min(Math.max(limit, 1), 200)],
        );
        return rows.map(toRecord);
    },
    /** Creates a verified answer entry in PostgreSQL agent_ext.verified_answers. */
    create: async (input: {
        answerSummary?: string;
        chartConfigJson?: Record<string, unknown>;
        compiledSql?: string | null;
        exploreName?: string | null;
        metricQueryJson?: Record<string, unknown>;
        organizationUuid: string;
        projectUuid: string;
        question: string;
        verifiedBy: string;
    }): Promise<VerifiedAnswerRecord> => {
        const question = input.question.trim();
        if (question.length === 0) {
            throw new Error('Verified question cannot be empty.');
        }
        const { rows } = await db.query(
            `INSERT INTO "agent_ext"."verified_answers" (organization_uuid, project_uuid, question, explore_name, metric_query_json, compiled_sql, chart_config_json, answer_summary, verified_by)
             VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb, $8, $9)
             RETURNING ${COLUMNS}`,
            [
                input.organizationUuid,
                input.projectUuid,
                question.slice(0, 400),
                input.exploreName ?? null,
                JSON.stringify(input.metricQueryJson ?? {}),
                input.compiledSql ?? null,
                JSON.stringify(input.chartConfigJson ?? {}),
                (input.answerSummary ?? '').trim().slice(0, 1200),
                input.verifiedBy,
            ],
        );
        return toRecord(rows[0] ?? {});
    },
    /** Deletes a verified answer belonging to a project. */
    remove: async (
        projectUuid: string,
        verifiedUuid: string,
    ): Promise<boolean> => {
        const { rows } = await db.query(
            `DELETE FROM "agent_ext"."verified_answers" WHERE project_uuid = $1 AND verified_uuid = $2 RETURNING verified_uuid`,
            [projectUuid, verifiedUuid],
        );
        return rows.length > 0;
    },
    /** Retrieves top-K matching verified answers using PostgreSQL full-text rank. */
    search: async (
        projectUuid: string,
        queryText: string,
        limit = 3,
    ): Promise<VerifiedAnswerRecord[]> => {
        const cleaned = queryText.trim();
        if (cleaned.length === 0) {
            return [];
        }
        const bounded = Math.min(Math.max(limit, 1), 10);
        const { rows } = await db.query(
            `SELECT ${COLUMNS}, ts_rank(document, plainto_tsquery('simple', $2)) AS rank
             FROM "agent_ext"."verified_answers"
             WHERE project_uuid = $1
               AND (document @@ plainto_tsquery('simple', $2) OR question ILIKE '%' || $2 || '%')
             ORDER BY rank DESC, updated_at DESC
             LIMIT $3`,
            [projectUuid, cleaned.slice(0, 200), bounded],
        );
        return rows.map(toRecord);
    },
});

export type VerifiedAnswerStore = ReturnType<typeof createVerifiedAnswerStore>;
