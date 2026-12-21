import type { GeneralProjectPeriodRow } from './generalGoldAdapter';

export type GroupedCategoryBucketResult = {
    categories: string[];
    hasOther: boolean;
    isOther: (category: string) => boolean;
    topSet: Set<string>;
};

/**
 * Selects the top N categories sorted by metric total descending and folds
 * any remaining categories into an `'Otras'` bucket so stacked charts reconcile 100%.
 */
export function groupTopCategoriesWithOther(
    catTotals: Map<string, number>,
    maxTop = 6,
): GroupedCategoryBucketResult {
    const sorted = Array.from(catTotals.entries()).sort((a, b) => b[1] - a[1]);
    const topCats = sorted.slice(0, maxTop).map(([cat]) => cat);
    const topSet = new Set(topCats);
    const hasOther = sorted.length > maxTop;
    const categories = hasOther ? [...topCats, 'Otras'] : topCats;
    return {
        categories,
        hasOther,
        isOther: (category: string) => hasOther && !topSet.has(category),
        topSet,
    };
}

export type GeneralOverviewKpis = {
    hh: number;
    partes: number;
    okPct: number;
    okCount: number;
    pendCount: number;
    revCount: number;
    avgPersonas: number;
    peakPersonas: number;
    nProjects: number;
};

/**
 * Computes portfolio/project KPIs from filtered project-week rows using exact
 * daily over-12h report counts (`partesOk` / `partesRevisar`).
 */
export function computeGeneralKpis(
    periods: GeneralProjectPeriodRow[],
): GeneralOverviewKpis {
    const hh = periods.reduce((s, r) => s + r.horas, 0);
    const partes = periods.reduce((s, r) => s + r.partes, 0);
    const okCount = periods.reduce((s, r) => s + r.partesOk, 0);
    const pendCount = periods
        .filter((r) => r.status === 'Pendiente')
        .reduce((s, r) => s + r.partes, 0);
    const revCount = periods.reduce((s, r) => s + r.partesRevisar, 0);
    const emps = periods.map((r) => r.empleados);
    const avgPersonas =
        emps.length > 0 ? emps.reduce((a, b) => a + b, 0) / emps.length : 0;
    const peakPersonas = emps.length > 0 ? Math.max(...emps) : 0;
    return {
        hh,
        partes,
        okPct: partes > 0 ? (okCount / partes) * 100 : 0,
        okCount,
        pendCount,
        revCount,
        avgPersonas,
        peakPersonas,
        nProjects: new Set(periods.map((r) => r.proyectoCode)).size,
    };
}

export type GeneralMatrixRow = {
    code: string;
    name: string;
    cells: Map<
        number,
        { horas: number; status: 'OK' | 'Revisar' | 'Pendiente' }
    >;
    totalHoras: number;
    hasAlert: boolean;
};

/**
 * Builds sorted weekly matrix rows per project using the active project-period
 * slice and status/search filters.
 */
export function buildGeneralMatrixRows(opts: {
    projects: Array<{ code: string; name: string }>;
    projectPeriods: GeneralProjectPeriodRow[];
    visibleWeeks: number[];
    selectedCr?: string;
    searchCr?: string;
    statusFilter?: string;
}): GeneralMatrixRow[] {
    const {
        projects,
        projectPeriods,
        visibleWeeks,
        selectedCr = '',
        searchCr = '',
        statusFilter = '',
    } = opts;
    const trimmedSearch = searchCr.trim().toLowerCase();
    return projects
        .filter(
            (p) =>
                (!selectedCr || p.code === selectedCr) &&
                (!trimmedSearch ||
                    `${p.code} ${p.name}`
                        .toLowerCase()
                        .includes(trimmedSearch)),
        )
        .map((p) => {
            const cells = new Map<
                number,
                { horas: number; status: 'OK' | 'Revisar' | 'Pendiente' }
            >();
            let totalHoras = 0;
            let hasAlert = false;
            visibleWeeks.forEach((w) => {
                const match = projectPeriods.find(
                    (r) => r.proyectoCode === p.code && r.semanaNum === w,
                );
                if (match) {
                    cells.set(w, {
                        horas: match.horas,
                        status: match.status,
                    });
                    totalHoras += match.horas;
                    if (match.status !== 'OK') hasAlert = true;
                }
            });
            return {
                ...p,
                cells,
                totalHoras,
                hasAlert,
            };
        })
        .filter((row) => {
            if (statusFilter === 'alert') return row.hasAlert;
            if (statusFilter === 'ok') return !row.hasAlert;
            return true;
        })
        .sort((a, b) => b.totalHoras - a.totalHoras);
}

/**
 * Filters project-period rows down to the currently visible matrix projects
 * so top KPIs stay coherent with search/status filters.
 */
export function selectKpiPeriodsForVisibleMatrix(
    periods: GeneralProjectPeriodRow[],
    matrixRows: Array<{ code: string }>,
): GeneralProjectPeriodRow[] {
    const visibleCodes = new Set(matrixRows.map((r) => r.code));
    return periods.filter((r) => visibleCodes.has(r.proyectoCode));
}
