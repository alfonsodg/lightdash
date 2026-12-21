import { AGENT_BI_PREVIEW_MAX_ROWS, type AgentBiExploreSummary } from '../api';
import {
    DEFAULT_DETALLADO_GOLD_CONFIG,
    type DetalladoGoldConfig,
} from './detalladoConfigSchema';
import {
    buildGoldScopeFilters,
    runGoldMetricQuery,
    toGoldNum,
    toGoldStr,
} from './goldQueryFilters';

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

/**
 * Loads worked-hour distribution buckets (`> 0` worked hours) scoped by
 * optional project code and week range for General Overview charts.
 */
export async function loadGeneralBucketRows(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    config: DetalladoGoldConfig,
    scope: {
        proyectoCode?: string;
        weekRange?: [number, number];
    } = {},
): Promise<GeneralBucketRow[]> {
    const f = config.fields;
    const bucketDim = f.cantidadHoras?.trim() ?? '';
    const bucketMetric = f.registrosCount?.trim() || f.empleadosCount;
    if (!bucketDim) return [];

    const filters = buildGoldScopeFilters(explore, f, {
        proyectoCode: scope.proyectoCode,
        requirePositiveHours: true,
        weekRange: scope.weekRange,
    });

    const bucketRows = await runGoldMetricQuery(
        projectUuid,
        explore,
        [bucketDim, f.disciplina],
        [f.totalHoras, bucketMetric],
        AGENT_BI_PREVIEW_MAX_ROWS,
        filters,
    );

    return bucketRows.map((r) => ({
        bucket: toHourBucket(toGoldNum(r[bucketDim])),
        category: toGoldStr(r[f.disciplina], 'General'),
        personasDia: toGoldNum(bucketMetric ? r[bucketMetric] : 0),
        horas: toGoldNum(r[f.totalHoras]),
    }));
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
    const [projWeekRows, discRows, cargoRows, frenteRows, buckets] =
        await Promise.all([
            runGoldMetricQuery(
                projectUuid,
                explore,
                [f.proyectoCode, f.proyectoName, f.semana],
                [f.totalHoras, f.partesCount, f.empleadosCount],
                AGENT_BI_PREVIEW_MAX_ROWS,
            ),
            runGoldMetricQuery(
                projectUuid,
                explore,
                [f.semana, f.disciplina],
                [f.totalHoras, f.empleadosCount],
                AGENT_BI_PREVIEW_MAX_ROWS,
            ),
            runGoldMetricQuery(
                projectUuid,
                explore,
                [f.semana, f.categoriaObrero],
                [f.totalHoras, f.empleadosCount],
                AGENT_BI_PREVIEW_MAX_ROWS,
            ),
            runGoldMetricQuery(
                projectUuid,
                explore,
                [f.semana, f.frente],
                [f.totalHoras, f.empleadosCount],
                AGENT_BI_PREVIEW_MAX_ROWS,
            ),
            loadGeneralBucketRows(projectUuid, explore, config),
        ]);

    const projectPeriods: GeneralProjectPeriodRow[] = projWeekRows
        .map((r) => {
            const semanaNum = parseWeekNum(r[f.semana]);
            const horas = toGoldNum(r[f.totalHoras]);
            const partes = toGoldNum(r[f.partesCount]);
            const empleados = toGoldNum(r[f.empleadosCount]);
            const status: 'OK' | 'Revisar' | 'Pendiente' =
                partes === 0
                    ? 'Pendiente'
                    : empleados > 0 && horas / empleados > 12
                      ? 'Revisar'
                      : 'OK';
            return {
                proyectoCode: toGoldStr(r[f.proyectoCode], 'N/A'),
                proyectoName: toGoldStr(r[f.proyectoName], 'Proyecto'),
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
                    category: toGoldStr(r[catField], 'General'),
                    horas: toGoldNum(r[f.totalHoras]),
                    personas: toGoldNum(r[f.empleadosCount]),
                };
            })
            .filter((r) => r.periodNum > 0);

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
        new Set(discRows.map((r) => toGoldStr(r[f.disciplina], 'General'))),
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
