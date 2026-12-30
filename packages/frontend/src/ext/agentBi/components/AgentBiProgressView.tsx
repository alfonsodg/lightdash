import {
    Alert,
    Badge,
    Button,
    Group,
    Loader,
    Paper,
    SegmentedControl,
    Select,
    SimpleGrid,
    Table,
    Text,
    TextInput,
} from '@mantine/core';
import { IconInfoCircle, IconRefresh, IconSparkles } from '@tabler/icons-react';
import { useEffect, useMemo, useState, type FC } from 'react';
import { useGoldProjectUuid } from '../hooks/useGoldProjectUuid';
import classes from './AgentBiDetalladoView.module.css';
import {
    ProgressFrontBarChart,
    ProgressUnitWeeklyChart,
    ProgressWeeklyEarnedChart,
} from './ProgressCharts';
import {
    loadProgressDataset,
    type ProgressDataset,
} from './progressGoldAdapter';

type Props = {
    onExplainSummary?: (question: string) => void;
    projectUuid: string;
};

const fmtNum = (n: number, dec = 1) =>
    n.toLocaleString('es-PE', {
        maximumFractionDigits: dec,
        minimumFractionDigits: dec,
    });

const fmtInt = (n: number) =>
    Math.round(n).toLocaleString('es-PE', { maximumFractionDigits: 0 });

/**
 * Configurable Progress (Avance) dashboard powered by real warehouse explores.
 * Enforces strict unit separation for physical quantities and surfaces honest status
 * when downstream performance/budget tables (PF, SPI, Forecast) are pending ETL.
 */
export const AgentBiProgressView: FC<Props> = ({
    onExplainSummary,
    projectUuid,
}) => {
    const {
        explores,
        goldProjectUuid,
        isLoading: loadingExplores,
        preset,
    } = useGoldProjectUuid(projectUuid);

    const progressConfig = preset?.progress;
    const targetExplore = useMemo(() => {
        if (!progressConfig?.exploreName || !explores) return undefined;
        return explores.find(
            (e) =>
                e.name.toLowerCase() ===
                progressConfig.exploreName.toLowerCase(),
        );
    }, [explores, progressConfig?.exploreName]);

    const [fltProject, setFltProject] = useState('');
    const [fltWeekFrom, setFltWeekFrom] = useState<number | null>(null);
    const [fltWeekTo, setFltWeekTo] = useState<number | null>(null);
    const [fltArea, setFltArea] = useState('');
    const [fltFrente, setFltFrente] = useState('');
    const [fltDisc, setFltDisc] = useState('');
    const [searchText, setSearchText] = useState('');
    const [selectedUnit, setSelectedUnit] = useState('');
    const [refreshNonce, setRefreshNonce] = useState(0);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [dataset, setDataset] = useState<ProgressDataset | null>(null);

    const weekRange = useMemo<[number, number] | undefined>(() => {
        if (fltWeekFrom === null && fltWeekTo === null) return undefined;
        const known = dataset?.weeks ?? [];
        const wMin = fltWeekFrom ?? known[0] ?? 1;
        const wMax = fltWeekTo ?? known[known.length - 1] ?? 999;
        return [Math.min(wMin, wMax), Math.max(wMin, wMax)];
    }, [dataset?.weeks, fltWeekFrom, fltWeekTo]);

    useEffect(() => {
        if (!goldProjectUuid || !targetExplore || !progressConfig) return;
        let cancelled = false;
        setLoading(true);
        setError(null);
        void loadProgressDataset(
            goldProjectUuid,
            targetExplore,
            progressConfig,
            {
                area: fltArea || undefined,
                disciplina: fltDisc || undefined,
                frente: fltFrente || undefined,
                proyectoCode: fltProject || undefined,
                weekRange,
            },
        )
            .then((ds) => {
                if (!cancelled) {
                    setDataset(ds);
                }
            })
            .catch((err) => {
                if (!cancelled) {
                    setError(
                        err instanceof Error
                            ? err.message
                            : 'No se pudo cargar el tablero de Avance.',
                    );
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [
        fltArea,
        fltDisc,
        fltFrente,
        fltProject,
        goldProjectUuid,
        progressConfig,
        refreshNonce,
        targetExplore,
        weekRange,
    ]);

    const activeUnit = useMemo(() => {
        if (!dataset || dataset.units.length === 0) return '';
        if (selectedUnit && dataset.units.includes(selectedUnit)) {
            return selectedUnit;
        }
        return dataset.units[0];
    }, [dataset, selectedUnit]);

    const visibleRows = useMemo(() => {
        const rows = dataset?.hierarchyRows ?? [];
        const q = searchText.trim().toLowerCase();
        if (!q) return rows.slice(0, 120);
        return rows
            .filter((r) =>
                [
                    r.area,
                    r.frente,
                    r.disciplina,
                    r.faseCode,
                    r.faseName,
                    r.partidaVenta,
                    r.unit,
                ]
                    .join(' ')
                    .toLowerCase()
                    .includes(q),
            )
            .slice(0, 120);
    }, [dataset?.hierarchyRows, searchText]);

    if (loadingExplores || (loading && !dataset)) {
        return (
            <Paper p="xl" withBorder>
                <Group justify="center" gap="sm">
                    <Loader size="sm" />
                    <Text size="sm">Cargando módulo de Avance…</Text>
                </Group>
            </Paper>
        );
    }

    if (!progressConfig || !targetExplore) {
        return (
            <Alert color="gray" title="Avance no configurado">
                Este proyecto no tiene un explore o preset de Avance
                configurado.
            </Alert>
        );
    }

    const weeks = dataset?.weeks ?? [];

    return (
        <div className={classes.shell} data-testid="agent-bi-progress-view">
            <div className={classes.darkHeader}>
                <div>
                    <Text className={classes.darkTitle}>
                        {progressConfig.title ?? 'Avance de Obra · Producción'}
                    </Text>
                    <Text className={classes.darkSubtitle}>
                        {progressConfig.subtitle ??
                            `Fuente en vivo: ${targetExplore.name}`}
                        {weeks.length > 0
                            ? ` · S${weeks[0]}–S${weeks[weeks.length - 1]}`
                            : ''}
                    </Text>
                </div>
                <Group gap="xs">
                    <Button
                        size="xs"
                        variant="light"
                        color="gray"
                        leftSection={<IconRefresh size={14} />}
                        onClick={() => setRefreshNonce((n) => n + 1)}
                    >
                        Actualizar
                    </Button>
                    {onExplainSummary && (
                        <Button
                            size="xs"
                            color="indigo"
                            leftSection={<IconSparkles size={14} />}
                            onClick={() =>
                                onExplainSummary(
                                    'Resume el avance de obra (HH ganadas y metrados por unidad) según los filtros actuales de Avance.',
                                )
                            }
                        >
                            Explicar con IA
                        </Button>
                    )}
                </Group>
            </div>

            {error && (
                <Alert color="red" title="Error consultando Avance">
                    {error}
                </Alert>
            )}

            <Paper p="sm" radius="md" withBorder>
                <Group gap="xs" wrap="wrap" align="end">
                    <Select
                        clearable
                        className={classes.crSelect}
                        data={(dataset?.projects ?? []).map((p) => ({
                            label: `${p.code} · ${p.name}`,
                            value: p.code,
                        }))}
                        label="Proyecto (CR)"
                        placeholder="Todos los proyectos"
                        size="xs"
                        value={fltProject || null}
                        onChange={(v) => setFltProject(v ?? '')}
                    />
                    <Select
                        clearable
                        className={classes.weekSelect}
                        data={weeks.map((w) => ({
                            label: `S${w}`,
                            value: String(w),
                        }))}
                        label="Desde"
                        placeholder="Inicio"
                        size="xs"
                        value={
                            fltWeekFrom !== null ? String(fltWeekFrom) : null
                        }
                        onChange={(v) => setFltWeekFrom(v ? Number(v) : null)}
                    />
                    <Select
                        clearable
                        className={classes.weekSelect}
                        data={weeks.map((w) => ({
                            label: `S${w}`,
                            value: String(w),
                        }))}
                        label="Hasta"
                        placeholder="Fin"
                        size="xs"
                        value={fltWeekTo !== null ? String(fltWeekTo) : null}
                        onChange={(v) => setFltWeekTo(v ? Number(v) : null)}
                    />
                    <Select
                        clearable
                        data={(dataset?.areas ?? []).map((a) => ({
                            label: a,
                            value: a,
                        }))}
                        label="Área"
                        placeholder="Todas"
                        size="xs"
                        value={fltArea || null}
                        onChange={(v) => setFltArea(v ?? '')}
                    />
                    <Select
                        clearable
                        data={(dataset?.frentes ?? []).map((f) => ({
                            label: f,
                            value: f,
                        }))}
                        label="Frente"
                        placeholder="Todos"
                        size="xs"
                        value={fltFrente || null}
                        onChange={(v) => setFltFrente(v ?? '')}
                    />
                    <Select
                        clearable
                        data={(dataset?.disciplines ?? []).map((d) => ({
                            label: d,
                            value: d,
                        }))}
                        label="Disciplina"
                        placeholder="Todas"
                        size="xs"
                        value={fltDisc || null}
                        onChange={(v) => setFltDisc(v ?? '')}
                    />
                    <TextInput
                        className={classes.flex1}
                        label="Buscar partida o fase"
                        placeholder="Filtrar fase, partida, unidad…"
                        size="xs"
                        value={searchText}
                        onChange={(e) => setSearchText(e.currentTarget.value)}
                    />
                </Group>
            </Paper>

            <div className={classes.kpiGrid}>
                <div className={`${classes.kpiCard} ${classes.kpiOk}`}>
                    <Text c="dimmed" size="xs" fw={600}>
                        HH GANADAS (PRODUCCIÓN)
                    </Text>
                    <Text size="xl" fw={800}>
                        {fmtNum(dataset?.totals.hhGanadas ?? 0, 1)} HH
                    </Text>
                    <Text c="dimmed" size="xs">
                        Aditivo · ratio partida de venta
                    </Text>
                </div>
                <div className={`${classes.kpiCard} ${classes.kpiInfo}`}>
                    <Text c="dimmed" size="xs" fw={600}>
                        METRADO GANADO POR UNIDAD
                    </Text>
                    <Group gap={6} mt={4} wrap="wrap">
                        {(dataset?.unitSummaries ?? []).length > 0 ? (
                            dataset!.unitSummaries.map((u) => (
                                <Badge
                                    key={u.unit}
                                    size="md"
                                    variant="light"
                                    color="indigo"
                                >
                                    {fmtNum(u.metradoGanado, 2)} {u.unit}
                                </Badge>
                            ))
                        ) : (
                            <Text size="sm" c="dimmed">
                                Sin registros
                            </Text>
                        )}
                    </Group>
                    <Text c="dimmed" size="xs" mt={4}>
                        Separado por unidad física
                    </Text>
                </div>
                <div className={`${classes.kpiCard} ${classes.kpiInfo}`}>
                    <Text c="dimmed" size="xs" fw={600}>
                        DOCUMENTOS Y LÍNEAS
                    </Text>
                    <Text size="xl" fw={800}>
                        {fmtInt(dataset?.totals.documentosCount ?? 0)} docs
                    </Text>
                    <Text c="dimmed" size="xs">
                        {fmtInt(dataset?.totals.lineasCount ?? 0)} líneas
                        registradas
                    </Text>
                </div>
                <div className={`${classes.kpiCard} ${classes.kpiWarn}`}>
                    <Text c="dimmed" size="xs" fw={600}>
                        RENDIMIENTOS (PF / SPI / EAC)
                    </Text>
                    <Text size="md" fw={700}>
                        Pendiente de tablas OT y Forecast
                    </Text>
                    <Text c="dimmed" size="xs">
                        No calculado sobre Avance Producción
                    </Text>
                </div>
            </div>

            {progressConfig.performanceNotice && (
                <Alert
                    color="blue"
                    icon={<IconInfoCircle size={16} />}
                    title={progressConfig.performanceNotice.title}
                >
                    <Text size="xs">
                        {progressConfig.performanceNotice.message}{' '}
                        {progressConfig.performanceNotice.pendingTables.length >
                            0 && (
                            <strong>
                                Tablas pendientes:{' '}
                                {progressConfig.performanceNotice.pendingTables.join(
                                    ', ',
                                )}
                                .
                            </strong>
                        )}
                    </Text>
                </Alert>
            )}

            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                <Paper p="md" radius="md" withBorder>
                    <Text fw={700} size="sm" mb="xs">
                        HH ganadas por semana y disciplina (con acumulado)
                    </Text>
                    <ProgressWeeklyEarnedChart
                        points={dataset?.weeklyPoints ?? []}
                    />
                </Paper>
                <Paper p="md" radius="md" withBorder>
                    <Text fw={700} size="sm" mb="xs">
                        HH ganadas por Área y Frente (Top 10)
                    </Text>
                    <ProgressFrontBarChart items={dataset?.byFront ?? []} />
                </Paper>
            </SimpleGrid>

            {dataset && dataset.units.length > 0 && (
                <Paper p="md" radius="md" withBorder>
                    <Group justify="space-between" mb="xs" wrap="wrap">
                        <Text fw={700} size="sm">
                            Metrado ganado semanal por unidad física (
                            {activeUnit})
                        </Text>
                        <SegmentedControl
                            size="xs"
                            value={activeUnit}
                            onChange={setSelectedUnit}
                            data={dataset.units.map((u) => ({
                                label: u,
                                value: u,
                            }))}
                        />
                    </Group>
                    <ProgressUnitWeeklyChart
                        points={dataset.byUnitWeek}
                        unit={activeUnit}
                    />
                </Paper>
            )}

            <Paper p="md" radius="md" withBorder>
                <Group justify="space-between" mb="xs">
                    <Text fw={700} size="sm">
                        Detalle de Avance por Área, Frente, Fase y Partida de
                        Venta
                    </Text>
                    <Badge size="sm" variant="outline">
                        {visibleRows.length} filas
                    </Badge>
                </Group>
                <div className={classes.scrollBox}>
                    <Table striped highlightOnHover withTableBorder fz="xs">
                        <Table.Thead>
                            <Table.Tr>
                                <Table.Th>Área</Table.Th>
                                <Table.Th>Frente</Table.Th>
                                <Table.Th>Disciplina</Table.Th>
                                <Table.Th>Fase</Table.Th>
                                <Table.Th>Partida de venta</Table.Th>
                                <Table.Th>Unidad</Table.Th>
                                <Table.Th ta="right">Metrado</Table.Th>
                                <Table.Th ta="right">HH ganadas</Table.Th>
                                <Table.Th ta="right">Docs</Table.Th>
                            </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                            {visibleRows.map((row, idx) => (
                                <Table.Tr
                                    key={`${row.area}-${row.frente}-${row.faseCode}-${row.unit}-${idx}`}
                                >
                                    <Table.Td>{row.area}</Table.Td>
                                    <Table.Td>{row.frente}</Table.Td>
                                    <Table.Td>{row.disciplina}</Table.Td>
                                    <Table.Td>
                                        {row.faseCode !== '—'
                                            ? `${row.faseCode} · ${row.faseName}`
                                            : row.faseName}
                                    </Table.Td>
                                    <Table.Td>{row.partidaVenta}</Table.Td>
                                    <Table.Td>{row.unit}</Table.Td>
                                    <Table.Td ta="right">
                                        {fmtNum(row.metradoGanado, 2)}
                                    </Table.Td>
                                    <Table.Td ta="right">
                                        {fmtNum(row.hhGanadas, 1)}
                                    </Table.Td>
                                    <Table.Td ta="right">
                                        {fmtInt(row.documentosCount)}
                                    </Table.Td>
                                </Table.Tr>
                            ))}
                        </Table.Tbody>
                    </Table>
                </div>
            </Paper>
        </div>
    );
};
