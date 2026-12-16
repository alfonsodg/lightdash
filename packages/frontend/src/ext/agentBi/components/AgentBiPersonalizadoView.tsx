import {
    Accordion,
    ActionIcon,
    Badge,
    Button,
    Group,
    Loader,
    NumberInput,
    Paper,
    ScrollArea,
    SegmentedControl,
    Select,
    SimpleGrid,
    Stack,
    Table,
    Text,
    TextInput,
} from '@mantine/core';
import {
    IconCopy,
    IconDownload,
    IconPlus,
    IconSend,
    IconStar,
    IconStarFilled,
    IconX,
} from '@tabler/icons-react';
import EChartsReact from 'echarts-for-react';
import { useEffect, useMemo, useState, type FC } from 'react';
import { fetchMetricPreview, type AgentBiExploreSummary } from '../api';
import classes from './AgentBiDetalladoView.module.css';
import {
    parseAgentBiQueryPreview,
    type AgentBiQueryPreview,
} from './agentBiQueryArtifact';

export type BuilderSpec = {
    title: string;
    metric: string;
    xAxis: string;
    seriesBy: string;
    chartType: 'bar' | 'stack' | 'line' | 'table' | 'kpi';
    topN: number;
};

type TemplateItem = {
    id: string;
    title: string;
    author: string;
    category: 'org' | 'area' | 'mine';
    badge: string;
    description: string;
    tags: string[];
    favorites: number;
    forks: number;
    spec: BuilderSpec;
};

type PinnedBoardChart = {
    id: string;
    title: string;
    xLabels: string[];
    seriesData: Array<{
        name: string;
        type: 'bar' | 'line';
        stack?: string;
        data: number[];
        itemStyle?: { color: string };
    }>;
};

type Props = {
    goldProjectUuid: string;
    explores: AgentBiExploreSummary[];
    streaming: boolean;
    externalPreview: AgentBiQueryPreview | null;
    lastAssistantText: string | null;
    chatMessages?: Array<{ id: string; role: string; text: string }>;
    onSendNaturalQuery: (text: string) => void;
};

const METRIC_OPTIONS = [
    { value: 'fct_tareo_total_horas', label: 'HH (Total horas)' },
    { value: 'fct_tareo_partes_count', label: 'Partes diarios' },
    { value: 'fct_tareo_empleados_count', label: 'Trabajadores distintos' },
    { value: 'fct_tareo_registros_count', label: 'Registros (personas-día)' },
];

const DIM_OPTIONS = [
    { value: 'dim_periodo_numero_semana', label: 'Semana' },
    { value: 'dim_cuadrilla_descripcion_cuadrilla', label: 'Cuadrilla' },
    { value: 'dim_especialidad_descripcion_disciplina', label: 'Disciplina' },
    { value: 'dim_frente_descripcion_frente', label: 'Frente' },
    {
        value: 'dim_categoria_obrero_descripcion_categoria_obrero',
        label: 'Categoría obrera',
    },
    { value: 'dim_sub_fase_descripcion_fase', label: 'Fase final' },
    { value: 'dim_proyecto_proyecto_bk', label: 'Proyecto (CR)' },
];

const SERIES_OPTIONS = [
    { value: '', label: 'Sin series' },
    { value: 'dim_especialidad_descripcion_disciplina', label: 'Disciplina' },
    {
        value: 'dim_categoria_obrero_descripcion_categoria_obrero',
        label: 'Categoría obrera',
    },
    { value: 'dim_frente_descripcion_frente', label: 'Frente' },
    { value: 'dim_sub_fase_descripcion_fase', label: 'Fase final' },
];

const SUGGESTED_COMMANDS: Array<{ label: string; spec: BuilderSpec }> = [
    {
        label: 'Top 10 cuadrillas por HH',
        spec: {
            title: 'Top 10 cuadrillas por HH',
            metric: 'fct_tareo_total_horas',
            xAxis: 'dim_cuadrilla_descripcion_cuadrilla',
            seriesBy: '',
            chartType: 'bar',
            topN: 10,
        },
    },
    {
        label: 'HH por semana y disciplina',
        spec: {
            title: 'HH por semana y disciplina',
            metric: 'fct_tareo_total_horas',
            xAxis: 'dim_periodo_numero_semana',
            seriesBy: 'dim_especialidad_descripcion_disciplina',
            chartType: 'stack',
            topN: 15,
        },
    },
    {
        label: 'HH por frente de trabajo',
        spec: {
            title: 'HH por frente de trabajo',
            metric: 'fct_tareo_total_horas',
            xAxis: 'dim_frente_descripcion_frente',
            seriesBy: '',
            chartType: 'bar',
            topN: 12,
        },
    },
    {
        label: 'Trabajadores por categoría obrera',
        spec: {
            title: 'Trabajadores por categoría obrera',
            metric: 'fct_tareo_empleados_count',
            xAxis: 'dim_categoria_obrero_descripcion_categoria_obrero',
            seriesBy: '',
            chartType: 'bar',
            topN: 10,
        },
    },
    {
        label: 'Tendencia semanal de HH',
        spec: {
            title: 'Tendencia semanal de HH',
            metric: 'fct_tareo_total_horas',
            xAxis: 'dim_periodo_numero_semana',
            seriesBy: '',
            chartType: 'line',
            topN: 24,
        },
    },
    {
        label: 'Tabla de HH por fase y semana',
        spec: {
            title: 'Tabla de HH por fase y semana',
            metric: 'fct_tareo_total_horas',
            xAxis: 'dim_sub_fase_descripcion_fase',
            seriesBy: '',
            chartType: 'table',
            topN: 15,
        },
    },
    {
        label: 'Partes diarios por disciplina',
        spec: {
            title: 'Partes diarios por disciplina',
            metric: 'fct_tareo_partes_count',
            xAxis: 'dim_especialidad_descripcion_disciplina',
            seriesBy: '',
            chartType: 'bar',
            topN: 10,
        },
    },
    {
        label: 'Indicador total de HH en bi_gold',
        spec: {
            title: 'Total HH en ClickHouse bi_gold',
            metric: 'fct_tareo_total_horas',
            xAxis: 'dim_proyecto_proyecto_bk',
            seriesBy: '',
            chartType: 'kpi',
            topN: 10,
        },
    },
];

const OFFICIAL_TEMPLATES: TemplateItem[] = [
    {
        id: 'tpl-hh-semana',
        title: 'HH semanales · evolución',
        author: 'por Control de Proyectos',
        category: 'org',
        badge: 'Oficial',
        description:
            'Evolución semanal de horas hombre tareadas en ClickHouse bi_gold.',
        tags: ['semanal', 'gerencia', 'clickhouse'],
        favorites: 34,
        forks: 9,
        spec: SUGGESTED_COMMANDS[4].spec,
    },
    {
        id: 'tpl-cuadrillas-top',
        title: 'Top 10 cuadrillas por HH',
        author: 'por Control de Proyectos',
        category: 'org',
        badge: 'Oficial',
        description:
            'Ranking de cuadrillas por consumo acumulado de horas hombre.',
        tags: ['cuadrillas', 'ranking'],
        favorites: 31,
        forks: 7,
        spec: SUGGESTED_COMMANDS[0].spec,
    },
    {
        id: 'tpl-hh-disciplina',
        title: 'HH semanales por disciplina',
        author: 'por Control de Proyectos',
        category: 'area',
        badge: 'Oficial',
        description:
            'Distribución apilada de horas hombre por disciplina y semana.',
        tags: ['disciplina', 'diario'],
        favorites: 23,
        forks: 6,
        spec: SUGGESTED_COMMANDS[1].spec,
    },
    {
        id: 'tpl-tabla-fases',
        title: 'Tabla · HH por fase final',
        author: 'por Oficina Técnica',
        category: 'area',
        badge: 'Tabla',
        description:
            'Tabla consolidada de HH por fase final de Control de Proyectos.',
        tags: ['tabla', 'descargable', 'fases'],
        favorites: 19,
        forks: 7,
        spec: SUGGESTED_COMMANDS[5].spec,
    },
    {
        id: 'tpl-frentes',
        title: 'HH por frente de trabajo',
        author: 'por Gerencia de Operaciones',
        category: 'org',
        badge: 'Oficial',
        description:
            'Comparativo de horas hombre ejecutadas por frente de obra.',
        tags: ['frentes', 'operaciones'],
        favorites: 17,
        forks: 4,
        spec: SUGGESTED_COMMANDS[2].spec,
    },
    {
        id: 'tpl-categoria',
        title: 'Trabajadores por categoría',
        author: 'por Productividad',
        category: 'area',
        badge: 'Oficial',
        description:
            'Conteo de trabajadores distintos por categoría obrera en bi_gold.',
        tags: ['obreros', 'categoría'],
        favorites: 14,
        forks: 3,
        spec: SUGGESTED_COMMANDS[3].spec,
    },
];

const fmtInt = (n: number) =>
    Math.round(n).toLocaleString('es-PE', { maximumFractionDigits: 0 });

const toNum = (v: unknown): number => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string') {
        const n = Number(v.replace(/,/g, ''));
        if (Number.isFinite(n)) return n;
    }
    return 0;
};

const toStr = (v: unknown): string => {
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    return 'Sin clasificar';
};

const PALETTE = [
    '#2f5d8a',
    '#d9822b',
    '#2e7d4f',
    '#6d4c9c',
    '#c0413f',
    '#7a9a3b',
];

/**
 * Replicates 8899/#personalizado: Constructor + Center Live Chart/Table +
 * Natural-Language Prompt Panel + Template Gallery, powered 100% by ClickHouse bi_gold.
 */
export const AgentBiPersonalizadoView: FC<Props> = ({
    goldProjectUuid,
    explores,
    streaming,
    externalPreview,
    lastAssistantText,
    chatMessages = [],
    onSendNaturalQuery,
}) => {
    const [spec, setSpec] = useState<BuilderSpec>(SUGGESTED_COMMANDS[4].spec);
    const [loading, setLoading] = useState(false);
    const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
    const [activeMode, setActiveMode] = useState<'builder' | 'agent'>(
        'builder',
    );
    const [naturalPrompt, setNaturalPrompt] = useState('');
    const [pinnedBoard, setPinnedBoard] = useState<PinnedBoardChart[]>([]);

    const [galTab, setGalTab] = useState<string>('org');
    const [galSearch, setGalSearch] = useState('');
    const [customTemplates, setCustomTemplates] = useState<TemplateItem[]>(
        () => {
            try {
                const raw = localStorage.getItem(
                    `agentbi:custom-tpls:${goldProjectUuid}`,
                );
                return raw ? (JSON.parse(raw) as TemplateItem[]) : [];
            } catch {
                return [];
            }
        },
    );
    const [favIds, setFavIds] = useState<string[]>(() => {
        try {
            const raw = localStorage.getItem(
                `agentbi:fav-tpls:${goldProjectUuid}`,
            );
            return raw ? (JSON.parse(raw) as string[]) : ['tpl-hh-semana'];
        } catch {
            return ['tpl-hh-semana'];
        }
    });

    const goldExplore = useMemo(
        () => explores.find((e) => /^fct_tareo$/i.test(e.name)),
        [explores],
    );

    useEffect(() => {
        if (!goldProjectUuid || !goldExplore) return;
        let cancelled = false;
        setLoading(true);
        const dims = spec.seriesBy ? [spec.xAxis, spec.seriesBy] : [spec.xAxis];
        void fetchMetricPreview(goldProjectUuid, {
            exploreName: goldExplore.name,
            dimensions: dims,
            metrics: [spec.metric],
            limit: Math.min(200, Math.max(10, spec.topN * 8)),
        })
            .then((raw) => {
                if (cancelled) return;
                const parsed = parseAgentBiQueryPreview(raw);
                setRows(parsed?.rows ?? []);
            })
            .catch(() => {
                if (!cancelled) setRows([]);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [goldExplore, goldProjectUuid, spec]);

    useEffect(() => {
        if (externalPreview && externalPreview.rows.length > 0) {
            setActiveMode('agent');
        }
    }, [externalPreview]);

    const displayRows = useMemo(() => {
        if (activeMode === 'agent' && externalPreview) {
            return externalPreview.rows;
        }
        return rows;
    }, [activeMode, externalPreview, rows]);

    const activeDims = useMemo(() => {
        if (activeMode === 'agent' && externalPreview) {
            return {
                x: externalPreview.dimensions[0] ?? spec.xAxis,
                s: externalPreview.dimensions[1] ?? '',
                m: externalPreview.metrics[0] ?? spec.metric,
            };
        }
        return { x: spec.xAxis, s: spec.seriesBy, m: spec.metric };
    }, [activeMode, externalPreview, spec]);

    const chartModel = useMemo(() => {
        const xKey = activeDims.x;
        const sKey = activeDims.s;
        const mKey = activeDims.m;

        const xTotals = new Map<string, number>();
        displayRows.forEach((r) => {
            const x = toStr(r[xKey]);
            xTotals.set(x, (xTotals.get(x) ?? 0) + toNum(r[mKey]));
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
        const xLabels = sortedX.slice(0, spec.topN).map(([k]) => k);

        const seriesList = sKey
            ? Array.from(new Set(displayRows.map((r) => toStr(r[sKey])))).slice(
                  0,
                  6,
              )
            : ['Total'];

        const seriesData = seriesList.map((sName, idx) => ({
            name: sName,
            type:
                spec.chartType === 'line'
                    ? ('line' as const)
                    : ('bar' as const),
            stack: spec.chartType === 'stack' ? 'st' : undefined,
            smooth: spec.chartType === 'line' ? 0.3 : undefined,
            barMaxWidth: 34,
            itemStyle: { color: PALETTE[idx % PALETTE.length] },
            data: xLabels.map((xl) =>
                Math.round(
                    displayRows
                        .filter(
                            (r) =>
                                toStr(r[xKey]) === xl &&
                                (!sKey || toStr(r[sKey]) === sName),
                        )
                        .reduce((acc, r) => acc + toNum(r[mKey]), 0),
                ),
            ),
        }));

        const totalVal = displayRows.reduce((s, r) => s + toNum(r[mKey]), 0);
        return { xLabels, seriesData, totalVal };
    }, [activeDims, displayRows, spec.chartType, spec.topN]);

    const downloadCsv = () => {
        if (displayRows.length === 0) return;
        const cols = Object.keys(displayRows[0]);
        const lines = [
            cols.join(','),
            ...displayRows.map((r) =>
                cols.map((c) => JSON.stringify(r[c] ?? '')).join(','),
            ),
        ];
        const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `personalizado-gold-${Date.now()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const saveAsTemplate = () => {
        const next: TemplateItem = {
            id: `custom-${Date.now()}`,
            title: spec.title || 'Plantilla personalizada',
            author: 'por Mi usuario',
            category: 'mine',
            badge: spec.chartType === 'table' ? 'Tabla' : 'Personal',
            description: `Consulta ClickHouse bi_gold (${spec.metric} por ${spec.xAxis}).`,
            tags: ['personalizada', 'bi_gold'],
            favorites: 1,
            forks: 0,
            spec: { ...spec },
        };
        const updated = [next, ...customTemplates];
        setCustomTemplates(updated);
        try {
            localStorage.setItem(
                `agentbi:custom-tpls:${goldProjectUuid}`,
                JSON.stringify(updated),
            );
        } catch {
            // ignore
        }
    };

    const toggleFav = (id: string) => {
        const next = favIds.includes(id)
            ? favIds.filter((f) => f !== id)
            : [...favIds, id];
        setFavIds(next);
        try {
            localStorage.setItem(
                `agentbi:fav-tpls:${goldProjectUuid}`,
                JSON.stringify(next),
            );
        } catch {
            // ignore
        }
    };

    const allTemplates = useMemo(
        () => [...customTemplates, ...OFFICIAL_TEMPLATES],
        [customTemplates],
    );

    const visibleTemplates = useMemo(() => {
        return allTemplates.filter((tpl) => {
            if (galTab === 'fav' && !favIds.includes(tpl.id)) return false;
            if (galTab === 'mine' && tpl.category !== 'mine') return false;
            if (galTab === 'area' && tpl.category !== 'area') return false;
            if (
                galSearch &&
                !`${tpl.title} ${tpl.description} ${tpl.tags.join(' ')}`
                    .toLowerCase()
                    .includes(galSearch.toLowerCase())
            ) {
                return false;
            }
            return true;
        });
    }, [allTemplates, favIds, galSearch, galTab]);

    const handleSendPrompt = () => {
        const q = naturalPrompt.trim();
        if (!q || streaming) return;
        setNaturalPrompt('');
        onSendNaturalQuery(q);
    };

    return (
        <div
            className={classes.shell}
            data-testid="agent-bi-personalizado-view"
        >
            <div className={classes.hero}>
                <div className={classes.heroTop}>
                    <div>
                        <Text className={classes.heroTitle}>
                            Personalizado · Constructor y Galería de Plantillas
                        </Text>
                        <Text className={classes.heroSub}>
                            Fuente en vivo: gold (ClickHouse) · Explore
                            fct_tareo
                        </Text>
                    </div>
                </div>
            </div>

            <div className={classes.personalizadoGrid}>
                {/* COLUMNA 1: CONSTRUCTOR */}
                <Paper p="md" radius="md" withBorder>
                    <Stack gap="xs">
                        <Text fw={700} size="md">
                            Constructor
                        </Text>
                        <Select
                            data={METRIC_OPTIONS}
                            label="MÉTRICA"
                            size="xs"
                            value={spec.metric}
                            onChange={(v) => {
                                if (!v) return;
                                setActiveMode('builder');
                                setSpec({ ...spec, metric: v });
                            }}
                        />
                        <Select
                            data={DIM_OPTIONS}
                            label="EJE X O FILAS"
                            size="xs"
                            value={spec.xAxis}
                            onChange={(v) => {
                                if (!v) return;
                                setActiveMode('builder');
                                setSpec({ ...spec, xAxis: v });
                            }}
                        />
                        <Select
                            data={SERIES_OPTIONS}
                            label="SERIES O COLUMNAS"
                            size="xs"
                            value={spec.seriesBy}
                            onChange={(v) => {
                                setActiveMode('builder');
                                setSpec({ ...spec, seriesBy: v ?? '' });
                            }}
                        />
                        <Select
                            data={[
                                { value: 'bar', label: 'Barras' },
                                { value: 'stack', label: 'Barras apiladas' },
                                { value: 'line', label: 'Líneas' },
                                { value: 'table', label: 'Tabla' },
                                { value: 'kpi', label: 'Indicador' },
                            ]}
                            label="TIPO"
                            size="xs"
                            value={spec.chartType}
                            onChange={(v) => {
                                if (!v) return;
                                setActiveMode('builder');
                                setSpec({
                                    ...spec,
                                    chartType: v as BuilderSpec['chartType'],
                                });
                            }}
                        />
                        <NumberInput
                            label="TOP N"
                            max={50}
                            min={3}
                            size="xs"
                            value={spec.topN}
                            onChange={(v) =>
                                setSpec({
                                    ...spec,
                                    topN: Number(v) || 10,
                                })
                            }
                        />
                        <Text c="dimmed" size="xs">
                            También puedes pedirlo en el panel{' '}
                            <strong>Pide un gráfico o tabla</strong> de la
                            derecha, con un comando sugerido o en lenguaje
                            natural.
                        </Text>
                    </Stack>
                </Paper>

                {/* COLUMNA 2: PREVISUALIZACIÓN EN VIVO */}
                <Paper p="md" radius="md" withBorder>
                    <Group justify="space-between" mb="sm" wrap="wrap">
                        <div>
                            <Text fw={700} size="md">
                                {activeMode === 'agent' && externalPreview
                                    ? 'Resultado del Agente IA (ClickHouse bi_gold)'
                                    : spec.title}
                            </Text>
                            <Text c="dimmed" size="xs">
                                {activeMode === 'agent'
                                    ? 'Generado desde lenguaje natural'
                                    : 'Consulta directa a bi_gold.fct_tareo'}
                            </Text>
                        </div>
                        <Group gap="xs">
                            <Button
                                leftSection={<IconPlus size={13} />}
                                size="xs"
                                variant="light"
                                onClick={() => {
                                    if (chartModel.xLabels.length === 0) return;
                                    const cardTitle =
                                        activeMode === 'agent'
                                            ? 'Resultado del Agente IA'
                                            : spec.title;
                                    setPinnedBoard((cur) => [
                                        {
                                            id: `board-${Date.now()}`,
                                            title: cardTitle,
                                            xLabels: chartModel.xLabels,
                                            seriesData: chartModel.seriesData,
                                        },
                                        ...cur,
                                    ]);
                                }}
                            >
                                Fijar al centro
                            </Button>
                            <Button
                                size="xs"
                                variant="default"
                                onClick={() => {
                                    setActiveMode('builder');
                                    setSpec(SUGGESTED_COMMANDS[0].spec);
                                }}
                            >
                                Nuevo
                            </Button>
                            <Button
                                color="orange"
                                size="xs"
                                onClick={saveAsTemplate}
                            >
                                Guardar como plantilla
                            </Button>
                        </Group>
                    </Group>

                    {loading ? (
                        <Group justify="center" p="xl">
                            <Loader size="sm" />
                            <Text size="sm">
                                Consultando ClickHouse bi_gold...
                            </Text>
                        </Group>
                    ) : spec.chartType === 'kpi' && activeMode === 'builder' ? (
                        <Paper p="xl" radius="md" withBorder>
                            <Text c="dimmed" fw={700} size="xs">
                                {METRIC_OPTIONS.find(
                                    (m) => m.value === spec.metric,
                                )?.label.toUpperCase()}
                            </Text>
                            <Text fw={700} size="2.2rem">
                                {fmtInt(chartModel.totalVal)}
                            </Text>
                            <Text c="dimmed" size="xs">
                                Consolidado en ClickHouse bi_gold.fct_tareo
                            </Text>
                        </Paper>
                    ) : spec.chartType === 'table' &&
                      activeMode === 'builder' ? (
                        <div className={classes.scrollTable}>
                            <Table
                                fz="xs"
                                highlightOnHover
                                striped
                                withTableBorder
                            >
                                <Table.Thead>
                                    <Table.Tr>
                                        <Table.Th>{activeDims.x}</Table.Th>
                                        <Table.Th ta="right">Valor</Table.Th>
                                    </Table.Tr>
                                </Table.Thead>
                                <Table.Tbody>
                                    {chartModel.xLabels.map((lbl, idx) => (
                                        <Table.Tr key={lbl}>
                                            <Table.Td>{lbl}</Table.Td>
                                            <Table.Td fw={600} ta="right">
                                                {fmtInt(
                                                    chartModel.seriesData[0]
                                                        ?.data[idx] ?? 0,
                                                )}
                                            </Table.Td>
                                        </Table.Tr>
                                    ))}
                                </Table.Tbody>
                            </Table>
                        </div>
                    ) : (
                        <EChartsReact
                            className={classes.chart340}
                            option={{
                                tooltip: {
                                    trigger: 'axis',
                                    backgroundColor: 'rgba(15, 23, 42, 0.94)',
                                    borderWidth: 0,
                                    textStyle: {
                                        color: '#f8fafc',
                                        fontSize: 12,
                                    },
                                },
                                legend:
                                    chartModel.seriesData.length > 1
                                        ? {
                                              top: 0,
                                              textStyle: { fontSize: 10 },
                                          }
                                        : undefined,
                                grid: {
                                    left: 56,
                                    right: 18,
                                    top: 32,
                                    bottom: 42,
                                },
                                xAxis: {
                                    type: 'category',
                                    data: chartModel.xLabels,
                                    axisLabel: {
                                        fontSize: 10,
                                        rotate:
                                            chartModel.xLabels.length > 8
                                                ? 20
                                                : 0,
                                    },
                                },
                                yAxis: { type: 'value' },
                                series: chartModel.seriesData,
                            }}
                        />
                    )}

                    <Group justify="space-between" mt="sm" wrap="wrap">
                        <Button
                            leftSection={<IconDownload size={14} />}
                            size="xs"
                            variant="default"
                            onClick={downloadCsv}
                        >
                            Descargar datos del resultado (CSV)
                        </Button>
                        <Text c="dimmed" size="xs">
                            {displayRows.length} filas en el resultado
                        </Text>
                    </Group>

                    <Accordion mt="xs" variant="subtle">
                        <Accordion.Item value="sql">
                            <Accordion.Control>
                                <Text size="xs">
                                    Consulta generada sobre bi_gold (ClickHouse)
                                </Text>
                            </Accordion.Control>
                            <Accordion.Panel>
                                <Text ff="monospace" size="xs">
                                    Explore: fct_tareo | Dim: {activeDims.x}
                                    {activeDims.s
                                        ? `, ${activeDims.s}`
                                        : ''} |
                                    Metric: {activeDims.m}
                                </Text>
                            </Accordion.Panel>
                        </Accordion.Item>
                    </Accordion>

                    {pinnedBoard.length > 0 ? (
                        <SimpleGrid
                            cols={{ base: 1, lg: 2 }}
                            mt="md"
                            spacing="sm"
                        >
                            {pinnedBoard.map((item) => (
                                <Paper
                                    key={item.id}
                                    p="sm"
                                    radius="md"
                                    withBorder
                                >
                                    <Group justify="space-between" mb={6}>
                                        <Text fw={700} size="xs">
                                            {item.title}
                                        </Text>
                                        <ActionIcon
                                            aria-label="Quitar gráfica"
                                            color="gray"
                                            size="xs"
                                            variant="subtle"
                                            onClick={() =>
                                                setPinnedBoard((cur) =>
                                                    cur.filter(
                                                        (c) => c.id !== item.id,
                                                    ),
                                                )
                                            }
                                        >
                                            <IconX size={13} />
                                        </ActionIcon>
                                    </Group>
                                    <EChartsReact
                                        className={classes.chart240}
                                        option={{
                                            tooltip: {
                                                trigger: 'axis',
                                                backgroundColor:
                                                    'rgba(15, 23, 42, 0.94)',
                                                borderWidth: 0,
                                                textStyle: {
                                                    color: '#f8fafc',
                                                    fontSize: 11,
                                                },
                                            },
                                            grid: {
                                                left: 48,
                                                right: 14,
                                                top: 22,
                                                bottom: 34,
                                            },
                                            xAxis: {
                                                type: 'category',
                                                data: item.xLabels,
                                                axisLabel: {
                                                    fontSize: 9,
                                                    rotate:
                                                        item.xLabels.length > 6
                                                            ? 20
                                                            : 0,
                                                },
                                            },
                                            yAxis: {
                                                type: 'value',
                                                axisLabel: { fontSize: 9 },
                                            },
                                            series: item.seriesData,
                                        }}
                                    />
                                </Paper>
                            ))}
                        </SimpleGrid>
                    ) : null}
                </Paper>

                {/* COLUMNA 3: PIDE UN GRÁFICO O TABLA */}
                <Paper p="md" radius="md" withBorder>
                    <Group justify="space-between" mb={6}>
                        <Text fw={700} size="md">
                            Pide un gráfico o tabla
                        </Text>
                        <Badge color="gray" size="xs" variant="light">
                            texto → gráfico
                        </Badge>
                    </Group>
                    <Text c="dimmed" mb="xs" size="xs">
                        Usa un comando sugerido o escribe en lenguaje natural.
                    </Text>

                    <Accordion defaultValue="cmds" mb="xs" variant="contained">
                        <Accordion.Item value="cmds">
                            <Accordion.Control>
                                <Text fw={600} size="xs">
                                    Comandos sugeridos (
                                    {SUGGESTED_COMMANDS.length})
                                </Text>
                            </Accordion.Control>
                            <Accordion.Panel>
                                <Stack gap={4}>
                                    {SUGGESTED_COMMANDS.map((cmd) => (
                                        <Button
                                            key={cmd.label}
                                            fullWidth
                                            justify="flex-start"
                                            size="xs"
                                            variant="light"
                                            onClick={() => {
                                                setActiveMode('builder');
                                                setSpec(cmd.spec);
                                            }}
                                        >
                                            {cmd.label}
                                        </Button>
                                    ))}
                                </Stack>
                            </Accordion.Panel>
                        </Accordion.Item>
                    </Accordion>

                    <ScrollArea h={210} mb="xs" offsetScrollbars>
                        <Stack gap={6}>
                            {chatMessages.length === 0 && !lastAssistantText ? (
                                <Text c="dimmed" size="xs">
                                    Tus prompts y respuestas aparecerán aquí.
                                </Text>
                            ) : chatMessages.length > 0 ? (
                                chatMessages.map((msg) => (
                                    <Paper
                                        key={msg.id}
                                        bg={
                                            msg.role === 'user'
                                                ? 'indigo.0'
                                                : 'gray.0'
                                        }
                                        p="xs"
                                        radius="sm"
                                        withBorder
                                    >
                                        <Text
                                            c={
                                                msg.role === 'user'
                                                    ? 'indigo.9'
                                                    : 'dark.7'
                                            }
                                            fw={700}
                                            size="10px"
                                        >
                                            {msg.role === 'user'
                                                ? 'Tú'
                                                : 'Asistente IA'}
                                        </Text>
                                        <Text size="xs">{msg.text}</Text>
                                    </Paper>
                                ))
                            ) : lastAssistantText ? (
                                <Paper bg="gray.0" p="xs" withBorder>
                                    <Text size="xs">{lastAssistantText}</Text>
                                </Paper>
                            ) : null}
                            {streaming ? (
                                <Group gap={6} p={4}>
                                    <Loader size={12} />
                                    <Text c="dimmed" size="xs">
                                        Consultando ClickHouse bi_gold...
                                    </Text>
                                </Group>
                            ) : null}
                        </Stack>
                    </ScrollArea>

                    <Group gap="xs" wrap="nowrap">
                        <TextInput
                            className={classes.flex1}
                            placeholder="Ej.: tabla de HH por proyecto y semana"
                            size="xs"
                            value={naturalPrompt}
                            onChange={(e) =>
                                setNaturalPrompt(e.currentTarget.value)
                            }
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSendPrompt();
                            }}
                        />
                        <Button
                            color="dark"
                            loading={streaming}
                            rightSection={<IconSend size={13} />}
                            size="xs"
                            onClick={handleSendPrompt}
                        >
                            Enviar
                        </Button>
                    </Group>
                </Paper>
            </div>

            {/* GALERÍA DE PLANTILLAS */}
            <Paper p="md" radius="md" withBorder>
                <Group justify="space-between" mb="sm" wrap="wrap">
                    <Text fw={700} size="md">
                        Galería de plantillas
                    </Text>
                    <Group gap="xs" wrap="wrap">
                        <SegmentedControl
                            data={[
                                { label: 'Organización', value: 'org' },
                                { label: 'Mi área', value: 'area' },
                                { label: 'Mis plantillas', value: 'mine' },
                                { label: 'Favoritas', value: 'fav' },
                            ]}
                            size="xs"
                            value={galTab}
                            onChange={setGalTab}
                        />
                        <TextInput
                            placeholder="Buscar por nombre, etiqueta…"
                            size="xs"
                            value={galSearch}
                            onChange={(e) =>
                                setGalSearch(e.currentTarget.value)
                            }
                        />
                    </Group>
                </Group>

                <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="sm">
                    {visibleTemplates.map((tpl) => {
                        const isFav = favIds.includes(tpl.id);
                        return (
                            <Paper key={tpl.id} p="sm" radius="md" withBorder>
                                <Group justify="space-between" mb={4}>
                                    <Badge
                                        color={
                                            tpl.badge === 'Tabla'
                                                ? 'teal'
                                                : 'blue'
                                        }
                                        size="xs"
                                        variant="light"
                                    >
                                        {tpl.badge}
                                    </Badge>
                                    <ActionIcon
                                        aria-label="Favorito"
                                        color={isFav ? 'yellow' : 'gray'}
                                        size="xs"
                                        variant="subtle"
                                        onClick={() => toggleFav(tpl.id)}
                                    >
                                        {isFav ? (
                                            <IconStarFilled size={14} />
                                        ) : (
                                            <IconStar size={14} />
                                        )}
                                    </ActionIcon>
                                </Group>
                                <Text fw={700} size="sm">
                                    {tpl.title}
                                </Text>
                                <Text c="dimmed" mb={6} size="xs">
                                    {tpl.author}
                                </Text>
                                <Text c="dimmed" mb="xs" size="xs">
                                    {tpl.description}
                                </Text>
                                <Group gap={4} mb="xs">
                                    {tpl.tags.map((tag) => (
                                        <Badge
                                            key={tag}
                                            color="gray"
                                            size="xs"
                                            variant="outline"
                                        >
                                            {tag}
                                        </Badge>
                                    ))}
                                </Group>
                                <Group gap="xs">
                                    <Button
                                        color="dark"
                                        size="compact-xs"
                                        onClick={() => {
                                            setActiveMode('builder');
                                            setSpec(tpl.spec);
                                        }}
                                    >
                                        Abrir
                                    </Button>
                                    <Button
                                        leftSection={<IconCopy size={12} />}
                                        size="compact-xs"
                                        variant="default"
                                        onClick={() => {
                                            setActiveMode('builder');
                                            setSpec({
                                                ...tpl.spec,
                                                title: `${tpl.title} (copia)`,
                                            });
                                        }}
                                    >
                                        Duplicar
                                    </Button>
                                </Group>
                            </Paper>
                        );
                    })}
                </SimpleGrid>
            </Paper>
        </div>
    );
};
