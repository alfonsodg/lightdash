import { fetchMetricPreview, type AgentBiExploreSummary } from '../api';
import {
    parseAgentBiQueryPreview,
    type AgentBiQueryPreview,
} from './agentBiQueryArtifact';

export type AnalyticsWeeklyPoint = {
    area: string;
    disciplina: string;
    frente: string;
    hhGanadas: number;
    hhGastadas: number;
    hhGanadasAcum: number;
    hhGastadasAcum: number;
    hhPerdidasAcum: number;
    pfAcumulado: number;
    pfSemanal: number;
    proyecto: string;
    subfase: string;
    week: string;
};

export type AnalyticsHierarchyRow = {
    area: string;
    avancePct: number;
    cantFisicoSem: number;
    commoditie: string;
    disciplina: string;
    frente: string;
    hhGanadasAcum: number;
    hhGanadasSem: number;
    hhGastadasAcum: number;
    hhGastadasSem: number;
    hhPresupuesto: number;
    id: string;
    modSem: number;
    pfAcum: number;
    pfSem: number;
    proyecto: string;
    qtyEjecutada: number;
    qtyPresupuesto: number;
    week: string;
};

export type AnalyticsCrewRow = {
    cuadrilla: string;
    gang: string;
    horas: number;
    partes: number;
    pfEstimado: number;
};

export type AnalyticsDowntimeRow = {
    createdAt: string;
    front: string;
    gang: string;
    hh: number;
    id: string;
    minutes: number;
    responsibility: string;
    status: string;
};

export type AnalyticsSourceExplore = {
    exploreName: string;
    label: string;
    preview: AgentBiQueryPreview;
};

export type AnalyticsDataset = {
    areas: string[];
    crewRows: AnalyticsCrewRow[];
    disciplinas: string[];
    downtimeRows: AnalyticsDowntimeRow[];
    frentes: string[];
    hierarchyRows: AnalyticsHierarchyRow[];
    proyectos: string[];
    sourceExplores: AnalyticsSourceExplore[];
    weeklyPoints: AnalyticsWeeklyPoint[];
    weeks: string[];
};

const extractCellValue = (cell: unknown): unknown => {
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

const toNum = (cell: unknown): number => {
    const raw = extractCellValue(cell);
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string') {
        const parsed = Number(raw.replace(/,/g, ''));
        return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
};

const toStr = (cell: unknown, fallback = 'General'): string => {
    const raw = extractCellValue(cell);
    if (raw === null || raw === undefined) return fallback;
    const str = String(raw).trim();
    return str.length > 0 ? str : fallback;
};

/** Executes a bounded preview query on a single explore. */
const runExploreQuery = async (
    projectUuid: string,
    explore: AgentBiExploreSummary,
    maxDims = 4,
    maxMetrics = 2,
    limit = 80,
): Promise<AgentBiQueryPreview | null> => {
    const dimensions = explore.dimensions.slice(0, maxDims).map((d) => d.id);
    const metrics = explore.metrics.slice(0, maxMetrics).map((m) => m.id);
    if (dimensions.length === 0 && metrics.length === 0) return null;
    try {
        const raw = await fetchMetricPreview(projectUuid, {
            dimensions,
            exploreName: explore.name,
            limit,
            metrics,
        });
        return parseAgentBiQueryPreview(raw);
    } catch {
        return null;
    }
};

/** Builds a normalized generic analytics dataset from arbitrary project explores. */
const buildGenericDataset = (
    sourceExplores: AnalyticsSourceExplore[],
): AnalyticsDataset => {
    const weeklyPoints: AnalyticsWeeklyPoint[] = [];
    const hierarchyRows: AnalyticsHierarchyRow[] = [];
    const crewRows: AnalyticsCrewRow[] = [];

    const primary = sourceExplores[0];
    if (primary) {
        const { dimensions, metrics, rows } = primary.preview;
        const weekKey = dimensions[0];
        const areaKey = dimensions[1];
        const frontKey = dimensions[2];
        const discKey = dimensions[3];
        const metricKey = metrics[0];
        const secondaryMetricKey = metrics[1];

        let runningTotal = 0;
        rows.forEach((row, idx) => {
            const val = metricKey ? toNum(row[metricKey]) : 0;
            const secondVal = secondaryMetricKey
                ? toNum(row[secondaryMetricKey])
                : 0;
            runningTotal += val;
            const week = weekKey
                ? toStr(row[weekKey], `P${idx + 1}`)
                : `P${idx + 1}`;
            const area = areaKey ? toStr(row[areaKey]) : primary.label;
            const frente = frontKey ? toStr(row[frontKey]) : 'General';
            const disciplina = discKey ? toStr(row[discKey]) : primary.label;

            weeklyPoints.push({
                area,
                disciplina,
                frente,
                hhGanadas: val,
                hhGastadas: val,
                hhGanadasAcum: runningTotal,
                hhGastadasAcum: runningTotal,
                hhPerdidasAcum: 0,
                pfAcumulado: 1,
                pfSemanal: 1,
                proyecto: primary.label,
                subfase: area,
                week,
            });
            hierarchyRows.push({
                area,
                avancePct: 100,
                cantFisicoSem: secondVal,
                commoditie: disciplina,
                disciplina,
                frente,
                hhGanadasAcum: runningTotal,
                hhGanadasSem: val,
                hhGastadasAcum: runningTotal,
                hhGastadasSem: val,
                hhPresupuesto: val,
                id: `${primary.exploreName}-${idx}`,
                modSem: secondVal,
                pfAcum: 1,
                pfSem: 1,
                proyecto: primary.label,
                qtyEjecutada: secondVal,
                qtyPresupuesto: secondVal,
                week,
            });
        });
    }

    const uniqueSorted = (values: string[]) =>
        Array.from(new Set(values.filter(Boolean))).sort();

    return {
        areas: uniqueSorted(weeklyPoints.map((p) => p.area)),
        crewRows,
        disciplinas: uniqueSorted(weeklyPoints.map((p) => p.disciplina)),
        downtimeRows: [],
        frentes: uniqueSorted(weeklyPoints.map((p) => p.frente)),
        hierarchyRows,
        proyectos: uniqueSorted(weeklyPoints.map((p) => p.proyecto)),
        sourceExplores,
        weeklyPoints,
        weeks: uniqueSorted(weeklyPoints.map((p) => p.week)),
    };
};

/** Loads a generic analytics dataset from the active project's explores. */
export const loadAnalyticsDataset = async (
    projectUuid: string,
    explores: AgentBiExploreSummary[],
): Promise<AnalyticsDataset> => {
    const targets = explores.slice(0, 5);
    const settled = await Promise.all(
        targets.map(async (exp) => {
            const preview = await runExploreQuery(projectUuid, exp, 4, 2, 80);
            if (!preview || preview.rows.length === 0) return null;
            return {
                exploreName: exp.name,
                label: exp.label,
                preview,
            };
        }),
    );
    const sourceExplores = settled.filter(
        (item): item is AnalyticsSourceExplore => item !== null,
    );
    return buildGenericDataset(sourceExplores);
};

/** Formats large numeric values using compact M/k suffixes. */
export const formatCompactNumber = (n: number): string => {
    if (!Number.isFinite(n)) return '0';
    if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
    return n.toFixed(0);
};

/** Formats numeric values with fixed decimal places. */
export const formatDecimal = (n: number, decimals = 2): string =>
    Number.isFinite(n) ? n.toFixed(decimals) : '0.00';
