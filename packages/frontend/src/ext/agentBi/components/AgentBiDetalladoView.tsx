import {
    Badge,
    Button,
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
import { IconDownload, IconSettings, IconSparkles } from '@tabler/icons-react';
import { useEffect, useMemo, useState, type FC } from 'react';
import {
    deleteRemoteViewConfig,
    fetchRemoteViewConfig,
    saveRemoteViewConfig,
} from '../api';
import { useGoldProjectUuid } from '../hooks/useGoldProjectUuid';
import classes from './AgentBiDetalladoView.module.css';
import {
    ObrerasStackedBarChart,
    ObrerasTrendLineChart,
    ObrerasWaterfallChart,
    RefaseoComboChart,
    SpecialtyHoursBarChart,
    WeeklyStatusBarChart,
} from './DetalladoCharts';
import { DetalladoConfigModal } from './DetalladoConfigModal';
import {
    loadDetalladoConfig,
    resetDetalladoConfig,
    saveDetalladoConfig,
    type DetalladoGoldConfig,
} from './detalladoConfigSchema';
import {
    loadDetalladoBlock1Summary,
    loadDetalladoBlock1Weekly,
    loadDetalladoCrewRows,
    loadDetalladoGoldDataset,
    loadDetalladoScopedAnalytics,
    type DetalladoBlock1Summary,
    type DetalladoBlock1WeekBar,
    type DetalladoCrewRow,
    type DetalladoGoldDataset,
    type DetalladoScopedAnalytics,
    type DetalladoWeekObreras,
} from './detalladoDataAdapter';
import {
    ONLY_WORKERS_FILTER_VALUE,
    resolveNonWorkerExcludeValues,
} from './goldQueryFilters';

type Props = {
    projectUuid: string;
    explaining: boolean;
    onExplainSummary: (summaryPrompt: string) => void;
    onBackToGeneral: () => void;
    onContextChange?: (ctx: {
        exploreName: string;
        rows: Array<Record<string, unknown>>;
        title: string;
    }) => void;
};

const fmtInt = (n: number) =>
    Math.round(n).toLocaleString('es-PE', { maximumFractionDigits: 0 });
const fmtDec = (n: number, d = 1) =>
    n.toLocaleString('es-PE', {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
    });

/**
 * 3-block Detallado view (Block 1: Detalle por cuadrillas, Block 2: HH obreras,
 * Block 3: Refaseo de HH) fed from the active warehouse explore via configurable mapping (#47).
 */
export const AgentBiDetalladoView: FC<Props> = ({
    projectUuid,
    explaining,
    onExplainSummary,
    onBackToGeneral,
    onContextChange,
}) => {
    const [config, setConfig] = useState<DetalladoGoldConfig>(() =>
        loadDetalladoConfig(projectUuid),
    );
    const { explores, goldProjectUuid, preset } = useGoldProjectUuid(
        projectUuid,
        config.sourceProjectUuid,
    );
    const stableExplores = useMemo(() => explores ?? [], [explores]);
    const [configOpen, setConfigOpen] = useState(false);
    const [loading, setLoading] = useState(true);
    const [dataset, setDataset] = useState<DetalladoGoldDataset | null>(null);
    const [scopedCrews, setScopedCrews] = useState<DetalladoCrewRow[] | null>(
        null,
    );
    const [b1Summary, setB1Summary] = useState<DetalladoBlock1Summary | null>(
        null,
    );
    const [b1Weekly, setB1Weekly] = useState<DetalladoBlock1WeekBar[] | null>(
        null,
    );
    const [scopedAnalytics, setScopedAnalytics] =
        useState<DetalladoScopedAnalytics | null>(null);

    const [selectedCr, setSelectedCr] = useState<string>('');
    const [b1Status, setB1Status] = useState<string>('');
    const [b1Esp, setB1Esp] = useState<string>('');
    const [categoryFilter, setCategoryFilter] = useState<string>('');
    const [b1Search, setB1Search] = useState<string>('');
    const [weekFrom, setWeekFrom] = useState<number | null>(null);
    const [weekTo, setWeekTo] = useState<number | null>(null);

    useEffect(() => {
        const next = loadDetalladoConfig(projectUuid, preset?.detallado);
        setConfig((prev) =>
            JSON.stringify(prev) === JSON.stringify(next) ? prev : next,
        );
        let cancelled = false;
        void fetchRemoteViewConfig<Partial<DetalladoGoldConfig>>(
            projectUuid,
            'detallado',
        ).then((remote) => {
            if (cancelled || !remote) return;
            const merged: DetalladoGoldConfig = {
                ...next,
                ...remote,
                classification: {
                    ...next.classification,
                    ...(remote.classification ?? {}),
                },
                fields: {
                    ...next.fields,
                    ...(remote.fields ?? {}),
                },
                thresholds: {
                    ...next.thresholds,
                    ...(remote.thresholds ?? {}),
                },
            };
            setConfig(merged);
        });
        return () => {
            cancelled = true;
        };
    }, [preset?.detallado, projectUuid]);

    useEffect(() => {
        if (stableExplores.length === 0) return;
        let cancelled = false;
        setLoading(true);
        void loadDetalladoGoldDataset(goldProjectUuid, stableExplores, config)
            .then((res) => {
                if (cancelled) return;
                setDataset(res);
                if (res.projects.length === 1) {
                    setSelectedCr((cur) => cur || res.projects[0].code);
                }
                if (res.weeks.length > 0) {
                    setWeekTo(res.weeks[res.weeks.length - 1]);
                    setWeekFrom(res.weeks[Math.max(0, res.weeks.length - 8)]);
                }
            })
            .catch(() => {
                // Keep empty dataset fallback rather than spinning forever
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [config, goldProjectUuid, stableExplores]);

    const weeks = useMemo(() => dataset?.weeks ?? [], [dataset?.weeks]);
    const w0 = weekFrom ?? weeks[0] ?? 0;
    const w1 = weekTo ?? weeks[weeks.length - 1] ?? 999;

    const activeExplore = useMemo(
        () =>
            config.exploreName
                ? stableExplores.find((e) => e.name === config.exploreName)
                : undefined,
        [config.exploreName, stableExplores],
    );

    const isFullWeekRange =
        weeks.length > 0 && w0 === weeks[0] && w1 === weeks[weeks.length - 1];

    const nonWorkerExclude = useMemo(
        () =>
            resolveNonWorkerExcludeValues(
                dataset?.categories ?? [],
                config.classification.otrosKeywords,
            ),
        [config.classification.otrosKeywords, dataset?.categories],
    );

    const categoryScope = useMemo(
        () => ({
            categoriaObrero: categoryFilter || undefined,
            categoriaObreroExclude:
                categoryFilter === ONLY_WORKERS_FILTER_VALUE
                    ? nonWorkerExclude
                    : undefined,
        }),
        [categoryFilter, nonWorkerExclude],
    );

    useEffect(() => {
        if (!activeExplore || weeks.length === 0) return;
        if (isFullWeekRange && !categoryFilter) {
            setScopedCrews(null);
            return;
        }
        let cancelled = false;
        void loadDetalladoCrewRows(goldProjectUuid, activeExplore, config, {
            ...categoryScope,
            proyectoCode: selectedCr || undefined,
            weekRange: [w0, w1],
        }).then((rows) => {
            if (!cancelled) setScopedCrews(rows);
        });
        return () => {
            cancelled = true;
        };
    }, [
        activeExplore,
        categoryFilter,
        categoryScope,
        config,
        goldProjectUuid,
        isFullWeekRange,
        selectedCr,
        w0,
        w1,
        weeks.length,
    ]);

    useEffect(() => {
        if (!activeExplore || weeks.length === 0) return;
        if (!b1Esp && !categoryFilter) {
            setScopedAnalytics(null);
            return;
        }
        let cancelled = false;
        void loadDetalladoScopedAnalytics(
            goldProjectUuid,
            activeExplore,
            config,
            {
                ...categoryScope,
                disciplina: b1Esp || undefined,
            },
        ).then((res) => {
            if (!cancelled) setScopedAnalytics(res);
        });
        return () => {
            cancelled = true;
        };
    }, [
        activeExplore,
        b1Esp,
        categoryFilter,
        categoryScope,
        config,
        goldProjectUuid,
        weeks.length,
    ]);

    const selectedProject = useMemo(
        () =>
            (dataset?.projects ?? []).find((p) => p.code === selectedCr) ??
            null,
        [dataset, selectedCr],
    );

    // Block 1 computations
    const projectCrews = useMemo(() => {
        const all = scopedCrews ?? dataset?.crews ?? [];
        return selectedCr
            ? all.filter((c) => c.proyectoCode === selectedCr)
            : all;
    }, [dataset?.crews, scopedCrews, selectedCr]);

    const specialties = useMemo(
        () => Array.from(new Set(projectCrews.map((c) => c.disciplina))).sort(),
        [projectCrews],
    );

    const filteredCrews = useMemo(
        () =>
            projectCrews.filter(
                (c) =>
                    (!b1Status || c.status === b1Status) &&
                    (!b1Esp || c.disciplina === b1Esp) &&
                    (!b1Search ||
                        `${c.cuadrilla} ${c.disciplina}`
                            .toLowerCase()
                            .includes(b1Search.toLowerCase())),
            ),
        [b1Esp, b1Search, b1Status, projectCrews],
    );

    const hasClientCrewFilter = Boolean(b1Status || b1Search.trim());

    useEffect(() => {
        if (!activeExplore || weeks.length === 0) {
            setB1Summary(null);
            setB1Weekly(null);
            return;
        }
        if (hasClientCrewFilter && filteredCrews.length === 0) {
            setB1Summary({ horas: 0, empleados: 0, partes: 0 });
            setB1Weekly([]);
            return;
        }
        const cuadrillas = hasClientCrewFilter
            ? Array.from(new Set(filteredCrews.map((c) => c.cuadrilla)))
            : undefined;
        const scope = {
            ...categoryScope,
            cuadrillas,
            disciplina: b1Esp || undefined,
            proyectoCode: selectedCr || undefined,
            weekRange: [w0, w1] as [number, number],
        };
        let cancelled = false;
        void Promise.all([
            loadDetalladoBlock1Summary(
                goldProjectUuid,
                activeExplore,
                config,
                scope,
            ),
            loadDetalladoBlock1Weekly(
                goldProjectUuid,
                activeExplore,
                config,
                scope,
            ),
        ]).then(([summary, weekly]) => {
            if (!cancelled) {
                setB1Summary(summary);
                setB1Weekly(weekly);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [
        activeExplore,
        b1Esp,
        categoryScope,
        config,
        filteredCrews,
        goldProjectUuid,
        hasClientCrewFilter,
        selectedCr,
        w0,
        w1,
        weeks.length,
    ]);

    const b1Totals = useMemo(() => {
        const horas =
            b1Summary?.horas ?? filteredCrews.reduce((s, r) => s + r.horas, 0);
        const empleados =
            b1Summary?.empleados ??
            (!b1Esp &&
            !hasClientCrewFilter &&
            isFullWeekRange &&
            selectedProject
                ? selectedProject.empleados
                : 0);
        const partes =
            b1Summary?.partes ??
            (!b1Esp &&
            !hasClientCrewFilter &&
            isFullWeekRange &&
            selectedProject
                ? selectedProject.partes
                : 0);
        const alertas = filteredCrews.filter(
            (r) => r.status === 'Revisar',
        ).length;
        return { horas, empleados, partes, alertas };
    }, [
        b1Esp,
        b1Summary,
        filteredCrews,
        hasClientCrewFilter,
        isFullWeekRange,
        selectedProject,
    ]);

    const specialtyChartItems = useMemo(() => {
        const map = new Map<string, number>();
        filteredCrews.forEach((c) =>
            map.set(c.disciplina, (map.get(c.disciplina) ?? 0) + c.horas),
        );
        return Array.from(map.entries())
            .map(([name, horas]) => ({ name, horas }))
            .sort((a, b) => b.horas - a.horas)
            .slice(0, 8);
    }, [filteredCrews]);

    // Block 2 computations (HH obreras)
    const obrerasWeekly = useMemo<DetalladoWeekObreras[]>(() => {
        const map = new Map<number, DetalladoWeekObreras>();
        const source =
            b1Esp || categoryFilter
                ? (scopedAnalytics?.obrerasByWeek ?? dataset?.obrerasByWeek)
                : dataset?.obrerasByWeek;
        for (const r of source ?? []) {
            if (r.semanaNum < w0 || r.semanaNum > w1) continue;
            if (selectedCr && r.proyectoCode !== selectedCr) continue;
            const cur = map.get(r.semanaNum) ?? {
                semanaNum: r.semanaNum,
                semanaLabel: r.semanaLabel,
                tot: 0,
                directos: 0,
                indirectos: 0,
                campamento: 0,
                adicional: 0,
                standBy: 0,
                otros: 0,
            };
            cur.tot += r.tot;
            cur.directos += r.directos;
            cur.indirectos += r.indirectos;
            cur.campamento += r.campamento;
            cur.adicional += r.adicional;
            cur.standBy += r.standBy;
            cur.otros += r.otros;
            map.set(r.semanaNum, cur);
        }
        return Array.from(map.values()).sort(
            (a, b) => a.semanaNum - b.semanaNum,
        );
    }, [b1Esp, categoryFilter, dataset, scopedAnalytics, selectedCr, w0, w1]);

    const obrerasTotals = useMemo(() => {
        const s = obrerasWeekly.reduce(
            (acc, w) => ({
                tot: acc.tot + w.tot,
                directos: acc.directos + w.directos,
                indirectos: acc.indirectos + w.indirectos,
                campamento: acc.campamento + w.campamento,
                adicional: acc.adicional + w.adicional,
                standBy: acc.standBy + w.standBy,
                otros: acc.otros + w.otros,
            }),
            {
                tot: 0,
                directos: 0,
                indirectos: 0,
                campamento: 0,
                adicional: 0,
                standBy: 0,
                otros: 0,
            },
        );
        const noDirectas = Math.max(0, s.tot - s.directos);
        const cats = [
            {
                label: 'Indirectos y soporte',
                value: s.indirectos,
                color: '#d9822b',
            },
            { label: 'Campamento', value: s.campamento, color: '#c08a1e' },
            { label: 'Adicional', value: s.adicional, color: '#7a8a99' },
            { label: 'Stand by', value: s.standBy, color: '#c0413f' },
            { label: 'Otros', value: s.otros, color: '#b4c0cc' },
        ].sort((a, b) => b.value - a.value);
        return {
            ...s,
            noDirectas,
            cats,
            nWeeks: Math.max(1, obrerasWeekly.length),
        };
    }, [obrerasWeekly]);

    // Block 3 computations (Refaseo de HH)
    const refaseoData = useMemo(() => {
        const source =
            b1Esp || categoryFilter
                ? (scopedAnalytics?.transitions ?? dataset?.transitions)
                : dataset?.transitions;
        const rows = (source ?? []).filter(
            (t) =>
                t.semanaNum >= w0 &&
                t.semanaNum <= w1 &&
                (!selectedCr || t.proyectoCode === selectedCr),
        );
        let tot = 0;
        let hhRef = 0;
        let hhMismoTipo = 0;
        let hhCambioTipo = 0;
        let outDir = 0;
        let inDir = 0;
        let campoDir = 0;
        let finalDir = 0;

        const flow: Record<string, Record<string, number>> = {
            Directo: { Directo: 0, 'Indirecto/Otros': 0, 'Stand by': 0 },
            'Indirecto/Otros': {
                Directo: 0,
                'Indirecto/Otros': 0,
                'Stand by': 0,
            },
            'Stand by': { Directo: 0, 'Indirecto/Otros': 0, 'Stand by': 0 },
        };

        const weekMap = new Map<
            number,
            {
                semanaLabel: string;
                tot: number;
                hhMismoTipo: number;
                hhCambioTipo: number;
            }
        >();
        const pairMap = new Map<
            string,
            {
                origen: string;
                final: string;
                tipo: string;
                cambiaTipo: boolean;
                horas: number;
            }
        >();
        const crewMap = new Map<
            string,
            { cuadrilla: string; horas: number; refHoras: number }
        >();

        for (const r of rows) {
            tot += r.horas;
            if (r.tipoOrigen === 'Directo') campoDir += r.horas;
            if (r.tipoFinal === 'Directo') finalDir += r.horas;
            flow[r.tipoOrigen][r.tipoFinal] += r.horas;

            const wm = weekMap.get(r.semanaNum) ?? {
                semanaLabel: `S${String(r.semanaNum).padStart(2, '0')}`,
                tot: 0,
                hhMismoTipo: 0,
                hhCambioTipo: 0,
            };
            wm.tot += r.horas;

            const cm = crewMap.get(r.cuadrilla) ?? {
                cuadrilla: r.cuadrilla,
                horas: 0,
                refHoras: 0,
            };
            cm.horas += r.horas;

            if (r.refaseado) {
                hhRef += r.horas;
                cm.refHoras += r.horas;
                const cambiaTipo = r.tipoOrigen !== r.tipoFinal;
                if (cambiaTipo) {
                    hhCambioTipo += r.horas;
                    wm.hhCambioTipo += r.horas;
                } else {
                    hhMismoTipo += r.horas;
                    wm.hhMismoTipo += r.horas;
                }
                if (r.tipoOrigen === 'Directo' && r.tipoFinal !== 'Directo') {
                    outDir += r.horas;
                }
                if (r.tipoOrigen !== 'Directo' && r.tipoFinal === 'Directo') {
                    inDir += r.horas;
                }
                const pk = `${r.faseOrigen}→${r.faseFinal}`;
                const pm = pairMap.get(pk) ?? {
                    origen: r.faseOrigen,
                    final: r.faseFinal,
                    tipo: `${r.tipoOrigen} → ${r.tipoFinal}`,
                    cambiaTipo,
                    horas: 0,
                };
                pm.horas += r.horas;
                pairMap.set(pk, pm);
            }
            weekMap.set(r.semanaNum, wm);
            crewMap.set(r.cuadrilla, cm);
        }

        const weeklySeries = Array.from(weekMap.entries())
            .sort((a, b) => a[0] - b[0])
            .map(([, w]) => ({
                semanaLabel: w.semanaLabel,
                hhMismoTipo: w.hhMismoTipo,
                hhCambioTipo: w.hhCambioTipo,
                pctRefaseado:
                    w.tot > 0
                        ? ((w.hhMismoTipo + w.hhCambioTipo) / w.tot) * 100
                        : 0,
            }));

        const topTransitions = Array.from(pairMap.values())
            .sort((a, b) => b.horas - a.horas)
            .slice(0, 15);

        const topCrews = Array.from(crewMap.values())
            .filter((c) => c.horas >= config.thresholds.minHhCuadrilla)
            .sort(
                (a, b) =>
                    (b.horas > 0 ? b.refHoras / b.horas : 0) -
                    (a.horas > 0 ? a.refHoras / a.horas : 0),
            )
            .slice(0, 15);

        return {
            tot,
            hhRef,
            pctRef: tot > 0 ? (hhRef / tot) * 100 : 0,
            hhMismoTipo,
            hhCambioTipo,
            netOut: outDir - inDir,
            campoDir,
            finalDir,
            flow,
            weeklySeries,
            topTransitions,
            topCrews,
        };
    }, [
        b1Esp,
        categoryFilter,
        config.thresholds.minHhCuadrilla,
        dataset,
        scopedAnalytics,
        selectedCr,
        w0,
        w1,
    ]);

    useEffect(() => {
        if (!onContextChange || !dataset) return;
        const label = selectedCr || 'Portafolio (Todos los CR)';
        const rows: Array<Record<string, unknown>> = [
            {
                bloque: '1_Detalle_por_cuadrillas',
                proyecto: label,
                partes_diarios: Math.round(b1Totals.partes),
                hh_totales: Math.round(b1Totals.horas),
                trabajadores: Math.round(b1Totals.empleados),
                cuadrillas_alerta: b1Totals.alertas,
            },
            {
                bloque: '2_HH_obreras',
                periodo: `S${w0}-S${w1}`,
                hh_obreras: Math.round(obrerasTotals.tot),
                hh_directas: Math.round(obrerasTotals.directos),
                pct_directas:
                    obrerasTotals.tot > 0
                        ? Number(
                              (
                                  (obrerasTotals.directos / obrerasTotals.tot) *
                                  100
                              ).toFixed(1),
                          )
                        : 0,
                hh_no_directas: Math.round(obrerasTotals.noDirectas),
            },
            {
                bloque: '3_Refaseo_HH',
                periodo: `S${w0}-S${w1}`,
                pct_refaseado: Number(refaseoData.pctRef.toFixed(1)),
                hh_refaseadas: Math.round(refaseoData.hhRef),
                salida_neta_directas: Math.round(refaseoData.netOut),
            },
            ...filteredCrews.slice(0, 5).map((c) => ({
                bloque: 'Top_cuadrilla',
                cuadrilla: c.cuadrilla,
                especialidad: c.disciplina,
                horas: Math.round(c.horas),
                estado: c.status,
            })),
            ...refaseoData.topTransitions.slice(0, 5).map((tr) => ({
                bloque: 'Top_refaseo',
                fase_origen: tr.origen,
                fase_final: tr.final,
                horas: Math.round(tr.horas),
                tipo: tr.tipo,
            })),
        ];
        onContextChange({
            exploreName: config.exploreName,
            rows,
            title: `Detallado · ${label} (S${w0}-S${w1})`,
        });
    }, [
        b1Totals,
        config.exploreName,
        dataset,
        filteredCrews,
        obrerasTotals,
        onContextChange,
        refaseoData,
        selectedCr,
        w0,
        w1,
    ]);

    const downloadCsv = () => {
        const header =
            'Proyecto,Disciplina,Cuadrilla,Partes,Empleados,Horas,Estado\n';
        const lines = filteredCrews.map(
            (r) =>
                `"${r.proyectoCode}","${r.disciplina}","${r.cuadrilla}",${r.partes},${r.empleados},${r.horas.toFixed(1)},${r.status}`,
        );
        const blob = new Blob([header + lines.join('\n')], {
            type: 'text/csv;charset=utf-8;',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `detallado-cuadrillas-${selectedCr || 'portafolio'}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const pctDirectas =
        obrerasTotals.tot > 0
            ? (obrerasTotals.directos / obrerasTotals.tot) * 100
            : 0;
    const pctNoDirectas =
        obrerasTotals.tot > 0
            ? (obrerasTotals.noDirectas / obrerasTotals.tot) * 100
            : 0;

    return (
        <div className={classes.shell} data-testid="agent-bi-focused-view">
            {/* Cabecera oscura + selector CR + botón Configurar Gold */}
            <div className={classes.darkHeader}>
                <div>
                    <Text className={classes.darkTitle}>
                        {selectedProject
                            ? `${selectedProject.code} · ${selectedProject.name}`
                            : 'Vista portafolio · Detalle de HH'}
                    </Text>
                    <Text className={classes.darkSubtitle}>
                        Fuente en vivo: gold (ClickHouse) · Explore{' '}
                        {config.exploreName} · {weeks.length} semanas
                    </Text>
                </div>
                <Group gap="xs" wrap="wrap">
                    <Select
                        aria-label="Seleccionar CR"
                        data={[
                            { value: '', label: 'Portafolio (Todos los CR)' },
                            ...(dataset?.projects ?? []).map((p) => ({
                                value: p.code,
                                label: `${p.code} · ${p.name}`,
                            })),
                        ]}
                        size="xs"
                        className={classes.crSelect}
                        value={selectedCr}
                        onChange={(v) => setSelectedCr(v ?? '')}
                    />
                    <Button
                        color="orange"
                        leftSection={<IconSettings size={14} />}
                        size="xs"
                        variant="light"
                        onClick={() => setConfigOpen(true)}
                    >
                        Configurar Gold
                    </Button>
                    <Button
                        color="indigo"
                        leftSection={<IconSparkles size={14} />}
                        loading={explaining}
                        size="xs"
                        onClick={() =>
                            onExplainSummary(
                                `Resume la vista Detallado (${selectedCr || 'Portafolio'}): HH obreras (${fmtInt(obrerasTotals.tot)} HH, ${fmtDec(pctDirectas)}% directas) y refaseo (${fmtDec(refaseoData.pctRef)}%, ${fmtInt(refaseoData.hhRef)} HH).`,
                            )
                        }
                    >
                        Explicar con IA
                    </Button>
                    <Button
                        color="gray"
                        size="xs"
                        variant="outline"
                        onClick={onBackToGeneral}
                    >
                        Ir a General
                    </Button>
                </Group>
            </div>

            {/* Navegación rápida 1 · 2 · 3 */}
            <div className={classes.blockNav}>
                <Button
                    component="a"
                    href="#det-b1"
                    size="xs"
                    variant="default"
                >
                    1 · Detalle por cuadrillas
                </Button>
                <Button
                    component="a"
                    href="#det-b2"
                    size="xs"
                    variant="default"
                >
                    2 · HH obreras
                </Button>
                <Button
                    component="a"
                    href="#det-b3"
                    size="xs"
                    variant="default"
                >
                    3 · Refaseo de HH
                </Button>
            </div>

            {loading && !dataset ? (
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
                    {/* BLOQUE 1: DETALLE POR CUADRILLAS */}
                    <Paper id="det-b1" p="md" radius="md" withBorder>
                        <div className={classes.blockHeader}>
                            <Group gap={4}>
                                <span className={classes.blockNum}>1</span>
                                <Text fw={700} size="md">
                                    Detalle por cuadrillas
                                </Text>
                            </Group>
                            <Text c="dimmed" size="xs">
                                Partes diarios por cuadrilla y especialidad ·
                                fuente: ClickHouse {config.exploreName}
                            </Text>
                        </div>

                        {!selectedCr ? (
                            <Stack gap="xs">
                                <Text fw={600} size="sm">
                                    Selecciona un CR para ver sus partes diarios
                                    por cuadrilla
                                </Text>
                                <Text c="dimmed" size="xs">
                                    El detalle por cuadrillas es una vista de
                                    proyecto. Los bloques 2 y 3 muestran abajo
                                    el consolidado del portafolio.
                                </Text>
                                <div className={classes.pickGrid}>
                                    {(dataset?.projects ?? []).map((p) => (
                                        <Paper
                                            key={p.code}
                                            p="sm"
                                            radius="sm"
                                            className={classes.pickCard}
                                            withBorder
                                            onClick={() =>
                                                setSelectedCr(p.code)
                                            }
                                        >
                                            <Group justify="space-between">
                                                <Text fw={700} size="xs">
                                                    {p.code}
                                                </Text>
                                                <Badge
                                                    color={
                                                        p.status === 'OK'
                                                            ? 'green'
                                                            : 'yellow'
                                                    }
                                                    size="xs"
                                                >
                                                    {p.status}
                                                </Badge>
                                            </Group>
                                            <Text lineClamp={1} size="xs">
                                                {p.name}
                                            </Text>
                                            <Text c="dimmed" mt={4} size="xs">
                                                {fmtInt(p.partes)} partes ·{' '}
                                                {fmtInt(p.horas)} HH ·{' '}
                                                {fmtInt(p.empleados)} pers.
                                            </Text>
                                        </Paper>
                                    ))}
                                </div>
                            </Stack>
                        ) : (
                            <Stack gap="sm">
                                <Group justify="space-between" wrap="wrap">
                                    <Group gap="xs" wrap="wrap">
                                        <SegmentedControl
                                            data={[
                                                { label: 'Todos', value: '' },
                                                { label: 'OK', value: 'OK' },
                                                {
                                                    label: 'Revisar',
                                                    value: 'Revisar',
                                                },
                                            ]}
                                            size="xs"
                                            value={b1Status}
                                            onChange={setB1Status}
                                        />
                                        <Select
                                            data={[
                                                {
                                                    value: '',
                                                    label: 'Todas las especialidades',
                                                },
                                                ...specialties.map((s) => ({
                                                    value: s,
                                                    label: s,
                                                })),
                                            ]}
                                            size="xs"
                                            value={b1Esp}
                                            onChange={(v) => setB1Esp(v ?? '')}
                                        />
                                        <TextInput
                                            placeholder="Buscar cuadrilla..."
                                            size="xs"
                                            value={b1Search}
                                            onChange={(e) =>
                                                setB1Search(
                                                    e.currentTarget.value,
                                                )
                                            }
                                        />
                                    </Group>
                                    <Button
                                        leftSection={<IconDownload size={14} />}
                                        size="xs"
                                        variant="default"
                                        onClick={downloadCsv}
                                    >
                                        Descargar CSV
                                    </Button>
                                </Group>

                                <div className={classes.kpiGrid}>
                                    <div
                                        className={`${classes.kpiCard} ${classes.kpiInfo}`}
                                    >
                                        <Text c="dimmed" size="xs">
                                            N° partes diarios
                                        </Text>
                                        <Text fw={700} size="lg">
                                            {fmtInt(b1Totals.partes)}
                                        </Text>
                                    </div>
                                    <div
                                        className={`${classes.kpiCard} ${classes.kpiInfo}`}
                                    >
                                        <Text c="dimmed" size="xs">
                                            HH Totales
                                        </Text>
                                        <Text fw={700} size="lg">
                                            {fmtInt(b1Totals.horas)}
                                        </Text>
                                    </div>
                                    <div
                                        className={`${classes.kpiCard} ${classes.kpiOk}`}
                                    >
                                        <Text c="dimmed" size="xs">
                                            Trabajadores distintos
                                        </Text>
                                        <Text fw={700} size="lg">
                                            {fmtInt(b1Totals.empleados)}
                                        </Text>
                                    </div>
                                    <div
                                        className={`${classes.kpiCard} ${b1Totals.alertas > 0 ? classes.kpiWarn : classes.kpiOk}`}
                                    >
                                        <Text c="dimmed" size="xs">
                                            Cuadrillas con alerta
                                        </Text>
                                        <Text fw={700} size="lg">
                                            {fmtInt(b1Totals.alertas)}
                                        </Text>
                                    </div>
                                </div>

                                <div className={classes.scrollBox}>
                                    <Table highlightOnHover striped>
                                        <Table.Thead>
                                            <Table.Tr>
                                                <Table.Th>Cuadrilla</Table.Th>
                                                <Table.Th>
                                                    Especialidad
                                                </Table.Th>
                                                <Table.Th>Partes</Table.Th>
                                                <Table.Th>
                                                    Trabajadores
                                                </Table.Th>
                                                <Table.Th>Tot. Horas</Table.Th>
                                                <Table.Th>Estado</Table.Th>
                                            </Table.Tr>
                                        </Table.Thead>
                                        <Table.Tbody>
                                            {filteredCrews
                                                .slice(0, 30)
                                                .map((row) => (
                                                    <Table.Tr
                                                        key={`${row.proyectoCode}-${row.cuadrilla}-${row.disciplina}`}
                                                    >
                                                        <Table.Td>
                                                            {row.cuadrilla}
                                                        </Table.Td>
                                                        <Table.Td>
                                                            {row.disciplina}
                                                        </Table.Td>
                                                        <Table.Td>
                                                            {fmtInt(row.partes)}
                                                        </Table.Td>
                                                        <Table.Td>
                                                            {fmtInt(
                                                                row.empleados,
                                                            )}
                                                        </Table.Td>
                                                        <Table.Td>
                                                            {fmtInt(row.horas)}
                                                        </Table.Td>
                                                        <Table.Td>
                                                            <Badge
                                                                color={
                                                                    row.status ===
                                                                    'OK'
                                                                        ? 'green'
                                                                        : 'yellow'
                                                                }
                                                                size="xs"
                                                            >
                                                                {row.status}
                                                            </Badge>
                                                        </Table.Td>
                                                    </Table.Tr>
                                                ))}
                                        </Table.Tbody>
                                    </Table>
                                </div>
                                <Text c="dimmed" size="xs">
                                    Mostrando{' '}
                                    {Math.min(30, filteredCrews.length)} de{' '}
                                    {filteredCrews.length} cuadrillas en S
                                    {String(w0).padStart(2, '0')}–S
                                    {String(w1).padStart(2, '0')} · Descargar
                                    CSV para ver el listado completo.
                                </Text>

                                <SimpleGrid cols={{ base: 1, md: 2 }}>
                                    <Paper p="sm" withBorder>
                                        <Text fw={600} mb="xs" size="sm">
                                            HH por especialidad
                                        </Text>
                                        <SpecialtyHoursBarChart
                                            items={specialtyChartItems}
                                        />
                                    </Paper>
                                    <Paper p="sm" withBorder>
                                        <Text fw={600} mb="xs" size="sm">
                                            HH del proyecto · últimas semanas
                                        </Text>
                                        <WeeklyStatusBarChart
                                            weeks={
                                                b1Weekly ??
                                                obrerasWeekly.map((w) => ({
                                                    label: w.semanaLabel,
                                                    horas: w.tot,
                                                    status:
                                                        w.tot > 0 &&
                                                        w.directos / w.tot < 0.6
                                                            ? 'Revisar'
                                                            : 'OK',
                                                }))
                                            }
                                        />
                                    </Paper>
                                </SimpleGrid>
                            </Stack>
                        )}
                    </Paper>

                    {/* SELECTOR DE PERÍODO Y CATEGORÍA PARA BLOQUES 1, 2 Y 3 */}
                    <Paper p="sm" radius="md" withBorder>
                        <Group gap="sm" wrap="wrap">
                            <Text fw={700} size="xs">
                                Alcance global (Bloques 1, 2 y 3):
                            </Text>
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
                                data={specialties.map((s) => ({
                                    value: s,
                                    label: s,
                                }))}
                                placeholder="Todas las disciplinas"
                                size="xs"
                                value={b1Esp || null}
                                onChange={(v) => setB1Esp(v ?? '')}
                            />
                            <Select
                                data={weeks.map((w) => ({
                                    value: String(w),
                                    label: `S${String(w).padStart(2, '0')}`,
                                }))}
                                label="Semana desde"
                                size="xs"
                                className={classes.weekSelect}
                                value={String(w0)}
                                onChange={(v) =>
                                    setWeekFrom(v ? Number(v) : null)
                                }
                            />
                            <Select
                                data={weeks.map((w) => ({
                                    value: String(w),
                                    label: `S${String(w).padStart(2, '0')}`,
                                }))}
                                label="hasta"
                                size="xs"
                                className={classes.weekSelect}
                                value={String(w1)}
                                onChange={(v) =>
                                    setWeekTo(v ? Number(v) : null)
                                }
                            />
                            <Button
                                size="xs"
                                variant="default"
                                onClick={() => {
                                    if (weeks.length > 0) {
                                        setWeekTo(weeks[weeks.length - 1]);
                                        setWeekFrom(
                                            weeks[
                                                Math.max(0, weeks.length - 4)
                                            ],
                                        );
                                    }
                                }}
                            >
                                Últimas 4
                            </Button>
                            <Button
                                size="xs"
                                variant="default"
                                onClick={() => {
                                    if (weeks.length > 0) {
                                        setWeekTo(weeks[weeks.length - 1]);
                                        setWeekFrom(
                                            weeks[
                                                Math.max(0, weeks.length - 8)
                                            ],
                                        );
                                    }
                                }}
                            >
                                Últimas 8
                            </Button>
                            <Button
                                size="xs"
                                variant="default"
                                onClick={() => {
                                    if (weeks.length > 0) {
                                        setWeekFrom(weeks[0]);
                                        setWeekTo(weeks[weeks.length - 1]);
                                    }
                                }}
                            >
                                Todas
                            </Button>
                        </Group>
                    </Paper>

                    {/* BLOQUE 2: HH OBRERAS */}
                    <Paper id="det-b2" p="md" radius="md" withBorder>
                        <div className={classes.blockHeader}>
                            <Group gap={4}>
                                <span className={classes.blockNum}>2</span>
                                <Text fw={700} size="md">
                                    HH obreras
                                </Text>
                            </Group>
                            <Text c="dimmed" size="xs">
                                Clasificación final de las HH obreras tareadas
                            </Text>
                        </div>

                        <Text mb="sm" size="sm">
                            {selectedCr || 'El portafolio'} tareó{' '}
                            <b>{fmtInt(obrerasTotals.tot)} HH obreras</b> entre
                            S{String(w0).padStart(2, '0')} y S
                            {String(w1).padStart(2, '0')};{' '}
                            <b>{fmtDec(pctDirectas, 0)} %</b> fueron directas y{' '}
                            {fmtDec(pctNoDirectas, 0)} % no directas.
                        </Text>

                        <div className={classes.kpiGrid}>
                            <div
                                className={`${classes.kpiCard} ${classes.kpiInfo}`}
                            >
                                <Text c="dimmed" size="xs">
                                    HH OBRERAS TAREADAS
                                </Text>
                                <Text fw={700} size="lg">
                                    {fmtInt(obrerasTotals.tot)}
                                </Text>
                                <Text c="dimmed" size="xs">
                                    {fmtInt(
                                        obrerasTotals.tot /
                                            obrerasTotals.nWeeks,
                                    )}{' '}
                                    por semana
                                </Text>
                            </div>
                            <div
                                className={`${classes.kpiCard} ${classes.kpiInfo}`}
                            >
                                <Text c="dimmed" size="xs">
                                    HH DIRECTAS
                                </Text>
                                <Text fw={700} size="lg">
                                    {fmtInt(obrerasTotals.directos)}
                                </Text>
                                <Text c="dimmed" size="xs">
                                    {fmtDec(pctDirectas)} % del total
                                </Text>
                            </div>
                            <div
                                className={`${classes.kpiCard} ${classes.kpiInfo}`}
                            >
                                <Text c="dimmed" size="xs">
                                    % DE HH DIRECTAS
                                </Text>
                                <Text fw={700} size="lg">
                                    {fmtDec(pctDirectas)} %
                                </Text>
                                <Text c="dimmed" size="xs">
                                    HH directas ÷ HH obreras
                                </Text>
                            </div>
                            <div
                                className={`${classes.kpiCard} ${classes.kpiInfo}`}
                            >
                                <Text c="dimmed" size="xs">
                                    MAYOR CATEGORÍA NO DIRECTA
                                </Text>
                                <Text fw={700} size="sm">
                                    {obrerasTotals.cats[0]?.label ?? '—'}
                                </Text>
                                <Text c="dimmed" size="xs">
                                    {fmtInt(obrerasTotals.cats[0]?.value ?? 0)}{' '}
                                    HH en el período
                                </Text>
                            </div>
                            <div
                                className={`${classes.kpiCard} ${classes.kpiWarn}`}
                            >
                                <Text c="dimmed" size="xs">
                                    HH NO DIRECTAS
                                </Text>
                                <Text fw={700} size="lg">
                                    {fmtInt(obrerasTotals.noDirectas)}
                                </Text>
                                <Text c="dimmed" size="xs">
                                    {fmtDec(pctNoDirectas)} % no directas
                                </Text>
                            </div>
                        </div>

                        <SimpleGrid cols={{ base: 1, md: 2 }} mt="md">
                            <Paper p="sm" withBorder>
                                <Text fw={600} size="sm">
                                    De las HH obreras tareadas a las HH directas
                                </Text>
                                <Text c="dimmed" mb="xs" size="xs">
                                    Promedio semanal del período. Cada barra
                                    resta una categoría hasta llegar a las HH
                                    directas.
                                </Text>
                                <ObrerasWaterfallChart
                                    steps={[
                                        {
                                            label: 'HH obreras',
                                            value:
                                                obrerasTotals.tot /
                                                obrerasTotals.nWeeks,
                                            isTotal: true,
                                        },
                                        ...obrerasTotals.cats
                                            .filter(
                                                (c) =>
                                                    c.value /
                                                        obrerasTotals.nWeeks >=
                                                    1,
                                            )
                                            .map((c) => ({
                                                label: c.label,
                                                value:
                                                    c.value /
                                                    obrerasTotals.nWeeks,
                                                color: c.color,
                                            })),
                                        {
                                            label: 'HH directas',
                                            value:
                                                obrerasTotals.directos /
                                                obrerasTotals.nWeeks,
                                            isTotal: true,
                                        },
                                    ]}
                                />
                            </Paper>
                            <Paper p="sm" withBorder>
                                <Text fw={600} size="sm">
                                    % de HH directas por semana
                                </Text>
                                <Text c="dimmed" mb="xs" size="xs">
                                    Participación de HH directas e indirectos y
                                    soporte sobre las HH obreras.
                                </Text>
                                <ObrerasTrendLineChart weeks={obrerasWeekly} />
                            </Paper>
                            <Paper p="sm" withBorder>
                                <Text fw={600} mb="xs" size="sm">
                                    HH obreras por tipo
                                </Text>
                                <ObrerasStackedBarChart weeks={obrerasWeekly} />
                            </Paper>
                            <Paper p="sm" withBorder>
                                <Text fw={600} mb="xs" size="sm">
                                    Detalle por período
                                </Text>
                                <div className={classes.scrollBox}>
                                    <Table striped>
                                        <Table.Thead>
                                            <Table.Tr>
                                                <Table.Th>Semana</Table.Th>
                                                <Table.Th>HH obreras</Table.Th>
                                                <Table.Th>Directos</Table.Th>
                                                <Table.Th>Indirectos</Table.Th>
                                                <Table.Th>Stand by</Table.Th>
                                                <Table.Th>% dir.</Table.Th>
                                            </Table.Tr>
                                        </Table.Thead>
                                        <Table.Tbody>
                                            {obrerasWeekly.map((w) => (
                                                <Table.Tr key={w.semanaNum}>
                                                    <Table.Td>
                                                        {w.semanaLabel}
                                                    </Table.Td>
                                                    <Table.Td>
                                                        {fmtInt(w.tot)}
                                                    </Table.Td>
                                                    <Table.Td>
                                                        {fmtInt(w.directos)}
                                                    </Table.Td>
                                                    <Table.Td>
                                                        {fmtInt(w.indirectos)}
                                                    </Table.Td>
                                                    <Table.Td>
                                                        {fmtInt(w.standBy)}
                                                    </Table.Td>
                                                    <Table.Td>
                                                        {fmtDec(
                                                            w.tot > 0
                                                                ? (w.directos /
                                                                      w.tot) *
                                                                      100
                                                                : 0,
                                                        )}{' '}
                                                        %
                                                    </Table.Td>
                                                </Table.Tr>
                                            ))}
                                        </Table.Tbody>
                                    </Table>
                                </div>
                            </Paper>
                        </SimpleGrid>
                    </Paper>

                    {/* BLOQUE 3: REFASEO DE HH */}
                    <Paper id="det-b3" p="md" radius="md" withBorder>
                        <div className={classes.blockHeader}>
                            <Group gap={4}>
                                <span className={classes.blockNum}>3</span>
                                <Text fw={700} size="md">
                                    Refaseo de HH
                                </Text>
                            </Group>
                            <Text c="dimmed" size="xs">
                                Faseo de campo frente al faseo final de Control
                                de Proyectos
                            </Text>
                        </div>

                        <Text mb="sm" size="sm">
                            En el período, Control de Proyectos cambió el faseo
                            de <b>{fmtDec(refaseoData.pctRef)} %</b> de las HH (
                            <b>{fmtInt(refaseoData.hhRef)} HH</b>). Salida neta
                            de directas: <b>{fmtInt(refaseoData.netOut)} HH</b>.
                        </Text>

                        <div className={classes.kpiGrid}>
                            <div
                                className={`${classes.kpiCard} ${
                                    refaseoData.pctRef >
                                    config.thresholds.refaseoCriticoPct
                                        ? classes.kpiBad
                                        : refaseoData.pctRef >
                                            config.thresholds
                                                .refaseoToleranciaPct
                                          ? classes.kpiWarn
                                          : classes.kpiOk
                                }`}
                            >
                                <Text c="dimmed" size="xs">
                                    % DE HH REFASEADAS
                                </Text>
                                <Text fw={700} size="lg">
                                    {fmtDec(refaseoData.pctRef)} %
                                </Text>
                                <Text c="dimmed" size="xs">
                                    tol. ≤{' '}
                                    {config.thresholds.refaseoToleranciaPct}% ·
                                    crít. &gt;{' '}
                                    {config.thresholds.refaseoCriticoPct}%
                                </Text>
                            </div>
                            <div
                                className={`${classes.kpiCard} ${classes.kpiInfo}`}
                            >
                                <Text c="dimmed" size="xs">
                                    HH REFASEADAS
                                </Text>
                                <Text fw={700} size="lg">
                                    {fmtInt(refaseoData.hhRef)}
                                </Text>
                                <Text c="dimmed" size="xs">
                                    {fmtInt(refaseoData.hhMismoTipo)} mismo tipo
                                    · {fmtInt(refaseoData.hhCambioTipo)} cambio
                                    tipo
                                </Text>
                            </div>
                            <div
                                className={`${classes.kpiCard} ${classes.kpiWarn}`}
                            >
                                <Text c="dimmed" size="xs">
                                    SALIDA NETA DE DIRECTAS
                                </Text>
                                <Text fw={700} size="lg">
                                    {fmtInt(refaseoData.netOut)}
                                </Text>
                                <Text c="dimmed" size="xs">
                                    HH movidas fuera de directas
                                </Text>
                            </div>
                            <div
                                className={`${classes.kpiCard} ${classes.kpiInfo}`}
                            >
                                <Text c="dimmed" size="xs">
                                    HH DIRECTAS: CAMPO / FINAL
                                </Text>
                                <Text fw={700} size="sm">
                                    {fmtInt(refaseoData.campoDir)} /{' '}
                                    {fmtInt(refaseoData.finalDir)}
                                </Text>
                                <Text c="dimmed" size="xs">
                                    fase origen vs fase modificada
                                </Text>
                            </div>
                        </div>

                        <SimpleGrid cols={{ base: 1, md: 2 }} mt="md">
                            <Paper p="sm" withBorder>
                                <Text fw={600} mb="xs" size="sm">
                                    HH refaseadas por Control de Proyectos
                                </Text>
                                <RefaseoComboChart
                                    rows={refaseoData.weeklySeries}
                                />
                            </Paper>
                            <Paper p="sm" withBorder>
                                <Text fw={600} size="sm">
                                    De qué tipo de fase a qué tipo de fase se
                                    movieron
                                </Text>
                                <Text c="dimmed" mb="xs" size="xs">
                                    Filas: tipo en campo. Columnas: tipo final.
                                </Text>
                                <Table withTableBorder withColumnBorders>
                                    <Table.Thead>
                                        <Table.Tr>
                                            <Table.Th>
                                                En campo ↓ / Final →
                                            </Table.Th>
                                            <Table.Th>Directo</Table.Th>
                                            <Table.Th>Indirecto/Otros</Table.Th>
                                            <Table.Th>Stand by</Table.Th>
                                        </Table.Tr>
                                    </Table.Thead>
                                    <Table.Tbody>
                                        {(
                                            [
                                                'Directo',
                                                'Indirecto/Otros',
                                                'Stand by',
                                            ] as const
                                        ).map((r) => (
                                            <Table.Tr key={r}>
                                                <Table.Td>{r}</Table.Td>
                                                {(
                                                    [
                                                        'Directo',
                                                        'Indirecto/Otros',
                                                        'Stand by',
                                                    ] as const
                                                ).map((c) => {
                                                    const val =
                                                        refaseoData.flow[r]?.[
                                                            c
                                                        ] ?? 0;
                                                    const hl =
                                                        val > 0 && r !== c;
                                                    return (
                                                        <Table.Td
                                                            key={c}
                                                            className={
                                                                hl
                                                                    ? classes.flowHighlight
                                                                    : undefined
                                                            }
                                                        >
                                                            {fmtInt(val)}
                                                        </Table.Td>
                                                    );
                                                })}
                                            </Table.Tr>
                                        ))}
                                    </Table.Tbody>
                                </Table>
                            </Paper>
                            <Paper p="sm" withBorder>
                                <Text fw={600} mb="xs" size="sm">
                                    Cambios de actividad más frecuentes
                                </Text>
                                <div className={classes.scrollBox}>
                                    <Table striped>
                                        <Table.Thead>
                                            <Table.Tr>
                                                <Table.Th>Campo</Table.Th>
                                                <Table.Th>Final</Table.Th>
                                                <Table.Th>HH</Table.Th>
                                                <Table.Th>Tipo</Table.Th>
                                            </Table.Tr>
                                        </Table.Thead>
                                        <Table.Tbody>
                                            {refaseoData.topTransitions.map(
                                                (t, i) => (
                                                    <Table.Tr key={i}>
                                                        <Table.Td>
                                                            {t.origen}
                                                        </Table.Td>
                                                        <Table.Td>
                                                            {t.final}
                                                        </Table.Td>
                                                        <Table.Td>
                                                            {fmtInt(t.horas)}
                                                        </Table.Td>
                                                        <Table.Td>
                                                            {t.tipo}
                                                        </Table.Td>
                                                    </Table.Tr>
                                                ),
                                            )}
                                        </Table.Tbody>
                                    </Table>
                                </div>
                            </Paper>
                            <Paper p="sm" withBorder>
                                <Text fw={600} mb="xs" size="sm">
                                    Cuadrillas con más refaseo (≥{' '}
                                    {config.thresholds.minHhCuadrilla} HH)
                                </Text>
                                <div className={classes.scrollBox}>
                                    <Table striped>
                                        <Table.Thead>
                                            <Table.Tr>
                                                <Table.Th>Cuadrilla</Table.Th>
                                                <Table.Th>HH ref.</Table.Th>
                                                <Table.Th>HH tot.</Table.Th>
                                                <Table.Th>%</Table.Th>
                                            </Table.Tr>
                                        </Table.Thead>
                                        <Table.Tbody>
                                            {refaseoData.topCrews.map((c) => (
                                                <Table.Tr key={c.cuadrilla}>
                                                    <Table.Td>
                                                        {c.cuadrilla}
                                                    </Table.Td>
                                                    <Table.Td>
                                                        {fmtInt(c.refHoras)}
                                                    </Table.Td>
                                                    <Table.Td>
                                                        {fmtInt(c.horas)}
                                                    </Table.Td>
                                                    <Table.Td>
                                                        {fmtDec(
                                                            c.horas > 0
                                                                ? (c.refHoras /
                                                                      c.horas) *
                                                                      100
                                                                : 0,
                                                        )}{' '}
                                                        %
                                                    </Table.Td>
                                                </Table.Tr>
                                            ))}
                                        </Table.Tbody>
                                    </Table>
                                </div>
                            </Paper>
                        </SimpleGrid>
                    </Paper>
                </>
            )}

            <DetalladoConfigModal
                config={config}
                explores={stableExplores}
                opened={configOpen}
                onClose={() => setConfigOpen(false)}
                onReset={() => {
                    setConfig(
                        resetDetalladoConfig(projectUuid, preset?.detallado),
                    );
                    void deleteRemoteViewConfig(projectUuid, 'detallado');
                }}
                onSave={(next) => {
                    saveDetalladoConfig(projectUuid, next);
                    setConfig(next);
                    void saveRemoteViewConfig(
                        projectUuid,
                        'detallado',
                        next as unknown as Record<string, unknown>,
                    );
                }}
            />
        </div>
    );
};
