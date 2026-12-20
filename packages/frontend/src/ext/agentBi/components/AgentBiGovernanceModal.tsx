import {
    Alert,
    Badge,
    Button,
    Group,
    Modal,
    Paper,
    ScrollArea,
    Stack,
    Switch,
    Table,
    Tabs,
    Text,
    TextInput,
} from '@mantine/core';
import {
    IconActivity,
    IconCheck,
    IconCpu,
    IconThumbUp,
} from '@tabler/icons-react';
import { useCallback, useEffect, useState, type FC } from 'react';
import {
    fetchGovernanceSummary,
    saveGovernanceSettings,
    type AgentBiGovernanceSummary,
} from '../api';

type Props = {
    onClose: () => void;
    opened: boolean;
    projectUuid: string;
};

const CAPABILITY_KEYS = [
    { key: 'discovery', label: 'Descubrimiento de catálogo' },
    { key: 'run_metric_query', label: 'Consultas métricas' },
    { key: 'raw_sql', label: 'SQL directo (solo lectura + aprobación)' },
    { key: 'content_write', label: 'Crear/editar gráficos y dashboards' },
    { key: 'export_data', label: 'Exportaciones y envíos programados' },
];

/**
 * Org Admin Governance console (#10): capability toggles, default LLM model
 * override, token usage summary, user feedback log, and agent audit trail.
 */
export const AgentBiGovernanceModal: FC<Props> = ({
    onClose,
    opened,
    projectUuid,
}) => {
    const [summary, setSummary] = useState<AgentBiGovernanceSummary | null>(
        null,
    );
    const [toggles, setToggles] = useState<Record<string, boolean>>({});
    const [defaultModel, setDefaultModel] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [savedMsg, setSavedMsg] = useState(false);
    const [saving, setSaving] = useState(false);

    const loadSummary = useCallback(async () => {
        if (!projectUuid) return;
        setError(null);
        try {
            const data = await fetchGovernanceSummary(projectUuid);
            setSummary(data);
            setToggles(data.settings?.capabilityToggles ?? {});
            setDefaultModel(data.settings?.defaultModel ?? '');
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Requiere permisos de administrador de organización o proyecto.',
            );
        }
    }, [projectUuid]);

    useEffect(() => {
        if (opened) {
            setSavedMsg(false);
            void loadSummary();
        }
    }, [loadSummary, opened]);

    const handleSaveSettings = async () => {
        setSaving(true);
        setSavedMsg(false);
        setError(null);
        try {
            await saveGovernanceSettings(projectUuid, {
                capabilityToggles: toggles,
                defaultModel: defaultModel.trim() || null,
            });
            setSavedMsg(true);
            await loadSummary();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'No se pudo guardar la configuración.',
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            opened={opened}
            onClose={onClose}
            title="Gobernanza y Auditoría IA"
            size="xl"
        >
            {error ? (
                <Alert color="red" fz="xs" mb="sm">
                    {error}
                </Alert>
            ) : null}
            {savedMsg ? (
                <Alert color="teal" fz="xs" mb="sm">
                    Configuración de gobernanza guardada.
                </Alert>
            ) : null}
            <Tabs defaultValue="usage">
                <Tabs.List mb="sm">
                    <Tabs.Tab value="usage" leftSection={<IconCpu size={14} />}>
                        Modelos, Capacidades y Uso
                    </Tabs.Tab>
                    <Tabs.Tab
                        value="feedback"
                        leftSection={<IconThumbUp size={14} />}
                    >
                        Feedback ({summary?.feedback.length ?? 0})
                    </Tabs.Tab>
                    <Tabs.Tab
                        value="audit"
                        leftSection={<IconActivity size={14} />}
                    >
                        Auditoría ({summary?.auditLogs.length ?? 0})
                    </Tabs.Tab>
                </Tabs.List>

                <Tabs.Panel value="usage">
                    <Stack gap="sm">
                        <Paper withBorder p="sm" radius="sm">
                            <Stack gap="xs">
                                <TextInput
                                    size="xs"
                                    label="Modelo LLM por defecto del proyecto (opcional)"
                                    placeholder="Ej. qwen35b-orchestrator"
                                    value={defaultModel}
                                    onChange={(e) =>
                                        setDefaultModel(e.currentTarget.value)
                                    }
                                />
                                {CAPABILITY_KEYS.map((cap) => (
                                    <Switch
                                        key={cap.key}
                                        size="xs"
                                        label={cap.label}
                                        checked={
                                            toggles[cap.key] ??
                                            cap.key !== 'raw_sql'
                                        }
                                        onChange={(e) =>
                                            setToggles((prev) => ({
                                                ...prev,
                                                [cap.key]:
                                                    e.currentTarget.checked,
                                            }))
                                        }
                                    />
                                ))}
                                <Group justify="flex-end">
                                    <Button
                                        size="xs"
                                        color="indigo"
                                        loading={saving}
                                        leftSection={<IconCheck size={14} />}
                                        onClick={() =>
                                            void handleSaveSettings()
                                        }
                                    >
                                        Guardar gobernanza
                                    </Button>
                                </Group>
                            </Stack>
                        </Paper>

                        <Table striped highlightOnHover fz="xs">
                            <Table.Thead>
                                <Table.Tr>
                                    <Table.Th>Modelo</Table.Th>
                                    <Table.Th>Turnos</Table.Th>
                                    <Table.Th>Prompt Tokens</Table.Th>
                                    <Table.Th>Completion Tokens</Table.Th>
                                </Table.Tr>
                            </Table.Thead>
                            <Table.Tbody>
                                {(summary?.usage ?? []).map((row) => (
                                    <Table.Tr key={row.model}>
                                        <Table.Td>{row.model}</Table.Td>
                                        <Table.Td>{row.turns}</Table.Td>
                                        <Table.Td>{row.promptTokens}</Table.Td>
                                        <Table.Td>
                                            {row.completionTokens}
                                        </Table.Td>
                                    </Table.Tr>
                                ))}
                            </Table.Tbody>
                        </Table>
                    </Stack>
                </Tabs.Panel>

                <Tabs.Panel value="feedback">
                    <ScrollArea.Autosize mah={340}>
                        <Stack gap="xs">
                            {(summary?.feedback ?? []).map((fb) => (
                                <Paper
                                    key={`${fb.messageUuid}-${fb.createdAt}`}
                                    withBorder
                                    p="xs"
                                >
                                    <Group justify="space-between" mb={4}>
                                        <Text fz="xs" fw={700}>
                                            {fb.threadTitle || fb.threadUuid}
                                        </Text>
                                        <Badge
                                            size="xs"
                                            color={
                                                fb.rating === 'up'
                                                    ? 'teal'
                                                    : 'red'
                                            }
                                        >
                                            {fb.rating === 'up'
                                                ? 'Positivo'
                                                : 'Negativo'}
                                        </Badge>
                                    </Group>
                                    <Text fz="xs" c="dimmed">
                                        {fb.messageContent}
                                    </Text>
                                    {fb.comment ? (
                                        <Text fz="xs" mt={4}>
                                            Nota: {fb.comment}
                                        </Text>
                                    ) : null}
                                </Paper>
                            ))}
                        </Stack>
                    </ScrollArea.Autosize>
                </Tabs.Panel>

                <Tabs.Panel value="audit">
                    <ScrollArea.Autosize mah={340}>
                        <Table striped highlightOnHover fz="xs">
                            <Table.Thead>
                                <Table.Tr>
                                    <Table.Th>Fecha</Table.Th>
                                    <Table.Th>Acción</Table.Th>
                                    <Table.Th>Entidad</Table.Th>
                                </Table.Tr>
                            </Table.Thead>
                            <Table.Tbody>
                                {(summary?.auditLogs ?? []).map((entry) => (
                                    <Table.Tr key={entry.auditLogId}>
                                        <Table.Td>{entry.createdAt}</Table.Td>
                                        <Table.Td>{entry.action}</Table.Td>
                                        <Table.Td>{entry.entityType}</Table.Td>
                                    </Table.Tr>
                                ))}
                            </Table.Tbody>
                        </Table>
                    </ScrollArea.Autosize>
                </Tabs.Panel>
            </Tabs>
        </Modal>
    );
};
