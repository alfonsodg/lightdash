import {
    ActionIcon,
    Badge,
    Button,
    Group,
    Loader,
    Paper,
    Stack,
    Text,
    TextInput,
    ThemeIcon,
} from '@mantine/core';
import { IconSend, IconSparkles, IconX } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import classes from './AgentBiFloatingAssistant.module.css';
import type { ExplainerMessage } from './AgentBiFocusedView';

type Props = {
    contextLabel: string;
    explaining: boolean;
    messages: ExplainerMessage[];
    onSendMessage: (question?: string) => void;
};

const QUICK_PROMPTS = [
    { label: 'Explica lo que se muestra', prompt: undefined },
    {
        label: 'Cuellos de botella',
        prompt: 'Identifica los principales cuellos de botella o valores críticos en lo que se muestra.',
    },
    {
        label: 'Resumen ejecutivo',
        prompt: 'Resume en 3 puntos clave las métricas y tablas visibles.',
    },
] as const;

/**
 * Floating bottom-right conversational assistant widget for Vista General and Vista Enfocada (#42).
 * Explains visible metrics, charts, tables, and selected items using the active view context.
 */
export const AgentBiFloatingAssistant: FC<Props> = ({
    contextLabel,
    explaining,
    messages,
    onSendMessage,
}) => {
    const [opened, setOpened] = useState(false);
    const [draft, setDraft] = useState('');

    const handleSubmit = () => {
        const trimmed = draft.trim();
        if (!trimmed || explaining) return;
        onSendMessage(trimmed);
        setDraft('');
    };

    return (
        <div className={classes.floatingAnchor}>
            {opened ? (
                <Paper className={classes.panel} p="sm" radius="md">
                    <Stack gap="xs">
                        <Group justify="space-between" wrap="nowrap">
                            <Group gap="xs" wrap="nowrap">
                                <ThemeIcon color="indigo" radius="xl" size="sm">
                                    <IconSparkles size={14} />
                                </ThemeIcon>
                                <Stack gap={0}>
                                    <Text fw={700} size="xs">
                                        Asistente IA · Vista
                                    </Text>
                                    <Badge
                                        color="indigo"
                                        size="xs"
                                        variant="light"
                                    >
                                        {contextLabel}
                                    </Badge>
                                </Stack>
                            </Group>
                            <ActionIcon
                                aria-label="Cerrar asistente"
                                size="sm"
                                variant="subtle"
                                onClick={() => setOpened(false)}
                            >
                                <IconX size={15} />
                            </ActionIcon>
                        </Group>

                        <Group gap={6} wrap="wrap">
                            {QUICK_PROMPTS.map((item) => (
                                <Button
                                    key={item.label}
                                    disabled={explaining}
                                    size="compact-xs"
                                    variant="light"
                                    onClick={() => onSendMessage(item.prompt)}
                                >
                                    {item.label}
                                </Button>
                            ))}
                        </Group>

                        <Stack className={classes.messagesArea} gap="xs" py={4}>
                            {messages.length === 0 ? (
                                <Text c="dimmed" size="xs">
                                    Consulta sobre los gráficos, métricas o
                                    tablas visibles en esta vista.
                                </Text>
                            ) : (
                                messages.map((msg) => (
                                    <div
                                        key={msg.id}
                                        className={
                                            msg.role === 'user'
                                                ? classes.userBubble
                                                : classes.assistantBubble
                                        }
                                    >
                                        <Text size="xs">{msg.text}</Text>
                                    </div>
                                ))
                            )}
                            {explaining && (
                                <Group gap="xs">
                                    <Loader color="indigo" size="xs" />
                                    <Text c="dimmed" size="xs">
                                        Analizando vista actual...
                                    </Text>
                                </Group>
                            )}
                        </Stack>

                        <Group gap="xs" wrap="nowrap">
                            <TextInput
                                flex={1}
                                placeholder="Pregunta sobre métricas, tablas o selección..."
                                size="xs"
                                value={draft}
                                onChange={(e) =>
                                    setDraft(e.currentTarget.value)
                                }
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleSubmit();
                                    }
                                }}
                            />
                            <ActionIcon
                                aria-label="Enviar consulta"
                                color="indigo"
                                disabled={!draft.trim() || explaining}
                                size="md"
                                variant="filled"
                                onClick={handleSubmit}
                            >
                                <IconSend size={14} />
                            </ActionIcon>
                        </Group>
                    </Stack>
                </Paper>
            ) : (
                <Button
                    color="indigo"
                    leftSection={<IconSparkles size={16} />}
                    radius="xl"
                    size="sm"
                    onClick={() => setOpened(true)}
                >
                    Asistente IA
                </Button>
            )}
        </div>
    );
};
