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
    Tooltip,
} from '@mantine/core';
import {
    IconCopy,
    IconDownload,
    IconPaperclip,
    IconPlus,
    IconSend,
    IconStar,
    IconStarFilled,
    IconX,
} from '@tabler/icons-react';
import EChartsReact from 'echarts-for-react';
import {
    useEffect,
    useMemo,
    useRef,
    useState,
    type ChangeEvent,
    type FC,
} from 'react';
import {
    createRemoteTemplate,
    fetchMetricPreview,
    fetchRemoteFavorites,
    fetchRemoteTemplates,
    setRemoteFavorite,
    type AgentBiExploreSummary,
} from '../api';
import type { AgentBiThreadAttachment } from '../apiWave3';
import { useAgentBiPresets } from '../hooks/useAgentBiPresets';
import classes from './AgentBiDetalladoView.module.css';
import {
    parseAgentBiQueryPreview,
    type AgentBiQueryPreview,
} from './agentBiQueryArtifact';
import { loadDetalladoConfig } from './detalladoConfigSchema';
import {
    ONLY_WORKERS_FILTER_VALUE,
    resolveNonWorkerExcludeValues,
} from './goldQueryFilters';
import {
    buildPersonalizadoChartModel,
    buildPersonalizadoFilters,
    buildPersonalizadoTableModel,
    computePersonalizadoQueryLimit,
    loadPersonalizadoFilterOptions,
    type PersonalizadoFilterOptions,
} from './personalizadoQueryHelpers';
import { SaveToLightdashModal } from './SaveToLightdashModal';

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
    attachments?: AgentBiThreadAttachment[];
    goldProjectUuid: string;
    explores: AgentBiExploreSummary[];
    streaming: boolean;
    externalPreview: AgentBiQueryPreview | null;
    lastAssistantText: string | null;
    chatMessages?: Array<{ id: string; role: string; text: string }>;
    onAttachFile?: (file: File) => void;
    onDeleteAttachment?: (attachmentUuid: string) => void;
    onSendNaturalQuery: (text: string) => void;
};

const EMPTY_SPEC: BuilderSpec = {
    title: 'Visualización personalizada',
    metric: '',
    xAxis: '',
    seriesBy: '',
    chartType: 'bar',
    topN: 10,
};

const fmtInt = (n: number) =>
    Math.round(n).toLocaleString('es-PE', { maximumFractionDigits: 0 });

/**
 * Custom Builder + Center Live Chart/Table + Natural-Language Prompt Panel +
 * Template Gallery, driven dynamically by external project presets or explores.
 */
export const AgentBiPersonalizadoView: FC<Props> = ({
    attachments = [],
    goldProjectUuid,
    explores,
    streaming,
    externalPreview,
    lastAssistantText,
    chatMessages = [],
    onAttachFile,
    onDeleteAttachment,
    onSendNaturalQuery,
}) => {
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const handleFileSelect = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0];
        if (file && onAttachFile) {
            onAttachFile(file);
        }
        event.currentTarget.value = '';
    };
    const { preset } = useAgentBiPresets(goldProjectUuid);
    const rootPConfig = preset?.personalizado;
    const datasets = useMemo(
        () => rootPConfig?.datasets ?? [],
        [rootPConfig?.datasets],
    );
    const [selectedDatasetId, setSelectedDatasetId] = useState<string>('');
    const activeDataset = useMemo(() => {
        if (datasets.length === 0) return undefined;
        return datasets.find((d) => d.id === selectedDatasetId) ?? datasets[0];
    }, [datasets, selectedDatasetId]);
    const pConfig = activeDataset ?? rootPConfig;

    const targetExplore = useMemo(() => {
        if (pConfig?.exploreName) {
            const match = explores.find(
                (e) =>
                    e.name.toLowerCase() === pConfig.exploreName.toLowerCase(),
            );
            if (match) return match;
        }
        return explores[0];
    }, [explores, pConfig?.exploreName]);

    const metricOptions = useMemo(() => {
        if (pConfig?.metricOptions && pConfig.metricOptions.length > 0) {
            return pConfig.metricOptions;
        }
        return (targetExplore?.metrics ?? []).map((m) => ({
            label: m.label || m.id,
            value: m.id,
        }));
    }, [pConfig?.metricOptions, targetExplore?.metrics]);

    const dimOptions = useMemo(() => {
        if (pConfig?.dimensionOptions && pConfig.dimensionOptions.length > 0) {
            return pConfig.dimensionOptions;
        }
        return (targetExplore?.dimensions ?? []).map((d) => ({
            label: d.label || d.id,
            value: d.id,
        }));
    }, [pConfig?.dimensionOptions, targetExplore?.dimensions]);

    const seriesOptions = useMemo(() => {
        if (pConfig?.seriesOptions && pConfig.seriesOptions.length > 0) {
            return pConfig.seriesOptions;
        }
        return [{ label: 'Sin series', value: '' }, ...dimOptions.slice(0, 6)];
    }, [dimOptions, pConfig?.seriesOptions]);

    const suggestedCommands = useMemo(
        () => pConfig?.suggestedCommands ?? [],
        [pConfig?.suggestedCommands],
    );

    const officialTemplates = useMemo<TemplateItem[]>(
        () => pConfig?.officialTemplates ?? [],
        [pConfig?.officialTemplates],
    );

    const initialSpec = useMemo<BuilderSpec>(() => {
        const idx = pConfig?.defaultCommandIndex ?? 0;
        if (suggestedCommands[idx]) return suggestedCommands[idx].spec;
        if (suggestedCommands[0]) return suggestedCommands[0].spec;
        return {
            ...EMPTY_SPEC,
            metric: metricOptions[0]?.value ?? '',
            xAxis: dimOptions[0]?.value ?? '',
        };
    }, [
        dimOptions,
        metricOptions,
        pConfig?.defaultCommandIndex,
        suggestedCommands,
    ]);

    const lastDatasetIdRef = useRef<string | undefined>(undefined);
    const [spec, setSpec] = useState<BuilderSpec>(initialSpec);
    useEffect(() => {
        if (!spec.metric && initialSpec.metric) {
            setSpec(initialSpec);
        }
    }, [initialSpec, spec.metric]);
    useEffect(() => {
        const nextId = activeDataset?.id;
        if (nextId && nextId !== lastDatasetIdRef.current) {
            lastDatasetIdRef.current = nextId;
            setSpec(initialSpec);
        }
    }, [activeDataset?.id, initialSpec]);

    const [loading, setLoading] = useState(false);
    const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
    const [filterOpts, setFilterOpts] =
        useState<PersonalizadoFilterOptions | null>(null);
    const [fltCr, setFltCr] = useState('');
    const [fltWeekFrom, setFltWeekFrom] = useState<number | null>(null);
    const [fltWeekTo, setFltWeekTo] = useState<number | null>(null);
    const [fltDisc, setFltDisc] = useState('');
    const [fltCat, setFltCat] = useState('');
    const [fltFrente, setFltFrente] = useState('');
    const [activeMode, setActiveMode] = useState<'builder' | 'agent'>(
        'builder',
    );
    const [naturalPrompt, setNaturalPrompt] = useState('');
    const [pinnedBoard, setPinnedBoard] = useState<PinnedBoardChart[]>([]);
    const [saveChartOpen, setSaveChartOpen] = useState(false);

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
            return raw
                ? (JSON.parse(raw) as string[])
                : (pConfig?.defaultFavoriteIds ?? []);
        } catch {
            return pConfig?.defaultFavoriteIds ?? [];
        }
    });

    const sourceLabel =
        pConfig?.sourceLabel ?? targetExplore?.name ?? 'Warehouse';

    useEffect(() => {
        if (!goldProjectUuid) return;
        let cancelled = false;
        void Promise.all([
            fetchRemoteTemplates(goldProjectUuid),
            fetchRemoteFavorites(goldProjectUuid),
        ]).then(([remoteTpls, remoteFavs]) => {
            if (cancelled) return;
            if (remoteTpls && remoteTpls.length > 0) {
                setCustomTemplates(
                    remoteTpls.map((t) => ({
                        author:
                            t.visibility === 'project'
                                ? 'Compartida en proyecto'
                                : 'por Mi usuario',
                        badge: t.badge,
                        category: t.category,
                        description: t.description,
                        favorites: 1,
                        forks: 0,
                        id: t.templateUuid,
                        spec: t.specJson,
                        tags: t.tags,
                        title: t.title,
                    })),
                );
            }
            if (remoteFavs && remoteFavs.length > 0) {
                setFavIds(remoteFavs);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [goldProjectUuid]);

    const goldConfig = useMemo(
        () => loadDetalladoConfig(goldProjectUuid, preset?.detallado),
        [goldProjectUuid, preset?.detallado],
    );

    const nonWorkerExclude = useMemo(
        () =>
            resolveNonWorkerExcludeValues(
                filterOpts?.categories ?? [],
                goldConfig.classification.otrosKeywords,
            ),
        [filterOpts?.categories, goldConfig.classification.otrosKeywords],
    );

    useEffect(() => {
        if (!goldProjectUuid || !targetExplore) return;
        let cancelled = false;
        void loadPersonalizadoFilterOptions(
            goldProjectUuid,
            targetExplore,
            goldConfig,
        ).then((opts) => {
            if (!cancelled) setFilterOpts(opts);
        });
        return () => {
            cancelled = true;
        };
    }, [goldConfig, goldProjectUuid, targetExplore]);

    const activeWhereFilters = useMemo(() => {
        if (!targetExplore) return [];
        const hasWeeks =
            filterOpts &&
            filterOpts.weeks.length > 0 &&
            (fltWeekFrom !== null || fltWeekTo !== null);
        const wMin = fltWeekFrom ?? filterOpts?.weeks[0] ?? 0;
        const wMax =
            fltWeekTo ?? filterOpts?.weeks[filterOpts.weeks.length - 1] ?? 999;
        return buildPersonalizadoFilters(targetExplore, goldConfig, {
            proyectoCode: fltCr || undefined,
            weekRange: hasWeeks ? [wMin, wMax] : undefined,
            disciplina: fltDisc || undefined,
            categoriaFilter: fltCat || undefined,
            nonWorkerExclude,
            frente: fltFrente || undefined,
        });
    }, [
        filterOpts,
        fltCat,
        fltCr,
        fltDisc,
        fltFrente,
        fltWeekFrom,
        fltWeekTo,
        goldConfig,
        nonWorkerExclude,
        targetExplore,
    ]);

    useEffect(() => {
        if (!goldProjectUuid || !targetExplore || !spec.metric || !spec.xAxis) {
            return;
        }
        const validMetrics = new Set(targetExplore.metrics.map((m) => m.id));
        const validDims = new Set(targetExplore.dimensions.map((d) => d.id));
        if (!validMetrics.has(spec.metric) || !validDims.has(spec.xAxis)) {
            return;
        }
        let cancelled = false;
        setLoading(true);
        const dims =
            spec.seriesBy && validDims.has(spec.seriesBy)
                ? [spec.xAxis, spec.seriesBy]
                : [spec.xAxis];
        void fetchMetricPreview(goldProjectUuid, {
            exploreName: targetExplore.name,
            dimensions: dims,
            ...(activeWhereFilters.length > 0
                ? { filters: activeWhereFilters }
                : {}),
            metrics: [spec.metric],
            limit: computePersonalizadoQueryLimit(spec),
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
    }, [activeWhereFilters, goldProjectUuid, spec, targetExplore]);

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

    const chartModel = useMemo(
        () =>
            buildPersonalizadoChartModel(displayRows, {
                chartType: spec.chartType,
                mKey: activeDims.m,
                sKey: activeDims.s,
                topN: spec.topN,
                xKey: activeDims.x,
            }),
        [activeDims, displayRows, spec.chartType, spec.topN],
    );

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
            description: `Consulta en vivo (${spec.metric} por ${spec.xAxis}).`,
            tags: ['personalizada', 'warehouse'],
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
        void createRemoteTemplate(goldProjectUuid, {
            badge: next.badge,
            category: next.category,
            description: next.description,
            spec: next.spec,
            tags: next.tags,
            title: next.title,
            visibility: 'personal',
        }).then((saved) => {
            if (!saved) return;
            setCustomTemplates((prev) =>
                prev.map((item) =>
                    item.id === next.id
                        ? { ...item, id: saved.templateUuid }
                        : item,
                ),
            );
        });
    };

    const toggleFav = (id: string) => {
        const isAdding = !favIds.includes(id);
        const next = isAdding
            ? [...favIds, id]
            : favIds.filter((f) => f !== id);
        setFavIds(next);
        try {
            localStorage.setItem(
                `agentbi:fav-tpls:${goldProjectUuid}`,
                JSON.stringify(next),
            );
        } catch {
            // ignore
        }
        void setRemoteFavorite(goldProjectUuid, id, isAdding);
    };

    const allTemplates = useMemo(
        () => [...customTemplates, ...officialTemplates],
        [customTemplates, officialTemplates],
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
                            {pConfig?.subtitle ??
                                `Fuente en vivo: ${sourceLabel}`}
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
                        {datasets.length > 1 && (
                            <Select
                                aria-label="Fuente / Explore"
                                data={datasets.map((d) => ({
                                    label: d.label,
                                    value: d.id,
                                }))}
                                label="FUENTE / MODELO"
                                size="xs"
                                value={activeDataset?.id ?? null}
                                onChange={(v) => {
                                    if (!v) return;
                                    const nextDs = datasets.find(
                                        (d) => d.id === v,
                                    );
                                    setActiveMode('builder');
                                    setSelectedDatasetId(v);
                                    if (nextDs) {
                                        const idx =
                                            nextDs.defaultCommandIndex ?? 0;
                                        const nextCmd =
                                            nextDs.suggestedCommands?.[idx] ??
                                            nextDs.suggestedCommands?.[0];
                                        if (nextCmd) {
                                            setSpec(nextCmd.spec);
                                        }
                                    }
                                    setFltCr('');
                                    setFltWeekFrom(null);
                                    setFltWeekTo(null);
                                    setFltDisc('');
                                    setFltCat('');
                                    setFltFrente('');
                                }}
                            />
                        )}
                        <Select
                            data={metricOptions}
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
                            data={dimOptions}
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
                            data={seriesOptions}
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
                        {filterOpts && (
                            <Stack gap={6} mt="sm" pt="xs">
                                <Group justify="space-between">
                                    <Text fw={700} size="xs">
                                        FILTROS (WHERE)
                                    </Text>
                                    {(fltCr ||
                                        fltWeekFrom !== null ||
                                        fltWeekTo !== null ||
                                        fltDisc ||
                                        fltCat ||
                                        fltFrente) && (
                                        <Button
                                            size="compact-xs"
                                            variant="subtle"
                                            onClick={() => {
                                                setFltCr('');
                                                setFltWeekFrom(null);
                                                setFltWeekTo(null);
                                                setFltDisc('');
                                                setFltCat('');
                                                setFltFrente('');
                                            }}
                                        >
                                            Limpiar
                                        </Button>
                                    )}
                                </Group>
                                {filterOpts.projects.length > 0 && (
                                    <Select
                                        clearable
                                        data={filterOpts.projects.map((p) => ({
                                            value: p.code,
                                            label: `${p.code} · ${p.name}`,
                                        }))}
                                        label="Proyecto (CR)"
                                        placeholder="Todos"
                                        size="xs"
                                        value={fltCr || null}
                                        onChange={(v) => {
                                            setActiveMode('builder');
                                            setFltCr(v ?? '');
                                        }}
                                    />
                                )}
                                {filterOpts.weeks.length > 0 && (
                                    <Group grow gap="xs">
                                        <Select
                                            clearable
                                            data={filterOpts.weeks.map((w) => ({
                                                value: String(w),
                                                label: `S${w}`,
                                            }))}
                                            label="Sem. desde"
                                            placeholder="Inicio"
                                            size="xs"
                                            value={
                                                fltWeekFrom !== null
                                                    ? String(fltWeekFrom)
                                                    : null
                                            }
                                            onChange={(v) => {
                                                setActiveMode('builder');
                                                setFltWeekFrom(
                                                    v ? Number(v) : null,
                                                );
                                            }}
                                        />
                                        <Select
                                            clearable
                                            data={filterOpts.weeks.map((w) => ({
                                                value: String(w),
                                                label: `S${w}`,
                                            }))}
                                            label="Sem. hasta"
                                            placeholder="Fin"
                                            size="xs"
                                            value={
                                                fltWeekTo !== null
                                                    ? String(fltWeekTo)
                                                    : null
                                            }
                                            onChange={(v) => {
                                                setActiveMode('builder');
                                                setFltWeekTo(
                                                    v ? Number(v) : null,
                                                );
                                            }}
                                        />
                                    </Group>
                                )}
                                {filterOpts.disciplines.length > 0 && (
                                    <Select
                                        clearable
                                        data={filterOpts.disciplines.map(
                                            (d) => ({ value: d, label: d }),
                                        )}
                                        label="Disciplina"
                                        placeholder="Todas"
                                        size="xs"
                                        value={fltDisc || null}
                                        onChange={(v) => {
                                            setActiveMode('builder');
                                            setFltDisc(v ?? '');
                                        }}
                                    />
                                )}
                                {filterOpts.categories.length > 0 && (
                                    <Select
                                        clearable
                                        data={[
                                            ...(nonWorkerExclude.length > 0
                                                ? [
                                                      {
                                                          value: ONLY_WORKERS_FILTER_VALUE,
                                                          label: 'Solo obreros',
                                                      },
                                                  ]
                                                : []),
                                            ...filterOpts.categories.map(
                                                (c) => ({ value: c, label: c }),
                                            ),
                                        ]}
                                        label="Categoría obrera"
                                        placeholder="Todas"
                                        size="xs"
                                        value={fltCat || null}
                                        onChange={(v) => {
                                            setActiveMode('builder');
                                            setFltCat(v ?? '');
                                        }}
                                    />
                                )}
                                {filterOpts.frentes.length > 0 && (
                                    <Select
                                        clearable
                                        searchable
                                        data={filterOpts.frentes.map((fr) => ({
                                            value: fr,
                                            label: fr,
                                        }))}
                                        label="Frente"
                                        placeholder="Todos"
                                        size="xs"
                                        value={fltFrente || null}
                                        onChange={(v) => {
                                            setActiveMode('builder');
                                            setFltFrente(v ?? '');
                                        }}
                                    />
                                )}
                            </Stack>
                        )}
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
                                    ? `Resultado del Agente IA (${sourceLabel})`
                                    : spec.title}
                            </Text>
                            <Text c="dimmed" size="xs">
                                {activeMode === 'agent'
                                    ? 'Generado desde lenguaje natural'
                                    : `Consulta directa a ${sourceLabel}`}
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
                                    setSpec(initialSpec);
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
                            <Button
                                color="indigo"
                                size="xs"
                                variant="light"
                                onClick={() => setSaveChartOpen(true)}
                            >
                                Guardar en Lightdash
                            </Button>
                        </Group>
                    </Group>

                    {loading ? (
                        <Group justify="center" p="xl">
                            <Loader size="sm" />
                            <Text size="sm">
                                Consultando warehouse en vivo...
                            </Text>
                        </Group>
                    ) : spec.chartType === 'kpi' && activeMode === 'builder' ? (
                        <Paper p="xl" radius="md" withBorder>
                            <Text c="dimmed" fw={700} size="xs">
                                {metricOptions
                                    .find((m) => m.value === spec.metric)
                                    ?.label.toUpperCase()}
                            </Text>
                            <Text fw={700} size="2.2rem">
                                {fmtInt(chartModel.totalVal)}
                            </Text>
                            <Text c="dimmed" size="xs">
                                Consolidado en {sourceLabel}
                            </Text>
                        </Paper>
                    ) : spec.chartType === 'table' &&
                      activeMode === 'builder' ? (
                        (() => {
                            const tableModel =
                                buildPersonalizadoTableModel(chartModel);
                            return (
                                <div className={classes.scrollTable}>
                                    <Table
                                        fz="xs"
                                        highlightOnHover
                                        striped
                                        withTableBorder
                                    >
                                        <Table.Thead>
                                            <Table.Tr>
                                                <Table.Th>
                                                    {activeDims.x}
                                                </Table.Th>
                                                {tableModel.seriesHeaders.map(
                                                    (sh) => (
                                                        <Table.Th
                                                            key={sh}
                                                            ta="right"
                                                        >
                                                            {sh}
                                                        </Table.Th>
                                                    ),
                                                )}
                                                {tableModel.showTotal && (
                                                    <Table.Th ta="right">
                                                        Total
                                                    </Table.Th>
                                                )}
                                            </Table.Tr>
                                        </Table.Thead>
                                        <Table.Tbody>
                                            {tableModel.rows.map((row) => (
                                                <Table.Tr key={row.label}>
                                                    <Table.Td>
                                                        {row.label}
                                                    </Table.Td>
                                                    {row.values.map(
                                                        (val, sIdx) => (
                                                            <Table.Td
                                                                key={`${row.label}-${sIdx}`}
                                                                fw={600}
                                                                ta="right"
                                                            >
                                                                {fmtInt(val)}
                                                            </Table.Td>
                                                        ),
                                                    )}
                                                    {tableModel.showTotal && (
                                                        <Table.Td
                                                            fw={700}
                                                            ta="right"
                                                        >
                                                            {fmtInt(row.total)}
                                                        </Table.Td>
                                                    )}
                                                </Table.Tr>
                                            ))}
                                        </Table.Tbody>
                                    </Table>
                                </div>
                            );
                        })()
                    ) : (
                        <EChartsReact
                            className={classes.chart340}
                            notMerge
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
                                    Consulta generada sobre {sourceLabel}
                                </Text>
                            </Accordion.Control>
                            <Accordion.Panel>
                                <Text ff="monospace" size="xs">
                                    Explore: {targetExplore?.name ?? 'N/A'} |
                                    Dim: {activeDims.x}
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
                                        notMerge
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
                                    {suggestedCommands.length})
                                </Text>
                            </Accordion.Control>
                            <Accordion.Panel>
                                <Stack gap={4}>
                                    {suggestedCommands.map((cmd) => (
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
                                        Consultando warehouse...
                                    </Text>
                                </Group>
                            ) : null}
                        </Stack>
                    </ScrollArea>

                    {attachments.length > 0 ? (
                        <Group gap={6} wrap="wrap">
                            {attachments.map((att) => (
                                <Badge
                                    key={att.attachmentUuid}
                                    size="xs"
                                    variant="light"
                                    color="indigo"
                                    rightSection={
                                        onDeleteAttachment ? (
                                            <ActionIcon
                                                aria-label={`Quitar ${att.filename}`}
                                                size="xs"
                                                variant="transparent"
                                                onClick={() =>
                                                    onDeleteAttachment(
                                                        att.attachmentUuid,
                                                    )
                                                }
                                            >
                                                <IconX size={10} />
                                            </ActionIcon>
                                        ) : undefined
                                    }
                                >
                                    {att.filename}
                                </Badge>
                            ))}
                        </Group>
                    ) : null}

                    <Group gap="xs" wrap="nowrap">
                        {onAttachFile ? (
                            <>
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    hidden
                                    accept=".csv,.tsv,.json,.txt,.md,.png,.jpg,.jpeg"
                                    onChange={handleFileSelect}
                                />
                                <Tooltip label="Adjuntar archivo (CSV, JSON, MD, TXT, PNG)">
                                    <ActionIcon
                                        aria-label="Adjuntar archivo"
                                        color="gray"
                                        size="sm"
                                        variant="light"
                                        onClick={() =>
                                            fileInputRef.current?.click()
                                        }
                                    >
                                        <IconPaperclip size={15} />
                                    </ActionIcon>
                                </Tooltip>
                            </>
                        ) : null}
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

            <SaveToLightdashModal
                chartType={spec.chartType}
                defaultName={spec.title || 'Gráfico Agent BI'}
                dimensions={[activeDims.x, activeDims.s].filter(Boolean)}
                exploreName={targetExplore?.name ?? ''}
                metrics={activeDims.m ? [activeDims.m] : []}
                opened={saveChartOpen}
                projectUuid={goldProjectUuid}
                onClose={() => setSaveChartOpen(false)}
            />
        </div>
    );
};
