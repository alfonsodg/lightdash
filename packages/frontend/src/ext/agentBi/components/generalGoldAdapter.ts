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
    partesOk: number;
    partesRevisar: number;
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

const NULL_CATEGORY_LABEL = 'Sin clasificar';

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

const mapSeriesRows = (
    rows: Array<Record<string, unknown>>,
    semanaField: string,
    catField: string,
    totalHorasField: string,
    empleadosField: string,
): GeneralSeriesPoint[] =>
    rows
        .map((r) => {
            const periodNum = parseWeekNum(r[semanaField]);
            return {
                periodNum,
                periodLabel: `S${periodNum}`,
                category: toGoldStr(r[catField], NULL_CATEGORY_LABEL),
                horas: toGoldNum(r[totalHorasField]),
                personas: toGoldNum(r[empleadosField]),
            };
        })
        .filter((r) => r.periodNum > 0);

/**
 * Loads worked-hour distribution buckets (`> 0` worked hours) scoped by
 * optional project code, week range, and discipline for General Overview charts.
 */
export async function loadGeneralBucketRows(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    config: DetalladoGoldConfig,
    scope: {
        disciplina?: string;
        proyectoCode?: string;
        weekRange?: [number, number];
    } = {},
): Promise<GeneralBucketRow[]> {
    const f = config.fields;
    const bucketDim = f.cantidadHoras?.trim() ?? '';
    const bucketMetric = f.registrosCount?.trim() || f.empleadosCount;
    if (!bucketDim) return [];

    const filters = buildGoldScopeFilters(explore, f, {
        disciplina: scope.disciplina,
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
        category: toGoldStr(r[f.disciplina], NULL_CATEGORY_LABEL),
        personasDia: toGoldNum(bucketMetric ? r[bucketMetric] : 0),
        horas: toGoldNum(r[f.totalHoras]),
    }));
}

/**
 * Loads period breakdowns (`disciplina`, `cargo`, `frente`) scoped optionally
 * to a single project code and/or discipline.
 */
export async function loadGeneralByPeriod(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    config: DetalladoGoldConfig,
    scope: { disciplina?: string; proyectoCode?: string } = {},
): Promise<Record<GeneralBreakBy, GeneralSeriesPoint[]>> {
    const f = config.fields;
    const filters = buildGoldScopeFilters(explore, f, {
        disciplina: scope.disciplina,
        proyectoCode: scope.proyectoCode,
    });
    const [discRows, cargoRows, frenteRows] = await Promise.all([
        runGoldMetricQuery(
            projectUuid,
            explore,
            [f.semana, f.disciplina],
            [f.totalHoras, f.empleadosCount],
            AGENT_BI_PREVIEW_MAX_ROWS,
            filters,
        ),
        runGoldMetricQuery(
            projectUuid,
            explore,
            [f.semana, f.categoriaObrero],
            [f.totalHoras, f.empleadosCount],
            AGENT_BI_PREVIEW_MAX_ROWS,
            filters,
        ),
        runGoldMetricQuery(
            projectUuid,
            explore,
            [f.semana, f.frente],
            [f.totalHoras, f.empleadosCount],
            AGENT_BI_PREVIEW_MAX_ROWS,
            filters,
        ),
    ]);
    return {
        disciplina: mapSeriesRows(
            discRows,
            f.semana,
            f.disciplina,
            f.totalHoras,
            f.empleadosCount,
        ),
        cargo: mapSeriesRows(
            cargoRows,
            f.semana,
            f.categoriaObrero,
            f.totalHoras,
            f.empleadosCount,
        ),
        frente: mapSeriesRows(
            frenteRows,
            f.semana,
            f.frente,
            f.totalHoras,
            f.empleadosCount,
        ),
    };
}

/**
 * Loads project-by-week summary rows with exact >12h daily alert counts,
 * optionally scoped by discipline or project code so KPIs and matrix reconcile.
 */
export async function loadGeneralProjectPeriods(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    config: DetalladoGoldConfig,
    scope: { disciplina?: string; proyectoCode?: string } = {},
): Promise<GeneralProjectPeriodRow[]> {
    const f = config.fields;
    const bucketDim = f.cantidadHoras?.trim() ?? '';
    const validDims = new Set(explore.dimensions.map((d) => d.id));
    const canQueryOver12 = Boolean(bucketDim && validDims.has(bucketDim));
    const baseFilters = buildGoldScopeFilters(explore, f, {
        disciplina: scope.disciplina,
        proyectoCode: scope.proyectoCode,
    });

    const [projWeekRows, over12Rows] = await Promise.all([
        runGoldMetricQuery(
            projectUuid,
            explore,
            [f.proyectoCode, f.proyectoName, f.semana],
            [f.totalHoras, f.partesCount, f.empleadosCount],
            AGENT_BI_PREVIEW_MAX_ROWS,
            baseFilters,
        ),
        canQueryOver12
            ? runGoldMetricQuery(
                  projectUuid,
                  explore,
                  [f.proyectoCode, f.semana],
                  [f.partesCount],
                  AGENT_BI_PREVIEW_MAX_ROWS,
                  [
                      ...baseFilters,
                      {
                          fieldId: bucketDim,
                          operator: 'greaterThan',
                          values: [12],
                      },
                  ],
              )
            : Promise.resolve([]),
    ]);

    const over12ByProjWeek = new Map<string, number>();
    for (const r of over12Rows) {
        const code = toGoldStr(r[f.proyectoCode], 'N/A');
        const week = parseWeekNum(r[f.semana]);
        if (week > 0) {
            over12ByProjWeek.set(
                `${code}::${week}`,
                toGoldNum(r[f.partesCount]),
            );
        }
    }

    return projWeekRows
        .map((r) => {
            const proyectoCode = toGoldStr(r[f.proyectoCode], 'N/A');
            const semanaNum = parseWeekNum(r[f.semana]);
            const horas = toGoldNum(r[f.totalHoras]);
            const partes = toGoldNum(r[f.partesCount]);
            const empleados = toGoldNum(r[f.empleadosCount]);
            const partesRevisar = canQueryOver12
                ? Math.min(
                      partes,
                      over12ByProjWeek.get(`${proyectoCode}::${semanaNum}`) ??
                          0,
                  )
                : 0;
            const partesOk = Math.max(0, partes - partesRevisar);
            const status: 'OK' | 'Revisar' | 'Pendiente' =
                partes === 0
                    ? 'Pendiente'
                    : partesRevisar > 0
                      ? 'Revisar'
                      : 'OK';
            return {
                proyectoCode,
                proyectoName: toGoldStr(r[f.proyectoName], 'Proyecto'),
                semanaNum,
                semanaLabel: `S${semanaNum}`,
                horas,
                partes,
                partesOk,
                partesRevisar,
                empleados,
                status,
            };
        })
        .filter((r) => r.semanaNum > 0);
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

    const [projectPeriods, byPeriod, buckets] = await Promise.all([
        loadGeneralProjectPeriods(projectUuid, explore, config),
        loadGeneralByPeriod(projectUuid, explore, config),
        loadGeneralBucketRows(projectUuid, explore, config),
    ]);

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
        new Set(byPeriod.disciplina.map((p) => p.category)),
    ).sort();

    return {
        projectPeriods,
        byPeriod,
        buckets,
        weeks,
        projects,
        disciplines,
    };
}
