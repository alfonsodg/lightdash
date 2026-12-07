import EChartsReact from 'echarts-for-react';
import { type FC } from 'react';
import classes from './AgentBiDetalladoView.module.css';
import type { DetalladoWeekObreras } from './detalladoDataAdapter';

const fmtInt = (n: number) =>
    Math.round(n).toLocaleString('es-PE', { maximumFractionDigits: 0 });

export const SpecialtyHoursBarChart: FC<{
    items: Array<{ name: string; horas: number }>;
}> = ({ items }) => (
    <EChartsReact
        option={{
            tooltip: { trigger: 'axis' },
            grid: { left: 130, right: 24, top: 12, bottom: 28 },
            xAxis: { type: 'value' },
            yAxis: {
                type: 'category',
                data: items.map((i) => i.name).reverse(),
                axisLabel: { fontSize: 11 },
            },
            series: [
                {
                    type: 'bar',
                    data: items.map((i) => Math.round(i.horas)).reverse(),
                    itemStyle: { color: '#2f5d8a', borderRadius: [0, 4, 4, 0] },
                },
            ],
        }}
        className={classes.chart240}
    />
);

export const WeeklyStatusBarChart: FC<{
    weeks: Array<{ label: string; horas: number; status: 'OK' | 'Revisar' }>;
}> = ({ weeks }) => (
    <EChartsReact
        option={{
            tooltip: { trigger: 'axis' },
            grid: { left: 56, right: 16, top: 16, bottom: 28 },
            xAxis: {
                type: 'category',
                data: weeks.map((w) => w.label),
                axisLabel: { fontSize: 11 },
            },
            yAxis: { type: 'value' },
            series: [
                {
                    type: 'bar',
                    data: weeks.map((w) => ({
                        value: Math.round(w.horas),
                        itemStyle: {
                            color: w.status === 'OK' ? '#2e7d4f' : '#c08a1e',
                        },
                    })),
                },
            ],
        }}
        className={classes.chart240}
    />
);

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
    const bars: Array<{ value: number; itemStyle: { color: string } }> = [];

    steps.forEach((st, idx) => {
        if (st.isTotal) {
            bases.push(0);
            bars.push({
                value: Math.round(st.value),
                itemStyle: { color: idx === 0 ? '#14202e' : '#2e7d4f' },
            });
            running = st.value;
        } else {
            const next = Math.max(0, running - Math.abs(st.value));
            bases.push(Math.round(next));
            bars.push({
                value: Math.round(Math.abs(st.value)),
                itemStyle: { color: st.color ?? '#d9822b' },
            });
            running = next;
        }
    });

    return (
        <EChartsReact
            option={{
                tooltip: { trigger: 'axis' },
                grid: { left: 56, right: 16, top: 16, bottom: 48 },
                xAxis: {
                    type: 'category',
                    data: labels,
                    axisLabel: { fontSize: 10, rotate: 14 },
                },
                yAxis: { type: 'value' },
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
                        label: {
                            show: true,
                            position: 'top',
                            formatter: (p: { value: number }) =>
                                fmtInt(p.value),
                            fontSize: 10,
                        },
                        data: bars,
                    },
                ],
            }}
            className={classes.chart260}
        />
    );
};

export const ObrerasTrendLineChart: FC<{ weeks: DetalladoWeekObreras[] }> = ({
    weeks,
}) => (
    <EChartsReact
        option={{
            tooltip: { trigger: 'axis' },
            legend: { top: 0, textStyle: { fontSize: 11 } },
            grid: { left: 48, right: 16, top: 32, bottom: 28 },
            xAxis: {
                type: 'category',
                data: weeks.map((w) => w.semanaLabel),
            },
            yAxis: {
                type: 'value',
                max: 100,
                axisLabel: { formatter: '{value}%' },
            },
            series: [
                {
                    name: '% HH directas',
                    type: 'line',
                    smooth: true,
                    itemStyle: { color: '#2f5d8a' },
                    data: weeks.map((w) =>
                        w.tot > 0
                            ? Number(((w.directos / w.tot) * 100).toFixed(1))
                            : 0,
                    ),
                },
                {
                    name: '% indirectos y soporte',
                    type: 'line',
                    smooth: true,
                    itemStyle: { color: '#d9822b' },
                    data: weeks.map((w) =>
                        w.tot > 0
                            ? Number(((w.indirectos / w.tot) * 100).toFixed(1))
                            : 0,
                    ),
                },
            ],
        }}
        className={classes.chart260}
    />
);

export const ObrerasStackedBarChart: FC<{ weeks: DetalladoWeekObreras[] }> = ({
    weeks,
}) => (
    <EChartsReact
        option={{
            tooltip: { trigger: 'axis' },
            legend: { top: 0, textStyle: { fontSize: 10 } },
            grid: { left: 56, right: 16, top: 36, bottom: 28 },
            xAxis: { type: 'category', data: weeks.map((w) => w.semanaLabel) },
            yAxis: { type: 'value' },
            series: [
                {
                    name: 'Directos',
                    type: 'bar',
                    stack: 'obr',
                    itemStyle: { color: '#2f5d8a' },
                    data: weeks.map((w) => Math.round(w.directos)),
                },
                {
                    name: 'Indirectos y soporte',
                    type: 'bar',
                    stack: 'obr',
                    itemStyle: { color: '#d9822b' },
                    data: weeks.map((w) => Math.round(w.indirectos)),
                },
                {
                    name: 'Campamento',
                    type: 'bar',
                    stack: 'obr',
                    itemStyle: { color: '#c08a1e' },
                    data: weeks.map((w) => Math.round(w.campamento)),
                },
                {
                    name: 'Adicional',
                    type: 'bar',
                    stack: 'obr',
                    itemStyle: { color: '#7a8a99' },
                    data: weeks.map((w) => Math.round(w.adicional)),
                },
                {
                    name: 'Stand by',
                    type: 'bar',
                    stack: 'obr',
                    itemStyle: { color: '#c0413f' },
                    data: weeks.map((w) => Math.round(w.standBy)),
                },
                {
                    name: 'Otros',
                    type: 'bar',
                    stack: 'obr',
                    itemStyle: { color: '#b4c0cc' },
                    data: weeks.map((w) => Math.round(w.otros)),
                },
            ],
        }}
        className={classes.chart260}
    />
);

export const RefaseoComboChart: FC<{
    rows: Array<{
        semanaLabel: string;
        hhMismoTipo: number;
        hhCambioTipo: number;
        pctRefaseado: number;
    }>;
}> = ({ rows }) => (
    <EChartsReact
        option={{
            tooltip: { trigger: 'axis' },
            legend: { top: 0, textStyle: { fontSize: 10 } },
            grid: { left: 56, right: 44, top: 36, bottom: 28 },
            xAxis: { type: 'category', data: rows.map((r) => r.semanaLabel) },
            yAxis: [
                { type: 'value', name: 'HH' },
                {
                    type: 'value',
                    name: '%',
                    axisLabel: { formatter: '{value}%' },
                },
            ],
            series: [
                {
                    name: 'Cambio dentro del tipo',
                    type: 'bar',
                    stack: 'ref',
                    itemStyle: { color: '#e9c9ae' },
                    data: rows.map((r) => Math.round(r.hhMismoTipo)),
                },
                {
                    name: 'Cambio entre tipos',
                    type: 'bar',
                    stack: 'ref',
                    itemStyle: { color: '#d9822b' },
                    data: rows.map((r) => Math.round(r.hhCambioTipo)),
                },
                {
                    name: '% refaseado',
                    type: 'line',
                    yAxisIndex: 1,
                    itemStyle: { color: '#14202e' },
                    data: rows.map((r) => Number(r.pctRefaseado.toFixed(1))),
                },
            ],
        }}
        className={classes.chart260}
    />
);
