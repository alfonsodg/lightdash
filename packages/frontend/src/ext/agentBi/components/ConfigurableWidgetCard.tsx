import {
    ActionIcon,
    Badge,
    Group,
    Loader,
    Paper,
    Stack,
    Table,
    Text,
    Tooltip,
} from '@mantine/core';
import {
    IconCopy,
    IconFocus2,
    IconPin,
    IconSettings,
    IconTrash,
} from '@tabler/icons-react';
import { useEffect, useMemo, useState, type FC } from 'react';
import EChartsReact from '../../../components/EChartsReactWrapper';
import { fetchMetricPreview } from '../api';
import { parseAgentBiQueryPreview } from './agentBiQueryArtifact';
import { applyAnalyticsTransform } from './analyticsTransforms';
import classes from './ConfigurableTabs.module.css';
import {
    PALETTE_COLORS,
    type ConfigurableWidgetConfig,
    type WidgetFilterRule,
} from './viewConfigSchema';

type Props = {
    onConfigure: (widget: ConfigurableWidgetConfig) => void;
    onDelete?: (widgetId: string) => void;
    onDuplicate?: (widget: ConfigurableWidgetConfig) => void;
    onFocus?: (
        widget: ConfigurableWidgetConfig,
        rows: Record<string, unknown>[],
    ) => void;
    onPin?: (
        widget: ConfigurableWidgetConfig,
        rows: Record<string, unknown>[],
    ) => void;
    projectUuid: string;
    widget: ConfigurableWidgetConfig;
};

const extractRaw = (cell: unknown): unknown => {
    if (typeof cell === 'object' && cell !== null && 'value' in cell) {
        const val = (cell as { value?: { raw?: unknown; formatted?: unknown } })
            .value;
        return val?.raw ?? val?.formatted ?? null;
    }
    return cell;
};

const toNum = (v: unknown): number => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string') {
        const n = Number(v.replace(/,/g, ''));
        return Number.isFinite(n) ? n : 0;
    }
    return 0;
};

const matchesFilters = (
    row: Record<string, unknown>,
    rules: WidgetFilterRule[],
): boolean =>
    rules.every((rule) => {
        const val = row[rule.fieldId];
        if (rule.operator === 'notNull') {
            return (
                val !== null && val !== undefined && val !== '' && val !== '∅'
            );
        }
        if (rule.operator === 'equals') {
            return String(val ?? '') === rule.value;
        }
        if (rule.operator === 'notEquals') {
            return String(val ?? '') !== rule.value;
        }
        if (rule.operator === 'include') {
            return String(val ?? '')
                .toLowerCase()
                .includes(rule.value.toLowerCase());
        }
        if (rule.operator === 'greaterThan') {
            return toNum(val) > toNum(rule.value);
        }
        if (rule.operator === 'lessThan') {
            return toNum(val) < toNum(rule.value);
        }
        return true;
    });

const buildChartOption = (
    widget: ConfigurableWidgetConfig,
    rows: Record<string, unknown>[],
    addedKeys: string[],
): Record<string, unknown> => {
    const colors = PALETTE_COLORS[widget.palette] ?? PALETTE_COLORS.corporate;
    const dimKey = widget.dimensions[0] ?? Object.keys(rows[0] ?? {})[0] ?? '';
    const categories = rows.map((r) => String(r[dimKey] ?? '∅'));
    const seriesKeys = [...widget.metrics, ...addedKeys];
    const secondaryKey =
        widget.secondaryMetric ||
        addedKeys.find((k) => k === 'pareto_pct' || k.endsWith('_acum')) ||
        (widget.dualAxis && seriesKeys.length > 1 ? seriesKeys[1] : undefined);

    if (widget.chartType === 'donut') {
        const m = seriesKeys[0] ?? '';
        return {
            color: colors,
            legend: { bottom: 0, type: 'scroll' },
            series: [
                {
                    data: rows.map((r) => ({
                        name: String(r[dimKey] ?? '∅'),
                        value: toNum(r[m]),
                    })),
                    radius: ['42%', '72%'],
                    type: 'pie',
                },
            ],
            tooltip: { trigger: 'item' },
        };
    }

    if (widget.chartType === 'treemap') {
        const m = seriesKeys[0] ?? '';
        return {
            color: colors,
            series: [
                {
                    data: rows.map((r) => ({
                        name: String(r[dimKey] ?? '∅'),
                        value: toNum(r[m]),
                    })),
                    type: 'treemap',
                },
            ],
            tooltip: { trigger: 'item' },
        };
    }

    if (widget.chartType === 'funnel') {
        const m = seriesKeys[0] ?? '';
        return {
            color: colors,
            series: [
                {
                    data: rows.map((r) => ({
                        name: String(r[dimKey] ?? '∅'),
                        value: toNum(r[m]),
                    })),
                    type: 'funnel',
                },
            ],
            tooltip: { trigger: 'item' },
        };
    }

    if (widget.chartType === 'radar') {
        const m = seriesKeys[0] ?? '';
        const maxVal = Math.max(1, ...rows.map((r) => toNum(r[m])));
        return {
            color: colors,
            radar: {
                indicator: rows.slice(0, 8).map((r) => ({
                    max: maxVal,
                    name: String(r[dimKey] ?? '∅').slice(0, 18),
                })),
            },
            series: [
                {
                    data: [
                        {
                            name: m,
                            value: rows.slice(0, 8).map((r) => toNum(r[m])),
                        },
                    ],
                    type: 'radar',
                },
            ],
            tooltip: {},
        };
    }

    const useDual = Boolean(secondaryKey && seriesKeys.includes(secondaryKey));
    const series = seriesKeys.map((key, idx) => {
        const isSecondary = useDual && key === secondaryKey;
        const type =
            widget.chartType === 'combo_bar_line'
                ? isSecondary || idx > 0
                    ? 'line'
                    : 'bar'
                : widget.chartType === 'stacked_bar'
                  ? 'bar'
                  : widget.chartType === 'area'
                    ? 'line'
                    : widget.chartType === 'scatter'
                      ? 'scatter'
                      : widget.chartType;
        return {
            areaStyle:
                widget.chartType === 'area' ? { opacity: 0.22 } : undefined,
            data: rows.map((r) => ({
                itemStyle:
                    r.is_anomaly === true ? { color: '#ef4444' } : undefined,
                value: toNum(r[key]),
            })),
            name: key,
            smooth: type === 'line',
            stack: widget.chartType === 'stacked_bar' ? 'total' : undefined,
            type,
            yAxisIndex: isSecondary ? 1 : 0,
        };
    });

    return {
        color: colors,
        grid: { bottom: 48, left: 56, right: useDual ? 56 : 20, top: 32 },
        legend: { top: 0, type: 'scroll' },
        series,
        tooltip: { trigger: 'axis' },
        xAxis: {
            axisLabel: { rotate: categories.length > 6 ? 25 : 0 },
            data: categories,
            type: 'category',
        },
        yAxis: useDual
            ? [{ type: 'value' }, { name: secondaryKey, type: 'value' }]
            : [{ type: 'value' }],
    };
};

export const ConfigurableWidgetCard: FC<Props> = ({
    onConfigure,
    onDelete,
    onDuplicate,
    onFocus,
    onPin,
    projectUuid,
    widget,
}) => {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);

    useEffect(() => {
        if (!widget.exploreName || widget.metrics.length === 0) {
            setRawRows([]);
            return;
        }
        let cancelled = false;
        setLoading(true);
        setError(null);
        void fetchMetricPreview(projectUuid, {
            dimensions: widget.dimensions,
            exploreName: widget.exploreName,
            limit: widget.limit,
            metrics: widget.metrics,
        })
            .then((res) => {
                if (cancelled) return;
                const parsed = parseAgentBiQueryPreview(res);
                const flat = (parsed?.rows ?? []).map((row) =>
                    Object.fromEntries(
                        Object.entries(row).map(([k, v]) => [k, extractRaw(v)]),
                    ),
                );
                const filtered = flat.filter((row) =>
                    matchesFilters(row, widget.filters),
                );
                const sorted = widget.sortField
                    ? [...filtered].sort((a, b) => {
                          const av = toNum(a[widget.sortField!]);
                          const bv = toNum(b[widget.sortField!]);
                          return widget.sortDescending ? bv - av : av - bv;
                      })
                    : filtered;
                setRawRows(sorted);
            })
            .catch((e: unknown) => {
                if (cancelled) return;
                setError(
                    e instanceof Error
                        ? e.message
                        : 'Error consultando datos del widget.',
                );
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [projectUuid, widget]);

    const transformed = useMemo(
        () =>
            applyAnalyticsTransform(rawRows, {
                metricKeys: widget.metrics,
                transform: widget.transform,
                windowSize: widget.windowSize,
                zThreshold: widget.zThreshold,
            }),
        [
            rawRows,
            widget.metrics,
            widget.transform,
            widget.windowSize,
            widget.zThreshold,
        ],
    );

    const chartOption = useMemo(
        () =>
            transformed.rows.length > 0 &&
            widget.chartType !== 'kpi' &&
            widget.chartType !== 'table'
                ? buildChartOption(
                      widget,
                      transformed.rows,
                      transformed.addedKeys,
                  )
                : null,
        [transformed, widget],
    );

    const kpiValue = toNum(transformed.rows[0]?.[widget.metrics[0] ?? '']);
    const kpiColor =
        kpiValue >= widget.greenMin
            ? 'green'
            : kpiValue >= widget.amberMin
              ? 'yellow'
              : 'red';
    const anomalyCount = transformed.rows.filter(
        (r) => r.is_anomaly === true,
    ).length;

    return (
        <Paper p="md" radius="md" withBorder h="100%">
            <Stack gap="xs">
                <Group justify="space-between" wrap="nowrap">
                    <Group gap="xs" wrap="nowrap">
                        <Text fw={600} size="sm" lineClamp={1}>
                            {widget.title}
                        </Text>
                        {widget.transform !== 'none' && (
                            <Badge size="xs" variant="light" color="indigo">
                                {widget.transform}
                            </Badge>
                        )}
                        {anomalyCount > 0 && (
                            <Badge size="xs" color="red" variant="filled">
                                {anomalyCount} anomalía(s)
                            </Badge>
                        )}
                    </Group>
                    <Group gap={4} wrap="nowrap">
                        <Tooltip label="Configurar componente">
                            <ActionIcon
                                aria-label={`Configurar ${widget.title}`}
                                size="sm"
                                variant="subtle"
                                onClick={() => onConfigure(widget)}
                            >
                                <IconSettings size={15} />
                            </ActionIcon>
                        </Tooltip>
                        {onFocus && (
                            <Tooltip label="Ver en Detallado">
                                <ActionIcon
                                    size="sm"
                                    variant="subtle"
                                    onClick={() =>
                                        onFocus(widget, transformed.rows)
                                    }
                                >
                                    <IconFocus2 size={15} />
                                </ActionIcon>
                            </Tooltip>
                        )}
                        {onPin && (
                            <Tooltip label="Anclar al lienzo">
                                <ActionIcon
                                    size="sm"
                                    variant="subtle"
                                    onClick={() =>
                                        onPin(widget, transformed.rows)
                                    }
                                >
                                    <IconPin size={15} />
                                </ActionIcon>
                            </Tooltip>
                        )}
                        {onDuplicate && (
                            <Tooltip label="Duplicar">
                                <ActionIcon
                                    size="sm"
                                    variant="subtle"
                                    onClick={() => onDuplicate(widget)}
                                >
                                    <IconCopy size={15} />
                                </ActionIcon>
                            </Tooltip>
                        )}
                        {onDelete && (
                            <Tooltip label="Eliminar">
                                <ActionIcon
                                    color="red"
                                    size="sm"
                                    variant="subtle"
                                    onClick={() => onDelete(widget.id)}
                                >
                                    <IconTrash size={15} />
                                </ActionIcon>
                            </Tooltip>
                        )}
                    </Group>
                </Group>

                {!widget.exploreName || widget.metrics.length === 0 ? (
                    <Text c="dimmed" size="xs">
                        Haz clic en ⚙ para elegir explore, dimensiones y
                        métricas.
                    </Text>
                ) : loading ? (
                    <Group justify="center" py="lg">
                        <Loader size="sm" />
                    </Group>
                ) : error ? (
                    <Text c="red" size="xs">
                        {error}
                    </Text>
                ) : transformed.rows.length === 0 ? (
                    <Text c="dimmed" size="xs">
                        Sin filas para la configuración actual.
                    </Text>
                ) : widget.chartType === 'kpi' ? (
                    <Stack gap={4} py="sm">
                        <Text fw={700} size="xl">
                            {kpiValue.toLocaleString('es-PE')}
                        </Text>
                        <Badge color={kpiColor} size="sm" variant="light">
                            Umbral: ≥ {widget.greenMin}
                        </Badge>
                    </Stack>
                ) : widget.chartType === 'table' ? (
                    <Table striped highlightOnHover withTableBorder fz="xs">
                        <Table.Thead>
                            <Table.Tr>
                                {Object.keys(transformed.rows[0] ?? {}).map(
                                    (col) => (
                                        <Table.Th key={col}>{col}</Table.Th>
                                    ),
                                )}
                            </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                            {transformed.rows.slice(0, 15).map((row, idx) => (
                                <Table.Tr key={idx}>
                                    {Object.entries(row).map(([col, val]) => (
                                        <Table.Td key={col}>
                                            {String(val ?? '∅')}
                                        </Table.Td>
                                    ))}
                                </Table.Tr>
                            ))}
                        </Table.Tbody>
                    </Table>
                ) : chartOption ? (
                    <div className={classes.chartContainer}>
                        <EChartsReact notMerge option={chartOption} />
                    </div>
                ) : null}
            </Stack>
        </Paper>
    );
};
