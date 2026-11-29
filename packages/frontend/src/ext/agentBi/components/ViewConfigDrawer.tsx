import {
    Button,
    Divider,
    Drawer,
    Group,
    MultiSelect,
    NumberInput,
    Select,
    Stack,
    Switch,
    Text,
    Textarea,
    TextInput,
} from '@mantine/core';
import { useEffect, useMemo, useState, type FC } from 'react';
import { useProjectExplores } from '../hooks/useProjectExplores';
import type { AnalyticsTransformType } from './analyticsTransforms';
import {
    exportViewConfigJson,
    importViewConfigJson,
    type ConfigurableChartType,
    type ConfigurablePalette,
    type ConfigurableTabConfig,
    type ConfigurableWidgetConfig,
    type ProjectViewConfig,
    type WidgetFilterOperator,
} from './viewConfigSchema';

type Props = {
    fullConfig: ProjectViewConfig;
    onClose: () => void;
    onImportConfig: (config: ProjectViewConfig) => void;
    onResetDefaults: () => void;
    onSaveTab: (tab: ConfigurableTabConfig) => void;
    onSaveWidget: (tabId: string, widget: ConfigurableWidgetConfig) => void;
    opened: boolean;
    projectUuid: string;
    tab: ConfigurableTabConfig | null;
    widget: ConfigurableWidgetConfig | null;
};

const CHART_TYPES: Array<{ label: string; value: ConfigurableChartType }> = [
    { label: 'Barras', value: 'bar' },
    { label: 'Barras Apiladas', value: 'stacked_bar' },
    { label: 'Línea', value: 'line' },
    { label: 'Área', value: 'area' },
    { label: 'Combo Barras + Línea', value: 'combo_bar_line' },
    { label: 'Donut', value: 'donut' },
    { label: 'Treemap', value: 'treemap' },
    { label: 'Radar', value: 'radar' },
    { label: 'Embudo (Funnel)', value: 'funnel' },
    { label: 'Dispersión (Scatter)', value: 'scatter' },
    { label: 'Tarjeta KPI', value: 'kpi' },
    { label: 'Tabla de Datos', value: 'table' },
];

const TRANSFORMS: Array<{ label: string; value: AnalyticsTransformType }> = [
    { label: 'Sin transformación (agregación directa)', value: 'none' },
    { label: 'Curva S (acumulado)', value: 'cumulative_s_curve' },
    { label: 'Pareto 80/20 (% acumulado)', value: 'pareto_80_20' },
    { label: 'Media móvil (tendencia)', value: 'moving_average' },
    { label: 'Detección de anomalías (Z-score)', value: 'anomaly_zscore' },
];

const PALETTES: Array<{ label: string; value: ConfigurablePalette }> = [
    { label: 'Cosapi Azul', value: 'cosapi' },
    { label: 'Océano', value: 'ocean' },
    { label: 'Esmeralda', value: 'emerald' },
    { label: 'Atardecer', value: 'sunset' },
    { label: 'Pizarra', value: 'slate' },
];

export const ViewConfigDrawer: FC<Props> = ({
    fullConfig,
    onClose,
    onImportConfig,
    onResetDefaults,
    onSaveTab,
    onSaveWidget,
    opened,
    projectUuid,
    tab,
    widget,
}) => {
    const { data: explores } = useProjectExplores(projectUuid);
    const [draftTab, setDraftTab] = useState<ConfigurableTabConfig | null>(tab);
    const [draftWidget, setDraftWidget] =
        useState<ConfigurableWidgetConfig | null>(widget);
    const [jsonText, setJsonText] = useState('');
    const [jsonError, setJsonError] = useState<string | null>(null);

    useEffect(() => {
        setDraftTab(tab);
        setDraftWidget(widget);
        setJsonText(exportViewConfigJson(fullConfig));
        setJsonError(null);
    }, [fullConfig, opened, tab, widget]);

    const selectedExplore = useMemo(
        () => explores?.find((e) => e.name === draftWidget?.exploreName),
        [draftWidget?.exploreName, explores],
    );

    const dimensionOptions = useMemo(
        () =>
            (selectedExplore?.dimensions ?? []).map((d) => ({
                label: d.label || d.id,
                value: d.id,
            })),
        [selectedExplore],
    );

    const metricOptions = useMemo(
        () =>
            (selectedExplore?.metrics ?? []).map((m) => ({
                label: m.label || m.id,
                value: m.id,
            })),
        [selectedExplore],
    );

    const allFields = useMemo(
        () => [...dimensionOptions, ...metricOptions],
        [dimensionOptions, metricOptions],
    );

    return (
        <Drawer
            opened={opened}
            onClose={onClose}
            position="right"
            size="lg"
            title={
                draftWidget
                    ? `Configurar componente: ${draftWidget.title}`
                    : `Configurar pestaña: ${draftTab?.title ?? ''}`
            }
        >
            <Stack gap="sm">
                {draftTab && (
                    <>
                        <TextInput
                            label="Nombre de la pestaña"
                            value={draftTab.title}
                            onChange={(e) =>
                                setDraftTab({
                                    ...draftTab,
                                    title: e.currentTarget.value,
                                })
                            }
                        />
                        <Select
                            label="Columnas de la grilla"
                            data={[
                                { label: '1 columna', value: '1' },
                                { label: '2 columnas', value: '2' },
                                { label: '3 columnas', value: '3' },
                            ]}
                            value={String(draftTab.columns)}
                            onChange={(v) =>
                                setDraftTab({
                                    ...draftTab,
                                    columns: (Number(v) as 1 | 2 | 3) || 2,
                                })
                            }
                        />
                        <Switch
                            label="Pestaña visible"
                            checked={draftTab.visible}
                            onChange={(e) =>
                                setDraftTab({
                                    ...draftTab,
                                    visible: e.currentTarget.checked,
                                })
                            }
                        />
                        <Button
                            size="xs"
                            variant="light"
                            onClick={() => onSaveTab(draftTab)}
                        >
                            Guardar cambios de pestaña
                        </Button>
                    </>
                )}

                {draftWidget && draftTab && (
                    <>
                        <Divider label="Configuración granular del gráfico" />
                        <TextInput
                            label="Título del gráfico"
                            value={draftWidget.title}
                            onChange={(e) =>
                                setDraftWidget({
                                    ...draftWidget,
                                    title: e.currentTarget.value,
                                })
                            }
                        />
                        <Group grow>
                            <Select
                                label="Ancho (columnas)"
                                data={[
                                    { label: '1 col', value: '1' },
                                    { label: '2 cols', value: '2' },
                                    { label: '3 cols', value: '3' },
                                ]}
                                value={String(draftWidget.colSpan)}
                                onChange={(v) =>
                                    setDraftWidget({
                                        ...draftWidget,
                                        colSpan: (Number(v) as 1 | 2 | 3) || 1,
                                    })
                                }
                            />
                            <Select
                                label="Tipo de gráfico"
                                data={CHART_TYPES}
                                value={draftWidget.chartType}
                                onChange={(v) =>
                                    setDraftWidget({
                                        ...draftWidget,
                                        chartType:
                                            (v as ConfigurableChartType) ??
                                            'bar',
                                    })
                                }
                            />
                        </Group>
                        <Select
                            label="Explore (PostgreSQL Bronze o ClickHouse Gold)"
                            searchable
                            data={(explores ?? []).map((e) => ({
                                label: e.label || e.name,
                                value: e.name,
                            }))}
                            value={draftWidget.exploreName || null}
                            onChange={(v) =>
                                setDraftWidget({
                                    ...draftWidget,
                                    dimensions: [],
                                    exploreName: v ?? '',
                                    metrics: [],
                                    sortField: undefined,
                                })
                            }
                        />
                        <MultiSelect
                            label="Dimensiones (eje X / desglose)"
                            searchable
                            data={dimensionOptions}
                            value={draftWidget.dimensions}
                            onChange={(vals) =>
                                setDraftWidget({
                                    ...draftWidget,
                                    dimensions: vals,
                                })
                            }
                        />
                        <MultiSelect
                            label="Métricas (series Y)"
                            searchable
                            data={metricOptions}
                            value={draftWidget.metrics}
                            onChange={(vals) =>
                                setDraftWidget({
                                    ...draftWidget,
                                    metrics: vals,
                                })
                            }
                        />
                        <Group grow>
                            <Select
                                label="Ordenar por"
                                clearable
                                data={allFields}
                                value={draftWidget.sortField ?? null}
                                onChange={(v) =>
                                    setDraftWidget({
                                        ...draftWidget,
                                        sortField: v ?? undefined,
                                    })
                                }
                            />
                            <NumberInput
                                label="Límite (Top N)"
                                min={1}
                                max={500}
                                value={draftWidget.limit}
                                onChange={(v) =>
                                    setDraftWidget({
                                        ...draftWidget,
                                        limit: Number(v) || 20,
                                    })
                                }
                            />
                        </Group>
                        <Switch
                            label="Orden descendente"
                            checked={draftWidget.sortDescending}
                            onChange={(e) =>
                                setDraftWidget({
                                    ...draftWidget,
                                    sortDescending: e.currentTarget.checked,
                                })
                            }
                        />
                        <Select
                            label="Analítica avanzada determinística"
                            data={TRANSFORMS}
                            value={draftWidget.transform}
                            onChange={(v) =>
                                setDraftWidget({
                                    ...draftWidget,
                                    transform:
                                        (v as AnalyticsTransformType) ?? 'none',
                                })
                            }
                        />
                        {draftWidget.transform === 'moving_average' && (
                            <NumberInput
                                label="Ventana media móvil"
                                min={2}
                                max={12}
                                value={draftWidget.windowSize}
                                onChange={(v) =>
                                    setDraftWidget({
                                        ...draftWidget,
                                        windowSize: Number(v) || 3,
                                    })
                                }
                            />
                        )}
                        {draftWidget.transform === 'anomaly_zscore' && (
                            <NumberInput
                                label="Umbral Z-score"
                                decimalScale={2}
                                min={0.5}
                                step={0.1}
                                value={draftWidget.zThreshold}
                                onChange={(v) =>
                                    setDraftWidget({
                                        ...draftWidget,
                                        zThreshold: Number(v) || 1.5,
                                    })
                                }
                            />
                        )}
                        <Group grow>
                            <Select
                                label="Paleta"
                                data={PALETTES}
                                value={draftWidget.palette}
                                onChange={(v) =>
                                    setDraftWidget({
                                        ...draftWidget,
                                        palette:
                                            (v as ConfigurablePalette) ??
                                            'cosapi',
                                    })
                                }
                            />
                            <Switch
                                label="Eje Y dual"
                                mt="md"
                                checked={draftWidget.dualAxis}
                                onChange={(e) =>
                                    setDraftWidget({
                                        ...draftWidget,
                                        dualAxis: e.currentTarget.checked,
                                    })
                                }
                            />
                        </Group>
                        <Group grow>
                            <NumberInput
                                label="Umbral Verde ≥"
                                decimalScale={2}
                                step={0.05}
                                value={draftWidget.greenMin}
                                onChange={(v) =>
                                    setDraftWidget({
                                        ...draftWidget,
                                        greenMin: Number(v) || 1.0,
                                    })
                                }
                            />
                            <NumberInput
                                label="Umbral Ámbar ≥"
                                decimalScale={2}
                                step={0.05}
                                value={draftWidget.amberMin}
                                onChange={(v) =>
                                    setDraftWidget({
                                        ...draftWidget,
                                        amberMin: Number(v) || 0.85,
                                    })
                                }
                            />
                        </Group>
                        <Group grow>
                            <Select
                                label="Filtro rápido (campo)"
                                clearable
                                data={allFields}
                                value={draftWidget.filters[0]?.fieldId ?? null}
                                onChange={(v) =>
                                    setDraftWidget({
                                        ...draftWidget,
                                        filters: v
                                            ? [
                                                  {
                                                      fieldId: v,
                                                      operator:
                                                          draftWidget.filters[0]
                                                              ?.operator ??
                                                          'notNull',
                                                      value:
                                                          draftWidget.filters[0]
                                                              ?.value ?? '',
                                                  },
                                              ]
                                            : [],
                                    })
                                }
                            />
                            <Select
                                label="Operador"
                                data={[
                                    { label: 'No nulo', value: 'notNull' },
                                    { label: 'Igual a', value: 'equals' },
                                    { label: 'Contiene', value: 'include' },
                                    {
                                        label: 'Mayor que',
                                        value: 'greaterThan',
                                    },
                                ]}
                                value={
                                    draftWidget.filters[0]?.operator ??
                                    'notNull'
                                }
                                onChange={(op) =>
                                    draftWidget.filters[0] &&
                                    setDraftWidget({
                                        ...draftWidget,
                                        filters: [
                                            {
                                                ...draftWidget.filters[0],
                                                operator:
                                                    (op as WidgetFilterOperator) ??
                                                    'notNull',
                                            },
                                        ],
                                    })
                                }
                            />
                        </Group>
                        <Button
                            onClick={() => {
                                onSaveWidget(draftTab.id, draftWidget);
                                onClose();
                            }}
                        >
                            Guardar gráfico
                        </Button>
                    </>
                )}

                <Divider label="Portabilidad JSON (Bronze / ClickHouse Gold)" />
                <Textarea
                    autosize
                    maxRows={6}
                    minRows={3}
                    value={jsonText}
                    onChange={(e) => setJsonText(e.currentTarget.value)}
                />
                {jsonError && (
                    <Text c="red" size="xs">
                        {jsonError}
                    </Text>
                )}
                <Group justify="space-between">
                    <Button
                        size="xs"
                        variant="light"
                        onClick={() => {
                            try {
                                const parsed = importViewConfigJson(jsonText);
                                onImportConfig(parsed);
                                setJsonError(null);
                            } catch (e: unknown) {
                                setJsonError(
                                    e instanceof Error
                                        ? e.message
                                        : 'JSON inválido.',
                                );
                            }
                        }}
                    >
                        Importar JSON
                    </Button>
                    <Button
                        color="red"
                        size="xs"
                        variant="subtle"
                        onClick={onResetDefaults}
                    >
                        Restaurar valores por defecto
                    </Button>
                </Group>
            </Stack>
        </Drawer>
    );
};
