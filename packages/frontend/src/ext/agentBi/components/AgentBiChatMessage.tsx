import { ActionIcon, Group, Paper, Stack, Text, Tooltip } from '@mantine/core';
import {
    IconCheck,
    IconCopy,
    IconRefresh,
    IconThumbDown,
    IconThumbUp,
} from '@tabler/icons-react';
import { useState, type FC } from 'react';
import { AiMarkdown } from '../../../components/common/AiMarkdown';
import {
    AgentBiToolActivityCard,
    type AgentBiToolStep,
} from './AgentBiToolActivityCard';

type Props = {
    className?: string;
    feedback?: 'down' | 'up';
    isStreaming?: boolean;
    messageUuid?: string;
    onFeedback?: (messageUuid: string, rating: 'down' | 'up') => void;
    onRetry?: () => void;
    roleLabel: string;
    senderRole: string;
    statusMessage?: string;
    text: string;
    thinking?: string;
    toolSteps?: AgentBiToolStep[];
};

/**
 * Renders a single Agent BI chat message bubble with MIT Markdown formatting
 * for assistant replies, collapsible tool/thinking transparency, and quick
 * actions (Copy, Retry, Thumbs Up/Down feedback).
 */
export const AgentBiChatMessage: FC<Props> = ({
    className,
    feedback,
    isStreaming = false,
    messageUuid,
    onFeedback,
    onRetry,
    roleLabel,
    senderRole,
    statusMessage,
    text,
    thinking,
    toolSteps,
}) => {
    const [copied, setCopied] = useState(false);
    const isAssistant = senderRole === 'assistant';
    const roleColor =
        senderRole === 'user'
            ? 'indigo.7'
            : senderRole === 'error'
              ? 'red.7'
              : 'blue.7';

    const handleCopy = () => {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
            void navigator.clipboard.writeText(text);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        }
    };

    return (
        <Paper
            p="sm"
            withBorder
            className={className}
            data-testid={`agent-bi-chat-message-${senderRole}`}
        >
            <Stack gap={6}>
                <Group justify="space-between" gap="xs" wrap="nowrap">
                    <Text fz="xs" fw={700} c={roleColor}>
                        {roleLabel}
                    </Text>
                    {isAssistant && !isStreaming && text.length > 0 ? (
                        <Group gap={4} wrap="nowrap">
                            <Tooltip label={copied ? 'Copiado' : 'Copiar'}>
                                <ActionIcon
                                    size="xs"
                                    variant="subtle"
                                    color={copied ? 'teal' : 'gray'}
                                    aria-label="Copiar respuesta"
                                    onClick={handleCopy}
                                >
                                    {copied ? (
                                        <IconCheck size={13} />
                                    ) : (
                                        <IconCopy size={13} />
                                    )}
                                </ActionIcon>
                            </Tooltip>
                            {onRetry ? (
                                <Tooltip label="Reintentar">
                                    <ActionIcon
                                        size="xs"
                                        variant="subtle"
                                        color="gray"
                                        aria-label="Reintentar respuesta"
                                        onClick={onRetry}
                                    >
                                        <IconRefresh size={13} />
                                    </ActionIcon>
                                </Tooltip>
                            ) : null}
                            {messageUuid && onFeedback ? (
                                <>
                                    <Tooltip label="Útil">
                                        <ActionIcon
                                            size="xs"
                                            variant={
                                                feedback === 'up'
                                                    ? 'filled'
                                                    : 'subtle'
                                            }
                                            color={
                                                feedback === 'up'
                                                    ? 'teal'
                                                    : 'gray'
                                            }
                                            aria-label="Marcar respuesta como útil"
                                            onClick={() =>
                                                onFeedback(messageUuid, 'up')
                                            }
                                        >
                                            <IconThumbUp size={13} />
                                        </ActionIcon>
                                    </Tooltip>
                                    <Tooltip label="Mejorar">
                                        <ActionIcon
                                            size="xs"
                                            variant={
                                                feedback === 'down'
                                                    ? 'filled'
                                                    : 'subtle'
                                            }
                                            color={
                                                feedback === 'down'
                                                    ? 'red'
                                                    : 'gray'
                                            }
                                            aria-label="Marcar respuesta negativa"
                                            onClick={() =>
                                                onFeedback(messageUuid, 'down')
                                            }
                                        >
                                            <IconThumbDown size={13} />
                                        </ActionIcon>
                                    </Tooltip>
                                </>
                            ) : null}
                        </Group>
                    ) : null}
                </Group>

                {isAssistant ? (
                    <AgentBiToolActivityCard
                        isStreaming={isStreaming}
                        statusMessage={statusMessage}
                        thinking={thinking}
                        toolSteps={toolSteps}
                    />
                ) : null}

                {isAssistant ? (
                    text.length > 0 ? (
                        <AiMarkdown isStreaming={isStreaming}>
                            {text}
                        </AiMarkdown>
                    ) : null
                ) : (
                    <Text fz="sm">{text}</Text>
                )}
            </Stack>
        </Paper>
    );
};
