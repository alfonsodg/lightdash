import {
    Badge,
    Button,
    Group,
    Paper,
    SegmentedControl,
    Stack,
    Switch,
    Text,
    TextInput,
    Textarea,
} from '@mantine/core';
import { IconBook, IconBrain, IconTrash } from '@tabler/icons-react';
import { useCallback, useEffect, useState, type FC } from 'react';
import {
    createKnowledgeDoc,
    createMemory,
    deleteKnowledgeDoc,
    deleteMemory,
    fetchKnowledgeDocs,
    fetchMemories,
    type AgentBiKnowledgeDoc,
    type AgentBiMemory,
} from '../apiWave3';

type Props = {
    onError: (message: string | null) => void;
    projectUuid: string;
};

/**
 * Manages cross-thread distilled memories and project Knowledge Docs injected
 * safely into orchestrator prompts (#11).
 */
export const Wave3MemoryDocsTab: FC<Props> = ({ onError, projectUuid }) => {
    const [memories, setMemories] = useState<AgentBiMemory[]>([]);
    const [docs, setDocs] = useState<AgentBiKnowledgeDoc[]>([]);
    const [memText, setMemText] = useState('');
    const [memScope, setMemScope] = useState<'project' | 'user'>('project');
    const [docTitle, setDocTitle] = useState('');
    const [docContent, setDocContent] = useState('');
    const [alwaysInclude, setAlwaysInclude] = useState(true);
    const [busy, setBusy] = useState(false);

    const loadAll = useCallback(async () => {
        try {
            const [mems, loadedDocs] = await Promise.all([
                fetchMemories(projectUuid),
                fetchKnowledgeDocs(projectUuid),
            ]);
            setMemories(mems);
            setDocs(loadedDocs);
        } catch (err) {
            onError(
                err instanceof Error
                    ? err.message
                    : 'Error cargando memoria/docs',
            );
        }
    }, [onError, projectUuid]);

    useEffect(() => {
        void loadAll();
    }, [loadAll]);

    const handleAddMemory = async () => {
        if (!memText.trim()) return;
        setBusy(true);
        onError(null);
        try {
            await createMemory(projectUuid, {
                content: memText.trim(),
                scope: memScope,
            });
            setMemText('');
            await loadAll();
        } catch (err) {
            onError(
                err instanceof Error ? err.message : 'Error guardando memoria',
            );
        } finally {
            setBusy(false);
        }
    };

    const handleAddDoc = async () => {
        if (!docTitle.trim() || !docContent.trim()) return;
        setBusy(true);
        onError(null);
        try {
            await createKnowledgeDoc(projectUuid, {
                alwaysInclude,
                content: docContent.trim(),
                title: docTitle.trim(),
            });
            setDocTitle('');
            setDocContent('');
            await loadAll();
        } catch (err) {
            onError(
                err instanceof Error
                    ? err.message
                    : 'Error guardando documento',
            );
        } finally {
            setBusy(false);
        }
    };

    return (
        <Stack gap="sm" mt="sm">
            <Paper withBorder p="xs">
                <Stack gap="xs">
                    <Group gap="xs">
                        <IconBrain size={15} />
                        <Text size="xs" fw={600}>
                            Memoria Persistente ({memories.length})
                        </Text>
                    </Group>
                    <Group gap="xs" align="end">
                        <TextInput
                            flex={1}
                            size="xs"
                            placeholder="Ej. Reportar siempre HH netas..."
                            value={memText}
                            onChange={(e) => setMemText(e.currentTarget.value)}
                        />
                        <SegmentedControl
                            size="xs"
                            value={memScope}
                            onChange={(v) =>
                                setMemScope(v === 'user' ? 'user' : 'project')
                            }
                            data={[
                                { label: 'Proyecto', value: 'project' },
                                { label: 'Usuario', value: 'user' },
                            ]}
                        />
                        <Button
                            size="xs"
                            loading={busy}
                            onClick={() => void handleAddMemory()}
                        >
                            Guardar
                        </Button>
                    </Group>
                    {memories.map((mem) => (
                        <Group
                            key={mem.memoryUuid}
                            justify="space-between"
                            wrap="nowrap"
                        >
                            <Group gap="xs" wrap="nowrap">
                                <Badge size="xs" variant="light">
                                    {mem.scope}
                                </Badge>
                                <Text size="xs">{mem.content}</Text>
                            </Group>
                            <Button
                                size="xs"
                                variant="subtle"
                                color="red"
                                onClick={() =>
                                    void deleteMemory(
                                        projectUuid,
                                        mem.memoryUuid,
                                    ).then(loadAll)
                                }
                            >
                                <IconTrash size={12} />
                            </Button>
                        </Group>
                    ))}
                </Stack>
            </Paper>

            <Paper withBorder p="xs">
                <Stack gap="xs">
                    <Group gap="xs">
                        <IconBook size={15} />
                        <Text size="xs" fw={600}>
                            Knowledge Docs ({docs.length})
                        </Text>
                    </Group>
                    <Group gap="xs" align="end">
                        <TextInput
                            flex={1}
                            size="xs"
                            label="Título"
                            placeholder="Glosario de métricas"
                            value={docTitle}
                            onChange={(e) => setDocTitle(e.currentTarget.value)}
                        />
                        <Switch
                            size="xs"
                            label="Incluir siempre"
                            checked={alwaysInclude}
                            onChange={(e) =>
                                setAlwaysInclude(e.currentTarget.checked)
                            }
                        />
                    </Group>
                    <Textarea
                        size="xs"
                        minRows={2}
                        placeholder="Definiciones de negocio, reglas de cálculo o KPIs..."
                        value={docContent}
                        onChange={(e) => setDocContent(e.currentTarget.value)}
                    />
                    <Group justify="flex-end">
                        <Button
                            size="xs"
                            variant="light"
                            loading={busy}
                            onClick={() => void handleAddDoc()}
                        >
                            Agregar documento
                        </Button>
                    </Group>
                    {docs.map((doc) => (
                        <Group
                            key={doc.docUuid}
                            justify="space-between"
                            wrap="nowrap"
                        >
                            <Group gap="xs">
                                <Text size="xs" fw={600}>
                                    {doc.title}
                                </Text>
                                {doc.alwaysInclude ? (
                                    <Badge size="xs" color="teal">
                                        Siempre activo
                                    </Badge>
                                ) : null}
                            </Group>
                            <Button
                                size="xs"
                                variant="subtle"
                                color="red"
                                onClick={() =>
                                    void deleteKnowledgeDoc(
                                        projectUuid,
                                        doc.docUuid,
                                    ).then(loadAll)
                                }
                            >
                                <IconTrash size={12} />
                            </Button>
                        </Group>
                    ))}
                </Stack>
            </Paper>
        </Stack>
    );
};
