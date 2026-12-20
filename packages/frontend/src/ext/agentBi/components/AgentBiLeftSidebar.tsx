import {
    ActionIcon,
    Badge,
    Button,
    Divider,
    Group,
    MultiSelect,
    Paper,
    Stack,
    Text,
    TextInput,
    ThemeIcon,
} from '@mantine/core';
import {
    IconBook2,
    IconCheck,
    IconCompass,
    IconCopy,
    IconDatabase,
    IconLayoutDashboard,
    IconLayoutSidebarLeftCollapse,
    IconLayoutSidebarLeftExpand,
    IconPencil,
    IconPin,
    IconPinFilled,
    IconSearch,
    IconShare,
    IconTrash,
} from '@tabler/icons-react';
import { useState, type FC } from 'react';
import EmptyStateLoader from '../../../components/common/EmptyStateLoader';
import InlineErrorState from '../../../components/common/InlineErrorState';
import { type AgentBiThread } from '../api';
import { useAgentBiLocale } from '../i18n/agentBiLocale';
import classes from './AgentBiLeftSidebar.module.css';

type Props = {
    activeThread: string | null;
    availableSchemas: string[];
    collapsed: boolean;
    isLoadingThreads: boolean;
    onChangeSelectedSchemas: (schemas: string[]) => void;
    onChangeThreadTitle: (title: string) => void;
    onCloneThread?: (threadUuid: string) => void;
    onCreateThread: () => void;
    onDeleteThread?: (threadUuid: string) => void;
    onOpenLiveContext: () => void;
    onOpenSkills: () => void;
    onRenameThread?: (threadUuid: string, nextTitle: string) => void;
    onSelectThread: (threadUuid: string) => void;
    onShareThread?: (threadUuid: string) => void;
    onToggleCollapse: () => void;
    onTogglePinThread?: (threadUuid: string, pinned: boolean) => void;
    selectedSchemas: string[];
    threads: AgentBiThread[];
    threadsError: unknown;
    threadTitle: string;
};

const AgentBiLeftSidebar: FC<Props> = ({
    activeThread,
    availableSchemas,
    collapsed,
    isLoadingThreads,
    onChangeSelectedSchemas,
    onChangeThreadTitle,
    onCloneThread,
    onCreateThread,
    onDeleteThread,
    onOpenLiveContext,
    onOpenSkills,
    onRenameThread,
    onSelectThread,
    onShareThread,
    onToggleCollapse,
    onTogglePinThread,
    selectedSchemas,
    threads,
    threadsError,
    threadTitle,
}) => {
    const { t } = useAgentBiLocale();
    const [searchQuery, setSearchQuery] = useState('');
    const [editingThreadUuid, setEditingThreadUuid] = useState<string | null>(
        null,
    );
    const [editingTitle, setEditingTitle] = useState('');

    const filteredThreads = searchQuery.trim()
        ? threads.filter((thread) =>
              (thread.title || '')
                  .toLowerCase()
                  .includes(searchQuery.trim().toLowerCase()),
          )
        : threads;
    if (collapsed) {
        return (
            <Stack
                gap="sm"
                className={classes.leftSidebarCollapsed}
                data-testid="agent-bi-left-sidebar"
            >
                <ActionIcon
                    variant="light"
                    color="indigo"
                    size="lg"
                    aria-label={t('leftSidebar.expand')}
                    title={t('leftSidebar.expand')}
                    onClick={onToggleCollapse}
                >
                    <IconLayoutSidebarLeftExpand size={18} />
                </ActionIcon>
                <ActionIcon
                    variant="subtle"
                    color="indigo"
                    size="md"
                    aria-label={t('leftSidebar.skillsButton')}
                    title={t('leftSidebar.skillsButton')}
                    onClick={onOpenSkills}
                >
                    <IconBook2 size={16} />
                </ActionIcon>
                <ActionIcon
                    variant="subtle"
                    color="teal"
                    size="md"
                    aria-label={t('leftSidebar.liveContextButton')}
                    title={t('leftSidebar.liveContextButton')}
                    onClick={onOpenLiveContext}
                >
                    <IconCompass size={16} />
                </ActionIcon>
            </Stack>
        );
    }

    return (
        <Stack
            gap="sm"
            className={classes.leftSidebar}
            data-testid="agent-bi-left-sidebar"
        >
            <Group justify="space-between" wrap="nowrap">
                <Group gap="xs" wrap="nowrap">
                    <ThemeIcon
                        variant="gradient"
                        gradient={{ from: 'indigo', to: 'cyan', deg: 135 }}
                        size="md"
                        radius="md"
                    >
                        <IconLayoutDashboard size={16} />
                    </ThemeIcon>
                    <Text fw={700} fz="md" c="indigo.9">
                        {t('leftSidebar.title')}
                    </Text>
                </Group>
                <ActionIcon
                    variant="light"
                    color="indigo"
                    size="sm"
                    aria-label={t('leftSidebar.collapse')}
                    title={t('leftSidebar.collapse')}
                    onClick={onToggleCollapse}
                >
                    <IconLayoutSidebarLeftCollapse size={16} />
                </ActionIcon>
            </Group>

            <Group gap="xs" wrap="nowrap">
                <TextInput
                    size="xs"
                    flex={1}
                    aria-label={t('leftSidebar.newWorkspaceLabel')}
                    placeholder={t('leftSidebar.newWorkspacePlaceholder')}
                    value={threadTitle}
                    onChange={(event) =>
                        onChangeThreadTitle(event.currentTarget.value)
                    }
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            onCreateThread();
                        }
                    }}
                />
                <Button
                    size="xs"
                    color="indigo"
                    variant="filled"
                    onClick={onCreateThread}
                >
                    {t('leftSidebar.newButton')}
                </Button>
            </Group>

            {threads.length > 3 ? (
                <TextInput
                    size="xs"
                    leftSection={<IconSearch size={13} />}
                    placeholder="Buscar hilo..."
                    aria-label="Buscar hilo"
                    value={searchQuery}
                    onChange={(event) =>
                        setSearchQuery(event.currentTarget.value)
                    }
                />
            ) : null}

            <Stack gap={6} className={classes.threadList}>
                {isLoadingThreads ? (
                    <EmptyStateLoader
                        title={t('leftSidebar.loadingWorkspaces')}
                    />
                ) : threadsError !== null && threadsError !== undefined ? (
                    <InlineErrorState message={t('leftSidebar.loadError')} />
                ) : filteredThreads.length === 0 ? (
                    <Paper variant="dotted" p="xs">
                        <Text c="dimmed" fz="xs" ta="center">
                            {t('leftSidebar.emptyWorkspaces')}
                        </Text>
                    </Paper>
                ) : (
                    filteredThreads.map((thread) => {
                        const isPinned = Boolean(thread.pinnedAt);
                        const isEditing =
                            editingThreadUuid === thread.threadUuid;
                        return (
                            <Paper
                                key={thread.threadUuid}
                                p="xs"
                                withBorder
                                onClick={() => {
                                    if (!isEditing) {
                                        onSelectThread(thread.threadUuid);
                                    }
                                }}
                                className={
                                    thread.threadUuid === activeThread
                                        ? `${classes.threadItemActive} is-active`
                                        : classes.threadItem
                                }
                            >
                                {isEditing ? (
                                    <Group
                                        gap={4}
                                        wrap="nowrap"
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        <TextInput
                                            size="xs"
                                            flex={1}
                                            aria-label="Editar título del hilo"
                                            value={editingTitle}
                                            onChange={(e) =>
                                                setEditingTitle(
                                                    e.currentTarget.value,
                                                )
                                            }
                                            onKeyDown={(e) => {
                                                if (
                                                    e.key === 'Enter' &&
                                                    editingTitle.trim()
                                                ) {
                                                    onRenameThread?.(
                                                        thread.threadUuid,
                                                        editingTitle.trim(),
                                                    );
                                                    setEditingThreadUuid(null);
                                                } else if (e.key === 'Escape') {
                                                    setEditingThreadUuid(null);
                                                }
                                            }}
                                        />
                                        <ActionIcon
                                            size="xs"
                                            variant="filled"
                                            color="indigo"
                                            aria-label="Guardar nombre"
                                            onClick={() => {
                                                if (editingTitle.trim()) {
                                                    onRenameThread?.(
                                                        thread.threadUuid,
                                                        editingTitle.trim(),
                                                    );
                                                }
                                                setEditingThreadUuid(null);
                                            }}
                                        >
                                            <IconCheck size={12} />
                                        </ActionIcon>
                                    </Group>
                                ) : (
                                    <Group
                                        justify="space-between"
                                        gap={4}
                                        wrap="nowrap"
                                    >
                                        <Text
                                            fw={
                                                thread.threadUuid ===
                                                activeThread
                                                    ? 600
                                                    : 500
                                            }
                                            fz="xs"
                                            c={
                                                thread.threadUuid ===
                                                activeThread
                                                    ? 'indigo.9'
                                                    : undefined
                                            }
                                            truncate
                                            flex={1}
                                        >
                                            {thread.title ||
                                                t('leftSidebar.untitled')}
                                        </Text>
                                        <Group
                                            gap={2}
                                            wrap="nowrap"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            {onTogglePinThread ? (
                                                <ActionIcon
                                                    size="xs"
                                                    variant="subtle"
                                                    color={
                                                        isPinned
                                                            ? 'indigo'
                                                            : 'gray'
                                                    }
                                                    aria-label={
                                                        isPinned
                                                            ? 'Desfijar hilo'
                                                            : 'Fijar hilo'
                                                    }
                                                    onClick={() =>
                                                        onTogglePinThread(
                                                            thread.threadUuid,
                                                            !isPinned,
                                                        )
                                                    }
                                                >
                                                    {isPinned ? (
                                                        <IconPinFilled
                                                            size={12}
                                                        />
                                                    ) : (
                                                        <IconPin size={12} />
                                                    )}
                                                </ActionIcon>
                                            ) : null}
                                            {onCloneThread ? (
                                                <ActionIcon
                                                    size="xs"
                                                    variant="subtle"
                                                    color="gray"
                                                    aria-label="Clonar hilo"
                                                    onClick={() =>
                                                        onCloneThread(
                                                            thread.threadUuid,
                                                        )
                                                    }
                                                >
                                                    <IconCopy size={12} />
                                                </ActionIcon>
                                            ) : null}
                                            {onShareThread ? (
                                                <ActionIcon
                                                    size="xs"
                                                    variant="subtle"
                                                    color="gray"
                                                    aria-label="Compartir hilo"
                                                    onClick={() =>
                                                        onShareThread(
                                                            thread.threadUuid,
                                                        )
                                                    }
                                                >
                                                    <IconShare size={12} />
                                                </ActionIcon>
                                            ) : null}
                                            {onRenameThread ? (
                                                <ActionIcon
                                                    size="xs"
                                                    variant="subtle"
                                                    color="gray"
                                                    aria-label="Renombrar hilo"
                                                    onClick={() => {
                                                        setEditingThreadUuid(
                                                            thread.threadUuid,
                                                        );
                                                        setEditingTitle(
                                                            thread.title || '',
                                                        );
                                                    }}
                                                >
                                                    <IconPencil size={12} />
                                                </ActionIcon>
                                            ) : null}
                                            {onDeleteThread ? (
                                                <ActionIcon
                                                    size="xs"
                                                    variant="subtle"
                                                    color="red"
                                                    aria-label="Eliminar hilo"
                                                    onClick={() =>
                                                        onDeleteThread(
                                                            thread.threadUuid,
                                                        )
                                                    }
                                                >
                                                    <IconTrash size={12} />
                                                </ActionIcon>
                                            ) : null}
                                        </Group>
                                    </Group>
                                )}
                            </Paper>
                        );
                    })
                )}
            </Stack>

            <Divider color="indigo.1" />

            <Stack gap="xs">
                <Group justify="space-between" wrap="nowrap">
                    <Group gap={4} wrap="nowrap">
                        <IconDatabase size={14} />
                        <Text
                            fz="xs"
                            fw={700}
                            className={classes.sectionHeader}
                        >
                            {t('leftSidebar.sessionSchemas')}
                        </Text>
                    </Group>
                    <Badge
                        size="xs"
                        color={selectedSchemas.length > 0 ? 'indigo' : 'gray'}
                        variant="light"
                    >
                        {selectedSchemas.length > 0
                            ? `${selectedSchemas.length} ${t('leftSidebar.schemasScopedSuffix')}`
                            : t('leftSidebar.schemasAll')}
                    </Badge>
                </Group>
                <MultiSelect
                    size="xs"
                    aria-label={t('leftSidebar.sessionSchemas')}
                    placeholder={
                        availableSchemas.length > 0
                            ? t('leftSidebar.schemasPlaceholder')
                            : t('leftSidebar.schemasEmpty')
                    }
                    data={availableSchemas}
                    value={selectedSchemas}
                    onChange={onChangeSelectedSchemas}
                    searchable
                    clearable
                    nothingFoundMessage={t('leftSidebar.schemasNotFound')}
                />
            </Stack>

            <Divider color="indigo.1" />

            <Group gap="xs" grow>
                <Button
                    size="xs"
                    variant="light"
                    color="indigo"
                    leftSection={<IconBook2 size={14} />}
                    onClick={onOpenSkills}
                >
                    {t('leftSidebar.skillsButton')}
                </Button>
                <Button
                    size="xs"
                    variant="light"
                    color="teal"
                    leftSection={<IconCompass size={14} />}
                    onClick={onOpenLiveContext}
                >
                    {t('leftSidebar.liveContextButton')}
                </Button>
            </Group>
        </Stack>
    );
};

export default AgentBiLeftSidebar;
