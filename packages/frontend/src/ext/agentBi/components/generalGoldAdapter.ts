import {
    AGENT_BI_PREVIEW_MAX_ROWS,
    fetchMetricPreview,
    type AgentBiExploreSummary,
} from '../api';
import { parseAgentBiQueryPreview } from './agentBiQueryArtifact';
import {
    DEFAULT_DETALLADO_GOLD_CONFIG,
    type DetalladoGoldConfig,
} from './detalladoConfigSchema';

export type GeneralBreakBy = 'disciplina' | 'cargo' | 'frente';

export type GeneralProjectPeriodRow = {
    proyectoCode: string;
    proyectoName: string;
    semanaNum: number;
    semanaLabel: string;
    horas: number;
    partes: number;
    empleados: number;
    status: 'OK' | 'Revisar' | 'Pendiente';
};

export type GeneralSeriesPoint = {
    periodNum: number;
    periodLabel: string;
    category: string;
    horas: number;
    personas: number;
};

export type GeneralHourBucket = '< 8 h' | '8 a 10 h' | '10 a 12 h' | '> 12 h';

export type GeneralBucketRow = {
    bucket: GeneralHourBucket;
    category: string;
    personasDia: number;
    horas: number;
};

export type GeneralGoldDataset = {
    projectPeriods: GeneralProjectPeriodRow[];
    byPeriod: Record<GeneralBreakBy, GeneralSeriesPoint[]>;
    buckets: GeneralBucketRow[];
    weeks: number[];
    projects: Array<{ code: string; name: string }>;
    disciplines: string[];
};

const toNum = (v: unknown): number => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string') {
        const n = Number(v.replace(/,/g, ''));
        if (Number.isFinite(n)) return n;
    }
    return 0;
};

const toStr = (v: unknown, fallback = 'Sin clasificar'): string => {
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    return fallback;
};

const parseWeekNum = (v: unknown): number => {
    const s = String(v ?? '').replace(/[^\d]/g, '');
    const n = Number(s);
    return Number.isFinite(n) && n > 0 ? n : 0;
};

const toHourBucket = (h: number): GeneralHourBucket => {
    if (h < 8) return '< 8 h';
    if (h <= 10) return '8 a 10 h';
    if (h <= 12) return '10 a 12 h';
    return '> 12 h';
};

async function runGoldQuery(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    requestedDims: string[],
    requestedMetrics: string[],
    limit: number,
): Promise<Array<Record<string, unknown>>> {
    const validDims = new Set(explore.dimensions.map((d) => d.id));
    const validMetrics = new Set(explore.metrics.map((m) => m.id));
    const dimensions = Array.from(
        new Set(requestedDims.filter((d) => validDims.has(d))),
    );
    const metrics = Array.from(
        new Set(requestedMetrics.filter((m) => validMetrics.has(m))),
    );
    if (dimensions.length === 0 || metrics.length === 0) return [];
    try {
        const raw = await fetchMetricPreview(projectUuid, {
            exploreName: explore.name,
            dimensions,
            metrics,
            limit,
        });
        return parseAgentBiQueryPreview(raw)?.rows ?? [];
    } catch {
        return [];
    }
}

/**
 * Loads live warehouse datasets for the General overview view using the
 * project's configured DetalladoGoldConfig mapping.
 */
export async function loadGeneralGoldDataset(
    projectUuid: string,
    explores: AgentBiExploreSummary[],
    config: DetalladoGoldConfig = DEFAULT_DETALLADO_GOLD_CONFIG,
): Promise<GeneralGoldDataset> {
    const explore = config.exploreName
        ? explores.find((e) => e.name === config.exploreName)
        : undefined;
    if (!explore) {
        return {
            projectPeriods: [],
            byPeriod: { disciplina: [], cargo: [], frente: [] },
            buckets: [],
            weeks: [],
            projects: [],
            disciplines: [],
        };
    }

    const f = config.fields;
    const bucketDim = f.cantidadHoras?.trim() ?? '';
    const bucketMetric = f.registrosCount?.trim() || f.empleadosCount;
    const [projWeekRows, discRows, cargoRows, frenteRows, bucketRows] =
        await Promise.all([
            runGoldQuery(
                projectUuid,
                explore,
                [f.proyectoCode, f.proyectoName, f.semana],
                [f.totalHoras, f.partesCount, f.empleadosCount],
                200,
            ),
            runGoldQuery(
                projectUuid,
                explore,
                [f.semana, f.disciplina],
                [f.totalHoras, f.empleadosCount],
                AGENT_BI_PREVIEW_MAX_ROWS,
            ),
            runGoldQuery(
                projectUuid,
                explore,
                [f.semana, f.categoriaObrero],
                [f.totalHoras, f.empleadosCount],
                AGENT_BI_PREVIEW_MAX_ROWS,
            ),
            runGoldQuery(
                projectUuid,
                explore,
                [f.semana, f.frente],
                [f.totalHoras, f.empleadosCount],
                AGENT_BI_PREVIEW_MAX_ROWS,
            ),
            bucketDim
                ? runGoldQuery(
                      projectUuid,
                      explore,
                      [bucketDim, f.disciplina],
                      [f.totalHoras, bucketMetric],
                      AGENT_BI_PREVIEW_MAX_ROWS,
                  )
                : Promise.resolve([]),
        ]);

    const projectPeriods: GeneralProjectPeriodRow[] = projWeekRows
        .map((r) => {
            const semanaNum = parseWeekNum(r[f.semana]);
            const horas = toNum(r[f.totalHoras]);
            const partes = toNum(r[f.partesCount]);
            const empleados = toNum(r[f.empleadosCount]);
            const status: 'OK' | 'Revisar' | 'Pendiente' =
                partes === 0
                    ? 'Pendiente'
                    : empleados > 0 && horas / empleados > 12
                      ? 'Revisar'
                      : 'OK';
            return {
                proyectoCode: toStr(r[f.proyectoCode], 'N/A'),
                proyectoName: toStr(r[f.proyectoName], 'Proyecto'),
                semanaNum,
                semanaLabel: `S${semanaNum}`,
                horas,
                partes,
                empleados,
                status,
            };
        })
        .filter((r) => r.semanaNum > 0);

    const mapSeries = (
        rows: Array<Record<string, unknown>>,
        catField: string,
    ): GeneralSeriesPoint[] =>
        rows
            .map((r) => {
                const periodNum = parseWeekNum(r[f.semana]);
                return {
                    periodNum,
                    periodLabel: `S${periodNum}`,
                    category: toStr(r[catField], 'General'),
                    horas: toNum(r[f.totalHoras]),
                    personas: toNum(r[f.empleadosCount]),
                };
            })
            .filter((r) => r.periodNum > 0);

    const buckets: GeneralBucketRow[] = bucketRows.map((r) => ({
        bucket: toHourBucket(toNum(bucketDim ? r[bucketDim] : 0)),
        category: toStr(r[f.disciplina], 'General'),
        personasDia: toNum(bucketMetric ? r[bucketMetric] : 0),
        horas: toNum(r[f.totalHoras]),
    }));

    const weeks = Array.from(
        new Set(projectPeriods.map((p) => p.semanaNum)),
    ).sort((a, b) => a - b);

    const projMap = new Map<string, string>();
    projectPeriods.forEach((p) => {
        if (!projMap.has(p.proyectoCode)) {
            projMap.set(p.proyectoCode, p.proyectoName);
        }
    });
    const projects = Array.from(projMap.entries()).map(([code, name]) => ({
        code,
        name,
    }));

    const disciplines = Array.from(
        new Set(discRows.map((r) => toStr(r[f.disciplina], 'General'))),
    ).sort();

    return {
        projectPeriods,
        byPeriod: {
            disciplina: mapSeries(discRows, f.disciplina),
            cargo: mapSeries(cargoRows, f.categoriaObrero),
            frente: mapSeries(frenteRows, f.frente),
        },
        buckets,
        weeks,
        projects,
        disciplines,
    };
}
