import {
    Button,
    Divider,
    Group,
    Modal,
    NumberInput,
    Select,
    SimpleGrid,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { useEffect, useState, type FC } from 'react';
import type { AgentBiExploreSummary } from '../api';
import type {
    DetalladoFieldMapping,
    DetalladoGoldConfig,
} from './detalladoConfigSchema';

type Props = {
    opened: boolean;
    config: DetalladoGoldConfig;
    explores: AgentBiExploreSummary[];
    onClose: () => void;
    onSave: (next: DetalladoGoldConfig) => void;
    onReset: () => void;
};

const FIELD_LABELS: Array<{
    key: keyof DetalladoFieldMapping;
    label: string;
    kind: 'dim' | 'metric';
}> = [
    { key: 'proyectoCode', label: 'Código Proyecto (CR)', kind: 'dim' },
    { key: 'proyectoName', label: 'Nombre Proyecto', kind: 'dim' },
    { key: 'semana', label: 'Semana / Período', kind: 'dim' },
    { key: 'disciplina', label: 'Disciplina / Especialidad', kind: 'dim' },
    { key: 'cuadrilla', label: 'Cuadrilla', kind: 'dim' },
    { key: 'categoriaObrero', label: 'Categoría Obrero', kind: 'dim' },
    { key: 'faseOrigen', label: 'Fase Origen (Campo)', kind: 'dim' },
    { key: 'faseFinal', label: 'Fase Final (Control)', kind: 'dim' },
    { key: 'frente', label: 'Frente de Trabajo', kind: 'dim' },
    { key: 'totalHoras', label: 'Métrica Total Horas', kind: 'metric' },
    { key: 'empleadosCount', label: 'Métrica Empleados', kind: 'metric' },
    { key: 'partesCount', label: 'Métrica Partes Diarios', kind: 'metric' },
];

/**
 * Configuration modal allowing users to remap ClickHouse bi_gold explores,
 * fields, alert thresholds, and HH classification keywords without code edits.
 */
export const DetalladoConfigModal: FC<Props> = ({
    opened,
    config,
    explores,
    onClose,
    onSave,
    onReset,
}) => {
    const [draft, setDraft] = useState<DetalladoGoldConfig>(config);

    useEffect(() => {
        if (opened) setDraft(config);
    }, [config, opened]);

    const selectedExplore =
        explores.find((e) => e.name === draft.exploreName) ?? explores[0];
    const dimOptions = (selectedExplore?.dimensions ?? []).map((d) => ({
        value: d.id,
        label: `${d.label} (${d.id})`,
    }));
    const metricOptions = (selectedExplore?.metrics ?? []).map((m) => ({
        value: m.id,
        label: `${m.label} (${m.id})`,
    }));
    const exploreOptions = explores.map((e) => ({
        value: e.name,
        label: e.label || e.name,
    }));

    return (
        <Modal
            opened={opened}
            onClose={onClose}
            size="lg"
            title="Configuración de Fuente Gold (ClickHouse)"
        >
            <Stack gap="sm">
                <Text c="dimmed" size="xs">
                    Ajusta el explore de ClickHouse, el mapeo de columnas y los
                    umbrales de semáforo/refaseo usados en la vista Detallado.
                </Text>
                <TextInput
                    description="Opcional: UUID del proyecto ClickHouse Gold (vacío = autodetección)"
                    label="Proyecto fuente Gold (UUID)"
                    placeholder="Auto-detectado (Cosapi Gold ClickHouse)"
                    size="xs"
                    value={draft.sourceProjectUuid ?? ''}
                    onChange={(e) =>
                        setDraft({
                            ...draft,
                            sourceProjectUuid: e.currentTarget.value,
                        })
                    }
                />
                <Select
                    data={exploreOptions}
                    label="Explore principal (Gold)"
                    searchable
                    size="xs"
                    value={draft.exploreName}
                    onChange={(val) => {
                        if (val) setDraft({ ...draft, exploreName: val });
                    }}
                />
                <Divider label="Mapeo de dimensiones y métricas" />
                <SimpleGrid cols={2} spacing="xs">
                    {FIELD_LABELS.map(({ key, label, kind }) => (
                        <Select
                            key={key}
                            data={kind === 'dim' ? dimOptions : metricOptions}
                            label={label}
                            searchable
                            size="xs"
                            value={draft.fields[key]}
                            onChange={(val) => {
                                if (!val) return;
                                setDraft({
                                    ...draft,
                                    fields: { ...draft.fields, [key]: val },
                                });
                            }}
                        />
                    ))}
                </SimpleGrid>
                <Divider label="Umbrales de control (%)" />
                <SimpleGrid cols={4} spacing="xs">
                    <NumberInput
                        label="Revisar ≥ %"
                        min={1}
                        max={50}
                        size="xs"
                        value={draft.thresholds.revisarAlertPct}
                        onChange={(v) =>
                            setDraft({
                                ...draft,
                                thresholds: {
                                    ...draft.thresholds,
                                    revisarAlertPct: Number(v) || 3,
                                },
                            })
                        }
                    />
                    <NumberInput
                        label="Refaseo tol. %"
                        min={1}
                        max={20}
                        size="xs"
                        value={draft.thresholds.refaseoToleranciaPct}
                        onChange={(v) =>
                            setDraft({
                                ...draft,
                                thresholds: {
                                    ...draft.thresholds,
                                    refaseoToleranciaPct: Number(v) || 2,
                                },
                            })
                        }
                    />
                    <NumberInput
                        label="Refaseo crít. %"
                        min={1}
                        max={50}
                        size="xs"
                        value={draft.thresholds.refaseoCriticoPct}
                        onChange={(v) =>
                            setDraft({
                                ...draft,
                                thresholds: {
                                    ...draft.thresholds,
                                    refaseoCriticoPct: Number(v) || 5,
                                },
                            })
                        }
                    />
                    <NumberInput
                        label="Mín. HH cuadrilla"
                        min={10}
                        max={5000}
                        size="xs"
                        value={draft.thresholds.minHhCuadrilla}
                        onChange={(v) =>
                            setDraft({
                                ...draft,
                                thresholds: {
                                    ...draft.thresholds,
                                    minHhCuadrilla: Number(v) || 150,
                                },
                            })
                        }
                    />
                </SimpleGrid>
                <Divider label="Reglas de clasificación de HH (palabras clave CSV)" />
                <SimpleGrid cols={2} spacing="xs">
                    <TextInput
                        label="Indirectos y soporte"
                        size="xs"
                        value={draft.classification.indirectosKeywords}
                        onChange={(e) =>
                            setDraft({
                                ...draft,
                                classification: {
                                    ...draft.classification,
                                    indirectosKeywords: e.currentTarget.value,
                                },
                            })
                        }
                    />
                    <TextInput
                        label="Stand by / paradas"
                        size="xs"
                        value={draft.classification.standByKeywords}
                        onChange={(e) =>
                            setDraft({
                                ...draft,
                                classification: {
                                    ...draft.classification,
                                    standByKeywords: e.currentTarget.value,
                                },
                            })
                        }
                    />
                </SimpleGrid>
                <Group justify="space-between" mt="sm">
                    <Button
                        color="gray"
                        size="xs"
                        variant="subtle"
                        onClick={() => {
                            onReset();
                            onClose();
                        }}
                    >
                        Restaurar valores por defecto
                    </Button>
                    <Group gap="xs">
                        <Button
                            color="gray"
                            size="xs"
                            variant="default"
                            onClick={onClose}
                        >
                            Cancelar
                        </Button>
                        <Button
                            color="orange"
                            size="xs"
                            onClick={() => {
                                onSave(draft);
                                onClose();
                            }}
                        >
                            Guardar y aplicar
                        </Button>
                    </Group>
                </Group>
            </Stack>
        </Modal>
    );
};
