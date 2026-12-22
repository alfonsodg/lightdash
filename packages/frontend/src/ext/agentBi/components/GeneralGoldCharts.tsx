import EChartsReact from 'echarts-for-react';
import { type FC } from 'react';
import classes from './AgentBiDetalladoView.module.css';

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

const fmtInt = (n: number) =>
    Math.round(n).toLocaleString('es-PE', { maximumFractionDigits: 0 });

const fmtCompact = (n: number) => {
    const abs = Math.abs(n);
    if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return fmtInt(n);
};

/** Stacked bar chart matching 8899/#general 2x2 portfolio grid. */
export const GeneralStackedBarChart: FC<{
    labels: string[];
    categories: string[];
    values: Record<string, number[]>;
    unitLabel: string;
}> = ({ labels, categories, values, unitLabel }) => (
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
                valueFormatter: (val: number) => `${fmtInt(val)} ${unitLabel}`,
            },
            grid: { left: 52, right: 16, top: 16, bottom: 28 },
            xAxis: {
                type: 'category',
                data: labels,
                axisLine: { lineStyle: { color: '#cbd5e1' } },
                axisTick: { show: false },
                axisLabel: { fontSize: 11, color: '#334155' },
            },
            yAxis: {
                type: 'value',
                splitLine: {
                    lineStyle: { type: 'dashed', color: '#e2e8f0' },
                },
                axisLabel: {
                    fontSize: 10,
                    color: '#64748b',
                    formatter: (v: number) => fmtCompact(v),
                },
            },
            series: categories.map((cat, idx) => ({
                name: cat,
                type: 'bar',
                stack: 'gen',
                barMaxWidth: 36,
                itemStyle: {
                    color: PALETTE[idx % PALETTE.length],
                },
                data: (values[cat] ?? []).map((v) => Math.round(v)),
            })),
        }}
    />
);
