import {
    ActionIcon,
    Badge,
    Button,
    Group,
    Popover,
    Select,
    Stack,
    Text,
    Textarea,
    Tooltip,
    UnstyledButton,
} from '@mantine/core';
import {
    IconPaperclip,
    IconPlayerStop,
    IconSend,
    IconX,
} from '@tabler/icons-react';
import { useMemo, useRef, useState, type ChangeEvent, type FC } from 'react';
import {
    type AgentBiPersona,
    type AgentBiSkill,
    type AgentBiSuggestionChip,
} from '../api';
import { type AgentBiThreadAttachment } from '../apiWave3';

type Props = {
    attachments?: AgentBiThreadAttachment[];
    draft: string;
    explores: string[];
    inputAriaLabel: string;
    inputPlaceholder: string;
    onAttachFile?: (file: File) => void;
    onChangeDraft: (next: string) => void;
    onDeleteAttachment?: (attachmentUuid: string) => void;
    onSelectPersona?: (personaUuid: string | null) => void;
    onSend: () => void;
    onSendPrompt: (prompt: string) => void;
    onStop: () => void;
    personas: AgentBiPersona[];
    selectedPersonaUuid: string | null;
    sendLabel: string;
    skills: AgentBiSkill[];
    streaming: boolean;
    suggestions: AgentBiSuggestionChip[];
};

/**
 * Rich prompt composer (#10) with multiline Shift+Enter, `@explore` mentions,
 * `/skill` command picker, active persona selector, and suggested prompt chips.
 */
export const AgentBiRichComposer: FC<Props> = ({
    attachments = [],
    draft,
    explores,
    inputAriaLabel,
    inputPlaceholder,
    onAttachFile,
    onChangeDraft,
    onDeleteAttachment,
    onSelectPersona,
    onSend,
    onSendPrompt,
    onStop,
    personas,
    selectedPersonaUuid,
    sendLabel,
    skills,
    streaming,
    suggestions,
}) => {
    const [pickerOpen, setPickerOpen] = useState<'mention' | 'skill' | null>(
        null,
    );
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const handleFileSelect = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0];
        if (file && onAttachFile) {
            onAttachFile(file);
        }
        event.currentTarget.value = '';
    };

    const mentionItems = useMemo(
        () =>
            explores
                .slice(0, 8)
                .map((name) => ({ label: `@${name}`, value: name })),
        [explores],
    );
    const skillItems = useMemo(
        () =>
            skills
                .slice(0, 8)
                .map((s) => ({ label: `/${s.slug}`, value: s.slug })),
        [skills],
    );

    const handleChange = (next: string) => {
        onChangeDraft(next);
        if (next.endsWith('@')) {
            setPickerOpen('mention');
        } else if (next.endsWith('/')) {
            setPickerOpen('skill');
        } else if (pickerOpen !== null) {
            setPickerOpen(null);
        }
    };

    const insertToken = (token: string) => {
        const cleaned =
            draft.endsWith('@') || draft.endsWith('/')
                ? draft.slice(0, -1)
                : draft;
        const spacer = cleaned.length > 0 && !cleaned.endsWith(' ') ? ' ' : '';
        onChangeDraft(`${cleaned}${spacer}${token} `);
        setPickerOpen(null);
    };

    return (
        <Stack gap={6}>
            {suggestions.length > 0 ? (
                <Group gap={6} wrap="wrap">
                    {suggestions.slice(0, 4).map((chip) => (
                        <Badge
                            key={chip.label}
                            size="xs"
                            variant="light"
                            color="indigo"
                            component="button"
                            type="button"
                            onClick={() => onSendPrompt(chip.prompt)}
                        >
                            {chip.label}
                        </Badge>
                    ))}
                </Group>
            ) : null}

            {personas.length > 0 && onSelectPersona ? (
                <Select
                    size="xs"
                    aria-label="Persona activa"
                    placeholder="Persona estándar"
                    clearable
                    value={selectedPersonaUuid}
                    data={personas.map((p) => ({
                        label: p.isDefault ? `${p.name} (Default)` : p.name,
                        value: p.agentUuid,
                    }))}
                    onChange={(val) => onSelectPersona(val)}
                />
            ) : null}

            <Popover
                opened={
                    (pickerOpen === 'mention' && mentionItems.length > 0) ||
                    (pickerOpen === 'skill' && skillItems.length > 0)
                }
                position="top-start"
                width={260}
                onClose={() => setPickerOpen(null)}
            >
                <Popover.Target>
                    <Stack gap={6}>
                        {attachments.length > 0 ? (
                            <Group gap={6} wrap="wrap">
                                {attachments.map((att) => (
                                    <Badge
                                        key={att.attachmentUuid}
                                        size="xs"
                                        variant="light"
                                        color="indigo"
                                        rightSection={
                                            onDeleteAttachment ? (
                                                <ActionIcon
                                                    aria-label={`Quitar ${att.filename}`}
                                                    size="xs"
                                                    variant="transparent"
                                                    onClick={() =>
                                                        onDeleteAttachment(
                                                            att.attachmentUuid,
                                                        )
                                                    }
                                                >
                                                    <IconX size={10} />
                                                </ActionIcon>
                                            ) : undefined
                                        }
                                    >
                                        {att.filename}
                                    </Badge>
                                ))}
                            </Group>
                        ) : null}
                        <Group gap="xs" align="flex-end">
                            {onAttachFile ? (
                                <>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        hidden
                                        accept=".csv,.tsv,.json,.txt,.md,.png,.jpg,.jpeg"
                                        onChange={handleFileSelect}
                                    />
                                    <Tooltip label="Adjuntar archivo (CSV, JSON, MD, TXT, PNG)">
                                        <ActionIcon
                                            aria-label="Adjuntar archivo"
                                            size="lg"
                                            variant="light"
                                            color="gray"
                                            onClick={() =>
                                                fileInputRef.current?.click()
                                            }
                                        >
                                            <IconPaperclip size={16} />
                                        </ActionIcon>
                                    </Tooltip>
                                </>
                            ) : null}
                            <Textarea
                                aria-label={inputAriaLabel}
                                placeholder={inputPlaceholder}
                                value={draft}
                                autosize
                                minRows={1}
                                maxRows={4}
                                flex={1}
                                onChange={(event) =>
                                    handleChange(event.currentTarget.value)
                                }
                                onKeyDown={(event) => {
                                    if (
                                        event.key === 'Enter' &&
                                        !event.shiftKey
                                    ) {
                                        event.preventDefault();
                                        onSend();
                                    }
                                }}
                            />
                            {streaming ? (
                                <Button
                                    color="red"
                                    variant="light"
                                    leftSection={<IconPlayerStop size={15} />}
                                    onClick={onStop}
                                >
                                    Detener
                                </Button>
                            ) : (
                                <Button
                                    color="indigo"
                                    variant="filled"
                                    leftSection={<IconSend size={14} />}
                                    onClick={onSend}
                                >
                                    {sendLabel}
                                </Button>
                            )}
                        </Group>
                    </Stack>
                </Popover.Target>
                <Popover.Dropdown p="xs">
                    <Stack gap={4}>
                        <Text fz="xs" fw={700} c="dimmed">
                            {pickerOpen === 'mention'
                                ? 'Mencionar explore (@)'
                                : 'Insertar skill (/)'}
                        </Text>
                        {(pickerOpen === 'mention'
                            ? mentionItems
                            : skillItems
                        ).map((item) => (
                            <UnstyledButton
                                key={item.value}
                                onClick={() => insertToken(item.label)}
                            >
                                <Text fz="xs" ff="monospace">
                                    {item.label}
                                </Text>
                            </UnstyledButton>
                        ))}
                    </Stack>
                </Popover.Dropdown>
            </Popover>
        </Stack>
    );
};
