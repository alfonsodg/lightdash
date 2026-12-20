import {
    Badge,
    Button,
    Group,
    Paper,
    Select,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import {
    IconClock,
    IconPlayerPlay,
    IconPlugConnected,
} from '@tabler/icons-react';
import { useCallback, useEffect, useState, type FC } from 'react';
import {
    createScheduledSummary,
    fetchExternalMcps,
    fetchScheduledSummaries,
    probeExternalMcp,
    triggerScheduledSummary,
    updateExternalMcpAuthEnv,
    updateScheduledSummaryTargetUrl,
    upsertExternalMcp,
    type AgentBiExternalMcp,
    type AgentBiScheduledSummary,
} from '../apiWave3';

type Props = {
    mode: 'mcp' | 'schedules';
    onError: (message: string | null) => void;
    projectUuid: string;
};

/**
 * Manages either Scheduled AI Summaries or Outbound MCP Client Registry (#11).
 */
export const Wave3SchedulesMcpTab: FC<Props> = ({
    mode,
    onError,
    projectUuid,
}) => {
    const [summaries, setSummaries] = useState<AgentBiScheduledSummary[]>([]);
    const [mcps, setMcps] = useState<AgentBiExternalMcp[]>([]);
    const [title, setTitle] = useState('');
    const [prompt, setPrompt] = useState('');
    const [cron, setCron] = useState('0 8 * * 1-5');
    const [channel, setChannel] = useState('in_app');
    const [targetUrl, setTargetUrl] = useState('');
    const [mcpName, setMcpName] = useState('');
    const [mcpUrl, setMcpUrl] = useState('');
    const [authHeaderEnv, setAuthHeaderEnv] = useState('');
    const [mcpTools, setMcpTools] = useState<string[]>([]);
    const [busy, setBusy] = useState(false);

    const loadAll = useCallback(async () => {
        try {
            if (mode === 'schedules') {
                setSummaries(await fetchScheduledSummaries(projectUuid));
            } else {
                setMcps(await fetchExternalMcps(projectUuid));
            }
        } catch (err) {
            onError(
                err instanceof Error ? err.message : 'Error cargando datos',
            );
        }
    }, [mode, onError, projectUuid]);

    useEffect(() => {
        void loadAll();
    }, [loadAll]);

    if (mode === 'schedules') {
        const handleCreate = async () => {
            if (!title.trim() || !prompt.trim()) return;
            setBusy(true);
            onError(null);
            try {
                const created = await createScheduledSummary(projectUuid, {
                    channel,
                    cron: cron.trim(),
                    prompt: prompt.trim(),
                    title: title.trim(),
                });
                if (targetUrl.trim()) {
                    await updateScheduledSummaryTargetUrl(
                        projectUuid,
                        created.summaryUuid,
                        targetUrl.trim(),
                    );
                }
                setTitle('');
                setPrompt('');
                setTargetUrl('');
                await loadAll();
            } catch (err) {
                onError(
                    err instanceof Error
                        ? err.message
                        : 'Error creando resumen',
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
                        label="Título"
                        placeholder="Pulso diario Gold"
                        value={title}
                        onChange={(e) => setTitle(e.currentTarget.value)}
                    />
                    <TextInput
                        w={130}
                        size="xs"
                        label="Cron"
                        value={cron}
                        onChange={(e) => setCron(e.currentTarget.value)}
                    />
                    <Select
                        w={120}
                        size="xs"
                        label="Canal"
                        value={channel}
                        onChange={(val) => setChannel(val ?? 'in_app')}
                        data={['in_app', 'webhook', 'slack', 'email']}
                    />
                </Group>
                <Group gap="xs" align="end">
                    <TextInput
                        flex={1}
                        size="xs"
                        placeholder="Prompt del resumen programado..."
                        value={prompt}
                        onChange={(e) => setPrompt(e.currentTarget.value)}
                    />
                    <TextInput
                        w={220}
                        size="xs"
                        placeholder="Webhook / Slack URL (opcional)"
                        value={targetUrl}
                        onChange={(e) => setTargetUrl(e.currentTarget.value)}
                    />
                    <Button
                        size="xs"
                        leftSection={<IconClock size={14} />}
                        loading={busy}
                        onClick={() => void handleCreate()}
                    >
                        Programar
                    </Button>
                </Group>
                {summaries.map((item) => (
                    <Paper key={item.summaryUuid} withBorder p="xs">
                        <Group justify="space-between" mb={4}>
                            <Group gap="xs">
                                <Text size="xs" fw={600}>
                                    {item.title}
                                </Text>
                                <Badge size="xs" variant="light">
                                    {item.cron} · {item.channel}
                                </Badge>
                            </Group>
                            <Button
                                size="xs"
                                variant="light"
                                color="teal"
                                leftSection={<IconPlayerPlay size={12} />}
                                loading={busy}
                                onClick={() => {
                                    setBusy(true);
                                    void triggerScheduledSummary(
                                        projectUuid,
                                        item.summaryUuid,
                                    )
                                        .then(loadAll)
                                        .finally(() => setBusy(false));
                                }}
                            >
                                Ejecutar ahora
                            </Button>
                        </Group>
                        {item.lastSummary ? (
                            <Text size="xs" c="dimmed">
                                {item.lastSummary}
                            </Text>
                        ) : null}
                    </Paper>
                ))}
            </Stack>
        );
    }

    const handleAddMcp = async () => {
        if (!mcpName.trim() || !mcpUrl.trim()) return;
        setBusy(true);
        onError(null);
        try {
            const saved = await upsertExternalMcp(projectUuid, {
                authMode: authHeaderEnv.trim() ? 'bearer' : 'none',
                endpointUrl: mcpUrl.trim(),
                name: mcpName.trim(),
            });
            if (authHeaderEnv.trim()) {
                await updateExternalMcpAuthEnv(
                    projectUuid,
                    saved.mcpUuid,
                    authHeaderEnv.trim().toUpperCase(),
                );
            }
            setMcpName('');
            setMcpUrl('');
            setAuthHeaderEnv('');
            await loadAll();
        } catch (err) {
            onError(err instanceof Error ? err.message : 'Error guardando MCP');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Stack gap="sm" mt="sm">
            <Group gap="xs" align="end">
                <TextInput
                    w={160}
                    size="xs"
                    label="Nombre"
                    placeholder="WarehouseDocs"
                    value={mcpName}
                    onChange={(e) => setMcpName(e.currentTarget.value)}
                />
                <TextInput
                    flex={1}
                    size="xs"
                    label="Endpoint HTTP/MCP"
                    placeholder="https://mcp.internal.example/mcp"
                    value={mcpUrl}
                    onChange={(e) => setMcpUrl(e.currentTarget.value)}
                />
                <TextInput
                    w={165}
                    size="xs"
                    label="Env Var Token"
                    placeholder="MCP_DOCS_TOKEN"
                    value={authHeaderEnv}
                    onChange={(e) => setAuthHeaderEnv(e.currentTarget.value)}
                />
                <Button
                    size="xs"
                    leftSection={<IconPlugConnected size={14} />}
                    loading={busy}
                    onClick={() => void handleAddMcp()}
                >
                    Registrar
                </Button>
            </Group>
            {mcps.map((srv) => (
                <Paper key={srv.mcpUuid} withBorder p="xs">
                    <Group justify="space-between">
                        <Stack gap={2}>
                            <Group gap="xs">
                                <Text size="xs" fw={600}>
                                    {srv.name}
                                </Text>
                                <Badge size="xs" variant="light">
                                    {srv.lastStatus ?? 'Sin verificar'}
                                </Badge>
                            </Group>
                            <Text size="xs" c="dimmed">
                                {srv.endpointUrl}
                            </Text>
                        </Stack>
                        <Button
                            size="xs"
                            variant="light"
                            loading={busy}
                            onClick={() => {
                                setBusy(true);
                                void probeExternalMcp(projectUuid, srv.mcpUuid)
                                    .then((res) => {
                                        setMcpTools(res.tools);
                                        return loadAll();
                                    })
                                    .finally(() => setBusy(false));
                            }}
                        >
                            Probar conexión
                        </Button>
                    </Group>
                </Paper>
            ))}
            {mcpTools.length > 0 ? (
                <Text size="xs" c="teal">
                    Tools descubiertas: {mcpTools.join(', ')}
                </Text>
            ) : null}
        </Stack>
    );
};
