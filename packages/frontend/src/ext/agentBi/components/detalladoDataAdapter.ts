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
    sourceReady: boolean;
};

const matchesAny = (text: string, csvKeywords: string): boolean => {
    const lower = text.toLowerCase();
    return csvKeywords
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean)
        .some((kw) => lower.includes(kw));
};

/** Classifies a Gold row into Block 2 HH obreras categories using configurable keywords. */
export function classifyObreraCategory(
    categoriaObrero: string,
    faseFinal: string,
    rules: DetalladoClassificationRules,
): keyof Omit<DetalladoWeekObreras, 'semanaNum' | 'semanaLabel' | 'tot'> {
    const combined = `${categoriaObrero} ${faseFinal}`;
    if (matchesAny(combined, rules.standByKeywords)) return 'standBy';
    if (matchesAny(combined, rules.campamentoKeywords)) return 'campamento';
    if (matchesAny(combined, rules.adicionalKeywords)) return 'adicional';
    if (matchesAny(combined, rules.otrosKeywords)) return 'otros';
    if (matchesAny(combined, rules.indirectosKeywords)) return 'indirectos';
    return 'directos';
}

/** Classifies a phase name into Block 3 flow matrix buckets. */
export function classifyFlowType(
    fase: string,
    rules: DetalladoClassificationRules,
): 'Directo' | 'Indirecto/Otros' | 'Stand by' {
    if (matchesAny(fase, rules.standByKeywords)) return 'Stand by';
    if (
        matchesAny(fase, rules.indirectosKeywords) ||
        matchesAny(fase, rules.campamentoKeywords) ||
        matchesAny(fase, rules.otrosKeywords)
    ) {
        return 'Indirecto/Otros';
    }
    return 'Directo';
}

/** Loads crew rows scoped by optional project, week range, and discipline filters. */
export async function loadDetalladoCrewRows(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    config: DetalladoGoldConfig,
    scope: {
        disciplina?: string;
        proyectoCode?: string;
        weekRange?: [number, number];
    } = {},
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
 * matching active project, week window, discipline, and crew filters.
 */
export async function loadDetalladoBlock1Summary(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    config: DetalladoGoldConfig,
    scope: {
        cuadrillas?: string[];
        disciplina?: string;
        proyectoCode?: string;
        weekRange?: [number, number];
    } = {},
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
 * matching the active project, week window, discipline, and crew filters.
 */
export async function loadDetalladoBlock1Weekly(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    config: DetalladoGoldConfig,
    scope: {
        cuadrillas?: string[];
        disciplina?: string;
        proyectoCode?: string;
        weekRange?: [number, number];
    } = {},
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
            sourceReady: false,
        };
    }

    const f = config.fields;
    const bucketDim = f.cantidadHoras?.trim() ?? '';
    const validDims = new Set(explore.dimensions.map((d) => d.id));
    const canQueryOver12 = Boolean(bucketDim && validDims.has(bucketDim));

    const [projRows, over12ProjRows, crews, obreraRowsRaw, refaseoRowsRaw] =
        await Promise.all([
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
            loadDetalladoCrewRows(projectUuid, explore, config),
            runGoldMetricQuery(
                projectUuid,
                explore,
                [f.proyectoCode, f.semana, f.categoriaObrero, f.faseFinal],
                [f.totalHoras],
                AGENT_BI_PREVIEW_MAX_ROWS,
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
                ],
                [f.totalHoras],
                AGENT_BI_PREVIEW_MAX_ROWS,
            ),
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

    const obreraMap = new Map<
        string,
        DetalladoWeekObreras & { proyectoCode: string }
    >();
    const weekSet = new Set<number>();

    for (const r of obreraRowsRaw) {
        const proyectoCode = toGoldStr(r[f.proyectoCode], 'N/A');
        const semanaNum = toGoldNum(r[f.semana], 0);
        const horas = toGoldNum(r[f.totalHoras], 0);
        if (semanaNum <= 0 || horas <= 0) continue;
        weekSet.add(semanaNum);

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
        weekSet.add(semanaNum);

        const faseOrigen = toGoldStr(r[f.faseOrigen], 'Sin fase origen');
        const faseFinal = toGoldStr(r[f.faseFinal], 'Sin fase final');
        transitions.push({
            proyectoCode,
            semanaNum,
            cuadrilla: toGoldStr(r[f.cuadrilla], 'Sin cuadrilla'),
            faseOrigen,
            faseFinal,
            tipoOrigen: classifyFlowType(faseOrigen, config.classification),
            tipoFinal: classifyFlowType(faseFinal, config.classification),
            horas,
            refaseado:
                faseOrigen.trim().toUpperCase() !==
                faseFinal.trim().toUpperCase(),
        });
    }

    return {
        projects,
        crews,
        obrerasByWeek: Array.from(obreraMap.values()).sort(
            (a, b) => a.semanaNum - b.semanaNum,
        ),
        transitions,
        weeks: Array.from(weekSet).sort((a, b) => a - b),
        sourceReady: true,
    };
}
