import {
    Badge,
    Button,
    Group,
    Paper,
    Stack,
    Table,
    Text,
    TextInput,
} from '@mantine/core';
import { IconCheck, IconPlayerPlay, IconPlus } from '@tabler/icons-react';
import { useCallback, useEffect, useState, type FC } from 'react';
import {
    addEvalPrompt,
    createEvalSuite,
    fetchEvalDetails,
    fetchEvals,
    runEvalSuite,
    type AgentBiEvalPrompt,
    type AgentBiEvalResult,
    type AgentBiEvalRun,
    type AgentBiEvalSuite,
} from '../apiWave3';

type Props = {
    onError: (message: string | null) => void;
    projectUuid: string;
};

/**
 * Renders the Wave 3 (#11) Evals & LLM-as-Judge suite builder and runner panel.
 */
export const Wave3EvalsTab: FC<Props> = ({ onError, projectUuid }) => {
    const [evals, setEvals] = useState<AgentBiEvalSuite[]>([]);
    const [selectedEvalUuid, setSelectedEvalUuid] = useState<string | null>(
        null,
    );
    const [prompts, setPrompts] = useState<AgentBiEvalPrompt[]>([]);
    const [runs, setRuns] = useState<AgentBiEvalRun[]>([]);
    const [results, setResults] = useState<AgentBiEvalResult[]>([]);
    const [title, setTitle] = useState('');
    const [newPrompt, setNewPrompt] = useState('');
    const [expectedAnswer, setExpectedAnswer] = useState('');
    const [busy, setBusy] = useState(false);

    const loadSuites = useCallback(async () => {
        try {
            const list = await fetchEvals(projectUuid);
            setEvals(list);
            setSelectedEvalUuid((prev) => prev ?? list[0]?.evalUuid ?? null);
        } catch (err) {
            onError(
                err instanceof Error ? err.message : 'Error cargando evals',
            );
        }
    }, [onError, projectUuid]);

    const loadDetails = useCallback(
        async (evalUuid: string) => {
            try {
                const detail = await fetchEvalDetails(projectUuid, evalUuid);
                setPrompts(detail.prompts);
                setRuns(detail.runs);
            } catch (err) {
                onError(
                    err instanceof Error
                        ? err.message
                        : 'Error cargando detalle',
                );
            }
        },
        [onError, projectUuid],
    );

    useEffect(() => {
        void loadSuites();
    }, [loadSuites]);

    useEffect(() => {
        if (selectedEvalUuid) {
            void loadDetails(selectedEvalUuid);
        }
    }, [loadDetails, selectedEvalUuid]);

    const handleCreateSuite = async () => {
        if (!title.trim()) return;
        setBusy(true);
        onError(null);
        try {
            const created = await createEvalSuite(projectUuid, {
                title: title.trim(),
            });
            setTitle('');
            await loadSuites();
            setSelectedEvalUuid(created.evalUuid);
        } catch (err) {
            onError(err instanceof Error ? err.message : 'Error creando suite');
        } finally {
            setBusy(false);
        }
    };

    const handleAddPrompt = async () => {
        if (!selectedEvalUuid || !newPrompt.trim()) return;
        setBusy(true);
        onError(null);
        try {
            await addEvalPrompt(projectUuid, selectedEvalUuid, {
                expectedAnswer: expectedAnswer.trim() || null,
                prompt: newPrompt.trim(),
            });
            setNewPrompt('');
            setExpectedAnswer('');
            await loadDetails(selectedEvalUuid);
        } catch (err) {
            onError(
                err instanceof Error ? err.message : 'Error agregando prompt',
            );
        } finally {
            setBusy(false);
        }
    };

    const handleRunSuite = async () => {
        if (!selectedEvalUuid) return;
        setBusy(true);
        onError(null);
        try {
            const outcome = await runEvalSuite(projectUuid, selectedEvalUuid);
            setResults(outcome.results);
            await loadDetails(selectedEvalUuid);
        } catch (err) {
            onError(
                err instanceof Error ? err.message : 'Error ejecutando suite',
            );
        } finally {
            setBusy(false);
        }
    };

    return (
        <Stack gap="sm" mt="sm">
            <Group gap="xs" align="end">
                <TextInput
                    flex={1}
                    size="xs"
                    label="Nueva suite de evaluación"
                    placeholder="Ej. KPIs Operativos Gold"
                    value={title}
                    onChange={(e) => setTitle(e.currentTarget.value)}
                />
                <Button
                    size="xs"
                    leftSection={<IconPlus size={14} />}
                    loading={busy}
                    onClick={() => void handleCreateSuite()}
                >
                    Crear suite
                </Button>
            </Group>

            <Group gap="xs" wrap="wrap">
                {evals.map((suite) => (
                    <Button
                        key={suite.evalUuid}
                        size="xs"
                        variant={
                            suite.evalUuid === selectedEvalUuid
                                ? 'filled'
                                : 'light'
                        }
                        onClick={() => setSelectedEvalUuid(suite.evalUuid)}
                    >
                        {suite.title}
                    </Button>
                ))}
            </Group>

            {selectedEvalUuid ? (
                <Paper withBorder p="xs">
                    <Stack gap="xs">
                        <Group justify="space-between">
                            <Text size="xs" fw={600}>
                                Prompts de prueba ({prompts.length})
                            </Text>
                            <Button
                                size="xs"
                                color="teal"
                                leftSection={<IconPlayerPlay size={14} />}
                                loading={busy}
                                onClick={() => void handleRunSuite()}
                            >
                                Ejecutar LLM-as-Judge
                            </Button>
                        </Group>
                        <Group gap="xs" align="end">
                            <TextInput
                                flex={2}
                                size="xs"
                                placeholder="Pregunta BI..."
                                value={newPrompt}
                                onChange={(e) =>
                                    setNewPrompt(e.currentTarget.value)
                                }
                            />
                            <TextInput
                                flex={1}
                                size="xs"
                                placeholder="Respuesta esperada..."
                                value={expectedAnswer}
                                onChange={(e) =>
                                    setExpectedAnswer(e.currentTarget.value)
                                }
                            />
                            <Button
                                size="xs"
                                variant="light"
                                loading={busy}
                                onClick={() => void handleAddPrompt()}
                            >
                                Agregar
                            </Button>
                        </Group>
                        {runs[0] ? (
                            <Badge color="indigo" variant="light">
                                Última corrida: {runs[0].passedCount}/
                                {runs[0].totalCount} aprobadas (Score:{' '}
                                {runs[0].avgScore})
                            </Badge>
                        ) : null}
                        {results.length > 0 ? (
                            <Table striped withTableBorder>
                                <Table.Thead>
                                    <Table.Tr>
                                        <Table.Th>Score</Table.Th>
                                        <Table.Th>Estado</Table.Th>
                                        <Table.Th>Evaluación</Table.Th>
                                    </Table.Tr>
                                </Table.Thead>
                                <Table.Tbody>
                                    {results.map((item) => (
                                        <Table.Tr key={item.resultUuid}>
                                            <Table.Td>{item.score}</Table.Td>
                                            <Table.Td>
                                                <Badge
                                                    color={
                                                        item.passed
                                                            ? 'teal'
                                                            : 'red'
                                                    }
                                                    leftSection={
                                                        item.passed ? (
                                                            <IconCheck
                                                                size={12}
                                                            />
                                                        ) : undefined
                                                    }
                                                >
                                                    {item.passed
                                                        ? 'PASS'
                                                        : 'FAIL'}
                                                </Badge>
                                            </Table.Td>
                                            <Table.Td>
                                                <Text size="xs">
                                                    {item.judgeReason}
                                                </Text>
                                            </Table.Td>
                                        </Table.Tr>
                                    ))}
                                </Table.Tbody>
                            </Table>
                        ) : null}
                    </Stack>
                </Paper>
            ) : null}
        </Stack>
    );
};
