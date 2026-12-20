import {
    Alert,
    Anchor,
    Button,
    Group,
    Modal,
    Select,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { IconCheck, IconDeviceFloppy } from '@tabler/icons-react';
import { useEffect, useState, type FC } from 'react';
import {
    fetchProjectSpaces,
    saveChartToLightdash,
    type AgentBiSavedChartResult,
    type AgentBiSpaceSummary,
    type SaveChartType,
} from '../api';

type Props = {
    chartType: SaveChartType;
    defaultName: string;
    dimensions: string[];
    exploreName: string;
    filters?: Record<string, unknown>;
    metrics: string[];
    onClose: () => void;
    opened: boolean;
    projectUuid: string;
};

/** Modal enabling editor+ users to promote a Personalizado or AI visualization into a Lightdash Saved Chart. */
export const SaveToLightdashModal: FC<Props> = ({
    chartType,
    defaultName,
    dimensions,
    exploreName,
    filters,
    metrics,
    onClose,
    opened,
    projectUuid,
}) => {
    const [spaces, setSpaces] = useState<AgentBiSpaceSummary[]>([]);
    const [spaceUuid, setSpaceUuid] = useState<string>('');
    const [name, setName] = useState<string>(defaultName);
    const [description, setDescription] = useState<string>('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [saved, setSaved] = useState<AgentBiSavedChartResult | null>(null);

    useEffect(() => {
        if (!opened || !projectUuid) return;
        setName(defaultName);
        setError(null);
        setSaved(null);
        let cancelled = false;
        void fetchProjectSpaces(projectUuid).then((list) => {
            if (cancelled) return;
            setSpaces(list);
            if (list[0]) {
                setSpaceUuid((prev) => prev || list[0].spaceUuid);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [defaultName, opened, projectUuid]);

    const handleSave = async () => {
        if (
            !spaceUuid ||
            !name.trim() ||
            !exploreName ||
            metrics.length === 0
        ) {
            setError('Selecciona un espacio y un nombre válido.');
            return;
        }
        setSaving(true);
        setError(null);
        try {
            const result = await saveChartToLightdash(projectUuid, {
                chartType,
                description: description.trim() || undefined,
                dimensions,
                exploreName,
                ...(filters !== undefined ? { filters } : {}),
                metrics,
                name: name.trim(),
                spaceUuid,
            });
            setSaved(result);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'No se pudo guardar el gráfico en Lightdash.',
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            opened={opened}
            title="Guardar gráfico en Lightdash"
            onClose={onClose}
        >
            <Stack gap="sm">
                <TextInput
                    label="Nombre del gráfico"
                    required
                    value={name}
                    onChange={(e) => setName(e.currentTarget.value)}
                />
                <TextInput
                    label="Descripción (opcional)"
                    value={description}
                    onChange={(e) => setDescription(e.currentTarget.value)}
                />
                <Select
                    data={spaces.map((s) => ({
                        label: s.name,
                        value: s.spaceUuid,
                    }))}
                    label="Espacio destino"
                    placeholder="Selecciona un espacio"
                    required
                    value={spaceUuid || null}
                    onChange={(v) => setSpaceUuid(v ?? '')}
                />
                {error ? (
                    <Alert color="red" variant="light">
                        <Text size="xs">{error}</Text>
                    </Alert>
                ) : null}
                {saved ? (
                    <Alert
                        color="teal"
                        icon={<IconCheck size={16} />}
                        variant="light"
                    >
                        <Text size="xs">
                            Gráfico guardado:{' '}
                            <Anchor href={saved.url} target="_blank">
                                {saved.name}
                            </Anchor>
                        </Text>
                    </Alert>
                ) : null}
                <Group justify="flex-end" mt="xs">
                    <Button variant="default" onClick={onClose}>
                        Cerrar
                    </Button>
                    <Button
                        leftSection={<IconDeviceFloppy size={14} />}
                        loading={saving}
                        onClick={() => void handleSave()}
                    >
                        Guardar en Lightdash
                    </Button>
                </Group>
            </Stack>
        </Modal>
    );
};
