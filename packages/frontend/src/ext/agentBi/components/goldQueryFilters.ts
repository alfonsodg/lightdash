import {
    fetchMetricPreview,
    type AgentBiExploreSummary,
    type AgentBiMetricPreviewFilter,
} from '../api';
import { parseAgentBiQueryPreview } from './agentBiQueryArtifact';
import type { DetalladoFieldMapping } from './detalladoConfigSchema';

/** Extracts raw scalar cell value from Lightdash metric-preview cell objects. */
const extractGoldCellRaw = (cell: unknown): unknown => {
    if (typeof cell === 'object' && cell !== null && 'value' in cell) {
        const inner = (
            cell as { value?: { raw?: unknown; formatted?: unknown } }
        ).value;
        if (inner && typeof inner === 'object') {
            return inner.raw ?? inner.formatted ?? null;
        }
    }
    return cell;
};

/** Parses numeric values safely from strings or Lightdash cell wrappers. */
export const toGoldNum = (v: unknown, fallback = 0): number => {
    const raw = extractGoldCellRaw(v);
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string') {
        const n = Number(raw.replace(/,/g, ''));
        if (Number.isFinite(n)) return n;
    }
    return fallback;
};

/** Parses trimmed string values safely from Lightdash cell wrappers. */
export const toGoldStr = (v: unknown, fallback = '—'): string => {
    const raw = extractGoldCellRaw(v);
    if (raw === null || raw === undefined) return fallback;
    const s = String(raw).trim();
    return s.length > 0 ? s : fallback;
};

export const ONLY_WORKERS_FILTER_VALUE = '__ONLY_WORKERS__';

export type GoldScopeFiltersInput = {
    categoriaObrero?: string;
    categoriaObreroExclude?: string[];
    cuadrillas?: string[];
    disciplina?: string;
    frente?: string;
    proyectoCode?: string;
    requirePositiveHours?: boolean;
    weekRange?: [number, number];
};

/**
 * Resolves warehouse category labels that match non-worker classification
 * keywords so a workers-only toggle can exclude them uniformly.
 */
export function resolveNonWorkerExcludeValues(
    categories: string[],
    keywordsCsv: string,
): string[] {
    const tokens = keywordsCsv
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter((k) => k.length > 0 && k !== 'sin clasificar');
    if (tokens.length === 0) return [];
    return categories.filter((cat) => {
        const lower = cat.trim().toLowerCase();
        return tokens.some((tok) => lower.includes(tok));
    });
}

const appendScopedDimensionFilter = (
    filters: AgentBiMetricPreviewFilter[],
    validDims: Set<string>,
    fieldId: string | undefined,
    selectedValue: string | undefined,
    excludeValues?: string[],
): void => {
    if (!fieldId || !validDims.has(fieldId)) return;
    if (selectedValue === 'Sin clasificar') {
        filters.push({ fieldId, operator: 'isNull' });
        return;
    }
    if (selectedValue && selectedValue !== ONLY_WORKERS_FILTER_VALUE) {
        filters.push({ fieldId, operator: 'equals', values: [selectedValue] });
        return;
    }
    if (excludeValues && excludeValues.length > 0) {
        filters.push({
            fieldId,
            operator: 'notEquals',
            values: excludeValues,
        });
    }
};

/** Builds validated metric-preview dimension filters matching the active view scope. */
export function buildGoldScopeFilters(
    explore: AgentBiExploreSummary,
    fields: DetalladoFieldMapping,
    scope: GoldScopeFiltersInput,
): AgentBiMetricPreviewFilter[] {
    const validDims = new Set(explore.dimensions.map((d) => d.id));
    const filters: AgentBiMetricPreviewFilter[] = [];

    if (
        scope.requirePositiveHours &&
        fields.cantidadHoras &&
        validDims.has(fields.cantidadHoras)
    ) {
        filters.push({
            fieldId: fields.cantidadHoras,
            operator: 'greaterThan',
            values: [0],
        });
    }
    if (scope.proyectoCode && validDims.has(fields.proyectoCode)) {
        filters.push({
            fieldId: fields.proyectoCode,
            operator: 'equals',
            values: [scope.proyectoCode],
        });
    }
    if (scope.weekRange && validDims.has(fields.semana)) {
        filters.push({
            fieldId: fields.semana,
            operator: 'inBetween',
            values: [scope.weekRange[0], scope.weekRange[1]],
        });
    }
    appendScopedDimensionFilter(
        filters,
        validDims,
        fields.disciplina,
        scope.disciplina,
    );
    appendScopedDimensionFilter(
        filters,
        validDims,
        fields.categoriaObrero,
        scope.categoriaObrero,
        scope.categoriaObreroExclude,
    );
    appendScopedDimensionFilter(
        filters,
        validDims,
        fields.frente,
        scope.frente,
    );
    if (
        scope.cuadrillas &&
        scope.cuadrillas.length > 0 &&
        validDims.has(fields.cuadrilla)
    ) {
        filters.push({
            fieldId: fields.cuadrilla,
            operator: 'equals',
            values: scope.cuadrillas,
        });
    }
    return filters;
}

/** Runs a filtered Lightdash metric-preview query against a validated explore subset. */
export async function runGoldMetricQuery(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    requestedDims: string[],
    requestedMetrics: string[],
    limit: number,
    filters: AgentBiMetricPreviewFilter[] = [],
): Promise<Array<Record<string, unknown>>> {
    const validDims = new Set(explore.dimensions.map((d) => d.id));
    const validMetrics = new Set(explore.metrics.map((m) => m.id));
    const dimensions = Array.from(
        new Set(requestedDims.filter((d) => validDims.has(d))),
    );
    const metrics = Array.from(
        new Set(requestedMetrics.filter((m) => validMetrics.has(m))),
    );
    if (metrics.length === 0) return [];
    if (dimensions.length === 0 && requestedDims.length > 0) return [];

    try {
        const raw = await fetchMetricPreview(projectUuid, {
            exploreName: explore.name,
            dimensions,
            ...(filters.length > 0 ? { filters } : {}),
            metrics,
            limit,
        });
        return parseAgentBiQueryPreview(raw)?.rows ?? [];
    } catch {
        return [];
    }
}
