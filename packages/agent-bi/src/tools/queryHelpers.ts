import { z } from 'zod';
import { recordAuditEvent, sanitizeAuditInput } from '../audit/auditLogger';
import type { AgentPrincipal } from '../auth/agentPrincipal';
import type { PollOptions } from '../client/lightdashV2Client';
import { LightdashV2ClientError } from '../client/lightdashV2Client';
import { evaluateSqlGuard } from '../guardrails/sqlAstGuard';
import { evaluateCapability } from '../policy/capabilityPolicy';
import { AgentToolError, type AgentToolRuntimeOptions } from './agentToolTypes';
import { normalizeV2Filters, normalizeV2Sorts } from './filterNormalizer';
import {
    TOOL_CAPABILITIES,
    type QueryToolDeps,
    type QueryToolName,
} from './querySchemas';

export { normalizeV2Filters, normalizeV2Sorts } from './filterNormalizer';

const DEFAULT_COMPOSE_SEMANTIC_LIMIT = 5000;

const normalizeComposeFieldId = (fieldId: string): string => {
    const trimmed = fieldId.trim();
    return trimmed.includes('.') ? trimmed.replace(/\./g, '_') : trimmed;
};

const normalizeRawFilterFieldIds = (value: unknown): unknown => {
    if (Array.isArray(value)) {
        return value.map((item) => normalizeRawFilterFieldIds(item));
    }
    if (typeof value !== 'object' || value === null) {
        return value;
    }
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
        if (k === 'dimensions' || k === 'metrics' || k === 'tableCalculations' || k === 'and' || k === 'or' || k === 'rules') {
            out[k] = normalizeRawFilterFieldIds(v);
        } else if (k === 'target' && typeof v === 'object' && v !== null && !Array.isArray(v)) {
            const target = v as Record<string, unknown>;
            out[k] =
                typeof target.fieldId === 'string'
                    ? { ...target, fieldId: normalizeComposeFieldId(target.fieldId) }
                    : v;
        } else if (k === 'fieldId' && typeof v === 'string') {
            out[k] = normalizeComposeFieldId(v);
        } else if (
            k !== 'id' &&
            k !== 'operator' &&
            k !== 'value' &&
            k !== 'values' &&
            k !== 'settings' &&
            k !== 'required' &&
            k !== 'disabled' &&
            k !== 'includeNull'
        ) {
            // Flat shorthand filter map key (e.g. "dim_periodo.numero_semana": 67)
            out[normalizeComposeFieldId(k)] = v;
        } else {
            out[k] = v;
        }
    }
    return out;
};

/**
 * Normalizes a compose DAG node when its sourceType is `semanticLayer`:
 * converts dotted field IDs to underscore format, canonicalizes shorthand or
 * un-keyed filters/sorts into Lightdash V2 ASTs, and prevents silent 500-row
 * truncation before downstream DuckDB transforms unless an explicit limit
 * was supplied.
 */
export const normalizeComposeSourceQuery = (
    entry: Record<string, unknown>,
): Record<string, unknown> => {
    if (entry.sourceType !== 'semanticLayer') {
        return entry;
    }
    const dimensions = Array.isArray(entry.dimensions)
        ? entry.dimensions
              .filter((d): d is string => typeof d === 'string')
              .map(normalizeComposeFieldId)
        : entry.dimensions;
    const metrics = Array.isArray(entry.metrics)
        ? entry.metrics
              .filter((m): m is string => typeof m === 'string')
              .map(normalizeComposeFieldId)
        : entry.metrics;
    const metricIds = Array.isArray(metrics) ? metrics : undefined;

    let normalizedFilters = entry.filters;
    if (
        entry.filters !== undefined &&
        typeof entry.filters === 'object' &&
        entry.filters !== null &&
        !Array.isArray(entry.filters)
    ) {
        const dotFixed = normalizeRawFilterFieldIds(entry.filters) as Record<
            string,
            unknown
        >;
        normalizedFilters = normalizeV2Filters(dotFixed, metricIds);
    }

    let normalizedSorts = entry.sorts;
    if (Array.isArray(entry.sorts)) {
        const mappedSorts = entry.sorts
            .map((item) => {
                if (typeof item === 'string' && item.trim().length > 0) {
                    const desc = item.trim().startsWith('-');
                    const rawField = desc
                        ? item.trim().slice(1)
                        : item.trim();
                    return {
                        descending: desc,
                        fieldId: normalizeComposeFieldId(rawField),
                    };
                }
                if (
                    typeof item === 'object' &&
                    item !== null &&
                    typeof (item as Record<string, unknown>).fieldId ===
                        'string'
                ) {
                    const sortObj = item as {
                        descending?: boolean | null;
                        fieldId: string;
                    };
                    return {
                        ...sortObj,
                        fieldId: normalizeComposeFieldId(sortObj.fieldId),
                    };
                }
                return null;
            })
            .filter(
                (
                    s,
                ): s is {
                    descending?: boolean | null;
                    fieldId: string;
                } => s !== null,
            );
        normalizedSorts = normalizeV2Sorts(mappedSorts);
    }

    const limit =
        typeof entry.limit === 'number' && Number.isFinite(entry.limit)
            ? Math.max(1, Math.min(Math.trunc(entry.limit), DEFAULT_COMPOSE_SEMANTIC_LIMIT))
            : DEFAULT_COMPOSE_SEMANTIC_LIMIT;

    return {
        ...entry,
        ...(dimensions !== undefined ? { dimensions } : {}),
        ...(metrics !== undefined ? { metrics } : {}),
        ...(normalizedFilters !== undefined ? { filters: normalizedFilters } : {}),
        ...(normalizedSorts !== undefined ? { sorts: normalizedSorts } : {}),
        limit,
    };
};

export type InvokeFn = () => Promise<unknown>;

const formatGuardedQueryError = (error: unknown): string => {
    if (error instanceof AgentToolError) {
        return error.message;
    }
    if (
        error instanceof LightdashV2ClientError &&
        (error.kind === 'bad_request' || error.kind === 'query_error') &&
        error.message.trim().length > 0
    ) {
        return error.message.slice(0, 500);
    }
    return 'The request failed before rows could be returned.';
};

export const runGuardedQuery = async (
    deps: QueryToolDeps,
    tool: QueryToolName,
    input: { projectUuid: string },
    principal: AgentPrincipal,
    options: AgentToolRuntimeOptions,
    outputSchema: z.ZodType<unknown>,
    invoke: InvokeFn,
    rowCountOf: (result: unknown) => number | null,
): Promise<unknown> => {
    void options;
    const startedAt = Date.now();
    const capability = TOOL_CAPABILITIES[tool];
    const auditBase = {
        capability,
        principal: {
            organizationUuid: principal.organizationUuid,
            userUuid: principal.userUuid,
        },
        projectUuid: input.projectUuid,
        tool,
    };
    const policyVerdict = evaluateCapability(
        principal,
        capability,
        deps.policyContext,
    );
    if (!policyVerdict.allowed) {
        await recordAuditEvent(deps.auditClient, {
            ...auditBase,
            input: sanitizeAuditInput(input),
            policyVerdict: {
                allowed: false,
                reason: policyVerdict.reason,
            },
            reason: policyVerdict.message,
            verdict: 'deny',
        });
        throw new AgentToolError(
            'POLICY_DENIED',
            'The current user lacks permission for this action.',
            policyVerdict.reason,
        );
    }
    try {
        const raw = await invoke();
        const result = outputSchema.parse(raw);
        await recordAuditEvent(deps.auditClient, {
            ...auditBase,
            input: sanitizeAuditInput(input),
            latencyMs: Date.now() - startedAt,
            policyVerdict: { allowed: true },
            rowCount: rowCountOf(result),
            verdict: 'allow',
        });
        return result;
    } catch (error) {
        if (error instanceof AgentToolError && error.code === 'POLICY_DENIED') {
            throw error;
        }
        const reason =
            error instanceof AgentToolError ? error.code : 'UPSTREAM_ERROR';
        const message = formatGuardedQueryError(error);
        await recordAuditEvent(deps.auditClient, {
            ...auditBase,
            guardVerdict:
                reason === 'GUARD_DENIED'
                    ? {
                          allowed: false,
                          reason:
                              error instanceof AgentToolError &&
                              error.reason !== null
                                  ? error.reason
                                  : 'DENIED',
                      }
                    : undefined,
            input: sanitizeAuditInput(input),
            latencyMs: Date.now() - startedAt,
            reason,
            verdict: 'deny',
        });
        if (error instanceof AgentToolError) {
            throw error;
        }
        throw new AgentToolError('UPSTREAM_ERROR', message, reason);
    }
};

export const pollOptionsOf = (
    deps: QueryToolDeps,
    options: AgentToolRuntimeOptions,
    input: { page?: number; pageSize?: number },
): PollOptions => ({
    ...(options.signal !== undefined ? { signal: options.signal } : {}),
    ...(deps.defaultTimeoutMs !== undefined
        ? { timeoutMs: deps.defaultTimeoutMs }
        : {}),
    ...(input.page !== undefined ? { page: input.page } : {}),
    ...(input.pageSize !== undefined ? { pageSize: input.pageSize } : {}),
});

export const enforceSqlExecutionGuard = (
    deps: QueryToolDeps,
    principal: AgentPrincipal,
    sql: string,
    approvalToken: string | undefined,
    limit: number | null | undefined,
): void => {
    const rawSqlPolicy = evaluateCapability(
        principal,
        'raw_sql',
        deps.policyContext,
    );
    if (!rawSqlPolicy.allowed) {
        throw new AgentToolError(
            'POLICY_DENIED',
            'The current user lacks permission for arbitrary SQL execution.',
            rawSqlPolicy.reason,
        );
    }
    const verdict = evaluateSqlGuard(sql, {
        approvalToken: approvalToken ?? null,
        dialect: deps.rawSql.dialect ?? null,
        expectedApprovalToken: deps.rawSql.expectedApprovalToken ?? null,
        maxRows: limit ?? deps.rawSql.maxRows ?? undefined,
        principal: {
            organizationUuid: principal.organizationUuid,
            userUuid: principal.userUuid,
        },
        readOnly: {
            enforced: deps.rawSql.readOnlyEnforced,
        },
    });
    if (!verdict.allowed) {
        throw new AgentToolError(
            'GUARD_DENIED',
            verdict.message,
            verdict.reason,
        );
    }
};
