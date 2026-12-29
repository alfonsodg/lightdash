import EChartsReact from 'echarts-for-react';
import { type FC } from 'react';
import classes from './AgentBiDetalladoView.module.css';
import type {
    ProgressFrontSummary,
    ProgressUnitWeekPoint,
    ProgressWeeklyPoint,
} from './progressGoldAdapter';

const PALETTE = [
    '#2f5d8a',
    '#2e7d4f',
    '#d9822b',
    '#6d4c9c',
    '#c0413f',
    '#0284c7',
    '#7a9a3b',
    '#64748b',
];

const fmtNum = (n: number, dec = 0) =>
    n.toLocaleString('es-PE', {
        maximumFractionDigits: dec,
        minimumFractionDigits: dec,
    });

const fmtCompact = (n: number) => {
    const abs = Math.abs(n);
    if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return fmtNum(n, 0);
};

/** Weekly stacked bar chart of earned hours by discipline plus cumulative line. */
export const ProgressWeeklyEarnedChart: FC<{
    points: ProgressWeeklyPoint[];
}> = ({ points }) => {
    const weeks = Array.from(new Set(points.map((p) => p.weekNum))).sort(
        (a, b) => a - b,
    );
    const discTotals = new Map<string, number>();
    for (const p of points) {
        discTotals.set(
            p.disciplina,
            (discTotals.get(p.disciplina) ?? 0) + p.hhGanadas,
        );
    }
    const disciplines = Array.from(discTotals.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([d]) => d);

    let running = 0;
    const cumSeries = weeks.map((wk) => {
        const wkTotal = points
            .filter((p) => p.weekNum === wk)
            .reduce((acc, p) => acc + p.hhGanadas, 0);
        running += wkTotal;
        return Number(running.toFixed(1));
    });

    return (
        <EChartsReact
            className={classes.chart260}
            notMerge
            option={{
                tooltip: {
                    trigger: 'axis',
                    axisPointer: { type: 'shadow' },
                    backgroundColor: 'rgba(15, 23, 42, 0.94)',
                    borderWidth: 0,
                    textStyle: { color: '#f8fafc', fontSize: 12 },
                },
                legend: { bottom: 0, textStyle: { fontSize: 11 } },
                grid: { left: 54, right: 56, top: 30, bottom: 52 },
                xAxis: {
                    type: 'category',
                    data: weeks.map((w) => `S${w}`),
                    axisLabel: { fontSize: 11, color: '#334155' },
                },
                yAxis: [
                    {
                        type: 'value',
                        name: 'HH sem',
                        axisLabel: {
                            fontSize: 10,
                            formatter: (v: number) => fmtCompact(v),
                        },
                        splitLine: {
                            lineStyle: { type: 'dashed', color: '#e2e8f0' },
                        },
                    },
                    {
                        type: 'value',
                        name: 'Acum',
                        axisLabel: {
                            fontSize: 10,
                            formatter: (v: number) => fmtCompact(v),
                        },
                        splitLine: { show: false },
                    },
                ],
                series: [
                    ...disciplines.map((disc, idx) => ({
                        name: disc,
                        type: 'bar',
                        stack: 'prog',
                        barMaxWidth: 28,
                        itemStyle: { color: PALETTE[idx % PALETTE.length] },
                        data: weeks.map((wk) =>
                            Math.round(
                                points
                                    .filter(
                                        (p) =>
                                            p.weekNum === wk &&
                                            p.disciplina === disc,
                                    )
                                    .reduce((acc, p) => acc + p.hhGanadas, 0),
                            ),
                        ),
                    })),
                    {
                        name: 'Acumulado HH',
                        type: 'line',
                        yAxisIndex: 1,
                        smooth: 0.25,
                        symbolSize: 6,
                        lineStyle: { width: 2.5, color: '#0f172a' },
                        itemStyle: { color: '#0f172a' },
                        data: cumSeries,
                    },
                ],
            }}
        />
    );
};

/** Horizontal bar chart of earned hours grouped by front and area. */
export const ProgressFrontBarChart: FC<{
    items: ProgressFrontSummary[];
}> = ({ items }) => {
    const top = items.slice(0, 10).reverse();
    return (
        <EChartsReact
            className={classes.chart260}
            notMerge
            option={{
                tooltip: {
                    trigger: 'axis',
                    axisPointer: { type: 'shadow' },
                    backgroundColor: 'rgba(15, 23, 42, 0.94)',
                    borderWidth: 0,
                    textStyle: { color: '#f8fafc', fontSize: 12 },
                    valueFormatter: (v: number) => `${fmtNum(v, 1)} HH`,
                },
                grid: {
                    left: 16,
                    right: 68,
                    top: 14,
                    bottom: 28,
                    containLabel: true,
                },
                xAxis: {
                    type: 'value',
                    splitLine: {
                        lineStyle: { type: 'dashed', color: '#e2e8f0' },
                    },
                    axisLabel: {
                        fontSize: 10,
                        formatter: (v: number) => fmtCompact(v),
                    },
                },
                yAxis: {
                    type: 'category',
                    data: top.map((i) => {
                        const label = `${i.area} · ${i.frente}`;
                        return label.length > 34
                            ? `${label.slice(0, 33)}…`
                            : label;
                    }),
                    axisLine: { show: false },
                    axisTick: { show: false },
                    axisLabel: { fontSize: 11, color: '#1e293b' },
                },
                series: [
                    {
                        name: 'HH ganadas',
                        type: 'bar',
                        barMaxWidth: 24,
                        itemStyle: {
                            borderRadius: [0, 6, 6, 0],
                            color: '#2e7d4f',
                        },
                        label: {
                            show: true,
                            position: 'right',
                            fontSize: 11,
                            color: '#1e293b',
                            formatter: (p: { value: number }) =>
                                `${fmtCompact(p.value)} HH`,
                        },
                        data: top.map((i) => Number(i.hhGanadas.toFixed(1))),
                    },
                ],
            }}
        />
    );
};

/** Weekly physical quantity chart strictly isolated to a single physical unit. */
export const ProgressUnitWeeklyChart: FC<{
    points: ProgressUnitWeekPoint[];
    unit: string;
}> = ({ points, unit }) => {
    const filtered = points.filter((p) => p.unit === unit);
    const weeks = Array.from(new Set(filtered.map((p) => p.weekNum))).sort(
        (a, b) => a - b,
    );
    const data = weeks.map((wk) =>
        Number(
            filtered
                .filter((p) => p.weekNum === wk)
                .reduce((acc, p) => acc + p.metradoGanado, 0)
                .toFixed(2),
        ),
    );

    return (
        <EChartsReact
            className={classes.chart240}
            notMerge
            option={{
                tooltip: {
                    trigger: 'axis',
                    axisPointer: { type: 'shadow' },
                    backgroundColor: 'rgba(15, 23, 42, 0.94)',
                    borderWidth: 0,
                    textStyle: { color: '#f8fafc', fontSize: 12 },
                    valueFormatter: (v: number) => `${fmtNum(v, 2)} ${unit}`,
                },
                grid: { left: 56, right: 20, top: 18, bottom: 30 },
                xAxis: {
                    type: 'category',
                    data: weeks.map((w) => `S${w}`),
                    axisLabel: { fontSize: 11, color: '#334155' },
                },
                yAxis: {
                    type: 'value',
                    name: unit,
                    splitLine: {
                        lineStyle: { type: 'dashed', color: '#e2e8f0' },
                    },
                    axisLabel: { fontSize: 10 },
                },
                series: [
                    {
                        name: `Metrado (${unit})`,
                        type: 'bar',
                        barMaxWidth: 32,
                        itemStyle: {
                            borderRadius: [6, 6, 0, 0],
                            color: '#2f5d8a',
                        },
                        data,
                    },
                ],
            }}
        />
    );
};
