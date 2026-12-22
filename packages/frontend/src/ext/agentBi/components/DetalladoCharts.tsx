import EChartsReact from 'echarts-for-react';
import { type FC } from 'react';
import classes from './AgentBiDetalladoView.module.css';
import type { DetalladoWeekObreras } from './detalladoDataAdapter';

const fmtInt = (n: number) =>
    Math.round(n).toLocaleString('es-PE', { maximumFractionDigits: 0 });

const fmtCompact = (n: number) => {
    const abs = Math.abs(n);
    if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return fmtInt(n);
};

const BASE_TOOLTIP = {
    trigger: 'axis' as const,
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    borderWidth: 0,
    padding: [8, 12],
    textStyle: { color: '#f8fafc', fontSize: 12 },
    axisPointer: { type: 'shadow' as const },
};

const DASHED_SPLIT_LINE = {
    lineStyle: { type: 'dashed' as const, color: '#e2e8f0' },
};

/** Horizontal bar chart for HH by discipline/specialty with gradient and value labels. */
export const SpecialtyHoursBarChart: FC<{
    items: Array<{ name: string; horas: number }>;
}> = ({ items }) => {
    const reversed = [...items].reverse();
    return (
        <EChartsReact
            className={classes.chart240}
            notMerge
            option={{
                tooltip: {
                    ...BASE_TOOLTIP,
                    valueFormatter: (val: number) => `${fmtInt(val)} HH`,
                },
                grid: { left: 130, right: 64, top: 14, bottom: 28 },
                xAxis: {
                    type: 'value',
                    splitLine: DASHED_SPLIT_LINE,
                    axisLabel: {
                        fontSize: 10,
                        color: '#64748b',
                        formatter: (v: number) => fmtCompact(v),
                    },
                },
                yAxis: {
                    type: 'category',
                    data: reversed.map((i) => i.name),
                    axisLine: { show: false },
                    axisTick: { show: false },
                    axisLabel: {
                        fontSize: 11,
                        color: '#1e293b',
                        fontWeight: 500,
                    },
                },
                series: [
                    {
                        name: 'Total HH',
                        type: 'bar',
                        barMaxWidth: 26,
                        data: reversed.map((i) => Math.round(i.horas)),
                        label: {
                            show: true,
                            position: 'right',
                            fontSize: 11,
                            fontWeight: 600,
                            color: '#1e293b',
                            formatter: (p: { value: number }) =>
                                `${fmtCompact(p.value)} HH`,
                        },
                        itemStyle: {
                            borderRadius: [0, 6, 6, 0],
                            color: {
                                type: 'linear',
                                x: 0,
                                y: 0,
                                x2: 1,
                                y2: 0,
                                colorStops: [
                                    { offset: 0, color: '#1e3a5f' },
                                    { offset: 1, color: '#3b82f6' },
                                ],
                            },
                        },
                    },
                ],
            }}
        />
    );
};

/** Vertical weekly HH bar chart with OK/Revisar gradient colors and average markLine. */
export const WeeklyStatusBarChart: FC<{
    weeks: Array<{ label: string; horas: number; status: 'OK' | 'Revisar' }>;
}> = ({ weeks }) => (
    <EChartsReact
        className={classes.chart240}
        notMerge
        option={{
            tooltip: {
                ...BASE_TOOLTIP,
                valueFormatter: (val: number) => `${fmtInt(val)} HH`,
            },
            grid: { left: 54, right: 20, top: 28, bottom: 28 },
            xAxis: {
                type: 'category',
                data: weeks.map((w) => w.label),
                axisLine: { lineStyle: { color: '#cbd5e1' } },
                axisTick: { show: false },
                axisLabel: { fontSize: 11, color: '#334155', fontWeight: 500 },
            },
            yAxis: {
                type: 'value',
                splitLine: DASHED_SPLIT_LINE,
                axisLabel: {
                    fontSize: 10,
                    color: '#64748b',
                    formatter: (v: number) => fmtCompact(v),
                },
            },
            series: [
                {
                    name: 'HH semanales',
                    type: 'bar',
                    barMaxWidth: 34,
                    label: {
                        show: true,
                        position: 'top',
                        fontSize: 10,
                        fontWeight: 600,
                        color: '#334155',
                        formatter: (p: { value: number }) =>
                            fmtCompact(p.value),
                    },
                    markLine: {
                        symbol: 'none',
                        silent: true,
                        lineStyle: {
                            type: 'dashed',
                            color: '#64748b',
                            width: 1.5,
                        },
                        label: {
                            formatter: (p: { value: number }) =>
                                `Prom: ${fmtCompact(p.value)}`,
                            fontSize: 10,
                            color: '#475569',
                        },
                        data: [{ type: 'average', name: 'Promedio' }],
                    },
                    data: weeks.map((w) => ({
                        value: Math.round(w.horas),
                        itemStyle: {
                            borderRadius: [6, 6, 0, 0],
                            color:
                                w.status === 'OK'
                                    ? {
                                          type: 'linear',
                                          x: 0,
                                          y: 0,
                                          x2: 0,
                                          y2: 1,
                                          colorStops: [
                                              { offset: 0, color: '#22c55e' },
                                              { offset: 1, color: '#15803d' },
                                          ],
                                      }
                                    : {
                                          type: 'linear',
                                          x: 0,
                                          y: 0,
                                          x2: 0,
                                          y2: 1,
                                          colorStops: [
                                              { offset: 0, color: '#f59e0b' },
                                              { offset: 1, color: '#b45309' },
                                          ],
                                      },
                        },
                    })),
                },
            ],
        }}
    />
);

/** Waterfall chart from weekly average HH obreras down to direct HH. */
export const ObrerasWaterfallChart: FC<{
    steps: Array<{
        label: string;
        value: number;
        isTotal?: boolean;
        color?: string;
    }>;
}> = ({ steps }) => {
    const labels = steps.map((s) => s.label);
    let running = steps[0]?.value ?? 0;
    const bases: number[] = [];
    const bars: Array<{
        value: number;
        itemStyle: { color: string; borderRadius: number[] };
    }> = [];

    steps.forEach((st, idx) => {
        if (st.isTotal) {
            bases.push(0);
            bars.push({
                value: Math.round(st.value),
                itemStyle: {
                    color: idx === 0 ? '#0f172a' : '#16a34a',
                    borderRadius: [6, 6, 0, 0],
                },
            });
            running = st.value;
        } else {
            const next = Math.max(0, running - Math.abs(st.value));
            bases.push(Math.round(next));
            bars.push({
                value: Math.round(Math.abs(st.value)),
                itemStyle: {
                    color: st.color ?? '#ea580c',
                    borderRadius: [4, 4, 4, 4],
                },
            });
            running = next;
        }
    });

    return (
        <EChartsReact
            className={classes.chart260}
            notMerge
            option={{
                tooltip: {
                    ...BASE_TOOLTIP,
                    formatter: (
                        params: Array<{
                            seriesIndex: number;
                            name: string;
                            value: number;
                        }>,
                    ) => {
                        const visible = params.find((p) => p.seriesIndex === 1);
                        if (!visible) return '';
                        return `<strong>${visible.name}</strong><br/>${fmtInt(visible.value)} HH / sem`;
                    },
                },
                grid: { left: 165, right: 70, top: 12, bottom: 26 },
                xAxis: {
                    type: 'value',
                    splitLine: DASHED_SPLIT_LINE,
                    axisLabel: {
                        fontSize: 10,
                        color: '#64748b',
                        formatter: (v: number) => fmtInt(v),
                    },
                },
                yAxis: {
                    type: 'category',
                    inverse: true,
                    data: labels,
                    axisLine: { show: false },
                    axisTick: { show: false },
                    axisLabel: {
                        fontSize: 11,
                        color: '#334155',
                        width: 155,
                        overflow: 'truncate',
                    },
                },
                series: [
                    {
                        type: 'bar',
                        stack: 'wf',
                        silent: true,
                        itemStyle: {
                            borderColor: 'transparent',
                            color: 'transparent',
                        },
                        data: bases,
                    },
                    {
                        type: 'bar',
                        stack: 'wf',
                        barMaxWidth: 22,
                        label: {
                            show: true,
                            position: 'right',
                            formatter: (p: {
                                dataIndex: number;
                                value: number;
                            }) =>
                                steps[p.dataIndex]?.isTotal
                                    ? fmtInt(p.value)
                                    : `-${fmtInt(p.value)}`,
                            fontSize: 11,
                            fontWeight: 600,
                            color: '#1e293b',
                        },
                        data: bars,
                    },
                ],
            }}
        />
    );
};

/** Trend line chart for % direct vs indirect/support HH per week with area gradient. */
export const ObrerasTrendLineChart: FC<{ weeks: DetalladoWeekObreras[] }> = ({
    weeks,
}) => (
    <EChartsReact
        className={classes.chart260}
        notMerge
        option={{
            tooltip: {
                ...BASE_TOOLTIP,
                axisPointer: { type: 'line' },
                valueFormatter: (val: number) => `${val}%`,
            },
            legend: { top: 0, textStyle: { fontSize: 11, color: '#334155' } },
            grid: { left: 48, right: 18, top: 36, bottom: 28 },
            xAxis: {
                type: 'category',
                data: weeks.map((w) => w.semanaLabel),
                axisLine: { lineStyle: { color: '#cbd5e1' } },
                axisTick: { show: false },
                axisLabel: { fontSize: 11, color: '#334155' },
            },
            yAxis: {
                type: 'value',
                max: 100,
                splitLine: DASHED_SPLIT_LINE,
                axisLabel: {
                    formatter: '{value}%',
                    fontSize: 10,
                    color: '#64748b',
                },
            },
            series: [
                {
                    name: '% HH directas',
                    type: 'line',
                    smooth: 0.35,
                    symbol: 'circle',
                    symbolSize: 7,
                    lineStyle: { width: 3, color: '#1d4ed8' },
                    itemStyle: { color: '#1d4ed8' },
                    label: {
                        show: true,
                        position: 'top',
                        fontSize: 10,
                        color: '#1e3a8a',
                        formatter: '{c}%',
                    },
                    areaStyle: {
                        color: {
                            type: 'linear',
                            x: 0,
                            y: 0,
                            x2: 0,
                            y2: 1,
                            colorStops: [
                                { offset: 0, color: 'rgba(29, 78, 216, 0.22)' },
                                { offset: 1, color: 'rgba(29, 78, 216, 0.02)' },
                            ],
                        },
                    },
                    data: weeks.map((w) =>
                        w.tot > 0
                            ? Number(((w.directos / w.tot) * 100).toFixed(1))
                            : 0,
                    ),
                },
                {
                    name: '% indirectos y soporte',
                    type: 'line',
                    smooth: 0.35,
                    symbol: 'circle',
                    symbolSize: 6,
                    lineStyle: { width: 2.5, color: '#ea580c' },
                    itemStyle: { color: '#ea580c' },
                    data: weeks.map((w) =>
                        w.tot > 0
                            ? Number(((w.indirectos / w.tot) * 100).toFixed(1))
                            : 0,
                    ),
                },
            ],
        }}
    />
);

/** Stacked weekly HH breakdown chart across labor categories. */
export const ObrerasStackedBarChart: FC<{ weeks: DetalladoWeekObreras[] }> = ({
    weeks,
}) => (
    <EChartsReact
        className={classes.chart260}
        notMerge
        option={{
            tooltip: {
                ...BASE_TOOLTIP,
                valueFormatter: (val: number) => `${fmtInt(val)} HH`,
            },
            legend: {
                top: 0,
                left: 0,
                icon: 'rect',
                itemWidth: 10,
                itemHeight: 10,
                textStyle: { fontSize: 11, color: '#334155' },
            },
            grid: { left: 54, right: 16, top: 38, bottom: 28 },
            xAxis: {
                type: 'category',
                data: weeks.map((w) => w.semanaLabel),
                axisLine: { lineStyle: { color: '#cbd5e1' } },
                axisTick: { show: false },
                axisLabel: { fontSize: 11, color: '#334155' },
            },
            yAxis: {
                type: 'value',
                splitLine: DASHED_SPLIT_LINE,
                axisLabel: {
                    fontSize: 10,
                    color: '#64748b',
                    formatter: (v: number) => fmtCompact(v),
                },
            },
            series: [
                {
                    name: 'Directos',
                    type: 'bar',
                    stack: 'obr',
                    barMaxWidth: 34,
                    itemStyle: { color: '#1d4ed8', borderRadius: [3, 3, 0, 0] },
                    data: weeks.map((w) => Math.round(w.directos)),
                },
                {
                    name: 'Indirectos y soporte',
                    type: 'bar',
                    stack: 'obr',
                    itemStyle: { color: '#ea580c' },
                    data: weeks.map((w) => Math.round(w.indirectos)),
                },
                {
                    name: 'Campamento',
                    type: 'bar',
                    stack: 'obr',
                    itemStyle: { color: '#d97706' },
                    data: weeks.map((w) => Math.round(w.campamento)),
                },
                {
                    name: 'Adicional',
                    type: 'bar',
                    stack: 'obr',
                    itemStyle: { color: '#64748b' },
                    data: weeks.map((w) => Math.round(w.adicional)),
                },
                {
                    name: 'Stand by',
                    type: 'bar',
                    stack: 'obr',
                    itemStyle: { color: '#dc2626' },
                    data: weeks.map((w) => Math.round(w.standBy)),
                },
                {
                    name: 'Otros',
                    type: 'bar',
                    stack: 'obr',
                    itemStyle: { color: '#94a3b8' },
                    data: weeks.map((w) => Math.round(w.otros)),
                },
            ],
        }}
    />
);

/** Combo bar + % line chart for Refaseo de HH with tolerance and critical thresholds. */
export const RefaseoComboChart: FC<{
    rows: Array<{
        semanaLabel: string;
        hhMismoTipo: number;
        hhCambioTipo: number;
        pctRefaseado: number;
    }>;
}> = ({ rows }) => (
    <EChartsReact
        className={classes.chart260}
        notMerge
        option={{
            tooltip: { ...BASE_TOOLTIP },
            legend: {
                top: 0,
                left: 0,
                icon: 'rect',
                itemWidth: 10,
                itemHeight: 10,
                textStyle: { fontSize: 11, color: '#334155' },
            },
            grid: { left: 52, right: 44, top: 44, bottom: 28 },
            xAxis: {
                type: 'category',
                data: rows.map((r) => r.semanaLabel),
                axisLine: { lineStyle: { color: '#cbd5e1' } },
                axisTick: { show: false },
                axisLabel: { fontSize: 11, color: '#334155' },
            },
            yAxis: [
                {
                    type: 'value',
                    splitLine: DASHED_SPLIT_LINE,
                    axisLabel: {
                        fontSize: 10,
                        color: '#64748b',
                        formatter: (v: number) => fmtCompact(v),
                    },
                },
                {
                    type: 'value',
                    splitLine: { show: false },
                    axisLabel: {
                        formatter: '{value}%',
                        fontSize: 10,
                        color: '#64748b',
                    },
                },
            ],
            series: [
                {
                    name: 'Cambio dentro del tipo',
                    type: 'bar',
                    stack: 'ref',
                    barMaxWidth: 32,
                    itemStyle: {
                        color: {
                            type: 'linear',
                            x: 0,
                            y: 0,
                            x2: 0,
                            y2: 1,
                            colorStops: [
                                { offset: 0, color: '#f59e0b' },
                                { offset: 1, color: '#fde68a' },
                            ],
                        },
                        borderRadius: [5, 5, 0, 0],
                    },
                    data: rows.map((r) => Math.round(r.hhMismoTipo)),
                },
                {
                    name: 'Cambio entre tipos',
                    type: 'bar',
                    stack: 'ref',
                    barMaxWidth: 32,
                    itemStyle: {
                        color: '#dc2626',
                        borderRadius: [5, 5, 0, 0],
                    },
                    data: rows.map((r) => Math.round(r.hhCambioTipo)),
                },
                {
                    name: '% refaseado',
                    type: 'line',
                    yAxisIndex: 1,
                    smooth: 0.25,
                    symbol: 'circle',
                    symbolSize: 7,
                    lineStyle: { width: 2.5, color: '#0f172a' },
                    itemStyle: { color: '#0f172a' },
                    label: {
                        show: false,
                    },
                    markLine: {
                        symbol: 'none',
                        silent: true,
                        data: [
                            {
                                yAxis: 2,
                                lineStyle: {
                                    type: 'dashed',
                                    color: '#d97706',
                                    width: 1.2,
                                },
                                label: {
                                    formatter: 'Tol. 2%',
                                    fontSize: 9,
                                    color: '#b45309',
                                },
                            },
                            {
                                yAxis: 5,
                                lineStyle: {
                                    type: 'dashed',
                                    color: '#dc2626',
                                    width: 1.2,
                                },
                                label: {
                                    formatter: 'Crít. 5%',
                                    fontSize: 9,
                                    color: '#b91c1c',
                                },
                            },
                        ],
                    },
                    data: rows.map((r) => Number(r.pctRefaseado.toFixed(1))),
                },
            ],
        }}
    />
);
