import { AGENT_BI_PREVIEW_MAX_ROWS } from '../api';

const PALETTE = [
    '#2f5d8a',
    '#d9822b',
    '#2e7d4f',
    '#6d4c9c',
    '#c0413f',
    '#7a9a3b',
    '#0284c7',
    '#64748b',
];

const toNum = (v: unknown): number => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string') {
        const n = Number(v.replace(/,/g, ''));
        if (Number.isFinite(n)) return n;
    }
    return 0;
};

const toStr = (v: unknown): string => {
    if (v === null || v === undefined) return 'Sin clasificar';
    const s = String(v).trim();
    return s || 'Sin clasificar';
};

export type PersonalizadoBuilderSpec = {
    title: string;
    metric: string;
    xAxis: string;
    seriesBy: string;
    chartType: 'bar' | 'stack' | 'line' | 'table' | 'kpi';
    topN: number;
};

/**
 * Returns the backend row bound for Personalizado queries so multi-series and
 * high-cardinality breakdowns fetch the full grouped cube before client top-N slicing.
 */
export const computePersonalizadoQueryLimit = (
    _spec: PersonalizadoBuilderSpec,
): number => AGENT_BI_PREVIEW_MAX_ROWS;

export type PersonalizadoSeriesItem = {
    name: string;
    type: 'bar' | 'line';
    stack?: string;
    smooth?: number;
    barMaxWidth: number;
    itemStyle: { color: string };
    data: number[];
};

export type PersonalizadoChartModel = {
    xLabels: string[];
    seriesData: PersonalizadoSeriesItem[];
    totalVal: number;
};

/**
 * Builds deterministic ECharts series data from Personalizado rows:
 * sorts week dimensions ascending, slices topN X labels, ranks top-6 series
 * by aggregate metric sum descending, and preserves exact totalVal across all rows.
 */
export const buildPersonalizadoChartModel = (
    rows: Array<Record<string, unknown>>,
    opts: {
        xKey: string;
        sKey: string;
        mKey: string;
        chartType: PersonalizadoBuilderSpec['chartType'];
        topN: number;
    },
): PersonalizadoChartModel => {
    const { xKey, sKey, mKey, chartType, topN } = opts;

    const xTotals = new Map<string, number>();
    const seriesTotals = new Map<string, number>();
    let totalVal = 0;

    rows.forEach((r) => {
        const val = toNum(r[mKey]);
        totalVal += val;
        const x = toStr(r[xKey]);
        xTotals.set(x, (xTotals.get(x) ?? 0) + val);
        if (sKey) {
            const s = toStr(r[sKey]);
            seriesTotals.set(s, (seriesTotals.get(s) ?? 0) + val);
        }
    });

    const sortedX = Array.from(xTotals.entries()).sort((a, b) => {
        if (/semana/i.test(xKey)) {
            return (
                Number(a[0].replace(/[^\d]/g, '')) -
                Number(b[0].replace(/[^\d]/g, ''))
            );
        }
        return b[1] - a[1];
    });
    const xLabels = sortedX.slice(0, topN).map(([k]) => k);

    const seriesList = sKey
        ? Array.from(seriesTotals.entries())
              .sort((a, b) => b[1] - a[1])
              .slice(0, 6)
              .map(([name]) => name)
        : ['Total'];

    const seriesData: PersonalizadoSeriesItem[] = seriesList.map(
        (sName, idx) => ({
            name: sName,
            type: chartType === 'line' ? 'line' : 'bar',
            stack: chartType === 'stack' ? 'st' : undefined,
            smooth: chartType === 'line' ? 0.3 : undefined,
            barMaxWidth: 34,
            itemStyle: { color: PALETTE[idx % PALETTE.length] },
            data: xLabels.map((xl) =>
                Math.round(
                    rows
                        .filter(
                            (r) =>
                                toStr(r[xKey]) === xl &&
                                (!sKey || toStr(r[sKey]) === sName),
                        )
                        .reduce((acc, r) => acc + toNum(r[mKey]), 0),
                ),
            ),
        }),
    );

    return { xLabels, seriesData, totalVal };
};

export type PersonalizadoTableModel = {
    seriesHeaders: string[];
    showTotal: boolean;
    rows: Array<{
        label: string;
        values: number[];
        total: number;
    }>;
};

/**
 * Translates Personalizado chart series into tabular rows covering every
 * active series column plus a row total when broken down by series.
 */
export const buildPersonalizadoTableModel = (
    model: PersonalizadoChartModel,
): PersonalizadoTableModel => {
    const showTotal = model.seriesData.length > 1;
    const seriesHeaders = showTotal
        ? model.seriesData.map((s) => s.name)
        : ['Valor'];
    const rows = model.xLabels.map((label, idx) => {
        const values = model.seriesData.map((sr) => sr.data[idx] ?? 0);
        const total = values.reduce((acc, v) => acc + v, 0);
        return { label, values, total };
    });
    return { seriesHeaders, showTotal, rows };
};
