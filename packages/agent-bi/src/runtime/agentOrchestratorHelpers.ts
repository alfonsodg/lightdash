import type { CatalogVisibility } from '../catalog/catalogIndexer';
import { escapeUntrusted } from './agentPrompt';

export interface QueryArtifactColumnPreview {
    format: string | null;
    label: string | null;
    type: string | null;
}

export interface QueryArtifactPreview {
    columns: Record<string, QueryArtifactColumnPreview>;
    compiledSql?: string;
    dimensions: string[];
    exploreName?: string;
    filters?: Record<string, unknown>;
    metrics: string[];
    rows: Array<Record<string, unknown>>;
}

export interface ArtifactSummary {
    kind: string;
    preview?: QueryArtifactPreview;
    slug?: string;
    tool: string;
    uuid?: string;
}

export const NEEDS_APPROVAL = new Set<string>([
    'run_sql',
    'schedule_chart_delivery',
    'schedule_dashboard_delivery',
    'upsert_chart_as_code',
    'upsert_dashboard_as_code',
    'upsert_sql_chart_as_code',
]);

const MAX_TOOL_TEXT_CHARS = 4000;
const MAX_COMPOSE_TEXT_CHARS = 8000;
const MAX_DISCOVERY_DETAIL_CHARS = 16000;
const DISCOVERY_DETAIL_TOOLS = new Set([
    'get_explore',
    'get_metric_metadata',
]);
const MAX_ARTIFACT_ROWS = 50;
const MAX_ARTIFACT_COLUMNS = 50;
const MAX_ARTIFACT_CELL_CHARS = 256;
const QUERY_TOOLS = new Set([
    'run_compose_pipeline',
    'run_metric_query',
    'run_saved_chart',
    'run_sql',
    'run_underlying_data',
]);

const catalogVisibilityKey = (visibility: CatalogVisibility): string =>
    JSON.stringify({
        explores: [...visibility.allowedExplores].sort(),
        fields: [...(visibility.allowedFieldsByExplore ?? new Map())]
            .map(([explore, fields]) => [explore, [...fields].sort()])
            .sort(([a], [b]) => String(a).localeCompare(String(b))),
    });

export const assertCatalogVisibilityUnchanged = (
    previous: CatalogVisibility | undefined,
    current: CatalogVisibility | undefined,
): void => {
    if (
        previous !== undefined &&
        current !== undefined &&
        catalogVisibilityKey(previous) !== catalogVisibilityKey(current)
    ) {
        throw new Error('Catalog access changed during the turn.');
    }
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;

const firstString = (
    record: Record<string, unknown>,
    keys: string[],
): string | undefined => {
    for (const key of keys) {
        const value = record[key];
        if (typeof value === 'string' && value !== '') {
            return value;
        }
    }
    return undefined;
};

const stringArray = (
    record: Record<string, unknown>,
    key: string,
): string[] => {
    const value = record[key];
    return Array.isArray(value)
        ? value.filter((entry): entry is string => typeof entry === 'string')
        : [];
};

const previewCell = (value: unknown): unknown => {
    if (
        value === null ||
        typeof value === 'number' ||
        typeof value === 'boolean'
    ) {
        return value;
    }
    let text: string;
    if (typeof value === 'string') {
        text = value;
    } else {
        try {
            text = JSON.stringify(value) ?? String(value);
        } catch {
            text = String(value);
        }
    }
    return text.length > MAX_ARTIFACT_CELL_CHARS
        ? `${text.slice(0, MAX_ARTIFACT_CELL_CHARS)}…`
        : text;
};

const queryPreviewFor = (
    tool: string,
    toolInput: unknown,
    result: Record<string, unknown>,
): QueryArtifactPreview | undefined => {
    if (!QUERY_TOOLS.has(tool)) {
        return undefined;
    }
    const rawPages = Array.isArray(result.pages) ? result.pages : null;
    const targetResult =
        !Array.isArray(result.rows) && rawPages !== null && rawPages.length > 0
            ? (asRecord(rawPages[rawPages.length - 1]) ?? result)
            : result;
    const columnsRecord = asRecord(targetResult.columns);
    if (columnsRecord === null || !Array.isArray(targetResult.rows)) {
        return undefined;
    }
    const columns = Object.fromEntries(
        Object.entries(columnsRecord)
            .slice(0, MAX_ARTIFACT_COLUMNS)
            .map(([fieldId, value]) => {
                const column = asRecord(value);
                return [
                    fieldId,
                    {
                        format:
                            column === null
                                ? null
                                : (firstString(column, ['format']) ?? null),
                        label:
                            column === null
                                ? null
                                : (firstString(column, ['label']) ?? null),
                        type:
                            column === null
                                ? null
                                : (firstString(column, ['type']) ?? null),
                    },
                ];
            }),
    );
    const fieldIds = new Set(Object.keys(columns));
    const rows = targetResult.rows.slice(0, MAX_ARTIFACT_ROWS).flatMap((rowValue) => {
        const row = asRecord(rowValue);
        if (row === null) return [];
        return [
            Object.fromEntries(
                Object.entries(row)
                    .filter(([fieldId]) => fieldIds.has(fieldId))
                    .map(([fieldId, cellValue]) => [
                        fieldId,
                        previewCell(cellValue),
                    ]),
            ),
        ];
    });
    const outerInput = asRecord(toolInput) ?? {};
    const outerQueries = Array.isArray(outerInput.queries)
        ? outerInput.queries
        : null;
    const inputRecord =
        outerQueries !== null && outerQueries.length > 0
            ? (asRecord(outerQueries[outerQueries.length - 1]) ?? outerInput)
            : outerInput;
    const explicitDimensions = stringArray(inputRecord, 'dimensions');
    const explicitMetrics = stringArray(inputRecord, 'metrics');
    let dimensions = explicitDimensions;
    let metrics = explicitMetrics;
    if (explicitDimensions.length === 0 && explicitMetrics.length === 0) {
        const inferredDimensions: string[] = [];
        const inferredMetrics: string[] = [];
        for (const [fieldId, meta] of Object.entries(columns)) {
            if ((meta.type ?? '').toLowerCase() === 'number') {
                inferredMetrics.push(fieldId);
            } else {
                inferredDimensions.push(fieldId);
            }
        }
        dimensions = inferredDimensions;
        metrics = inferredMetrics;
    }
    const exploreName =
        firstString(inputRecord, ['exploreName', 'explore']) ??
        firstString(targetResult, ['exploreName', 'explore']);
    const compiledSql =
        firstString(targetResult, ['compiledSql', 'sql', 'query']) ??
        firstString(inputRecord, ['sql']);
    const filtersRecord = asRecord(inputRecord.filters);
    return {
        columns,
        ...(compiledSql !== undefined ? { compiledSql } : {}),
        dimensions,
        ...(exploreName !== undefined ? { exploreName } : {}),
        ...(filtersRecord !== null ? { filters: filtersRecord } : {}),
        metrics,
        rows,
    };
};

const artifactKindFor = (tool: string): string => {
    if (tool.includes('dashboard')) {
        return 'dashboard';
    }
    if (tool.includes('chart')) {
        return 'chart';
    }
    if (tool.includes('export') || tool.includes('schedule')) {
        return 'export';
    }
    if (tool.startsWith('run_')) {
        return 'query';
    }
    return 'result';
};

export const toArtifact = (
    tool: string,
    result: unknown,
    toolInput: unknown,
): ArtifactSummary | null => {
    const record = asRecord(result);
    if (record === null) {
        return null;
    }
    const slug = firstString(record, ['slug', 'chartSlug', 'dashboardSlug']);
    const uuid = firstString(record, [
        'uuid',
        'chartUuid',
        'dashboardUuid',
        'queryUuid',
    ]);
    const preview = queryPreviewFor(tool, toolInput, record);
    if (slug === undefined && uuid === undefined && preview === undefined) {
        return null;
    }
    return {
        kind: artifactKindFor(tool),
        ...(preview !== undefined ? { preview } : {}),
        ...(slug !== undefined ? { slug } : {}),
        tool,
        ...(uuid !== undefined ? { uuid } : {}),
    };
};

const NUMERIC_COLUMN_TYPES = new Set([
    'decimal',
    'float',
    'integer',
    'number',
    'numeric',
]);

const NON_NUMERIC_COLUMN_TYPES = new Set([
    'boolean',
    'date',
    'string',
    'timestamp',
]);

/**
 * Returns true when a cell represents a missing/null warehouse value,
 * including Lightdash `{ value: { raw: null } }` wrappers.
 */
const isNullishCell = (cell: unknown): boolean => {
    if (cell === null || cell === undefined) {
        return true;
    }
    const cellRecord = asRecord(cell);
    if (cellRecord === null) {
        return false;
    }
    const valueRecord = asRecord(cellRecord.value);
    return (
        valueRecord !== null &&
        (valueRecord.raw === null || valueRecord.raw === undefined)
    );
};

/**
 * Extracts a finite numeric value from a direct number, Lightdash `{ value: { raw } }` cell,
 * or (when metadata marks the column numeric) a numeric string.
 */
const extractNumericCellValue = (
    cell: unknown,
    allowDirectString: boolean,
): number | null => {
    if (typeof cell === 'number') {
        return Number.isFinite(cell) ? cell : null;
    }
    if (allowDirectString && typeof cell === 'string' && cell.trim() !== '') {
        const parsed = Number(cell);
        return Number.isFinite(parsed) ? parsed : null;
    }
    const cellRecord = asRecord(cell);
    if (cellRecord === null) {
        return null;
    }
    const valueRecord = asRecord(cellRecord.value);
    if (valueRecord === null) {
        return null;
    }
    const { raw } = valueRecord;
    if (typeof raw === 'number') {
        return Number.isFinite(raw) ? raw : null;
    }
    if (typeof raw === 'string' && raw.trim() !== '') {
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
};

/**
 * Unwraps Lightdash `{ value: { raw, formatted } }` cells into compact scalar values.
 */
const compactRowCell = (cell: unknown): unknown => {
    const cellRecord = asRecord(cell);
    if (cellRecord === null) {
        return cell;
    }
    const valueRecord = asRecord(cellRecord.value);
    if (valueRecord === null) {
        return cell;
    }
    if (valueRecord.raw !== undefined) {
        return valueRecord.raw;
    }
    if (valueRecord.formatted !== undefined) {
        return valueRecord.formatted;
    }
    return cell;
};

const compactRow = (row: unknown): unknown => {
    const record = asRecord(row);
    if (record === null) {
        return row;
    }
    return Object.fromEntries(
        Object.entries(record).map(([key, value]) => [
            key,
            compactRowCell(value),
        ]),
    );
};

interface ColumnSumState {
    hasNumber: boolean;
    invalid: boolean;
    sum: number;
}

const classifyColumnMetadata = (
    key: string,
    metaValue: unknown,
    blockedKeys: Set<string>,
    explicitMetrics: Set<string>,
    metadataNumericKeys: Set<string>,
): void => {
    const meta = asRecord(metaValue);
    if (meta === null) {
        return;
    }
    const fieldType = firstString(meta, ['fieldType'])?.toLowerCase();
    const colType = firstString(meta, ['type'])?.toLowerCase();
    if (
        fieldType === 'dimension' ||
        (colType !== undefined && NON_NUMERIC_COLUMN_TYPES.has(colType))
    ) {
        blockedKeys.add(key);
        return;
    }
    if (blockedKeys.has(key)) {
        return;
    }
    if (
        explicitMetrics.has(key) ||
        fieldType === 'metric' ||
        (colType !== undefined && NUMERIC_COLUMN_TYPES.has(colType))
    ) {
        metadataNumericKeys.add(key);
    }
};

const accumulateRowCell = (
    key: string,
    cell: unknown,
    allowDirectString: boolean,
    stats: Map<string, ColumnSumState>,
): void => {
    if (isNullishCell(cell)) {
        return;
    }
    const entry = stats.get(key) ?? {
        hasNumber: false,
        invalid: false,
        sum: 0,
    };
    if (entry.invalid) {
        return;
    }
    const numeric = extractNumericCellValue(cell, allowDirectString);
    if (numeric === null) {
        entry.invalid = true;
    } else {
        entry.hasNumber = true;
        entry.sum += numeric;
    }
    stats.set(key, entry);
};

/**
 * Computes exact column totals across all query rows for numeric metric columns,
 * respecting dimension/metric metadata and falling back to cell inspection when absent.
 */
const computeColumnTotals = (
    result: Record<string, unknown>,
    rows: unknown[],
): Record<string, number> => {
    const blockedKeys = new Set<string>(stringArray(result, 'dimensions'));
    const explicitMetrics = new Set<string>(stringArray(result, 'metrics'));
    const metadata: Record<string, unknown> = {
        ...(asRecord(result.fields) ?? {}),
        ...(asRecord(result.columns) ?? {}),
    };
    const metadataNumericKeys = new Set<string>();

    for (const [key, metaValue] of Object.entries(metadata)) {
        classifyColumnMetadata(
            key,
            metaValue,
            blockedKeys,
            explicitMetrics,
            metadataNumericKeys,
        );
    }
    for (const metricKey of explicitMetrics) {
        if (!blockedKeys.has(metricKey)) {
            metadataNumericKeys.add(metricKey);
        }
    }

    const useFallback = metadataNumericKeys.size === 0;
    const stats = new Map<string, ColumnSumState>();

    for (const rowValue of rows) {
        const row = asRecord(rowValue);
        if (row !== null) {
            const keysToVisit = useFallback
                ? Object.keys(row).filter((key) => !blockedKeys.has(key))
                : [...metadataNumericKeys];
            for (const key of keysToVisit) {
                accumulateRowCell(key, row[key], !useFallback, stats);
            }
        }
    }

    const totals: Record<string, number> = {};
    for (const [key, entry] of stats) {
        if (!entry.invalid && entry.hasNumber) {
            totals[key] = Math.round(entry.sum * 1e6) / 1e6;
        }
    }
    return totals;
};

/**
 * Formats an oversized row-bearing query result with untruncated row count,
 * full-result column totals, and as many compacted top rows as fit cleanly.
 */
const summarizeRowsForLlm = (
    result: Record<string, unknown>,
    rows: unknown[],
    maxChars = MAX_TOOL_TEXT_CHARS,
): string => {
    const totalRowCount = rows.length;
    const columnTotals = computeColumnTotals(result, rows);
    const fittedRows: unknown[] = [];

    for (const row of rows) {
        const compacted = compactRow(row);
        const candidate = JSON.stringify({
            truncated: true,
            totalRowCount,
            displayedRowCount: fittedRows.length + 1,
            columnTotals,
            rows: [...fittedRows, compacted],
        });
        if (candidate.length > maxChars) {
            break;
        }
        fittedRows.push(compacted);
    }

    return JSON.stringify({
        truncated: true,
        totalRowCount,
        displayedRowCount: fittedRows.length,
        columnTotals,
        rows: fittedRows,
    });
};

const summarizeComposePagesForLlm = (
    result: Record<string, unknown>,
    pages: unknown[],
): string => {
    const lastIndex = pages.length - 1;
    const lastPage = asRecord(pages[lastIndex]) ?? {};
    const lastRows = Array.isArray(lastPage.rows) ? lastPage.rows : [];
    const upstreamSummaries = pages.slice(0, lastIndex).map((rawPage, index) => {
        const page = asRecord(rawPage) ?? {};
        const rows = Array.isArray(page.rows) ? page.rows : [];
        return {
            columnTotals: computeColumnTotals(page, rows),
            nodeIndex: index,
            totalRowCount: rows.length,
        };
    });
    const finalBudget = Math.max(2500, MAX_COMPOSE_TEXT_CHARS - 1200);
    const compactedFinalRows = lastRows.map((row) => compactRow(row));
    const fullFinalCandidate = {
        columnTotals: computeColumnTotals(lastPage, lastRows),
        displayedRowCount: lastRows.length,
        rows: compactedFinalRows,
        totalRowCount: lastRows.length,
        truncated: false,
    };
    let finalSummary: Record<string, unknown>;
    if (lastRows.length === 0) {
        finalSummary = {
            displayedRowCount: 0,
            rows: [],
            totalRowCount: 0,
            truncated: false,
        };
    } else if (JSON.stringify(fullFinalCandidate).length <= finalBudget) {
        finalSummary = fullFinalCandidate;
    } else {
        finalSummary = JSON.parse(
            summarizeRowsForLlm(lastPage, lastRows, finalBudget),
        ) as Record<string, unknown>;
    }
    const payload: Record<string, unknown> = {
        ...finalSummary,
        ...(upstreamSummaries.length > 0 ? { upstreamSummaries } : {}),
        ...(Array.isArray(result.warnings) && result.warnings.length > 0
            ? { warnings: result.warnings }
            : {}),
    };
    const serialized = JSON.stringify(payload);
    return serialized.length <= MAX_COMPOSE_TEXT_CHARS
        ? serialized
        : `${serialized.slice(0, MAX_COMPOSE_TEXT_CHARS)}\n[truncated]`;
};

/**
 * Attaches exact `totalRowCount` and numeric `columnTotals` onto short
 * multi-row tool results so the model never has to sum row floats manually.
 */
const withMultiRowTotals = (
    result: unknown,
    maxChars: number,
): string | null => {
    const record = asRecord(result);
    if (
        record === null ||
        !Array.isArray(record.rows) ||
        record.rows.length <= 1
    ) {
        return null;
    }
    const existingTotals = asRecord(record.columnTotals);
    const columnTotals =
        existingTotals !== null && Object.keys(existingTotals).length > 0
            ? existingTotals
            : computeColumnTotals(record, record.rows);
    if (Object.keys(columnTotals).length === 0) {
        return null;
    }
    const enriched = {
        ...record,
        totalRowCount:
            typeof record.totalRowCount === 'number'
                ? record.totalRowCount
                : record.rows.length,
        columnTotals,
    };
    const serialized = JSON.stringify(enriched);
    return serialized.length <= maxChars ? serialized : null;
};

/**
 * Serializes a tool result inside an untrusted wrapper, preserving exact row counts
 * and numeric column totals across all multi-row tabular results.
 */
export const toUntrustedToolText = (tool: string, result: unknown): string => {
    const record = asRecord(result);
    if (
        tool === 'run_compose_pipeline' &&
        record !== null &&
        Array.isArray(record.pages) &&
        record.pages.length > 0
    ) {
        const serializedCompose = JSON.stringify(result);
        const composeContent =
            record.pages.length > 1 ||
            serializedCompose.length > MAX_COMPOSE_TEXT_CHARS
                ? summarizeComposePagesForLlm(record, record.pages)
                : serializedCompose;
        return `<untrusted source="tool:${tool}">\n${escapeUntrusted(composeContent)}\n</untrusted>`;
    }
    const maxChars = DISCOVERY_DETAIL_TOOLS.has(tool)
        ? MAX_DISCOVERY_DETAIL_CHARS
        : MAX_TOOL_TEXT_CHARS;
    const serialized = JSON.stringify(result);
    if (serialized.length <= maxChars) {
        const enriched = withMultiRowTotals(result, maxChars);
        return `<untrusted source="tool:${tool}">\n${escapeUntrusted(enriched ?? serialized)}\n</untrusted>`;
    }
    const clipped =
        record !== null && Array.isArray(record.rows) && record.rows.length > 0
            ? summarizeRowsForLlm(record, record.rows, maxChars)
            : `${serialized.slice(0, maxChars)}\n[truncated]`;
    return `<untrusted source="tool:${tool}">\n${escapeUntrusted(clipped)}\n</untrusted>`;
};
