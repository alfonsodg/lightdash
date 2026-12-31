import {
    Accordion,
    Badge,
    Button,
    ColorSwatch,
    Group,
    Loader,
    Paper,
    SegmentedControl,
    Select,
    SimpleGrid,
    Stack,
    Table,
    Text,
    TextInput,
} from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { useGoldProjectUuid } from '../hooks/useGoldProjectUuid';
import classes from './AgentBiDetalladoView.module.css';
import {
    type AgentBiChartMetadata,
    type AgentBiChartViewMode,
    type AgentBiQueryPreview,
} from './agentBiQueryArtifact';
import { loadDetalladoConfig } from './detalladoConfigSchema';
import {
    loadGeneralBucketRows,
    loadGeneralByPeriod,
    loadGeneralGoldDataset,
    loadGeneralProjectPeriods,
    type GeneralBreakBy,
    type GeneralBucketRow,
    type GeneralGoldDataset,
    type GeneralHourBucket,
    type GeneralProjectPeriodRow,
    type GeneralSeriesPoint,
} from './generalGoldAdapter';
import { GeneralStackedBarChart } from './GeneralGoldCharts';
import {
    buildGeneralMatrixRows,
    computeGeneralKpis,
    groupTopCategoriesWithOther,
    selectKpiPeriodsForVisibleMatrix,
} from './generalOverviewHelpers';
import {
    ONLY_WORKERS_FILTER_VALUE,
    resolveNonWorkerExcludeValues,
} from './goldQueryFilters';

export type OverviewSubTab =
    | 'tracking'
    | 'detail'
    | 'productivity'
    | 'loss'
    | 'forecast';

export type OverviewCardItem = {
    id: string;
    metadata: AgentBiChartMetadata;
    mode: AgentBiChartViewMode;
    preview: AgentBiQueryPreview;
    tab: OverviewSubTab;
    title: string;
};

type Props = {
    onContextChange?: (card: OverviewCardItem) => void;
    onFocusCard: (card: OverviewCardItem) => void;
    onPinCard: (card: OverviewCardItem) => void;
    projectUuid: string;
};

const fmtInt = (n: number) =>
    Math.round(n).toLocaleString('es-PE', { maximumFractionDigits: 0 });

const fmtPct = (n: number) =>
    `${n.toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;

const BUCKETS: GeneralHourBucket[] = [
    '< 8 h',
    '8 a 10 h',
    '10 a 12 h',
    '> 12 h',
];

const LEGEND_COLORS = [
    '#2f5d8a',
    '#d9822b',
    '#2e7d4f',
    '#6d4c9c',
    '#c0413f',
    '#7a9a3b',
    '#0284c7',
    '#64748b',
];

const AgentBiOverviewBoard: FC<Props> = ({
    onContextChange,
    onFocusCard,
    projectUuid,
}) => {
    const {
        explores,
        goldProjectUuid,
        isLoading: loadingExplores,
        preset,
    } = useGoldProjectUuid(projectUuid);
    const stableExplores = useMemo(() => explores ?? [], [explores]);
    const activeConfig = useMemo(
        () => loadDetalladoConfig(projectUuid, preset?.detallado),
        [preset?.detallado, projectUuid],
    );
    const activeSourceLabel =
        preset?.label || activeConfig.exploreName || 'Warehouse';

    const [dataset, setDataset] = useState<GeneralGoldDataset | null>(null);
    const [scopedBuckets, setScopedBuckets] = useState<
        GeneralBucketRow[] | null
    >(null);
    const [scopedByPeriod, setScopedByPeriod] = useState<Record<
        GeneralBreakBy,
        GeneralSeriesPoint[]
    > | null>(null);
    const [scopedProjectPeriods, setScopedProjectPeriods] = useState<
        GeneralProjectPeriodRow[] | null
    >(null);
    const [loadingData, setLoadingData] = useState(false);
    const [refreshTick, setRefreshTick] = useState(0);

    const [selectedCr, setSelectedCr] = useState<string>('');
    const [weekFrom, setWeekFrom] = useState<number | null>(null);
    const [weekTo, setWeekTo] = useState<number | null>(null);
    const [disciplineFilter, setDisciplineFilter] = useState<string>('');
    const [categoryFilter, setCategoryFilter] = useState<string>('');
    const [frenteFilter, setFrenteFilter] = useState<string>('');
    const [statusFilter, setStatusFilter] = useState<string>('');
    const [searchCr, setSearchCr] = useState<string>('');
    const [breakBy, setBreakBy] = useState<GeneralBreakBy>('disciplina');

    const onContextChangeRef = useRef(onContextChange);
    onContextChangeRef.current = onContextChange;

    useEffect(() => {
        if (
            loadingExplores ||
            stableExplores.length === 0 ||
            !goldProjectUuid
        ) {
            return;
        }
        let cancelled = false;
        setLoadingData(true);
        void loadGeneralGoldDataset(
            goldProjectUuid,
            stableExplores,
            activeConfig,
        )
            .then((res) => {
                if (cancelled) return;
                setDataset(res);
                if (res.weeks.length > 0) {
                    setWeekTo(res.weeks[res.weeks.length - 1]);
                    setWeekFrom(res.weeks[Math.max(0, res.weeks.length - 8)]);
                }
            })
            .finally(() => {
                if (!cancelled) setLoadingData(false);
            });
        return () => {
            cancelled = true;
        };
    }, [
        activeConfig,
        goldProjectUuid,
        loadingExplores,
        refreshTick,
        stableExplores,
    ]);

    const weeks = useMemo(() => dataset?.weeks ?? [], [dataset?.weeks]);
    const w0 = weekFrom ?? weeks[0] ?? 0;
    const w1 = weekTo ?? weeks[weeks.length - 1] ?? 999;

    const nonWorkerExclude = useMemo(
        () =>
            resolveNonWorkerExcludeValues(
                dataset?.categories ?? [],
                activeConfig.classification.otrosKeywords,
            ),
        [activeConfig.classification.otrosKeywords, dataset?.categories],
    );

    const hasDimensionScope = Boolean(
        disciplineFilter || categoryFilter || frenteFilter,
    );

    const scopedDimensionFilter = useMemo(
        () => ({
            categoriaObrero: categoryFilter || undefined,
            categoriaObreroExclude:
                categoryFilter === ONLY_WORKERS_FILTER_VALUE
                    ? nonWorkerExclude
                    : undefined,
            disciplina: disciplineFilter || undefined,
            frente: frenteFilter || undefined,
        }),
        [categoryFilter, disciplineFilter, frenteFilter, nonWorkerExclude],
    );

    useEffect(() => {
        if (
            loadingExplores ||
            stableExplores.length === 0 ||
            !goldProjectUuid ||
            weeks.length === 0
        ) {
            return;
        }
        const explore = activeConfig.exploreName
            ? stableExplores.find((e) => e.name === activeConfig.exploreName)
            : undefined;
        if (!explore) return;
        let cancelled = false;
        void loadGeneralBucketRows(goldProjectUuid, explore, activeConfig, {
            ...scopedDimensionFilter,
            proyectoCode: selectedCr || undefined,
            weekRange: [w0, w1],
        }).then((rows) => {
            if (!cancelled) setScopedBuckets(rows);
        });
        return () => {
            cancelled = true;
        };
    }, [
        activeConfig,
        goldProjectUuid,
        loadingExplores,
        refreshTick,
        scopedDimensionFilter,
        selectedCr,
        stableExplores,
        w0,
        w1,
        weeks.length,
    ]);

    const visibleWeeks = useMemo(
        () => weeks.filter((w) => w >= w0 && w <= w1),
        [w0, w1, weeks],
    );

    useEffect(() => {
        if (
            loadingExplores ||
            stableExplores.length === 0 ||
            !goldProjectUuid ||
            (!selectedCr && !hasDimensionScope)
        ) {
            setScopedByPeriod(null);
            return;
        }
        const explore = activeConfig.exploreName
            ? stableExplores.find((e) => e.name === activeConfig.exploreName)
            : undefined;
        if (!explore) return;
        let cancelled = false;
        void loadGeneralByPeriod(goldProjectUuid, explore, activeConfig, {
            ...scopedDimensionFilter,
            proyectoCode: selectedCr || undefined,
        }).then((res) => {
            if (!cancelled) setScopedByPeriod(res);
        });
        return () => {
            cancelled = true;
        };
    }, [
        activeConfig,
        goldProjectUuid,
        hasDimensionScope,
        loadingExplores,
        refreshTick,
        scopedDimensionFilter,
        selectedCr,
        stableExplores,
    ]);

    useEffect(() => {
        if (
            loadingExplores ||
            stableExplores.length === 0 ||
            !goldProjectUuid ||
            !hasDimensionScope
        ) {
            setScopedProjectPeriods(null);
            return;
        }
        const explore = activeConfig.exploreName
            ? stableExplores.find((e) => e.name === activeConfig.exploreName)
            : undefined;
        if (!explore) return;
        let cancelled = false;
        void loadGeneralProjectPeriods(
            goldProjectUuid,
            explore,
            activeConfig,
            scopedDimensionFilter,
        ).then((res) => {
            if (!cancelled) setScopedProjectPeriods(res);
        });
        return () => {
            cancelled = true;
        };
    }, [
        activeConfig,
        goldProjectUuid,
        hasDimensionScope,
        loadingExplores,
        refreshTick,
        scopedDimensionFilter,
        stableExplores,
    ]);

    const filteredProjectPeriods = useMemo(() => {
        const source =
            hasDimensionScope && scopedProjectPeriods
                ? scopedProjectPeriods
                : (dataset?.projectPeriods ?? []);
        return source.filter(
            (r) =>
                r.semanaNum >= w0 &&
                r.semanaNum <= w1 &&
                (!selectedCr || r.proyectoCode === selectedCr),
        );
    }, [dataset, hasDimensionScope, scopedProjectPeriods, selectedCr, w0, w1]);

    const matrixRows = useMemo(
        () =>
            buildGeneralMatrixRows({
                projects: dataset?.projects ?? [],
                projectPeriods: filteredProjectPeriods,
                visibleWeeks,
                selectedCr,
                searchCr,
                statusFilter,
            }),
        [
            dataset,
            filteredProjectPeriods,
            searchCr,
            selectedCr,
            statusFilter,
            visibleWeeks,
        ],
    );

    const noVisibleMatrixProjects = Boolean(
        dataset && (statusFilter || searchCr.trim()) && matrixRows.length === 0,
    );

    const kpis = useMemo(
        () =>
            computeGeneralKpis(
                selectKpiPeriodsForVisibleMatrix(
                    filteredProjectPeriods,
                    matrixRows,
                ),
            ),
        [filteredProjectPeriods, matrixRows],
    );

    const periodChartData = useMemo(() => {
        const labels = visibleWeeks.map((w) => `S${w}`);
        if (noVisibleMatrixProjects) {
            return {
                labels,
                categories: [] as string[],
                hhValues: {} as Record<string, number[]>,
                perValues: {} as Record<string, number[]>,
            };
        }
        const activeSeries =
            selectedCr || hasDimensionScope
                ? (scopedByPeriod ?? dataset?.byPeriod)
                : dataset?.byPeriod;
        const pts = (activeSeries?.[breakBy] ?? []).filter((p) => {
            if (p.periodNum < w0 || p.periodNum > w1) return false;
            if (
                breakBy === 'disciplina' &&
                disciplineFilter &&
                p.category !== disciplineFilter
            ) {
                return false;
            }
            if (breakBy === 'cargo' && categoryFilter) {
                if (categoryFilter === ONLY_WORKERS_FILTER_VALUE) {
                    return !nonWorkerExclude.includes(p.category);
                }
                return p.category === categoryFilter;
            }
            if (
                breakBy === 'frente' &&
                frenteFilter &&
                p.category !== frenteFilter
            ) {
                return false;
            }
            return true;
        });
        const catTotals = new Map<string, number>();
        pts.forEach((p) => {
            catTotals.set(
                p.category,
                (catTotals.get(p.category) ?? 0) + p.horas,
            );
        });
        const grouped = groupTopCategoriesWithOther(catTotals, 6);

        const hhValues: Record<string, number[]> = {};
        const perValues: Record<string, number[]> = {};
        grouped.categories.forEach((cat) => {
            const matchesCat = (rowCat: string) =>
                cat === 'Otras' ? grouped.isOther(rowCat) : rowCat === cat;
            hhValues[cat] = visibleWeeks.map((w) =>
                pts
                    .filter((p) => p.periodNum === w && matchesCat(p.category))
                    .reduce((s, p) => s + p.horas, 0),
            );
            perValues[cat] = visibleWeeks.map((w) =>
                pts
                    .filter((p) => p.periodNum === w && matchesCat(p.category))
                    .reduce((s, p) => s + p.personas, 0),
            );
        });
        return {
            labels,
            categories: grouped.categories,
            hhValues,
            perValues,
        };
    }, [
        breakBy,
        categoryFilter,
        dataset,
        disciplineFilter,
        frenteFilter,
        hasDimensionScope,
        noVisibleMatrixProjects,
        nonWorkerExclude,
        scopedByPeriod,
        selectedCr,
        visibleWeeks,
        w0,
        w1,
    ]);

    const bucketChartData = useMemo(() => {
        if (noVisibleMatrixProjects) {
            return {
                categories: [] as string[],
                persValues: {} as Record<string, number[]>,
                hhValues: {} as Record<string, number[]>,
                totalPersDia: 0,
                over12Pers: 0,
                over12Pct: 0,
            };
        }
        const rows = (scopedBuckets ?? dataset?.buckets ?? []).filter(
            (b) => !disciplineFilter || b.category === disciplineFilter,
        );
        const catTotals = new Map<string, number>();
        rows.forEach((r) => {
            catTotals.set(
                r.category,
                (catTotals.get(r.category) ?? 0) + r.horas,
            );
        });
        const grouped = groupTopCategoriesWithOther(catTotals, 6);

        const persValues: Record<string, number[]> = {};
        const hhValues: Record<string, number[]> = {};
        grouped.categories.forEach((cat) => {
            const matchesCat = (rowCat: string) =>
                cat === 'Otras' ? grouped.isOther(rowCat) : rowCat === cat;
            persValues[cat] = BUCKETS.map((b) =>
                rows
                    .filter((r) => r.bucket === b && matchesCat(r.category))
                    .reduce((s, r) => s + r.personasDia, 0),
            );
            hhValues[cat] = BUCKETS.map((b) =>
                rows
                    .filter((r) => r.bucket === b && matchesCat(r.category))
                    .reduce((s, r) => s + r.horas, 0),
            );
        });
        const totalPersDia = rows.reduce((s, r) => s + r.personasDia, 0);
        const over12Pers = rows
            .filter((r) => r.bucket === '> 12 h')
            .reduce((s, r) => s + r.personasDia, 0);
        return {
            categories: grouped.categories,
            persValues,
            hhValues,
            totalPersDia,
            over12Pers,
            over12Pct: totalPersDia > 0 ? (over12Pers / totalPersDia) * 100 : 0,
        };
    }, [dataset, disciplineFilter, noVisibleMatrixProjects, scopedBuckets]);

    useEffect(() => {
        if (!dataset || !onContextChangeRef.current) return;
        const scopeLabel = selectedCr || 'Portafolio';
        onContextChangeRef.current({
            id: 'general-gold-active',
            metadata: { title: `General · ${scopeLabel} (S${w0}-S${w1})` },
            mode: 'bar',
            preview: {
                columns: {},
                dimensions: ['proyecto'],
                metrics: ['hh_en_rango', 'partes_diarios'],
                rows: [
                    {
                        proyecto: scopeLabel,
                        periodo: `S${w0}-S${w1}`,
                        hh_en_rango: Math.round(kpis.hh),
                        partes_diarios: Math.round(kpis.partes),
                        partes_ok_pct: Number(kpis.okPct.toFixed(1)),
                        partes_pendientes: Math.round(kpis.pendCount),
                        partes_revisar: Math.round(kpis.revCount),
                        personas_promedio: Math.round(kpis.avgPersonas),
                    },
                    ...matrixRows.slice(0, 8).map((r) => ({
                        proyecto: `${r.code} · ${r.name}`,
                        total_hh: Math.round(r.totalHoras),
                        con_alerta: r.hasAlert,
                    })),
                ],
            },
            tab: 'tracking',
            title: `General · ${scopeLabel} (S${w0}-S${w1})`,
        });
    }, [dataset, kpis, matrixRows, selectedCr, w0, w1]);

    const openProjectDetallado = (code: string, name: string) => {
        onFocusCard({
            id: `detallado-${code}`,
            metadata: { title: `${code} · ${name}` },
            mode: 'bar',
            preview: { columns: {}, dimensions: [], metrics: [], rows: [] },
            tab: 'detail',
            title: `${code} · ${name}`,
        });
    };

    const activeProject = dataset?.projects.find((p) => p.code === selectedCr);

    return (
        <div className={classes.shell} data-testid="agent-bi-overview-board">
            <div className={classes.hero}>
                <div className={classes.heroTop}>
                    <div>
                        <Text className={classes.heroTitle}>
                            {activeProject
                                ? `${activeProject.code} · ${activeProject.name}`
                                : 'Vista portafolio · Seguimiento del parte diario de mano de obra'}
                        </Text>
                        <Text className={classes.heroSub}>
                            Fuente en vivo: {activeSourceLabel} · {weeks.length}{' '}
                            semanas · {dataset?.projects.length ?? 0}{' '}
                            proyecto(s)
                        </Text>
                    </div>
                    <Group gap="xs" wrap="wrap">
                        <Select
                            aria-label="Seleccionar CR"
                            clearable
                            data={(dataset?.projects ?? []).map((p) => ({
                                value: p.code,
                                label: `${p.code} · ${p.name}`,
                            }))}
                            placeholder="Portafolio (Todos los CR)"
                            size="xs"
                            value={selectedCr || null}
                            onChange={(v) => setSelectedCr(v ?? '')}
                        />
                        <Button
                            color="indigo"
                            leftSection={<IconRefresh size={14} />}
                            size="xs"
                            variant="light"
                            onClick={() => setRefreshTick((t) => t + 1)}
                        >
                            Actualizar
                        </Button>
                    </Group>
                </div>
            </div>

            <Paper p="sm" radius="md" withBorder>
                <Group gap="sm" justify="space-between" wrap="wrap">
                    <Group gap="xs" wrap="wrap">
                        <Text fw={700} size="xs">
                            PERÍODO
                        </Text>
                        <Select
                            data={weeks.map((w) => ({
                                value: String(w),
                                label: `S${w}`,
                            }))}
                            size="xs"
                            value={String(w0)}
                            onChange={(v) => v && setWeekFrom(Number(v))}
                        />
                        <Text c="dimmed" size="xs">
                            hasta
                        </Text>
                        <Select
                            data={weeks.map((w) => ({
                                value: String(w),
                                label: `S${w}`,
                            }))}
                            size="xs"
                            value={String(w1)}
                            onChange={(v) => v && setWeekTo(Number(v))}
                        />
                        <Button
                            size="xs"
                            variant="default"
                            onClick={() => {
                                if (weeks.length === 0) return;
                                setWeekTo(weeks[weeks.length - 1]);
                                setWeekFrom(
                                    weeks[Math.max(0, weeks.length - 4)],
                                );
                            }}
                        >
                            Últimas 4
                        </Button>
                        <Button
                            size="xs"
                            variant="default"
                            onClick={() => {
                                if (weeks.length === 0) return;
                                setWeekTo(weeks[weeks.length - 1]);
                                setWeekFrom(
                                    weeks[Math.max(0, weeks.length - 8)],
                                );
                            }}
                        >
                            Últimas 8
                        </Button>
                        <Button
                            size="xs"
                            variant="default"
                            onClick={() => {
                                if (weeks.length === 0) return;
                                setWeekFrom(weeks[0]);
                                setWeekTo(weeks[weeks.length - 1]);
                            }}
                        >
                            Todo
                        </Button>
                    </Group>
                    <Group gap="xs" wrap="wrap">
                        <Select
                            clearable
                            data={(dataset?.disciplines ?? []).map((d) => ({
                                value: d,
                                label: d,
                            }))}
                            placeholder="Todas las disciplinas"
                            size="xs"
                            value={disciplineFilter || null}
                            onChange={(v) => setDisciplineFilter(v ?? '')}
                        />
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
                                ...(dataset?.categories ?? []).map((c) => ({
                                    value: c,
                                    label: c,
                                })),
                            ]}
                            placeholder="Todas las categorías"
                            size="xs"
                            value={categoryFilter || null}
                            onChange={(v) => setCategoryFilter(v ?? '')}
                        />
                        <Select
                            clearable
                            searchable
                            data={(dataset?.frentes ?? []).map((fr) => ({
                                value: fr,
                                label: fr,
                            }))}
                            placeholder="Todos los frentes"
                            size="xs"
                            value={frenteFilter || null}
                            onChange={(v) => setFrenteFilter(v ?? '')}
                        />
                        <Select
                            clearable
                            data={[
                                { value: 'ok', label: 'Solo OK' },
                                { value: 'alert', label: 'Con alertas' },
                            ]}
                            placeholder="Todas las filas"
                            size="xs"
                            value={statusFilter || null}
                            onChange={(v) => setStatusFilter(v ?? '')}
                        />
                        <TextInput
                            placeholder="Buscar CR o proyecto…"
                            size="xs"
                            value={searchCr}
                            onChange={(e) => setSearchCr(e.currentTarget.value)}
                        />
                        {(selectedCr ||
                            hasDimensionScope ||
                            statusFilter ||
                            searchCr) && (
                            <Button
                                size="xs"
                                variant="subtle"
                                onClick={() => {
                                    setSelectedCr('');
                                    setDisciplineFilter('');
                                    setCategoryFilter('');
                                    setFrenteFilter('');
                                    setStatusFilter('');
                                    setSearchCr('');
                                }}
                            >
                                Limpiar filtros
                            </Button>
                        )}
                    </Group>
                </Group>
            </Paper>

            {loadingData && !dataset ? (
                <Paper p="xl" withBorder>
                    <Group justify="center" gap="sm">
                        <Loader size="sm" />
                        <Text size="sm">
                            Consultando datos reales del warehouse...
                        </Text>
                    </Group>
                </Paper>
            ) : (
                <>
                    <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }} spacing="sm">
                        <div className={classes.kpiCard}>
                            <Text className={classes.kpiLabel}>
                                HH EN EL RANGO
                            </Text>
                            <Text className={classes.kpiVal}>
                                {fmtInt(kpis.hh)}
                            </Text>
                            <Text className={classes.kpiSub}>
                                S{w0} – S{w1} · {activeSourceLabel}
                            </Text>
                        </div>
                        <div className={classes.kpiCard}>
                            <Text className={classes.kpiLabel}>
                                PARTES DIARIOS
                            </Text>
                            <Text className={classes.kpiVal}>
                                {fmtInt(kpis.partes)}
                            </Text>
                            <Text className={classes.kpiSub}>
                                {kpis.nProjects} proyecto(s)
                            </Text>
                        </div>
                        <div className={`${classes.kpiCard} ${classes.kpiOk}`}>
                            <Text className={classes.kpiLabel}>PARTES OK</Text>
                            <Text className={classes.kpiVal}>
                                {fmtPct(kpis.okPct)}
                            </Text>
                            <Text className={classes.kpiSub}>
                                {fmtInt(kpis.okCount)} sin observaciones
                            </Text>
                        </div>
                        <div className={`${classes.kpiCard} ${classes.kpiBad}`}>
                            <Text className={classes.kpiLabel}>
                                PARTES PENDIENTES
                            </Text>
                            <Text className={classes.kpiVal}>
                                {fmtInt(kpis.pendCount)}
                            </Text>
                            <Text className={classes.kpiSub}>
                                sin partes registrados
                            </Text>
                        </div>
                        <div
                            className={`${classes.kpiCard} ${classes.kpiWarn}`}
                        >
                            <Text className={classes.kpiLabel}>
                                PARTES A REVISAR
                            </Text>
                            <Text className={classes.kpiVal}>
                                {fmtInt(kpis.revCount)}
                            </Text>
                            <Text className={classes.kpiSub}>
                                con jornada &gt; 12 h/persona
                            </Text>
                        </div>
                        <div className={classes.kpiCard}>
                            <Text className={classes.kpiLabel}>
                                PERSONAS POR PERÍODO
                            </Text>
                            <Text className={classes.kpiVal}>
                                {fmtInt(kpis.avgPersonas)}
                            </Text>
                            <Text className={classes.kpiSub}>
                                pico {fmtInt(kpis.peakPersonas)} trabajadores
                            </Text>
                        </div>
                    </SimpleGrid>

                    <Paper p="md" radius="md" withBorder>
                        <Group justify="space-between" mb="sm" wrap="wrap">
                            <div>
                                <Text fw={700} size="md">
                                    Cantidad de HH y de personas ·{' '}
                                    {selectedCr || 'portafolio'}
                                </Text>
                                <Group gap="sm" mt={4} wrap="wrap">
                                    {periodChartData.categories.map(
                                        (cat, i) => (
                                            <Group key={cat} gap={5}>
                                                <ColorSwatch
                                                    color={
                                                        LEGEND_COLORS[
                                                            i %
                                                                LEGEND_COLORS.length
                                                        ]
                                                    }
                                                    radius="xs"
                                                    size={10}
                                                    withShadow={false}
                                                />
                                                <Text c="dimmed" size="xs">
                                                    {cat}
                                                </Text>
                                            </Group>
                                        ),
                                    )}
                                </Group>
                            </div>
                            <Group gap="xs">
                                <Text c="dimmed" fw={700} size="xs">
                                    VER POR
                                </Text>
                                <SegmentedControl
                                    data={[
                                        {
                                            label: 'Disciplina',
                                            value: 'disciplina',
                                        },
                                        { label: 'Cargo', value: 'cargo' },
                                        { label: 'Frente', value: 'frente' },
                                    ]}
                                    size="xs"
                                    value={breakBy}
                                    onChange={(v) =>
                                        setBreakBy(v as GeneralBreakBy)
                                    }
                                />
                            </Group>
                        </Group>

                        <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
                            <Paper p="sm" radius="sm" withBorder>
                                <Text fw={700} mb="xs" size="sm">
                                    Cantidad de HH por semana
                                </Text>
                                <GeneralStackedBarChart
                                    categories={periodChartData.categories}
                                    labels={periodChartData.labels}
                                    unitLabel="HH"
                                    values={periodChartData.hhValues}
                                />
                            </Paper>
                            <Paper p="sm" radius="sm" withBorder>
                                <Text fw={700} mb="xs" size="sm">
                                    Cantidad de personas por semana
                                </Text>
                                <GeneralStackedBarChart
                                    categories={periodChartData.categories}
                                    labels={periodChartData.labels}
                                    unitLabel="pers."
                                    values={periodChartData.perValues}
                                />
                            </Paper>
                            <Paper p="sm" radius="sm" withBorder>
                                <Text fw={700} size="sm">
                                    Registros por horas trabajadas al día
                                </Text>
                                <Text c="dimmed" mb="xs" size="xs">
                                    {fmtInt(bucketChartData.totalPersDia)}{' '}
                                    registros en el rango ·{' '}
                                    {fmtInt(bucketChartData.over12Pers)} líneas
                                    sobre 12 h (
                                    {fmtPct(bucketChartData.over12Pct)})
                                </Text>
                                <GeneralStackedBarChart
                                    categories={bucketChartData.categories}
                                    labels={BUCKETS}
                                    unitLabel="reg."
                                    values={bucketChartData.persValues}
                                />
                            </Paper>
                            <Paper p="sm" radius="sm" withBorder>
                                <Text fw={700} size="sm">
                                    HH por rango de horas registradas
                                </Text>
                                <Text c="dimmed" mb="xs" size="xs">
                                    Rangos por línea de parte diario: menos de 8
                                    h, 8 a 10 h, 10 a 12 h y más de 12 h.
                                </Text>
                                <GeneralStackedBarChart
                                    categories={bucketChartData.categories}
                                    labels={BUCKETS}
                                    unitLabel="HH"
                                    values={bucketChartData.hhValues}
                                />
                            </Paper>
                        </SimpleGrid>
                    </Paper>

                    <Paper p="md" radius="md" withBorder>
                        <Group justify="space-between" mb="sm" wrap="wrap">
                            <Text fw={700} size="md">
                                Reporte de seguimiento del parte diario por
                                proyecto
                            </Text>
                            <Group gap="sm">
                                <Badge color="red" size="xs" variant="dot">
                                    Pendiente
                                </Badge>
                                <Badge color="yellow" size="xs" variant="dot">
                                    Revisar
                                </Badge>
                                <Badge color="green" size="xs" variant="dot">
                                    OK
                                </Badge>
                                <Text c="dimmed" size="xs">
                                    Clic en el CR: ir a Detallado
                                </Text>
                            </Group>
                        </Group>
                        <div className={classes.scrollTable}>
                            <Table
                                fz="xs"
                                highlightOnHover
                                striped
                                withTableBorder
                            >
                                <Table.Thead>
                                    <Table.Tr>
                                        <Table.Th>CR / Proyecto</Table.Th>
                                        {visibleWeeks.map((w) => (
                                            <Table.Th key={w} ta="right">
                                                S{w}
                                            </Table.Th>
                                        ))}
                                        <Table.Th ta="right">Total</Table.Th>
                                    </Table.Tr>
                                </Table.Thead>
                                <Table.Tbody>
                                    {matrixRows.map((row) => (
                                        <Table.Tr key={row.code}>
                                            <Table.Td>
                                                <Button
                                                    p={0}
                                                    size="xs"
                                                    variant="subtle"
                                                    onClick={() =>
                                                        openProjectDetallado(
                                                            row.code,
                                                            row.name,
                                                        )
                                                    }
                                                >
                                                    {row.code} · {row.name}
                                                </Button>
                                            </Table.Td>
                                            {visibleWeeks.map((w) => {
                                                const cell = row.cells.get(w);
                                                return (
                                                    <Table.Td
                                                        key={w}
                                                        ta="right"
                                                    >
                                                        {cell ? (
                                                            <Group
                                                                gap={4}
                                                                justify="flex-end"
                                                                wrap="nowrap"
                                                            >
                                                                <Badge
                                                                    color={
                                                                        cell.status ===
                                                                        'OK'
                                                                            ? 'green'
                                                                            : cell.status ===
                                                                                'Revisar'
                                                                              ? 'yellow'
                                                                              : 'red'
                                                                    }
                                                                    size="xs"
                                                                    variant="dot"
                                                                >
                                                                    {fmtInt(
                                                                        cell.horas,
                                                                    )}
                                                                </Badge>
                                                            </Group>
                                                        ) : (
                                                            '—'
                                                        )}
                                                    </Table.Td>
                                                );
                                            })}
                                            <Table.Td fw={700} ta="right">
                                                {fmtInt(row.totalHoras)}
                                            </Table.Td>
                                        </Table.Tr>
                                    ))}
                                    <Table.Tr>
                                        <Table.Td fw={700}>Total HH</Table.Td>
                                        {visibleWeeks.map((w) => {
                                            const colSum = matrixRows.reduce(
                                                (s, r) =>
                                                    s +
                                                    (r.cells.get(w)?.horas ??
                                                        0),
                                                0,
                                            );
                                            return (
                                                <Table.Td
                                                    key={w}
                                                    fw={700}
                                                    ta="right"
                                                >
                                                    {fmtInt(colSum)}
                                                </Table.Td>
                                            );
                                        })}
                                        <Table.Td fw={700} ta="right">
                                            {fmtInt(kpis.hh)}
                                        </Table.Td>
                                    </Table.Tr>
                                </Table.Tbody>
                            </Table>
                        </div>
                    </Paper>

                    <Paper radius="md" withBorder>
                        <Accordion>
                            <Accordion.Item value="semaforo">
                                <Accordion.Control>
                                    <Text fw={600} size="sm">
                                        ¿Cómo se calcula el semáforo? (propuesta
                                        estándar, valores configurables por
                                        proyecto)
                                    </Text>
                                </Accordion.Control>
                                <Accordion.Panel>
                                    <Stack gap={4}>
                                        <Text size="xs">
                                            • <strong>OK (verde)</strong>:
                                            partes diarios registrados sin
                                            jornadas atípicas (&le; 12 h
                                            promedio por trabajador).
                                        </Text>
                                        <Text size="xs">
                                            • <strong>Revisar (ámbar)</strong>:
                                            promedio mayor a 12 h por trabajador
                                            o cuadrillas con alerta sobre el
                                            umbral configurado.
                                        </Text>
                                        <Text size="xs">
                                            • <strong>Pendiente (rojo)</strong>:
                                            período sin partes registrados para
                                            el proyecto.
                                        </Text>
                                    </Stack>
                                </Accordion.Panel>
                            </Accordion.Item>
                        </Accordion>
                    </Paper>
                </>
            )}
        </div>
    );
};

export default AgentBiOverviewBoard;
