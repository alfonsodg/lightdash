import {
    AGENT_BI_PREVIEW_MAX_ROWS,
    fetchMetricPreview,
    type AgentBiExploreSummary,
} from '../api';
import { parseAgentBiQueryPreview } from './agentBiQueryArtifact';
import type {
    DetalladoClassificationRules,
    DetalladoGoldConfig,
} from './detalladoConfigSchema';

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

const cellRaw = (cell: unknown): unknown => {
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

const toStr = (v: unknown, fallback = '—'): string => {
    const raw = cellRaw(v);
    if (raw === null || raw === undefined) return fallback;
    const s = String(raw).trim();
    return s.length > 0 ? s : fallback;
};

const toNum = (v: unknown, fallback = 0): number => {
    const raw = cellRaw(v);
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string') {
        const n = Number(raw.replace(/,/g, ''));
        if (Number.isFinite(n)) return n;
    }
    return fallback;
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

async function runConfiguredQuery(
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
 * Loads live ClickHouse bi_gold datasets for all 3 Detallado blocks using
 * the user-configurable DetalladoGoldConfig field mapping.
 */
export async function loadDetalladoGoldDataset(
    projectUuid: string,
    explores: AgentBiExploreSummary[],
    config: DetalladoGoldConfig,
): Promise<DetalladoGoldDataset> {
    const explore =
        explores.find((e) => e.name === config.exploreName) ??
        explores.find((e) => /^fct_tareo$/i.test(e.name));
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
    const [projRows, crewRowsRaw, obreraRowsRaw, refaseoRowsRaw] =
        await Promise.all([
            runConfiguredQuery(
                projectUuid,
                explore,
                [f.proyectoCode, f.proyectoName],
                [f.totalHoras, f.empleadosCount, f.partesCount],
                30,
            ),
            runConfiguredQuery(
                projectUuid,
                explore,
                [f.proyectoCode, f.disciplina, f.cuadrilla],
                [f.totalHoras, f.empleadosCount, f.partesCount],
                AGENT_BI_PREVIEW_MAX_ROWS,
            ),
            runConfiguredQuery(
                projectUuid,
                explore,
                [f.proyectoCode, f.semana, f.categoriaObrero, f.faseFinal],
                [f.totalHoras],
                AGENT_BI_PREVIEW_MAX_ROWS,
            ),
            runConfiguredQuery(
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

    const projects: DetalladoProjectSummary[] = projRows
        .map((r) => {
            const horas = toNum(r[f.totalHoras], 0);
            const empleados = toNum(r[f.empleadosCount], 0);
            const partes = toNum(r[f.partesCount], 0);
            const avg = empleados > 0 ? horas / empleados : 0;
            return {
                code: toStr(r[f.proyectoCode], 'N/A'),
                name: toStr(r[f.proyectoName], 'Proyecto'),
                partes,
                empleados,
                horas,
                status: (avg > 12 && horas > 0 ? 'Revisar' : 'OK') as
                    | 'OK'
                    | 'Revisar',
            };
        })
        .sort((a, b) => b.horas - a.horas);

    const crews: DetalladoCrewRow[] = crewRowsRaw
        .map((r) => {
            const horas = toNum(r[f.totalHoras], 0);
            const empleados = toNum(r[f.empleadosCount], 0);
            const partes = toNum(r[f.partesCount], 0);
            const hhPorTrabajador = empleados > 0 ? horas / empleados : 0;
            return {
                proyectoCode: toStr(r[f.proyectoCode], 'N/A'),
                disciplina: toStr(r[f.disciplina], 'General'),
                cuadrilla: toStr(r[f.cuadrilla], 'Sin cuadrilla'),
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

    const obreraMap = new Map<
        string,
        DetalladoWeekObreras & { proyectoCode: string }
    >();
    const weekSet = new Set<number>();

    for (const r of obreraRowsRaw) {
        const proyectoCode = toStr(r[f.proyectoCode], 'N/A');
        const semanaNum = toNum(r[f.semana], 0);
        const horas = toNum(r[f.totalHoras], 0);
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
            toStr(r[f.categoriaObrero], ''),
            toStr(r[f.faseFinal], ''),
            config.classification,
        );
        existing.tot += horas;
        existing[cat] += horas;
        obreraMap.set(key, existing);
    }

    const transitions: DetalladoTransitionRow[] = [];
    for (const r of refaseoRowsRaw) {
        const proyectoCode = toStr(r[f.proyectoCode], 'N/A');
        const semanaNum = toNum(r[f.semana], 0);
        const horas = toNum(r[f.totalHoras], 0);
        if (semanaNum <= 0 || horas <= 0) continue;
        weekSet.add(semanaNum);

        const faseOrigen = toStr(r[f.faseOrigen], 'Sin fase origen');
        const faseFinal = toStr(r[f.faseFinal], 'Sin fase final');
        transitions.push({
            proyectoCode,
            semanaNum,
            cuadrilla: toStr(r[f.cuadrilla], 'Sin cuadrilla'),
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
