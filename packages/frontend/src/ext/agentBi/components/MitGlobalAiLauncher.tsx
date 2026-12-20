import {
    Affix,
    Alert,
    Button,
    Drawer,
    Group,
    Paper,
    ScrollArea,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { IconSend, IconSparkles } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { createThread, fetchThreads } from '../api';

const PROJECT_ROUTE_RE = /^\/projects\/([0-9a-f-]{36})(?:\/|$)/i;

type QuickTurn = {
    answer: string;
    id: string;
    question: string;
};

/**
 * Lightweight global MIT floating AI drawer (#16) rendered across project
 * routes (`/dashboards`, `/tables`, `/saved`) when Enterprise license is
 * inactive, backed exclusively by `/api/ext/v1/...` (zero 422 calls).
 */
export const MitGlobalAiLauncher: FC = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const [opened, setOpened] = useState(false);
    const [question, setQuestion] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [turns, setTurns] = useState<QuickTurn[]>([]);

    const match = PROJECT_ROUTE_RE.exec(location.pathname);
    const projectUuid = match?.[1];
    if (!projectUuid || location.pathname.includes('/agent-bi')) {
        return null;
    }

    const handleAsk = async () => {
        const prompt = question.trim();
        if (!prompt || loading) return;
        setLoading(true);
        setError(null);
        try {
            const threads = await fetchThreads(projectUuid);
            const active =
                threads[0] ??
                (await createThread(projectUuid, 'Asistente rápido'));
            const response = await fetch(
                `/api/ext/v1/projects/${projectUuid}/threads/${active.threadUuid}/messages`,
                {
                    body: JSON.stringify({ content: prompt }),
                    headers: { 'content-type': 'application/json' },
                    method: 'POST',
                },
            );
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            const payload = (await response.json()) as {
                assistantMessage?: { content?: string };
                results?: { text?: string };
            };
            const answer =
                payload.assistantMessage?.content ??
                payload.results?.text ??
                'Consulta completada en Workspace BI.';
            setTurns((prev) => [
                ...prev,
                { answer, id: `${Date.now()}`, question: prompt },
            ]);
            setQuestion('');
        } catch (err) {
            setError(
                err instanceof Error ? err.message : 'Error consultando IA MIT',
            );
        } finally {
            setLoading(false);
        }
    };

    return (
        <>
            <Affix position={{ bottom: 20, right: 20 }} zIndex={180}>
                <Button
                    color="indigo"
                    radius="xl"
                    size="sm"
                    leftSection={<IconSparkles size={16} />}
                    onClick={() => setOpened(true)}
                >
                    Asistente IA
                </Button>
            </Affix>
            <Drawer
                opened={opened}
                onClose={() => setOpened(false)}
                position="right"
                size="md"
                title="Asistente BI (MIT)"
            >
                <Stack gap="sm">
                    <Group justify="space-between">
                        <Text size="xs" c="dimmed">
                            Consultas rápidas sobre el proyecto activo sin
                            llamadas EE.
                        </Text>
                        <Button
                            size="xs"
                            variant="light"
                            onClick={() => {
                                setOpened(false);
                                void navigate(
                                    `/projects/${projectUuid}/agent-bi`,
                                );
                            }}
                        >
                            Abrir Espacio Completo
                        </Button>
                    </Group>
                    {error ? (
                        <Alert
                            color="red"
                            withCloseButton
                            onClose={() => setError(null)}
                        >
                            {error}
                        </Alert>
                    ) : null}
                    <ScrollArea h={380}>
                        <Stack gap="xs">
                            {turns.map((turn) => (
                                <Paper key={turn.id} withBorder p="xs">
                                    <Text size="xs" fw={600}>
                                        {turn.question}
                                    </Text>
                                    <Text size="xs" mt={4}>
                                        {turn.answer}
                                    </Text>
                                </Paper>
                            ))}
                        </Stack>
                    </ScrollArea>
                    <Group gap="xs">
                        <TextInput
                            flex={1}
                            size="xs"
                            placeholder="Pregunta sobre métricas o tableros..."
                            value={question}
                            onChange={(e) => setQuestion(e.currentTarget.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    void handleAsk();
                                }
                            }}
                        />
                        <Button
                            size="xs"
                            loading={loading}
                            leftSection={<IconSend size={14} />}
                            onClick={() => void handleAsk()}
                        >
                            Enviar
                        </Button>
                    </Group>
                </Stack>
            </Drawer>
        </>
    );
};
