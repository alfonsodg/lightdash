// Evaluation suites, prompts, runs, and LLM-as-judge results repository
// over agent_ext.eval* tables.
import { toISOString, toNullableISOString } from '../db/rowMappers';
import { AGENT_EXT_TABLES, resolveSchemaName } from '../db/schema';

export interface Wave3QueryClient {
    query(
        text: string,
        params?: unknown[],
    ): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface EvalSuiteRecord {
    createdAt: string;
    createdBy: string;
    description: string;
    evalUuid: string;
    organizationUuid: string;
    projectUuid: string;
    title: string;
    updatedAt: string;
}

export interface EvalPromptRecord {
    createdAt: string;
    evalUuid: string;
    expectedAnswer: string | null;
    expectedSql: string | null;
    prompt: string;
    promptUuid: string;
}

export interface EvalRunRecord {
    avgScore: number;
    completedAt: string | null;
    createdAt: string;
    createdBy: string;
    evalUuid: string;
    model: string;
    passedCount: number;
    runUuid: string;
    status: string;
    totalCount: number;
}

export interface EvalResultRecord {
    actualAnswer: string;
    actualSql: string | null;
    createdAt: string;
    judgeReason: string;
    passed: boolean;
    promptUuid: string;
    resultUuid: string;
    runUuid: string;
    score: number;
}

const mapEval = (row: Record<string, unknown>): EvalSuiteRecord => ({
    createdAt: toISOString(row.created_at),
    createdBy: String(row.created_by),
    description: String(row.description ?? ''),
    evalUuid: String(row.eval_uuid),
    organizationUuid: String(row.organization_uuid),
    projectUuid: String(row.project_uuid),
    title: String(row.title),
    updatedAt: toISOString(row.updated_at),
});

const mapPrompt = (row: Record<string, unknown>): EvalPromptRecord => ({
    createdAt: toISOString(row.created_at),
    evalUuid: String(row.eval_uuid),
    expectedAnswer:
        row.expected_answer === null || row.expected_answer === undefined
            ? null
            : String(row.expected_answer),
    expectedSql:
        row.expected_sql === null || row.expected_sql === undefined
            ? null
            : String(row.expected_sql),
    prompt: String(row.prompt),
    promptUuid: String(row.prompt_uuid),
});

const mapRun = (row: Record<string, unknown>): EvalRunRecord => ({
    avgScore: Number(row.avg_score ?? 0),
    completedAt: toNullableISOString(row.completed_at),
    createdAt: toISOString(row.created_at),
    createdBy: String(row.created_by),
    evalUuid: String(row.eval_uuid),
    model: String(row.model ?? ''),
    passedCount: Number(row.passed_count ?? 0),
    runUuid: String(row.run_uuid),
    status: String(row.status ?? 'running'),
    totalCount: Number(row.total_count ?? 0),
});

const mapResult = (row: Record<string, unknown>): EvalResultRecord => ({
    actualAnswer: String(row.actual_answer ?? ''),
    actualSql:
        row.actual_sql === null || row.actual_sql === undefined
            ? null
            : String(row.actual_sql),
    createdAt: toISOString(row.created_at),
    judgeReason: String(row.judge_reason ?? ''),
    passed: Boolean(row.passed),
    promptUuid: String(row.prompt_uuid),
    resultUuid: String(row.result_uuid),
    runUuid: String(row.run_uuid),
    score: Number(row.score ?? 0),
});

export interface Wave3EvalStore {
    addEvalPrompt(input: {
        evalUuid: string;
        expectedAnswer?: string | null;
        expectedSql?: string | null;
        prompt: string;
    }): Promise<EvalPromptRecord>;
    completeEvalRun(input: {
        avgScore: number;
        passedCount: number;
        runUuid: string;
        status: string;
    }): Promise<EvalRunRecord | null>;
    createEval(input: {
        createdBy: string;
        description?: string;
        organizationUuid: string;
        projectUuid: string;
        title: string;
    }): Promise<EvalSuiteRecord>;
    createEvalRun(input: {
        createdBy: string;
        evalUuid: string;
        model: string;
        totalCount: number;
    }): Promise<EvalRunRecord>;
    deleteEval(projectUuid: string, evalUuid: string): Promise<boolean>;
    listEvalPrompts(evalUuid: string): Promise<EvalPromptRecord[]>;
    listEvalResults(runUuid: string): Promise<EvalResultRecord[]>;
    listEvalRuns(evalUuid: string): Promise<EvalRunRecord[]>;
    listEvals(projectUuid: string): Promise<EvalSuiteRecord[]>;
    recordEvalResult(input: {
        actualAnswer: string;
        actualSql?: string | null;
        judgeReason: string;
        passed: boolean;
        promptUuid: string;
        runUuid: string;
        score: number;
    }): Promise<EvalResultRecord>;
}

/**
 * Creates a repository managing Agent BI evaluation suites, prompts, runs,
 * and LLM-as-judge results inside `agent_ext`.
 */
export function createWave3EvalStore(
    client: Wave3QueryClient,
    schema?: string,
): Wave3EvalStore {
    const s = resolveSchemaName(schema);

    return {
        async listEvals(projectUuid) {
            const { rows } = await client.query(
                `SELECT eval_uuid, organization_uuid, project_uuid, title, description,
                        created_by, created_at, updated_at
                 FROM "${s}"."${AGENT_EXT_TABLES.evals}"
                 WHERE project_uuid = $1
                 ORDER BY updated_at DESC`,
                [projectUuid],
            );
            return rows.map(mapEval);
        },

        async createEval(input) {
            const { rows } = await client.query(
                `INSERT INTO "${s}"."${AGENT_EXT_TABLES.evals}"
                    (organization_uuid, project_uuid, title, description, created_by)
                 VALUES ($1, $2, $3, $4, $5)
                 RETURNING eval_uuid, organization_uuid, project_uuid, title, description,
                           created_by, created_at, updated_at`,
                [
                    input.organizationUuid,
                    input.projectUuid,
                    input.title.trim(),
                    input.description?.trim() ?? '',
                    input.createdBy,
                ],
            );
            return mapEval(rows[0]);
        },

        async deleteEval(projectUuid, evalUuid) {
            const { rows } = await client.query(
                `DELETE FROM "${s}"."${AGENT_EXT_TABLES.evals}"
                 WHERE project_uuid = $1 AND eval_uuid = $2
                 RETURNING eval_uuid`,
                [projectUuid, evalUuid],
            );
            return rows.length > 0;
        },

        async listEvalPrompts(evalUuid) {
            const { rows } = await client.query(
                `SELECT prompt_uuid, eval_uuid, prompt, expected_sql, expected_answer, created_at
                 FROM "${s}"."${AGENT_EXT_TABLES.evalPrompts}"
                 WHERE eval_uuid = $1
                 ORDER BY created_at ASC`,
                [evalUuid],
            );
            return rows.map(mapPrompt);
        },

        async addEvalPrompt(input) {
            const { rows } = await client.query(
                `INSERT INTO "${s}"."${AGENT_EXT_TABLES.evalPrompts}"
                    (eval_uuid, prompt, expected_sql, expected_answer)
                 VALUES ($1, $2, $3, $4)
                 RETURNING prompt_uuid, eval_uuid, prompt, expected_sql, expected_answer, created_at`,
                [
                    input.evalUuid,
                    input.prompt.trim(),
                    input.expectedSql ?? null,
                    input.expectedAnswer ?? null,
                ],
            );
            return mapPrompt(rows[0]);
        },

        async listEvalRuns(evalUuid) {
            const { rows } = await client.query(
                `SELECT run_uuid, eval_uuid, model, status, total_count, passed_count,
                        avg_score, created_by, created_at, completed_at
                 FROM "${s}"."${AGENT_EXT_TABLES.evalRuns}"
                 WHERE eval_uuid = $1
                 ORDER BY created_at DESC
                 LIMIT 20`,
                [evalUuid],
            );
            return rows.map(mapRun);
        },

        async createEvalRun(input) {
            const { rows } = await client.query(
                `INSERT INTO "${s}"."${AGENT_EXT_TABLES.evalRuns}"
                    (eval_uuid, model, status, total_count, created_by)
                 VALUES ($1, $2, 'running', $3, $4)
                 RETURNING run_uuid, eval_uuid, model, status, total_count, passed_count,
                           avg_score, created_by, created_at, completed_at`,
                [input.evalUuid, input.model, input.totalCount, input.createdBy],
            );
            return mapRun(rows[0]);
        },

        async completeEvalRun(input) {
            const { rows } = await client.query(
                `UPDATE "${s}"."${AGENT_EXT_TABLES.evalRuns}"
                 SET status = $2,
                     passed_count = $3,
                     avg_score = $4,
                     completed_at = now()
                 WHERE run_uuid = $1
                 RETURNING run_uuid, eval_uuid, model, status, total_count, passed_count,
                           avg_score, created_by, created_at, completed_at`,
                [input.runUuid, input.status, input.passedCount, input.avgScore],
            );
            return rows.length > 0 ? mapRun(rows[0]) : null;
        },

        async recordEvalResult(input) {
            const { rows } = await client.query(
                `INSERT INTO "${s}"."${AGENT_EXT_TABLES.evalResults}"
                    (run_uuid, prompt_uuid, actual_answer, actual_sql, score, passed, judge_reason)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)
                 RETURNING result_uuid, run_uuid, prompt_uuid, actual_answer, actual_sql,
                           score, passed, judge_reason, created_at`,
                [
                    input.runUuid,
                    input.promptUuid,
                    input.actualAnswer,
                    input.actualSql ?? null,
                    input.score,
                    input.passed,
                    input.judgeReason,
                ],
            );
            return mapResult(rows[0]);
        },

        async listEvalResults(runUuid) {
            const { rows } = await client.query(
                `SELECT result_uuid, run_uuid, prompt_uuid, actual_answer, actual_sql,
                        score, passed, judge_reason, created_at
                 FROM "${s}"."${AGENT_EXT_TABLES.evalResults}"
                 WHERE run_uuid = $1
                 ORDER BY created_at ASC`,
                [runUuid],
            );
            return rows.map(mapResult);
        },
    };
}
