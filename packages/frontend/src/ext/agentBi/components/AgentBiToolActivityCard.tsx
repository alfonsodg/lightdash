import {
    Badge,
    Group,
    Loader,
    Paper,
    ScrollArea,
    Stack,
    Text,
    UnstyledButton,
} from '@mantine/core';
import {
    IconBrain,
    IconCheck,
    IconChevronDown,
    IconChevronRight,
    IconTool,
    IconX,
} from '@tabler/icons-react';
import { useState, type FC } from 'react';

export interface AgentBiToolStep {
    durationMs?: number;
    error?: string;
    id: string;
    ok?: boolean;
    tool: string;
}

type Props = {
    isStreaming?: boolean;
    statusMessage?: string;
    thinking?: string;
    toolSteps?: AgentBiToolStep[];
};

/**
 * Collapsible activity card displaying live or persisted tool calls, execution
 * timing, error summaries, and model reasoning/thinking traces.
 */
export const AgentBiToolActivityCard: FC<Props> = ({
    isStreaming = false,
    statusMessage,
    thinking,
    toolSteps = [],
}) => {
    const [opened, setOpened] = useState(isStreaming);
    const hasThinking = Boolean(thinking && thinking.trim().length > 0);
    const hasTools = toolSteps.length > 0;
    const hasStatus = Boolean(statusMessage && isStreaming);

    if (!hasThinking && !hasTools && !hasStatus) {
        return null;
    }

    const failedCount = toolSteps.filter((step) => step.ok === false).length;
    const runningCount = toolSteps.filter(
        (step) => step.ok === undefined,
    ).length;

    return (
        <Paper
            withBorder
            p="xs"
            radius="sm"
            bg="var(--mantine-color-gray-0)"
            data-testid="agent-bi-tool-activity"
        >
            <UnstyledButton
                w="100%"
                onClick={() => setOpened((prev) => !prev)}
                aria-expanded={opened}
            >
                <Group justify="space-between" gap="xs" wrap="nowrap">
                    <Group gap={6} wrap="nowrap">
                        {opened ? (
                            <IconChevronDown size={14} />
                        ) : (
                            <IconChevronRight size={14} />
                        )}
                        {isStreaming ? (
                            <Loader size={12} color="indigo" />
                        ) : (
                            <IconTool size={14} />
                        )}
                        <Text fz="xs" fw={600} c="dimmed">
                            {hasStatus
                                ? statusMessage
                                : hasTools
                                  ? `${toolSteps.length} paso${toolSteps.length === 1 ? '' : 's'} de análisis`
                                  : 'Razonamiento'}
                        </Text>
                    </Group>
                    <Group gap={4} wrap="nowrap">
                        {hasThinking ? (
                            <Badge
                                size="xs"
                                variant="light"
                                color="violet"
                                leftSection={<IconBrain size={10} />}
                            >
                                Thinking
                            </Badge>
                        ) : null}
                        {runningCount > 0 ? (
                            <Badge size="xs" variant="light" color="indigo">
                                En curso
                            </Badge>
                        ) : failedCount > 0 ? (
                            <Badge size="xs" variant="light" color="red">
                                {failedCount} error
                            </Badge>
                        ) : hasTools ? (
                            <Badge size="xs" variant="light" color="teal">
                                OK
                            </Badge>
                        ) : null}
                    </Group>
                </Group>
            </UnstyledButton>

            {opened ? (
                <Stack gap={6} mt="xs">
                    {hasThinking ? (
                        <Paper withBorder p={6} radius="xs" bg="white">
                            <ScrollArea.Autosize mah={160}>
                                <Text fz="xs" c="dimmed" ff="monospace">
                                    {thinking}
                                </Text>
                            </ScrollArea.Autosize>
                        </Paper>
                    ) : null}
                    {toolSteps.map((step) => (
                        <Group
                            key={step.id}
                            justify="space-between"
                            gap="xs"
                            wrap="nowrap"
                        >
                            <Group gap={6} wrap="nowrap" miw={0}>
                                {step.ok === undefined ? (
                                    <Loader size={12} color="indigo" />
                                ) : step.ok ? (
                                    <IconCheck
                                        size={13}
                                        color="var(--mantine-color-teal-6)"
                                    />
                                ) : (
                                    <IconX
                                        size={13}
                                        color="var(--mantine-color-red-6)"
                                    />
                                )}
                                <Text fz="xs" ff="monospace" truncate>
                                    {step.tool}
                                </Text>
                                {step.error ? (
                                    <Text fz="xs" c="red.7" truncate>
                                        ({step.error})
                                    </Text>
                                ) : null}
                            </Group>
                            {typeof step.durationMs === 'number' ? (
                                <Text fz="xs" c="dimmed">
                                    {step.durationMs} ms
                                </Text>
                            ) : null}
                        </Group>
                    ))}
                </Stack>
            ) : null}
        </Paper>
    );
};
