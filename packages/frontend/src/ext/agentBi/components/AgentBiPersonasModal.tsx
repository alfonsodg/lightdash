import {
    ActionIcon,
    Alert,
    Badge,
    Button,
    Group,
    Modal,
    MultiSelect,
    Paper,
    ScrollArea,
    Stack,
    Switch,
    Tabs,
    Text,
    Textarea,
    TextInput,
} from '@mantine/core';
import {
    IconCheck,
    IconRobot,
    IconShieldCheck,
    IconTrash,
} from '@tabler/icons-react';
import { useCallback, useEffect, useState, type FC } from 'react';
import {
    createPersona,
    deletePersona,
    deleteVerifiedAnswer,
    fetchPersonas,
    fetchVerifiedAnswers,
    updatePersona,
    type AgentBiPersona,
    type AgentBiVerifiedAnswer,
} from '../api';

type Props = {
    availableExplores: string[];
    onClose: () => void;
    onPersonasUpdated?: (personas: AgentBiPersona[]) => void;
    opened: boolean;
    projectUuid: string;
};

/**
 * Unified modal for managing Multi-Agent Personas (#9) and Verified Answers /
 * Golden SQL (#8) scoped to the active project.
 */
export const AgentBiPersonasModal: FC<Props> = ({
    availableExplores,
    onClose,
    onPersonasUpdated,
    opened,
    projectUuid,
}) => {
    const [personas, setPersonas] = useState<AgentBiPersona[]>([]);
    const [verified, setVerified] = useState<AgentBiVerifiedAnswer[]>([]);
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [instructions, setInstructions] = useState('');
    const [allowedExplores, setAllowedExplores] = useState<string[]>([]);
    const [isDefault, setIsDefault] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const reloadAll = useCallback(async () => {
        if (!projectUuid) return;
        const [pList, vList] = await Promise.all([
            fetchPersonas(projectUuid),
            fetchVerifiedAnswers(projectUuid),
        ]);
        setPersonas(pList);
        setVerified(vList);
        onPersonasUpdated?.(pList);
    }, [onPersonasUpdated, projectUuid]);

    useEffect(() => {
        if (opened) {
            void reloadAll();
        }
    }, [opened, reloadAll]);

    const resetForm = () => {
        setEditingId(null);
        setName('');
        setDescription('');
        setInstructions('');
        setAllowedExplores([]);
        setIsDefault(false);
        setError(null);
    };

    const handleSavePersona = async () => {
        if (!name.trim()) {
            setError('Ingresa un nombre para la persona.');
            return;
        }
        setSaving(true);
        setError(null);
        try {
            if (editingId) {
                await updatePersona(projectUuid, editingId, {
                    allowedExplores,
                    description,
                    instructions,
                    isDefault,
                    name: name.trim(),
                });
            } else {
                await createPersona(projectUuid, {
                    allowedExplores,
                    description,
                    instructions,
                    isDefault,
                    name: name.trim(),
                });
            }
            resetForm();
            await reloadAll();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'No se pudo guardar la persona.',
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            opened={opened}
            onClose={onClose}
            title="Agentes y Respuestas Verificadas"
            size="lg"
        >
            <Tabs defaultValue="personas">
                <Tabs.List mb="sm">
                    <Tabs.Tab
                        value="personas"
                        leftSection={<IconRobot size={14} />}
                    >
                        Personas ({personas.length})
                    </Tabs.Tab>
                    <Tabs.Tab
                        value="verified"
                        leftSection={<IconShieldCheck size={14} />}
                    >
                        Golden SQL ({verified.length})
                    </Tabs.Tab>
                </Tabs.List>

                <Tabs.Panel value="personas">
                    <Stack gap="sm">
                        {error ? (
                            <Alert color="red" fz="xs">
                                {error}
                            </Alert>
                        ) : null}
                        <Paper withBorder p="sm" radius="sm">
                            <Stack gap="xs">
                                <Group grow>
                                    <TextInput
                                        size="xs"
                                        label="Nombre de persona"
                                        placeholder="Ej. Analista Financiero"
                                        value={name}
                                        onChange={(e) =>
                                            setName(e.currentTarget.value)
                                        }
                                    />
                                    <TextInput
                                        size="xs"
                                        label="Descripción"
                                        placeholder="Enfoque y rol"
                                        value={description}
                                        onChange={(e) =>
                                            setDescription(
                                                e.currentTarget.value,
                                            )
                                        }
                                    />
                                </Group>
                                <Textarea
                                    size="xs"
                                    minRows={2}
                                    label="Instrucciones del sistema"
                                    placeholder="Define reglas de negocio, formato o métricas prioritarias..."
                                    value={instructions}
                                    onChange={(e) =>
                                        setInstructions(e.currentTarget.value)
                                    }
                                />
                                <MultiSelect
                                    size="xs"
                                    label="Explores permitidos (opcional)"
                                    placeholder="Todos los explores visibles"
                                    data={availableExplores}
                                    value={allowedExplores}
                                    onChange={setAllowedExplores}
                                    searchable
                                    clearable
                                />
                                <Group justify="space-between">
                                    <Switch
                                        size="xs"
                                        label="Persona por defecto del proyecto"
                                        checked={isDefault}
                                        onChange={(e) =>
                                            setIsDefault(
                                                e.currentTarget.checked,
                                            )
                                        }
                                    />
                                    <Group gap="xs">
                                        {editingId ? (
                                            <Button
                                                size="xs"
                                                variant="subtle"
                                                onClick={resetForm}
                                            >
                                                Cancelar edición
                                            </Button>
                                        ) : null}
                                        <Button
                                            size="xs"
                                            color="indigo"
                                            loading={saving}
                                            leftSection={
                                                <IconCheck size={14} />
                                            }
                                            onClick={() =>
                                                void handleSavePersona()
                                            }
                                        >
                                            {editingId
                                                ? 'Actualizar persona'
                                                : 'Crear persona'}
                                        </Button>
                                    </Group>
                                </Group>
                            </Stack>
                        </Paper>

                        <ScrollArea.Autosize mah={240}>
                            <Stack gap="xs">
                                {personas.length === 0 ? (
                                    <Text
                                        fz="xs"
                                        c="dimmed"
                                        ta="center"
                                        py="sm"
                                    >
                                        Sin personas configuradas. El agente usa
                                        el perfil estándar.
                                    </Text>
                                ) : (
                                    personas.map((persona) => (
                                        <Paper
                                            key={persona.agentUuid}
                                            withBorder
                                            p="xs"
                                        >
                                            <Group
                                                justify="space-between"
                                                wrap="nowrap"
                                            >
                                                <Stack gap={2} miw={0} flex={1}>
                                                    <Group gap={6}>
                                                        <Text fz="xs" fw={700}>
                                                            {persona.name}
                                                        </Text>
                                                        {persona.isDefault ? (
                                                            <Badge
                                                                size="xs"
                                                                color="indigo"
                                                            >
                                                                Default
                                                            </Badge>
                                                        ) : null}
                                                        <Badge
                                                            size="xs"
                                                            variant="outline"
                                                        >
                                                            v{persona.version}
                                                        </Badge>
                                                    </Group>
                                                    <Text
                                                        fz="xs"
                                                        c="dimmed"
                                                        truncate
                                                    >
                                                        {persona.instructions ||
                                                            persona.description}
                                                    </Text>
                                                </Stack>
                                                <Group gap={4}>
                                                    <Button
                                                        size="compact-xs"
                                                        variant="light"
                                                        onClick={() => {
                                                            setEditingId(
                                                                persona.agentUuid,
                                                            );
                                                            setName(
                                                                persona.name,
                                                            );
                                                            setDescription(
                                                                persona.description,
                                                            );
                                                            setInstructions(
                                                                persona.instructions,
                                                            );
                                                            setAllowedExplores(
                                                                persona.allowedExplores,
                                                            );
                                                            setIsDefault(
                                                                persona.isDefault,
                                                            );
                                                        }}
                                                    >
                                                        Editar
                                                    </Button>
                                                    <ActionIcon
                                                        size="sm"
                                                        color="red"
                                                        variant="subtle"
                                                        aria-label={`Eliminar persona ${persona.name}`}
                                                        onClick={() => {
                                                            void deletePersona(
                                                                projectUuid,
                                                                persona.agentUuid,
                                                            ).then(() =>
                                                                reloadAll(),
                                                            );
                                                        }}
                                                    >
                                                        <IconTrash size={14} />
                                                    </ActionIcon>
                                                </Group>
                                            </Group>
                                        </Paper>
                                    ))
                                )}
                            </Stack>
                        </ScrollArea.Autosize>
                    </Stack>
                </Tabs.Panel>

                <Tabs.Panel value="verified">
                    <ScrollArea.Autosize mah={360}>
                        <Stack gap="xs">
                            {verified.length === 0 ? (
                                <Text fz="xs" c="dimmed" ta="center" py="md">
                                    Aún no hay respuestas verificadas. Usa el
                                    botón Verificar en cualquier resultado de
                                    consulta para guardarlo como Golden SQL.
                                </Text>
                            ) : (
                                verified.map((item) => (
                                    <Paper
                                        key={item.verifiedUuid}
                                        withBorder
                                        p="xs"
                                    >
                                        <Group
                                            justify="space-between"
                                            wrap="nowrap"
                                        >
                                            <Stack gap={2} miw={0} flex={1}>
                                                <Group gap={6}>
                                                    <Text fz="xs" fw={700}>
                                                        {item.question}
                                                    </Text>
                                                    {item.exploreName ? (
                                                        <Badge
                                                            size="xs"
                                                            color="teal"
                                                            variant="light"
                                                        >
                                                            {item.exploreName}
                                                        </Badge>
                                                    ) : null}
                                                </Group>
                                                {item.compiledSql ? (
                                                    <Text
                                                        fz="xs"
                                                        ff="monospace"
                                                        c="dimmed"
                                                        truncate
                                                    >
                                                        {item.compiledSql}
                                                    </Text>
                                                ) : null}
                                            </Stack>
                                            <ActionIcon
                                                size="sm"
                                                color="red"
                                                variant="subtle"
                                                aria-label={`Eliminar respuesta ${item.question}`}
                                                onClick={() => {
                                                    void deleteVerifiedAnswer(
                                                        projectUuid,
                                                        item.verifiedUuid,
                                                    ).then(() => reloadAll());
                                                }}
                                            >
                                                <IconTrash size={14} />
                                            </ActionIcon>
                                        </Group>
                                    </Paper>
                                ))
                            )}
                        </Stack>
                    </ScrollArea.Autosize>
                </Tabs.Panel>
            </Tabs>
        </Modal>
    );
};
