import {
    AGENT_BI_PREVIEW_MAX_ROWS,
    type AgentBiExploreSummary,
    type AgentBiMetricPreviewFilter,
    type AgentBiPresetProgressConfig,
} from '../api';
import { runGoldMetricQuery, toGoldNum, toGoldStr } from './goldQueryFilters';

export type ProgressPresetConfig = AgentBiPresetProgressConfig;

export type ProgressScopeInput = {
    area?: string;
    disciplina?: string;
    frente?: string;
    proyectoCode?: string;
    weekRange?: [number, number];
};

export type ProgressWeeklyPoint = {
    area: string;
    disciplina: string;
    documentosCount: number;
    hhGanadas: number;
    lineasCount: number;
    porcentajePonderado: number;
    weekNum: number;
};

export type ProgressUnitWeekPoint = {
    disciplina: string;
    hhGanadas: number;
    metradoGanado: number;
    unit: string;
    weekNum: number;
};

export type ProgressFrontSummary = {
    area: string;
    documentosCount: number;
    frente: string;
    hhGanadas: number;
    lineasCount: number;
};

export type ProgressUnitSummary = {
    hhGanadas: number;
    metradoGanado: number;
    unit: string;
};

export type ProgressHierarchyRow = {
    area: string;
    disciplina: string;
    documentosCount: number;
    faseCode: string;
    faseName: string;
    frente: string;
    hhGanadas: number;
    lineasCount: number;
    metradoGanado: number;
    partidaVenta: string;
    porcentajePonderado: number;
    unit: string;
};

export type ProgressDataset = {
    areas: string[];
    byFront: ProgressFrontSummary[];
    byUnitWeek: ProgressUnitWeekPoint[];
    disciplines: string[];
    frentes: string[];
    hierarchyRows: ProgressHierarchyRow[];
    projects: Array<{ code: string; name: string }>;
    totals: {
        documentosCount: number;
        hhGanadas: number;
        lineasCount: number;
        porcentajePonderado: number;
    };
    unitSummaries: ProgressUnitSummary[];
    units: string[];
    weeklyPoints: ProgressWeeklyPoint[];
    weeks: number[];
};

const parseWeekNum = (v: unknown): number => {
    const raw = toGoldStr(v, '');
    const n = Number(raw.replace(/[^\d]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : 0;
};

const appendOptionalEquals = (
    filters: AgentBiMetricPreviewFilter[],
    validDims: Set<string>,
    fieldId: string | undefined,
    value: string | undefined,
): void => {
    if (!fieldId || !value || !validDims.has(fieldId)) return;
    filters.push({ fieldId, operator: 'equals', values: [value] });
};

/** Builds validated dimension filters for progress queries without mixing units. */
export function buildProgressScopeFilters(
    explore: AgentBiExploreSummary,
    config: ProgressPresetConfig,
    scope: ProgressScopeInput,
): AgentBiMetricPreviewFilter[] {
    const validDims = new Set(explore.dimensions.map((d) => d.id));
    const filters: AgentBiMetricPreviewFilter[] = [];
    const { fields } = config;

    appendOptionalEquals(
        filters,
        validDims,
        fields.proyectoCode,
        scope.proyectoCode,
    );
    if (scope.weekRange && validDims.has(fields.semana)) {
        filters.push({
            fieldId: fields.semana,
            operator: 'inBetween',
            values: [scope.weekRange[0], scope.weekRange[1]],
        });
    }
    appendOptionalEquals(filters, validDims, fields.area, scope.area);
    appendOptionalEquals(filters, validDims, fields.frente, scope.frente);
    appendOptionalEquals(
        filters,
        validDims,
        fields.disciplina,
        scope.disciplina,
    );
    return filters;
}

/** Loads real progress aggregates from the configured progress explore, keeping units separate. */
export async function loadProgressDataset(
    projectUuid: string,
    explore: AgentBiExploreSummary,
    config: ProgressPresetConfig,
    scope: ProgressScopeInput = {},
): Promise<ProgressDataset> {
    const { fields } = config;
    const filters = buildProgressScopeFilters(explore, config, scope);
    const hierarchyDims = [
        fields.area,
        fields.frente,
        fields.disciplina,
        ...(fields.faseCode ? [fields.faseCode] : []),
        fields.fase,
        ...(fields.partidaVenta ? [fields.partidaVenta] : []),
        fields.unidadMetrado,
    ];

    const [
        weeklyRows,
        unitWeekRows,
        frontRows,
        hierarchyRaw,
        filterDimRows,
        totalRows,
    ] = await Promise.all([
        runGoldMetricQuery(
            projectUuid,
            explore,
            [fields.semana, fields.area, fields.disciplina],
            [
                fields.hhGanadas,
                fields.porcentajePonderado,
                fields.lineasCount,
                fields.documentosCount,
            ],
            5000,
            filters,
        ),
        runGoldMetricQuery(
            projectUuid,
            explore,
            [fields.semana, fields.disciplina, fields.unidadMetrado],
            [fields.metradoGanado, fields.hhGanadas],
            5000,
            filters,
        ),
        runGoldMetricQuery(
            projectUuid,
            explore,
            [fields.area, fields.frente],
            [fields.hhGanadas, fields.lineasCount, fields.documentosCount],
            500,
            filters,
        ),
        runGoldMetricQuery(
            projectUuid,
            explore,
            hierarchyDims,
            [
                fields.hhGanadas,
                fields.metradoGanado,
                fields.porcentajePonderado,
                fields.lineasCount,
                fields.documentosCount,
            ],
            AGENT_BI_PREVIEW_MAX_ROWS,
            filters,
        ),
        runGoldMetricQuery(
            projectUuid,
            explore,
            [
                fields.proyectoCode,
                fields.proyectoName,
                fields.semana,
                fields.area,
                fields.frente,
                fields.disciplina,
            ],
            [fields.hhGanadas],
            2000,
            [],
        ),
        runGoldMetricQuery(
            projectUuid,
            explore,
            [],
            [
                fields.hhGanadas,
                fields.porcentajePonderado,
                fields.lineasCount,
                fields.documentosCount,
            ],
            1,
            filters,
        ),
    ]);

    const weeklyPoints: ProgressWeeklyPoint[] = weeklyRows
        .map((r) => ({
            area: toGoldStr(r[fields.area], 'Sin área'),
            disciplina: toGoldStr(r[fields.disciplina], 'Sin disciplina'),
            documentosCount: toGoldNum(r[fields.documentosCount]),
            hhGanadas: toGoldNum(r[fields.hhGanadas]),
            lineasCount: toGoldNum(r[fields.lineasCount]),
            porcentajePonderado: toGoldNum(r[fields.porcentajePonderado]),
            weekNum: parseWeekNum(r[fields.semana]),
        }))
        .filter((p) => p.weekNum > 0);

    const byUnitWeek: ProgressUnitWeekPoint[] = unitWeekRows
        .map((r) => ({
            disciplina: toGoldStr(r[fields.disciplina], 'Sin disciplina'),
            hhGanadas: toGoldNum(r[fields.hhGanadas]),
            metradoGanado: toGoldNum(r[fields.metradoGanado]),
            unit: toGoldStr(r[fields.unidadMetrado], ''),
            weekNum: parseWeekNum(r[fields.semana]),
        }))
        .filter((p) => p.weekNum > 0 && p.unit.length > 0);

    const unitAcc = new Map<
        string,
        { hhGanadas: number; metradoGanado: number }
    >();
    for (const p of byUnitWeek) {
        const cur = unitAcc.get(p.unit) ?? { hhGanadas: 0, metradoGanado: 0 };
        cur.hhGanadas += p.hhGanadas;
        cur.metradoGanado += p.metradoGanado;
        unitAcc.set(p.unit, cur);
    }
    const unitSummaries: ProgressUnitSummary[] = Array.from(unitAcc.entries())
        .map(([unit, vals]) => ({ unit, ...vals }))
        .sort((a, b) => b.hhGanadas - a.hhGanadas);

    const byFront: ProgressFrontSummary[] = frontRows
        .map((r) => ({
            area: toGoldStr(r[fields.area], 'Sin área'),
            documentosCount: toGoldNum(r[fields.documentosCount]),
            frente: toGoldStr(r[fields.frente], 'Sin frente'),
            hhGanadas: toGoldNum(r[fields.hhGanadas]),
            lineasCount: toGoldNum(r[fields.lineasCount]),
        }))
        .sort((a, b) => b.hhGanadas - a.hhGanadas);

    const hierarchyRows: ProgressHierarchyRow[] = hierarchyRaw
        .map((r) => ({
            area: toGoldStr(r[fields.area], 'Sin área'),
            disciplina: toGoldStr(r[fields.disciplina], 'Sin disciplina'),
            documentosCount: toGoldNum(r[fields.documentosCount]),
            faseCode: fields.faseCode
                ? toGoldStr(r[fields.faseCode], '—')
                : '—',
            faseName: toGoldStr(r[fields.fase], 'Sin fase'),
            frente: toGoldStr(r[fields.frente], 'Sin frente'),
            hhGanadas: toGoldNum(r[fields.hhGanadas]),
            lineasCount: toGoldNum(r[fields.lineasCount]),
            metradoGanado: toGoldNum(r[fields.metradoGanado]),
            partidaVenta: fields.partidaVenta
                ? toGoldStr(r[fields.partidaVenta], '—')
                : '—',
            porcentajePonderado: toGoldNum(r[fields.porcentajePonderado]),
            unit: toGoldStr(r[fields.unidadMetrado], '—'),
        }))
        .sort((a, b) => b.hhGanadas - a.hhGanadas);

    const projMap = new Map<string, string>();
    const weekSet = new Set<number>();
    const areaSet = new Set<string>();
    const frenteSet = new Set<string>();
    const discSet = new Set<string>();
    for (const r of filterDimRows) {
        const code = toGoldStr(r[fields.proyectoCode], '');
        if (code) {
            projMap.set(code, toGoldStr(r[fields.proyectoName], code));
        }
        const wk = parseWeekNum(r[fields.semana]);
        if (wk > 0) weekSet.add(wk);
        const ar = toGoldStr(r[fields.area], '');
        if (ar) areaSet.add(ar);
        const fr = toGoldStr(r[fields.frente], '');
        if (fr) frenteSet.add(fr);
        const di = toGoldStr(r[fields.disciplina], '');
        if (di) discSet.add(di);
    }

    const totalRow = totalRows[0] ?? {};
    return {
        areas: Array.from(areaSet).sort(),
        byFront,
        byUnitWeek,
        disciplines: Array.from(discSet).sort(),
        frentes: Array.from(frenteSet).sort(),
        hierarchyRows,
        projects: Array.from(projMap.entries()).map(([code, name]) => ({
            code,
            name,
        })),
        totals: {
            documentosCount: toGoldNum(totalRow[fields.documentosCount]),
            hhGanadas: toGoldNum(totalRow[fields.hhGanadas]),
            lineasCount: toGoldNum(totalRow[fields.lineasCount]),
            porcentajePonderado: toGoldNum(
                totalRow[fields.porcentajePonderado],
            ),
        },
        unitSummaries,
        units: unitSummaries.map((u) => u.unit),
        weeklyPoints,
        weeks: Array.from(weekSet).sort((a, b) => a - b),
    };
}
