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
    Tooltip,
} from '@mantine/core';
import {
    IconMicrophone,
    IconPlayerPlay,
    IconPlayerStop,
    IconRepeat,
    IconSend,
    IconSparkles,
    IconVolume,
    IconVolumeOff,
    IconX,
} from '@tabler/icons-react';
import { useEffect, useRef, useState, type FC } from 'react';
import { useAgentBiVoice } from '../hooks/useAgentBiVoice';
import classes from './AgentBiFloatingAssistant.module.css';
import type { ExplainerMessage } from './AgentBiFocusedView';

type Props = {
    contextLabel: string;
    explaining: boolean;
    messages: ExplainerMessage[];
    onSendMessage: (question?: string) => void;
    projectUuid?: string;
};

const QUICK_PROMPTS = [
    { label: 'Explica lo que se muestra', prompt: undefined },
    {
        label: 'Alertas y refaseo',
        prompt: 'Analiza las cuadrillas con alerta, las HH no directas y los principales cambios de refaseo visibles.',
    },
    {
        label: 'Resumen ejecutivo',
        prompt: 'Resume en 3 puntos clave los resultados de cuadrillas, HH obreras y refaseo de HH que se muestran.',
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
    projectUuid,
}) => {
    const [opened, setOpened] = useState(false);
    const [draft, setDraft] = useState('');
    const lastSpokenIdRef = useRef<string | null>(null);

    const {
        autoSpeak,
        setAutoSpeak,
        speakingMessageId,
        speakMessage,
        stopSpeaking,
        sttError,
        sttMode,
        sttSupported,
        toggleSttMode,
        ttsError,
        ttsLoadingId,
    } = useAgentBiVoice({
        projectUuid,
        onTranscript: setDraft,
        onAutoSubmit: (text) => {
            if (!explaining) {
                onSendMessage(text);
            }
        },
    });

    useEffect(() => {
        if (!autoSpeak || !projectUuid || explaining) return;
        const latestAssistant = [...messages]
            .reverse()
            .find((m) => m.role === 'assistant' && m.text.trim().length > 0);
        if (latestAssistant && latestAssistant.id !== lastSpokenIdRef.current) {
            lastSpokenIdRef.current = latestAssistant.id;
            void speakMessage(latestAssistant.id, latestAssistant.text);
        }
    }, [autoSpeak, explaining, messages, projectUuid, speakMessage]);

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
                            <Group gap={4} wrap="nowrap">
                                {projectUuid && (
                                    <Tooltip
                                        label={
                                            autoSpeak
                                                ? 'Desactivar lectura automática (Paradee TTS)'
                                                : 'Activar lectura automática (Paradee TTS)'
                                        }
                                    >
                                        <ActionIcon
                                            aria-label="Voz automática (TTS)"
                                            color={
                                                autoSpeak ? 'indigo' : 'gray'
                                            }
                                            size="sm"
                                            variant={
                                                autoSpeak ? 'filled' : 'subtle'
                                            }
                                            onClick={() => {
                                                if (autoSpeak) stopSpeaking();
                                                setAutoSpeak((v) => !v);
                                            }}
                                        >
                                            {autoSpeak ? (
                                                <IconVolume size={14} />
                                            ) : (
                                                <IconVolumeOff size={14} />
                                            )}
                                        </ActionIcon>
                                    </Tooltip>
                                )}
                                <ActionIcon
                                    aria-label="Cerrar asistente"
                                    size="sm"
                                    variant="subtle"
                                    onClick={() => setOpened(false)}
                                >
                                    <IconX size={15} />
                                </ActionIcon>
                            </Group>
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
                                        {msg.role === 'assistant' &&
                                            projectUuid && (
                                                <Group
                                                    justify="flex-end"
                                                    mt={4}
                                                >
                                                    <ActionIcon
                                                        aria-label={
                                                            speakingMessageId ===
                                                            msg.id
                                                                ? 'Detener audio'
                                                                : 'Escuchar respuesta'
                                                        }
                                                        color="indigo"
                                                        loading={
                                                            ttsLoadingId ===
                                                            msg.id
                                                        }
                                                        size="xs"
                                                        variant="subtle"
                                                        onClick={() =>
                                                            void speakMessage(
                                                                msg.id,
                                                                msg.text,
                                                            )
                                                        }
                                                    >
                                                        {speakingMessageId ===
                                                        msg.id ? (
                                                            <IconPlayerStop
                                                                size={12}
                                                            />
                                                        ) : (
                                                            <IconPlayerPlay
                                                                size={12}
                                                            />
                                                        )}
                                                    </ActionIcon>
                                                </Group>
                                            )}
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

                        {(sttMode !== 'off' || sttError || ttsError) && (
                            <Text
                                c={sttError || ttsError ? 'red' : 'indigo'}
                                size="xs"
                            >
                                {sttError ||
                                    ttsError ||
                                    (sttMode === 'single'
                                        ? 'Escuchando (1 turno · envía tras 1s de silencio)...'
                                        : 'Escucha permanente activa (envía tras 1s de silencio)...')}
                            </Text>
                        )}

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
                            <Tooltip
                                label={
                                    sttSupported
                                        ? 'Dictado 1 turno (auto-envía tras 1s de silencio)'
                                        : 'Requiere Chrome con SpeechRecognition'
                                }
                            >
                                <ActionIcon
                                    aria-label="Micrófono 1 turno"
                                    color={
                                        sttMode === 'single' ? 'red' : 'gray'
                                    }
                                    disabled={!sttSupported || explaining}
                                    size="md"
                                    variant={
                                        sttMode === 'single'
                                            ? 'filled'
                                            : 'light'
                                    }
                                    onClick={() => toggleSttMode('single')}
                                >
                                    <IconMicrophone size={14} />
                                </ActionIcon>
                            </Tooltip>
                            <Tooltip
                                label={
                                    sttSupported
                                        ? 'Dictado permanente (continuo hasta detener)'
                                        : 'Requiere Chrome con SpeechRecognition'
                                }
                            >
                                <ActionIcon
                                    aria-label="Micrófono permanente"
                                    color={
                                        sttMode === 'continuous'
                                            ? 'red'
                                            : 'gray'
                                    }
                                    disabled={!sttSupported || explaining}
                                    size="md"
                                    variant={
                                        sttMode === 'continuous'
                                            ? 'filled'
                                            : 'light'
                                    }
                                    onClick={() => toggleSttMode('continuous')}
                                >
                                    <IconRepeat size={14} />
                                </ActionIcon>
                            </Tooltip>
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
