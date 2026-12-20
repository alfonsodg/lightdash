import {
    Badge,
    Button,
    Group,
    Paper,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { IconTelescope } from '@tabler/icons-react';
import { useCallback, useEffect, useState, type FC } from 'react';
import {
    fetchResearchRuns,
    runDeepResearch,
    type AgentBiResearchRun,
} from '../apiWave3';

type Props = {
    onError: (message: string | null) => void;
    projectUuid: string;
};

/**
 * Multi-angle Deep Research planner and report history viewer (#11).
 */
export const Wave3ResearchTab: FC<Props> = ({ onError, projectUuid }) => {
    const [runs, setRuns] = useState<AgentBiResearchRun[]>([]);
    const [question, setQuestion] = useState('');
    const [busy, setBusy] = useState(false);

    const loadRuns = useCallback(async () => {
        try {
            const loaded = await fetchResearchRuns(projectUuid);
            setRuns(loaded);
        } catch (err) {
            onError(
                err instanceof Error
                    ? err.message
                    : 'Error cargando investigaciones',
            );
        }
    }, [onError, projectUuid]);

    useEffect(() => {
        void loadRuns();
    }, [loadRuns]);

    const handleLaunch = async () => {
        if (question.trim().length < 3) return;
        setBusy(true);
        onError(null);
        try {
            await runDeepResearch(projectUuid, question.trim());
            setQuestion('');
            await loadRuns();
        } catch (err) {
            onError(
                err instanceof Error
                    ? err.message
                    : 'Error ejecutando Deep Research',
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
                    label="Pregunta de investigación profunda"
                    placeholder="Ej. Analizar variaciones de horas y rendimiento por proyecto"
                    value={question}
                    onChange={(e) => setQuestion(e.currentTarget.value)}
                />
                <Button
                    size="xs"
                    color="violet"
                    leftSection={<IconTelescope size={14} />}
                    loading={busy}
                    onClick={() => void handleLaunch()}
                >
                    Investigar
                </Button>
            </Group>

            {runs.map((run) => (
                <Paper key={run.researchUuid} withBorder p="xs">
                    <Stack gap={4}>
                        <Group justify="space-between">
                            <Text size="xs" fw={600}>
                                {run.question}
                            </Text>
                            <Badge size="xs" color="violet">
                                {run.plan.length} ángulos
                            </Badge>
                        </Group>
                        <Text size="xs" c="dimmed">
                            Plan: {run.plan.join(' · ')}
                        </Text>
                        <Text size="xs">{run.reportMarkdown}</Text>
                    </Stack>
                </Paper>
            ))}
        </Stack>
    );
};
