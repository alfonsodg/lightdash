import { AGENT_BI_PREVIEW_MAX_ROWS, type AgentBiExploreSummary } from '../api';
import type {
    DetalladoClassificationRules,
    DetalladoGoldConfig,
} from './detalladoConfigSchema';
import {
    buildGoldScopeFilters,
    runGoldMetricQuery,
    toGoldNum,
    toGoldStr,
    type GoldScopeFiltersInput,
} from './goldQueryFilters';

export type DetalladoProjectSummary = {
    code: string;
    name: string;
    partes: number;
    empleados: number;
    horas: number;
    status: 'OK' | 'Revisar' | 'Pendiente';
};

export type DetalladoCrewRow = {
    proyectoCode: string;
    disciplina: string;
    cuadrilla: string;
    partes: number;
    empleados: number;
    horas: number;
    hhPorTrabajador: number;
    status: 'OK' | 'Revisar';
};

export type DetalladoBlock1Summary = {
    horas: number;
    empleados: number;
    partes: number;
};

export type DetalladoBlock1WeekBar = {
    semanaNum: number;
    label: string;
    horas: number;
    status: 'OK' | 'Revisar';
};

export type DetalladoWeekObreras = {
    semanaNum: number;
    semanaLabel: string;
    tot: number;
    directos: number;
    indirectos: number;
    campamento: number;
    adicional: number;
    standBy: number;
    otros: number;
};

export type DetalladoTransitionRow = {
    proyectoCode: string;
    semanaNum: number;
    cuadrilla: string;
    faseOrigen: string;
    faseFinal: string;
    tipoOrigen: 'Directo' | 'Indirecto/Otros' | 'Stand by';
    tipoFinal: 'Directo' | 'Indirecto/Otros' | 'Stand by';
    horas: number;
    refaseado: boolean;
};

export type DetalladoGoldDataset = {
    projects: DetalladoProjectSummary[];
    crews: DetalladoCrewRow[];
    obrerasByWeek: Array<DetalladoWeekObreras & { proyectoCode: string }>;
    transitions: DetalladoTransitionRow[];
    weeks: number[];
    categories: string[];
    sourceReady: boolean;
};

export type DetalladoScopedAnalytics = {
    crews: DetalladoCrewRow[];
    obrerasByWeek: Array<DetalladoWeekObreras & { proyectoCode: string }>;
    transitions: DetalladoTransitionRow[];
    categories: string[];
};

export type DetalladoClassificationExtra = {
    faseCode?: string;
    directoIndirecto?: string;
};

const parseCsvTokens = (csv: string | undefined): string[] =>
    (csv ?? '')
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean);

const matchesAny = (text: string, csvKeywords: string | undefined): boolean => {
    const lower = text.toLowerCase();
    return parseCsvTokens(csvKeywords).some((kw) => lower.includes(kw));
};

const matchesExactCode = (
    code: string | undefined,
    csvCodes: string | undefined,
): boolean => {
    const normalized = (code ?? '').trim().toLowerCase();
    if (!normalized) return false;
    return parseCsvTokens(csvCodes).some((c) => c === normalized);
};

const matchesCodePrefix = (
    code: string | undefined,
    csvPrefixes: string | undefined,
): boolean => {
    const normalized = (code ?? '').trim().toLowerCase();
    if (!normalized) return false;
    return parseCsvTokens(csvPrefixes).some((p) => normalized.startsWith(p));
};

const normalizeDirectoIndirecto = (
    value: string | undefined,
): 'directo' | 'indirecto' | null => {
    const normalized = (value ?? '').trim().toLowerCase();
    if (normalized === 'directo') return 'directo';
    if (normalized === 'indirecto') return 'indirecto';
    return null;
};

/** Classifies a Gold row into Block 2 HH obreras categories using field-driven rules with keyword fallbacks. */
export function classifyObreraCategory(
    categoriaObrero: string,
    faseFinal: string,
    rules: DetalladoClassificationRules,
    extra?: DetalladoClassificationExtra,
): keyof Omit<DetalladoWeekObreras, 'semanaNum' | 'semanaLabel' | 'tot'> {
    if (matchesExactCode(extra?.faseCode, rules.standByCodes)) {
        return 'standBy';
    }
    if (matchesCodePrefix(extra?.faseCode, rules.adicionalCodePrefix)) {
        return 'adicional';
    }
    const combined = `${categoriaObrero} ${faseFinal}`;
    if (matchesAny(combined, rules.campamentoKeywords)) {
        return 'campamento';
    }
    const dirInd = normalizeDirectoIndirecto(extra?.directoIndirecto);
    if (dirInd === 'directo') return 'directos';
    if (dirInd === 'indirecto') return 'indirectos';

    if (matchesAny(combined, rules.standByKeywords)) return 'standBy';
    if (matchesAny(combined, rules.adicionalKeywords)) return 'adicional';
    if (matchesAny(combined, rules.otrosKeywords)) return 'otros';
    if (matchesAny(combined, rules.indirectosKeywords)) return 'indirectos';
    return 'directos';
}

/** Classifies a phase into Block 3 flow matrix buckets using field-driven rules with keyword fallbacks. */
export function classifyFlowType(
    fase: string,
    rules: DetalladoClassificationRules,
    extra?: DetalladoClassificationExtra,
): 'Directo' | 'Indirecto/Otros' | 'Stand by' {
    if (
        matchesExactCode(extra?.faseCode, rules.standByCodes) ||
        matchesAny(fase, rules.standByKeywords)
    ) {
        return 'Stand by';
    }
    const dirInd = normalizeDirectoIndirecto(extra?.directoIndirecto);
    if (dirInd === 'directo') return 'Directo';
    if (dirInd === 'indirecto') return 'Indirecto/Otros';

    if (
        matchesAny(fase, rules.indirectosKeywords) ||
        matchesAny(fase, rules.campamentoKeywords) ||
        matchesAny(fase, rules.otrosKeywords)
    ) {
        return 'Indirecto/Otros';
    }
    return 'Directo';
}

/** Loads crew rows scoped by optional project, week range, discipline, and worker category. */
export async function loadDetalladoCrewRows(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    config: DetalladoGoldConfig,
    scope: GoldScopeFiltersInput = {},
): Promise<DetalladoCrewRow[]> {
    const f = config.fields;
    const filters = buildGoldScopeFilters(explore, f, scope);
    const crewRowsRaw = await runGoldMetricQuery(
        projectUuid,
        explore,
        [f.proyectoCode, f.disciplina, f.cuadrilla],
        [f.totalHoras, f.empleadosCount, f.partesCount],
        AGENT_BI_PREVIEW_MAX_ROWS,
        filters,
    );
    return crewRowsRaw
        .map((r) => {
            const horas = toGoldNum(r[f.totalHoras], 0);
            const empleados = toGoldNum(r[f.empleadosCount], 0);
            const partes = toGoldNum(r[f.partesCount], 0);
            const hhPorTrabajador = empleados > 0 ? horas / empleados : 0;
            return {
                proyectoCode: toGoldStr(r[f.proyectoCode], 'N/A'),
                disciplina: toGoldStr(r[f.disciplina], 'Sin clasificar'),
                cuadrilla: toGoldStr(r[f.cuadrilla], 'Sin cuadrilla'),
                partes,
                empleados,
                horas,
                hhPorTrabajador,
                status: (hhPorTrabajador > 120 ? 'Revisar' : 'OK') as
                    | 'OK'
                    | 'Revisar',
            };
        })
        .sort((a, b) => b.horas - a.horas);
}

/**
 * Loads exact ungrouped warehouse COUNT(DISTINCT) / SUM KPIs for Block 1
 * matching active project, week window, discipline, category, and crew filters.
 */
export async function loadDetalladoBlock1Summary(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    config: DetalladoGoldConfig,
    scope: GoldScopeFiltersInput = {},
): Promise<DetalladoBlock1Summary> {
    const f = config.fields;
    const filters = buildGoldScopeFilters(explore, f, scope);
    const rows = await runGoldMetricQuery(
        projectUuid,
        explore,
        [],
        [f.totalHoras, f.empleadosCount, f.partesCount],
        1,
        filters,
    );
    const row = rows[0];
    if (!row) {
        return { horas: 0, empleados: 0, partes: 0 };
    }
    return {
        horas: toGoldNum(row[f.totalHoras], 0),
        empleados: toGoldNum(row[f.empleadosCount], 0),
        partes: toGoldNum(row[f.partesCount], 0),
    };
}

/**
 * Loads weekly total hours for Block 1 (`HH del proyecto · últimas semanas`)
 * matching the active project, week window, discipline, category, and crew filters.
 */
export async function loadDetalladoBlock1Weekly(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    config: DetalladoGoldConfig,
    scope: GoldScopeFiltersInput = {},
): Promise<DetalladoBlock1WeekBar[]> {
    const f = config.fields;
    const baseFilters = buildGoldScopeFilters(explore, f, scope);
    const bucketDim = f.cantidadHoras?.trim() ?? '';
    const validDims = new Set(explore.dimensions.map((d) => d.id));
    const canQueryOver12 = Boolean(bucketDim && validDims.has(bucketDim));

    const [weekRows, over12Rows] = await Promise.all([
        runGoldMetricQuery(
            projectUuid,
            explore,
            [f.semana],
            [f.totalHoras, f.partesCount],
            AGENT_BI_PREVIEW_MAX_ROWS,
            baseFilters,
        ),
        canQueryOver12
            ? runGoldMetricQuery(
                  projectUuid,
                  explore,
                  [f.semana],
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

    const over12Weeks = new Set<number>();
    for (const r of over12Rows) {
        const w = toGoldNum(r[f.semana], 0);
        if (w > 0 && toGoldNum(r[f.partesCount], 0) > 0) {
            over12Weeks.add(w);
        }
    }

    return weekRows
        .map((r) => {
            const semanaNum = toGoldNum(r[f.semana], 0);
            const horas = toGoldNum(r[f.totalHoras], 0);
            return {
                semanaNum,
                label: `S${String(semanaNum).padStart(2, '0')}`,
                horas,
                status: (over12Weeks.has(semanaNum) ? 'Revisar' : 'OK') as
                    | 'OK'
                    | 'Revisar',
            };
        })
        .filter((r) => r.semanaNum > 0)
        .sort((a, b) => a.semanaNum - b.semanaNum);
}

/**
 * Loads crew, labor classification (Block 2), and reallocation (Block 3) datasets
 * scoped by project, week range, discipline, or worker category so all 3 blocks stay synchronized.
 */
export async function loadDetalladoScopedAnalytics(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    config: DetalladoGoldConfig,
    scope: GoldScopeFiltersInput = {},
): Promise<DetalladoScopedAnalytics> {
    const f = config.fields;
    const filters = buildGoldScopeFilters(explore, f, scope);
    const validDims = new Set(explore.dimensions.map((d) => d.id));
    const faseCodeDim = f.faseCode?.trim() ?? '';
    const directoIndirectoDim = f.directoIndirecto?.trim() ?? '';
    const hasFaseCode = Boolean(faseCodeDim && validDims.has(faseCodeDim));
    const hasDirectoIndirecto = Boolean(
        directoIndirectoDim && validDims.has(directoIndirectoDim),
    );
    const extraDims = [
        ...(hasFaseCode ? [faseCodeDim] : []),
        ...(hasDirectoIndirecto ? [directoIndirectoDim] : []),
    ];

    const [crews, obreraRowsRaw, refaseoRowsRaw] = await Promise.all([
        loadDetalladoCrewRows(projectUuid, explore, config, scope),
        runGoldMetricQuery(
            projectUuid,
            explore,
            [
                f.proyectoCode,
                f.semana,
                f.categoriaObrero,
                f.faseFinal,
                ...extraDims,
            ],
            [f.totalHoras],
            AGENT_BI_PREVIEW_MAX_ROWS,
            filters,
        ),
        runGoldMetricQuery(
            projectUuid,
            explore,
            [
                f.proyectoCode,
                f.semana,
                f.cuadrilla,
                f.faseOrigen,
                f.faseFinal,
                ...extraDims,
            ],
            [f.totalHoras],
            AGENT_BI_PREVIEW_MAX_ROWS,
            filters,
        ),
    ]);

    const extractExtra = (
        row: Record<string, unknown>,
    ): DetalladoClassificationExtra => ({
        faseCode: hasFaseCode ? toGoldStr(row[faseCodeDim], '') : undefined,
        directoIndirecto: hasDirectoIndirecto
            ? toGoldStr(row[directoIndirectoDim], '')
            : undefined,
    });

    const obreraMap = new Map<
        string,
        DetalladoWeekObreras & { proyectoCode: string }
    >();
    const categorySet = new Set<string>();

    for (const r of obreraRowsRaw) {
        const proyectoCode = toGoldStr(r[f.proyectoCode], 'N/A');
        const semanaNum = toGoldNum(r[f.semana], 0);
        const horas = toGoldNum(r[f.totalHoras], 0);
        const rawCat = toGoldStr(r[f.categoriaObrero], 'Sin clasificar');
        categorySet.add(rawCat);
        if (semanaNum <= 0 || horas <= 0) continue;

        const key = `${proyectoCode}::${semanaNum}`;
        const existing = obreraMap.get(key) ?? {
            proyectoCode,
            semanaNum,
            semanaLabel: `S${String(semanaNum).padStart(2, '0')}`,
            tot: 0,
            directos: 0,
            indirectos: 0,
            campamento: 0,
            adicional: 0,
            standBy: 0,
            otros: 0,
        };

        const cat = classifyObreraCategory(
            toGoldStr(r[f.categoriaObrero], ''),
            toGoldStr(r[f.faseFinal], ''),
            config.classification,
            extractExtra(r),
        );
        existing.tot += horas;
        existing[cat] += horas;
        obreraMap.set(key, existing);
    }

    const transitions: DetalladoTransitionRow[] = [];
    for (const r of refaseoRowsRaw) {
        const proyectoCode = toGoldStr(r[f.proyectoCode], 'N/A');
        const semanaNum = toGoldNum(r[f.semana], 0);
        const horas = toGoldNum(r[f.totalHoras], 0);
        if (semanaNum <= 0 || horas <= 0) continue;

        const faseOrigen = toGoldStr(r[f.faseOrigen], 'Sin fase origen');
        const faseFinal = toGoldStr(r[f.faseFinal], 'Sin fase final');
        transitions.push({
            proyectoCode,
            semanaNum,
            cuadrilla: toGoldStr(r[f.cuadrilla], 'Sin cuadrilla'),
            faseOrigen,
            faseFinal,
            tipoOrigen: classifyFlowType(faseOrigen, config.classification),
            tipoFinal: classifyFlowType(
                faseFinal,
                config.classification,
                extractExtra(r),
            ),
            horas,
            refaseado:
                faseOrigen.trim().toUpperCase() !==
                faseFinal.trim().toUpperCase(),
        });
    }

    return {
        crews,
        obrerasByWeek: Array.from(obreraMap.values()).sort(
            (a, b) => a.semanaNum - b.semanaNum,
        ),
        transitions,
        categories: Array.from(categorySet).sort(),
    };
}

/**
 * Loads live warehouse datasets for all 3 Detallado blocks using
 * the user-configurable DetalladoGoldConfig field mapping.
 */
export async function loadDetalladoGoldDataset(
    projectUuid: string,
    explores: AgentBiExploreSummary[],
    config: DetalladoGoldConfig,
): Promise<DetalladoGoldDataset> {
    const explore = config.exploreName
        ? explores.find((e) => e.name === config.exploreName)
        : undefined;
    if (!explore) {
        return {
            projects: [],
            crews: [],
            obrerasByWeek: [],
            transitions: [],
            weeks: [],
            categories: [],
            sourceReady: false,
        };
    }

    const f = config.fields;
    const bucketDim = f.cantidadHoras?.trim() ?? '';
    const validDims = new Set(explore.dimensions.map((d) => d.id));
    const canQueryOver12 = Boolean(bucketDim && validDims.has(bucketDim));

    const [projRows, over12ProjRows, analytics] = await Promise.all([
        runGoldMetricQuery(
            projectUuid,
            explore,
            [f.proyectoCode, f.proyectoName],
            [f.totalHoras, f.empleadosCount, f.partesCount],
            30,
        ),
        canQueryOver12
            ? runGoldMetricQuery(
                  projectUuid,
                  explore,
                  [f.proyectoCode],
                  [f.partesCount],
                  30,
                  [
                      {
                          fieldId: bucketDim,
                          operator: 'greaterThan',
                          values: [12],
                      },
                  ],
              )
            : Promise.resolve([]),
        loadDetalladoScopedAnalytics(projectUuid, explore, config),
    ]);

    const over12ByProj = new Map<string, number>();
    for (const r of over12ProjRows) {
        over12ByProj.set(
            toGoldStr(r[f.proyectoCode], 'N/A'),
            toGoldNum(r[f.partesCount], 0),
        );
    }

    const projects: DetalladoProjectSummary[] = projRows
        .map((r) => {
            const code = toGoldStr(r[f.proyectoCode], 'N/A');
            const horas = toGoldNum(r[f.totalHoras], 0);
            const empleados = toGoldNum(r[f.empleadosCount], 0);
            const partes = toGoldNum(r[f.partesCount], 0);
            const over12 = over12ByProj.get(code) ?? 0;
            const alertPct = partes > 0 ? (over12 / partes) * 100 : 0;
            return {
                code,
                name: toGoldStr(r[f.proyectoName], 'Proyecto'),
                partes,
                empleados,
                horas,
                status: (alertPct > config.thresholds.revisarAlertPct
                    ? 'Revisar'
                    : 'OK') as 'OK' | 'Revisar',
            };
        })
        .sort((a, b) => b.horas - a.horas);

    const weekSet = new Set<number>();
    analytics.obrerasByWeek.forEach((w) => weekSet.add(w.semanaNum));
    analytics.transitions.forEach((t) => weekSet.add(t.semanaNum));

    return {
        projects,
        crews: analytics.crews,
        obrerasByWeek: analytics.obrerasByWeek,
        transitions: analytics.transitions,
        weeks: Array.from(weekSet).sort((a, b) => a - b),
        categories: analytics.categories,
        sourceReady: true,
    };
}
