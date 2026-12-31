// Slice 2-3: full-page thread workspace with SSE streaming chat.
import {
    ActionIcon,
    Alert,
    Button,
    Group,
    Paper,
    SegmentedControl,
    Stack,
    Text,
    ThemeIcon,
} from '@mantine/core';
import {
    IconLayoutSidebarRightCollapse,
    IconLayoutSidebarRightExpand,
    IconPlus,
    IconRobot,
    IconShieldCog,
    IconSparkles,
} from '@tabler/icons-react';
import { useEffect, useRef, useState, type FC } from 'react';
import { type Layout } from 'react-grid-layout';
import { useParams } from 'react-router';
import {
    createThreadShare,
    decideApproval,
    fetchPersonas,
    fetchProjectSchemas,
    fetchPromptSuggestions,
    fetchSkills,
    fetchThreadFeedback,
    submitMessageFeedback,
    type AgentBiPersona,
    type AgentBiSkill,
    type AgentBiSuggestionChip,
} from '../api';
import {
    deleteThreadAttachment,
    fetchThreadAttachments,
    uploadThreadAttachment,
    type AgentBiThreadAttachment,
} from '../apiWave3';
import AgentBiApprovalCard from '../components/AgentBiApprovalCard';
import AgentBiCanvasBoard, {
    type CanvasCard,
    type CanvasTab,
} from '../components/AgentBiCanvasBoard';
import { AgentBiChatMessage } from '../components/AgentBiChatMessage';
import AgentBiContextualDrawer, {
    type AgentBiDrawerContext,
} from '../components/AgentBiContextualDrawer';
import { AgentBiEnterpriseSuiteModal } from '../components/AgentBiEnterpriseSuiteModal';
import { AgentBiFloatingAssistant } from '../components/AgentBiFloatingAssistant';
import AgentBiFocusedView, {
    type ExplainerMessage,
    type FocusedCardTarget,
} from '../components/AgentBiFocusedView';
import { AgentBiGovernanceModal } from '../components/AgentBiGovernanceModal';
import AgentBiLeftSidebar from '../components/AgentBiLeftSidebar';
import AgentBiMetricBuilderModal from '../components/AgentBiMetricBuilderModal';
import AgentBiOverviewBoard, {
    type OverviewCardItem,
} from '../components/AgentBiOverviewBoard';
import { AgentBiPersonalizadoView } from '../components/AgentBiPersonalizadoView';
import { AgentBiPersonasModal } from '../components/AgentBiPersonasModal';
import { AgentBiProgressView } from '../components/AgentBiProgressView';
import {
    deriveChartTitle,
    parseAgentBiQueryPreview,
    type AgentBiChartMetadata,
    type AgentBiChartViewMode,
    type AgentBiQueryPreview,
} from '../components/agentBiQueryArtifact';
import { AgentBiRichComposer } from '../components/AgentBiRichComposer';
import { type AgentBiToolStep } from '../components/AgentBiToolActivityCard';
import ProjectSkillsModal from '../components/ProjectSkillsModal';
import { useAgentBiMessages } from '../hooks/useAgentBiMessages';
import {
    streamThreadTurn,
    type AgentBiStreamEvent,
    type StreamInput,
} from '../hooks/useAgentBiStream';
import { useAgentBiThreads } from '../hooks/useAgentBiThreads';
import { useGoldProjectUuid } from '../hooks/useGoldProjectUuid';
import { useAgentBiLocale } from '../i18n/agentBiLocale';
import classes from './AgentBiWorkspacePage.module.css';

type PendingApproval = {
    approvalUuid: string;
    context: TurnContext;
    input: unknown;
    tool: string;
};

type TurnContext = Pick<StreamInput, 'pinnedContext' | 'runtimeOverrides'>;

type ChatLine =
    | {
          id: string;
          isStreaming?: boolean;
          kind: 'message';
          messageUuid?: string;
          promptText?: string;
          role: string;
          statusMessage?: string;
          text: string;
          thinking?: string;
          toolSteps?: AgentBiToolStep[];
      }
    | { id: string; kind: 'query-artifact'; preview: AgentBiQueryPreview };

type Props = {
    dashboardContext?: AgentBiDrawerContext | null;
};

const DEFAULT_TABS: CanvasTab[] = [
    { cards: [], id: 'tab-overview', name: 'Resumen' },
];

const loadSavedTabs = (projectUuid: string): CanvasTab[] => {
    try {
        const raw = localStorage.getItem(`agent-bi-canvas:${projectUuid}`);
        if (!raw) return DEFAULT_TABS;
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed as CanvasTab[];
        }
    } catch {
        // Ignore malformed localStorage state.
    }
    return DEFAULT_TABS;
};

const parseMarkdownTableToPreview = (
    text: string,
): AgentBiQueryPreview | null => {
    const tableLines = text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('|') && l.endsWith('|'));
    if (tableLines.length < 3) return null;
    const splitRow = (line: string) =>
        line
            .slice(1, -1)
            .split('|')
            .map((cell) => cell.trim());
    const headers = splitRow(tableLines[0]);
    if (headers.length < 2) return null;
    if (!/^[:\-\s|]+$/.test(tableLines[1].slice(1, -1))) return null;

    const rawRows = tableLines.slice(2).map(splitRow);
    const dimKey = headers[0];
    const metricKeys = headers.slice(1);
    const rows: Array<Record<string, unknown>> = [];
    for (const cells of rawRows) {
        if (cells.length !== headers.length) continue;
        const row: Record<string, unknown> = { [dimKey]: cells[0] };
        let hasNumber = false;
        metricKeys.forEach((mk, idx) => {
            const rawVal = cells[idx + 1].replace(/,/g, '').replace(/%$/, '');
            const num = Number(rawVal);
            if (rawVal.length > 0 && Number.isFinite(num)) {
                row[mk] = num;
                hasNumber = true;
            } else {
                row[mk] = cells[idx + 1];
            }
        });
        if (hasNumber) rows.push(row);
    }
    if (rows.length < 2) return null;

    const columns: AgentBiQueryPreview['columns'] = {
        [dimKey]: { format: null, label: dimKey, type: 'string' },
    };
    metricKeys.forEach((mk) => {
        columns[mk] = { format: null, label: mk, type: 'number' };
    });
    return {
        columns,
        dimensions: [dimKey],
        metrics: metricKeys,
        rows,
    };
};

const loadSavedSchemas = (
    projectUuid: string,
    threadUuid: string | null,
): string[] => {
    if (!projectUuid || !threadUuid) return [];
    try {
        const raw = localStorage.getItem(
            `agent-bi-schemas:${projectUuid}:${threadUuid}`,
        );
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
            return parsed.filter((s): s is string => typeof s === 'string');
        }
    } catch {
        // Ignore malformed localStorage state.
    }
    return [];
};

const AgentBiWorkspacePage: FC<Props> = ({ dashboardContext = null }) => {
    const { projectUuid = '' } = useParams();
    const {
        explores: goldExplores,
        goldProjectUuid,
        hasGold,
        isLoading: loadingGold,
        preset: goldPreset,
    } = useGoldProjectUuid(projectUuid);
    const hasProgressView = Boolean(
        goldPreset?.progress?.exploreName &&
        goldExplores.some(
            (e) =>
                e.name.toLowerCase() ===
                goldPreset.progress?.exploreName.toLowerCase(),
        ),
    );
    const activeProjectUuid = loadingGold ? '' : goldProjectUuid;
    const { locale, setLocale, t } = useAgentBiLocale();
    const {
        data: threads,
        isLoading,
        error,
        clone: cloneThreadById,
        create,
        remove: removeThread,
        rename: renameThreadById,
        togglePin: togglePinThreadById,
    } = useAgentBiThreads(activeProjectUuid);
    const [selectedThread, setSelectedThread] = useState<string | null>(null);
    const { data: storedMessages } = useAgentBiMessages(
        activeProjectUuid,
        selectedThread,
    );
    const turnHasArtifactRef = useRef(false);
    const streamAbortRef = useRef<AbortController | null>(null);
    const activeAssistantLineIdRef = useRef<string | null>(null);
    const lastUserPromptRef = useRef<string>('');
    const [feedbackByMessage, setFeedbackByMessage] = useState<
        Record<string, 'down' | 'up'>
    >({});
    const [personasOpen, setPersonasOpen] = useState(false);
    const [governanceOpen, setGovernanceOpen] = useState(false);
    const [suiteOpen, setSuiteOpen] = useState(false);
    const [personas, setPersonas] = useState<AgentBiPersona[]>([]);
    const [selectedPersonaUuid, setSelectedPersonaUuid] = useState<
        string | null
    >(null);
    const [suggestions, setSuggestions] = useState<AgentBiSuggestionChip[]>([]);
    const [projectSkills, setProjectSkills] = useState<AgentBiSkill[]>([]);
    const [attachments, setAttachments] = useState<AgentBiThreadAttachment[]>(
        [],
    );
    const [shareNotice, setShareNotice] = useState<string | null>(null);
    const [title, setTitle] = useState('');
    const [draft, setDraft] = useState('');
    const [lines, setLines] = useState<ChatLine[]>([]);
    const [pending, setPending] = useState<PendingApproval | null>(null);
    const [streaming, setStreaming] = useState(false);
    const [skillsOpen, setSkillsOpen] = useState(false);
    const [builderOpen, setBuilderOpen] = useState(false);
    const [viewMode, setViewMode] = useState<
        'overview' | 'focused' | 'progress' | 'workspace'
    >('overview');
    const [focusedCard, setFocusedCard] = useState<FocusedCardTarget | null>(
        null,
    );
    const [overviewContextCard, setOverviewContextCard] =
        useState<FocusedCardTarget>({
            id: 'overview-active',
            metadata: { showTableBelow: true },
            mode: 'bar',
            preview: { columns: {}, dimensions: [], metrics: [], rows: [] },
            title: 'Vista General',
        });
    const [explainerByCard, setExplainerByCard] = useState<
        Record<string, ExplainerMessage[]>
    >({});
    const [explaining, setExplaining] = useState(false);
    const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState(false);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [tabs, setTabs] = useState<CanvasTab[]>(() =>
        loadSavedTabs(projectUuid),
    );
    const [activeTabId, setActiveTabId] = useState<string>(
        () => loadSavedTabs(projectUuid)[0]?.id ?? 'tab-overview',
    );
    const activeThread = selectedThread ?? threads?.[0]?.threadUuid ?? null;
    const [availableSchemas, setAvailableSchemas] = useState<string[]>([]);
    const [selectedSchemas, setSelectedSchemas] = useState<string[]>(() =>
        loadSavedSchemas(projectUuid, activeThread),
    );

    useEffect(() => {
        if (!activeProjectUuid) {
            setAvailableSchemas([]);
            return;
        }
        let cancelled = false;
        void fetchProjectSchemas(activeProjectUuid)
            .then((schemas) => {
                if (!cancelled) {
                    setAvailableSchemas(schemas);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setAvailableSchemas([]);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [activeProjectUuid]);

    useEffect(() => {
        if (!activeProjectUuid) {
            setPersonas([]);
            setSuggestions([]);
            setProjectSkills([]);
            return;
        }
        let cancelled = false;
        void Promise.all([
            fetchPersonas(activeProjectUuid),
            fetchPromptSuggestions(activeProjectUuid),
            fetchSkills(activeProjectUuid).catch(() => [] as AgentBiSkill[]),
        ]).then(([pList, sugList, skList]) => {
            if (cancelled) return;
            setPersonas(pList);
            setSuggestions(sugList);
            setProjectSkills(skList);
        });
        return () => {
            cancelled = true;
        };
    }, [activeProjectUuid]);

    useEffect(() => {
        setSelectedSchemas(loadSavedSchemas(projectUuid, activeThread));
        if (!activeProjectUuid || !activeThread) {
            setFeedbackByMessage({});
            return;
        }
        let cancelled = false;
        void fetchThreadFeedback(activeProjectUuid, activeThread)
            .then((items) => {
                if (cancelled) return;
                const map: Record<string, 'down' | 'up'> = {};
                for (const item of items) {
                    map[item.messageUuid] = item.rating;
                }
                setFeedbackByMessage(map);
            })
            .catch(() => {
                if (!cancelled) setFeedbackByMessage({});
            });
        return () => {
            cancelled = true;
        };
    }, [projectUuid, activeProjectUuid, activeThread]);

    useEffect(() => {
        if (!activeProjectUuid || !activeThread) {
            setAttachments([]);
            return;
        }
        let cancelled = false;
        void fetchThreadAttachments(activeProjectUuid, activeThread)
            .then((items) => {
                if (!cancelled) setAttachments(items);
            })
            .catch(() => {
                if (!cancelled) setAttachments([]);
            });
        return () => {
            cancelled = true;
        };
    }, [activeProjectUuid, activeThread]);

    const handleAttachFile = async (file: File) => {
        let targetThread = activeThread;
        if (!targetThread) {
            const created = await create(file.name.slice(0, 60));
            targetThread = created.threadUuid;
            setSelectedThread(targetThread);
        }
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (const byte of bytes) {
            binary += String.fromCharCode(byte);
        }
        const uploaded = await uploadThreadAttachment(
            activeProjectUuid,
            targetThread,
            {
                contentBase64: btoa(binary),
                filename: file.name,
                mimeType: file.type || 'text/plain',
            },
        );
        setAttachments((prev) => [uploaded, ...prev]);
    };

    const handleDeleteAttachment = async (attachmentUuid: string) => {
        if (!activeThread) return;
        await deleteThreadAttachment(
            activeProjectUuid,
            activeThread,
            attachmentUuid,
        );
        setAttachments((prev) =>
            prev.filter((item) => item.attachmentUuid !== attachmentUuid),
        );
    };

    const handleChangeSelectedSchemas = (schemas: string[]) => {
        setSelectedSchemas(schemas);
        if (!projectUuid || !activeThread) return;
        try {
            localStorage.setItem(
                `agent-bi-schemas:${projectUuid}:${activeThread}`,
                JSON.stringify(schemas),
            );
        } catch {
            // Ignore storage quota errors.
        }
    };

    useEffect(() => {
        try {
            localStorage.setItem(
                `agent-bi-canvas:${projectUuid}`,
                JSON.stringify(tabs),
            );
        } catch {
            // Ignore storage quota errors.
        }
    }, [projectUuid, tabs]);

    const pinCardToTab = (payload: {
        metadata?: AgentBiChartMetadata;
        mode?: AgentBiChartViewMode;
        preview: AgentBiQueryPreview;
    }) => {
        setTabs((current) => {
            const targetTabId = current.some((t) => t.id === activeTabId)
                ? activeTabId
                : current[0]?.id;
            return current.map((tab) => {
                if (tab.id !== targetTabId) return tab;
                const count = tab.cards.length;
                const nextCard: CanvasCard = {
                    h: 9,
                    id: `card-${Date.now()}-${count}`,
                    metadata: {
                        title: deriveChartTitle(payload.preview),
                        ...payload.metadata,
                    },
                    mode: payload.mode ?? 'auto',
                    preview: payload.preview,
                    w: 6,
                    x: (count % 2) * 6,
                    y: Math.floor(count / 2) * 9,
                };
                return { ...tab, cards: [...tab.cards, nextCard] };
            });
        });
    };

    const handleAddTab = (name: string) => {
        const id = `tab-${Date.now()}`;
        setTabs((current) => [...current, { cards: [], id, name }]);
        setActiveTabId(id);
    };

    const handleRemoveTab = (tabId: string) => {
        setTabs((current) => {
            if (current.length <= 1) return current;
            const filtered = current.filter((tab) => tab.id !== tabId);
            if (activeTabId === tabId && filtered[0]) {
                setActiveTabId(filtered[0].id);
            }
            return filtered;
        });
    };

    const handleRemoveCard = (tabId: string, cardId: string) => {
        setTabs((current) =>
            current.map((tab) =>
                tab.id === tabId
                    ? {
                          ...tab,
                          cards: tab.cards.filter((card) => card.id !== cardId),
                      }
                    : tab,
            ),
        );
    };

    const handleUpdateCardMode = (
        tabId: string,
        cardId: string,
        mode: AgentBiChartViewMode,
    ) => {
        setTabs((current) =>
            current.map((tab) =>
                tab.id === tabId
                    ? {
                          ...tab,
                          cards: tab.cards.map((card) =>
                              card.id === cardId ? { ...card, mode } : card,
                          ),
                      }
                    : tab,
            ),
        );
    };

    const handleUpdateCardMetadata = (
        tabId: string,
        cardId: string,
        metadata: AgentBiChartMetadata,
    ) => {
        setTabs((current) =>
            current.map((tab) =>
                tab.id === tabId
                    ? {
                          ...tab,
                          cards: tab.cards.map((card) =>
                              card.id === cardId ? { ...card, metadata } : card,
                          ),
                      }
                    : tab,
            ),
        );
    };

    const handleUpdateLayouts = (tabId: string, layouts: Layout[]) => {
        const byId = new Map(layouts.map((item) => [item.i, item]));
        setTabs((current) =>
            current.map((tab) =>
                tab.id === tabId
                    ? {
                          ...tab,
                          cards: tab.cards.map((card) => {
                              const next = byId.get(card.id);
                              if (!next) return card;
                              return {
                                  ...card,
                                  h: next.h,
                                  w: next.w,
                                  x: next.x,
                                  y: next.y,
                              };
                          }),
                      }
                    : tab,
            ),
        );
    };

    const handleCreate = async () => {
        if (title.trim().length === 0) {
            return;
        }
        const created = await create(title.trim());
        setTitle('');
        setSelectedThread(created.threadUuid);
        setLines([]);
    };

    const appendLine = (role: string, text: string) => {
        setLines((current) => [
            ...current,
            {
                id: `line-${Date.now()}-${current.length}`,
                kind: 'message',
                role,
                text,
            },
        ]);
    };

    const ensureStreamingAssistantLine = (
        updater: (
            line: Extract<ChatLine, { kind: 'message' }>,
        ) => Extract<ChatLine, { kind: 'message' }>,
    ) => {
        setLines((current) => {
            const targetId = activeAssistantLineIdRef.current;
            if (targetId !== null) {
                const idx = current.findIndex(
                    (l) => l.kind === 'message' && l.id === targetId,
                );
                if (idx >= 0) {
                    const existing = current[idx] as Extract<
                        ChatLine,
                        { kind: 'message' }
                    >;
                    const next = [...current];
                    next[idx] = updater(existing);
                    return next;
                }
            }
            const id = `assistant-${Date.now()}-${current.length}`;
            activeAssistantLineIdRef.current = id;
            const created = updater({
                id,
                isStreaming: true,
                kind: 'message',
                promptText: lastUserPromptRef.current || undefined,
                role: 'assistant',
                text: '',
            });
            return [...current, created];
        });
    };

    const handleEvent = (event: AgentBiStreamEvent, context: TurnContext) => {
        if (event.type === 'status') {
            const msg =
                typeof event.data === 'object' &&
                event.data !== null &&
                'message' in event.data
                    ? String((event.data as { message: unknown }).message)
                    : '';
            if (msg) {
                ensureStreamingAssistantLine((line) => ({
                    ...line,
                    statusMessage: msg,
                }));
            }
        } else if (event.type === 'thinking_delta') {
            const delta =
                typeof event.data === 'object' &&
                event.data !== null &&
                'text' in event.data
                    ? String((event.data as { text: unknown }).text)
                    : '';
            if (delta) {
                ensureStreamingAssistantLine((line) => ({
                    ...line,
                    thinking: `${line.thinking ?? ''}${delta}`,
                }));
            }
        } else if (event.type === 'tool_call') {
            const data = event.data as { id?: string; tool?: string } | null;
            const stepId = String(data?.id ?? `tool-${Date.now()}`);
            const toolName = String(data?.tool ?? 'tool');
            ensureStreamingAssistantLine((line) => ({
                ...line,
                toolSteps: [
                    ...(line.toolSteps ?? []),
                    { id: stepId, tool: toolName },
                ],
            }));
        } else if (event.type === 'tool_result') {
            const data = event.data as {
                durationMs?: number;
                error?: string;
                id?: string;
                ok?: boolean;
                tool?: string;
            } | null;
            ensureStreamingAssistantLine((line) => ({
                ...line,
                toolSteps: (line.toolSteps ?? []).map((step) =>
                    step.id === data?.id
                        ? {
                              ...step,
                              durationMs: data?.durationMs,
                              error: data?.error,
                              ok: data?.ok ?? true,
                          }
                        : step,
                ),
            }));
        } else if (event.type === 'text_delta') {
            const text =
                typeof event.data === 'object' &&
                event.data !== null &&
                'text' in event.data
                    ? String((event.data as { text: unknown }).text)
                    : '';
            ensureStreamingAssistantLine((line) => ({
                ...line,
                text: `${line.text}${text}`,
            }));
        } else if (event.type === 'approval_required') {
            const data = event.data as {
                approvalUuid?: string;
                input?: unknown;
                tool?: string;
            };
            setPending({
                approvalUuid: String(data.approvalUuid ?? ''),
                context,
                input: data.input ?? null,
                tool: String(data.tool ?? 'run_sql'),
            });
        } else if (event.type === 'chart_artifact') {
            const data =
                typeof event.data === 'object' && event.data !== null
                    ? (event.data as Record<string, unknown>)
                    : null;
            const preview = parseAgentBiQueryPreview(
                data?.preview ?? data?.artifact ?? data,
            );
            if (preview !== null) {
                turnHasArtifactRef.current = true;
                setLines((current) => [
                    ...current,
                    {
                        id: `line-${Date.now()}-${current.length}`,
                        kind: 'query-artifact',
                        preview,
                    },
                ]);
                pinCardToTab({ preview });
            }
        } else if (event.type === 'done') {
            const data =
                typeof event.data === 'object' && event.data !== null
                    ? (event.data as Record<string, unknown>)
                    : null;
            const finalText = typeof data?.text === 'string' ? data.text : '';
            const messageUuid =
                typeof data?.messageUuid === 'string'
                    ? data.messageUuid
                    : undefined;
            if (activeAssistantLineIdRef.current !== null || finalText) {
                ensureStreamingAssistantLine((line) => ({
                    ...line,
                    isStreaming: false,
                    ...(messageUuid ? { messageUuid } : {}),
                    text: line.text.length > 0 ? line.text : finalText,
                }));
            }
            activeAssistantLineIdRef.current = null;
            if (!turnHasArtifactRef.current && finalText.length > 0) {
                const mdPreview = parseMarkdownTableToPreview(finalText);
                if (mdPreview !== null) {
                    turnHasArtifactRef.current = true;
                    setLines((current) => [
                        ...current,
                        {
                            id: `line-${Date.now()}-${current.length}`,
                            kind: 'query-artifact',
                            preview: mdPreview,
                        },
                    ]);
                    pinCardToTab({ preview: mdPreview });
                }
            }
        } else if (event.type === 'error') {
            if (activeAssistantLineIdRef.current !== null) {
                ensureStreamingAssistantLine((line) => ({
                    ...line,
                    isStreaming: false,
                }));
                activeAssistantLineIdRef.current = null;
            }
            appendLine('error', t('rightSidebar.turnFailed'));
        }
    };

    const handleStopStream = () => {
        streamAbortRef.current?.abort();
        streamAbortRef.current = null;
        if (activeAssistantLineIdRef.current !== null) {
            ensureStreamingAssistantLine((line) => ({
                ...line,
                isStreaming: false,
            }));
            activeAssistantLineIdRef.current = null;
        }
        setStreaming(false);
    };

    const handleFeedback = (messageUuid: string, rating: 'down' | 'up') => {
        if (!goldProjectUuid || !activeThread) return;
        setFeedbackByMessage((prev) => ({ ...prev, [messageUuid]: rating }));
        void submitMessageFeedback(
            goldProjectUuid,
            activeThread,
            messageUuid,
            rating,
        ).catch(() => {
            // Keep optimistic UI state; network failure is non-blocking.
        });
    };

    const sendPromptText = async (rawText: string) => {
        const text = rawText.trim();
        if (text.length === 0 || streaming) {
            return;
        }
        let targetThread = activeThread;
        if (targetThread === null) {
            if (!goldProjectUuid) {
                return;
            }
            const created = await create(text.slice(0, 60));
            targetThread = created.threadUuid;
            setSelectedThread(targetThread);
            setLines([]);
        }
        const pinnedContext = dashboardContext?.dashboardSlug
            ? {
                  kind: 'dashboard' as const,
                  slug: dashboardContext.dashboardSlug,
              }
            : dashboardContext?.chartSlug
              ? {
                    kind: 'chart' as const,
                    slug: dashboardContext.chartSlug,
                }
              : undefined;
        const allowedSchemas =
            selectedSchemas.length > 0 ? selectedSchemas : undefined;
        const personaOverride = selectedPersonaUuid ?? undefined;
        const context: TurnContext = pinnedContext
            ? {
                  pinnedContext,
                  runtimeOverrides: {
                      activeTab: dashboardContext?.activeTab,
                      ...(allowedSchemas ? { allowedSchemas } : {}),
                      dateZoom: dashboardContext?.dateZoom,
                      filters: dashboardContext?.dashboardFilters
                          ? { ...dashboardContext.dashboardFilters }
                          : undefined,
                      locale,
                      parameters: dashboardContext?.parameters,
                      ...(personaOverride
                          ? { personaUuid: personaOverride }
                          : {}),
                  },
              }
            : {
                  runtimeOverrides: {
                      ...(allowedSchemas ? { allowedSchemas } : {}),
                      locale,
                      ...(personaOverride
                          ? { personaUuid: personaOverride }
                          : {}),
                  },
              };
        setStreaming(true);
        turnHasArtifactRef.current = false;
        activeAssistantLineIdRef.current = null;
        lastUserPromptRef.current = text;
        appendLine('user', text);
        const controller = new AbortController();
        streamAbortRef.current = controller;
        try {
            await streamThreadTurn(
                {
                    projectUuid: goldProjectUuid,
                    threadUuid: targetThread,
                    userText: text,
                    ...context,
                },
                (event) => handleEvent(event, context),
                controller.signal,
            );
        } catch (err) {
            if (!(err instanceof DOMException && err.name === 'AbortError')) {
                appendLine('error', t('rightSidebar.turnFailed'));
            }
        } finally {
            if (activeAssistantLineIdRef.current !== null) {
                ensureStreamingAssistantLine((line) => ({
                    ...line,
                    isStreaming: false,
                }));
                activeAssistantLineIdRef.current = null;
            }
            streamAbortRef.current = null;
            setStreaming(false);
        }
    };

    const handleSend = async () => {
        if (activeThread === null || draft.trim().length === 0 || streaming) {
            return;
        }
        const text = draft.trim();
        setDraft('');
        await sendPromptText(text);
    };

    const handleDecide = async (decision: 'approved' | 'rejected') => {
        if (pending === null || activeThread === null) {
            return;
        }
        await decideApproval(
            goldProjectUuid,
            activeThread,
            pending.approvalUuid,
            decision,
        );
        const approved = pending;
        setPending(null);
        if (decision === 'approved') {
            setStreaming(true);
            const controller = new AbortController();
            streamAbortRef.current = controller;
            try {
                await streamThreadTurn(
                    {
                        projectUuid: goldProjectUuid,
                        resumeApproved: {
                            approvalUuid: approved.approvalUuid,
                            input: approved.input,
                            tool: approved.tool,
                        },
                        threadUuid: activeThread,
                        ...approved.context,
                    },
                    (event) => handleEvent(event, approved.context),
                    controller.signal,
                );
            } finally {
                streamAbortRef.current = null;
                setStreaming(false);
            }
        }
    };

    const handleFocusCard = (card: OverviewCardItem) => {
        setFocusedCard({
            id: card.id,
            metadata: card.metadata,
            mode: card.mode,
            preview: card.preview,
            title: card.title,
        });
        setViewMode('focused');
    };

    const handleExplainCard = async (
        card: FocusedCardTarget,
        followUp?: string,
    ) => {
        if (explaining) return;
        let targetThread = activeThread;
        if (targetThread === null) {
            const created = await create(
                card.title ?? t('focused.explainerTitle'),
            );
            targetThread = created.threadUuid;
            setSelectedThread(targetThread);
        }
        const compactRows = card.preview.rows.slice(0, 15).map((row) =>
            Object.fromEntries(
                Object.entries(row).map(([k, v]) => {
                    if (
                        typeof v === 'object' &&
                        v !== null &&
                        'value' in v &&
                        typeof (v as { value?: unknown }).value === 'object' &&
                        (v as { value?: unknown }).value !== null
                    ) {
                        const inner = (
                            v as {
                                value: { formatted?: unknown; raw?: unknown };
                            }
                        ).value;
                        return [k, inner.formatted ?? inner.raw ?? v];
                    }
                    return [k, v];
                }),
            ),
        );
        const promptText = followUp
            ? locale === 'es'
                ? `${followUp}\n\n[Contexto visible en pantalla ("${card.title ?? card.id}"): ${JSON.stringify(compactRows.slice(0, 12))}. Usa estas filas únicamente si responden exactamente lo preguntado; si la pregunta requiere fechas concretas, última semana cerrada, desgloses o métricas ausentes de la tarjeta, consulta obligatoriamente las herramientas del modelo Gold y el catálogo sin rechazar la consulta.]`
                : `${followUp}\n\n[Visible screen context ("${card.title ?? card.id}"): ${JSON.stringify(compactRows.slice(0, 12))}. Use these rows only if they directly answer the question; if the question asks for specific dates, last closed week, breakdowns, or metrics missing from this card, query the warehouse tools and catalog directly.]`
            : locale === 'es'
              ? `No uses herramientas externas ni consultes el catálogo; analiza directamente los datos proporcionados. Explica de forma ejecutiva qué muestra "${card.title ?? deriveChartTitle(card.preview, locale)}", destaca tendencias, máximos, mínimos y posibles cuellos de botella con estos datos reales: ${JSON.stringify(compactRows)}`
              : `Do not call any tools or query the catalog; analyze the provided data directly. Provide an executive explanation of "${card.title ?? deriveChartTitle(card.preview, locale)}", highlighting trends, highs, lows, and potential bottlenecks from these rows: ${JSON.stringify(compactRows)}`;

        if (followUp) {
            setExplainerByCard((prev) => ({
                ...prev,
                [card.id]: [
                    ...(prev[card.id] ?? []),
                    {
                        id: `u-${Date.now()}`,
                        role: 'user',
                        text: followUp,
                    },
                ],
            }));
        }

        const assistantMsgId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setExplaining(true);
        try {
            await streamThreadTurn(
                {
                    projectUuid: goldProjectUuid,
                    runtimeOverrides: { locale },
                    threadUuid: targetThread,
                    userText: promptText,
                },
                (event) => {
                    if (
                        event.type === 'text_delta' &&
                        typeof event.data === 'object' &&
                        event.data !== null &&
                        'text' in event.data
                    ) {
                        const delta = String(
                            (event.data as { text: unknown }).text,
                        );
                        setExplainerByCard((prev) => {
                            const existing = prev[card.id] ?? [];
                            const idx = existing.findIndex(
                                (m) => m.id === assistantMsgId,
                            );
                            if (idx >= 0) {
                                const updated = [...existing];
                                updated[idx] = {
                                    ...updated[idx],
                                    text: `${updated[idx].text}${delta}`,
                                };
                                return { ...prev, [card.id]: updated };
                            }
                            return {
                                ...prev,
                                [card.id]: [
                                    ...existing,
                                    {
                                        id: assistantMsgId,
                                        role: 'assistant',
                                        text: delta,
                                    },
                                ],
                            };
                        });
                    } else if (
                        event.type === 'error' &&
                        typeof event.data === 'object' &&
                        event.data !== null &&
                        'message' in event.data
                    ) {
                        const errMsg = String(
                            (event.data as { message: unknown }).message,
                        );
                        setExplainerByCard((prev) => ({
                            ...prev,
                            [card.id]: [
                                ...(prev[card.id] ?? []),
                                {
                                    id: assistantMsgId,
                                    role: 'assistant',
                                    text: errMsg,
                                },
                            ],
                        }));
                    }
                },
            );
        } finally {
            setExplaining(false);
        }
    };

    return (
        <Stack gap={0} className={classes.outerShell}>
            <Group
                justify="space-between"
                align="center"
                wrap="wrap"
                gap="sm"
                className={classes.topBar}
            >
                <SegmentedControl
                    size="xs"
                    color="indigo"
                    aria-label={t('viewMode.aria')}
                    value={viewMode}
                    onChange={(val) =>
                        setViewMode(
                            (val as
                                | 'overview'
                                | 'focused'
                                | 'progress'
                                | 'workspace') ?? 'workspace',
                        )
                    }
                    data={[
                        {
                            label: t('viewMode.overview'),
                            value: 'overview',
                        },
                        {
                            label: t('viewMode.focused'),
                            value: 'focused',
                        },
                        ...(hasProgressView
                            ? [
                                  {
                                      label:
                                          goldPreset?.progress?.tabLabel ??
                                          t('viewMode.progress'),
                                      value: 'progress',
                                  },
                              ]
                            : []),
                        {
                            label: t('viewMode.workspace'),
                            value: 'workspace',
                        },
                    ]}
                />
                <Group gap="xs" wrap="nowrap">
                    <Button
                        size="xs"
                        color="indigo"
                        variant="light"
                        leftSection={<IconRobot size={14} />}
                        onClick={() => setPersonasOpen(true)}
                    >
                        Agentes y Golden SQL
                    </Button>
                    <Button
                        size="xs"
                        color="gray"
                        variant="light"
                        leftSection={<IconShieldCog size={14} />}
                        onClick={() => setGovernanceOpen(true)}
                    >
                        Gobernanza
                    </Button>
                    <Button
                        size="xs"
                        color="violet"
                        variant="light"
                        leftSection={<IconSparkles size={14} />}
                        onClick={() => setSuiteOpen(true)}
                    >
                        Suite IA
                    </Button>
                    <Button
                        size="xs"
                        color="teal"
                        variant="light"
                        leftSection={<IconPlus size={14} />}
                        onClick={() => setBuilderOpen(true)}
                    >
                        {t('builder.openButton')}
                    </Button>
                </Group>
            </Group>

            {viewMode === 'overview' ? (
                <Stack p="md" className={classes.canvas}>
                    <AgentBiOverviewBoard
                        projectUuid={projectUuid}
                        onContextChange={(card) =>
                            setOverviewContextCard({
                                id: card.id,
                                metadata: card.metadata,
                                mode: card.mode,
                                preview: card.preview,
                                title: card.title,
                            })
                        }
                        onFocusCard={handleFocusCard}
                        onPinCard={(card) => {
                            pinCardToTab({
                                metadata: card.metadata,
                                mode: card.mode,
                                preview: card.preview,
                            });
                            setViewMode('workspace');
                        }}
                    />
                    <AgentBiFloatingAssistant
                        contextLabel={
                            overviewContextCard.title ?? 'Vista General'
                        }
                        explaining={explaining}
                        messages={explainerByCard[overviewContextCard.id] ?? []}
                        onSendMessage={(q) =>
                            void handleExplainCard(overviewContextCard, q)
                        }
                        projectUuid={projectUuid}
                    />
                </Stack>
            ) : viewMode === 'focused' ? (
                <Stack p="md" className={classes.canvas}>
                    <AgentBiFocusedView
                        explaining={explaining}
                        focusedCard={focusedCard}
                        messages={
                            focusedCard
                                ? (explainerByCard[focusedCard.id] ?? [])
                                : (explainerByCard['audit-resumen'] ?? [])
                        }
                        onBackToOverview={() => setViewMode('overview')}
                        onExplainCard={(card, followUp) =>
                            void handleExplainCard(card, followUp)
                        }
                        projectUuid={projectUuid}
                    />
                </Stack>
            ) : viewMode === 'progress' && hasProgressView ? (
                <Stack p="md" className={classes.canvas}>
                    <AgentBiProgressView
                        projectUuid={projectUuid}
                        onExplainSummary={(q) =>
                            void handleExplainCard(
                                {
                                    id: 'progress-summary',
                                    metadata: { showTableBelow: true },
                                    mode: 'bar',
                                    preview: {
                                        columns: {},
                                        dimensions: [],
                                        metrics: [],
                                        rows: [],
                                    },
                                    title:
                                        goldPreset?.progress?.title ??
                                        t('viewMode.progress'),
                                },
                                q,
                            )
                        }
                    />
                    <AgentBiFloatingAssistant
                        contextLabel={
                            goldPreset?.progress?.tabLabel ??
                            t('viewMode.progress')
                        }
                        explaining={explaining}
                        messages={explainerByCard['progress-summary'] ?? []}
                        onSendMessage={(q) =>
                            void handleExplainCard(
                                {
                                    id: 'progress-summary',
                                    metadata: { showTableBelow: true },
                                    mode: 'bar',
                                    preview: {
                                        columns: {},
                                        dimensions: [],
                                        metrics: [],
                                        rows: [],
                                    },
                                    title:
                                        goldPreset?.progress?.title ??
                                        t('viewMode.progress'),
                                },
                                q,
                            )
                        }
                        projectUuid={goldProjectUuid}
                    />
                </Stack>
            ) : hasGold ? (
                <Stack p="md" className={classes.canvas}>
                    <AgentBiPersonalizadoView
                        attachments={attachments}
                        chatMessages={lines
                            .filter(
                                (
                                    line,
                                ): line is Extract<
                                    ChatLine,
                                    { kind: 'message' }
                                > => line.kind === 'message',
                            )
                            .map((line) => ({
                                id: line.id,
                                role: line.role,
                                text: line.text,
                            }))}
                        explores={goldExplores}
                        externalPreview={
                            [...lines]
                                .reverse()
                                .find(
                                    (
                                        line,
                                    ): line is Extract<
                                        ChatLine,
                                        { kind: 'query-artifact' }
                                    > => line.kind === 'query-artifact',
                                )?.preview ?? null
                        }
                        goldProjectUuid={goldProjectUuid}
                        lastAssistantText={
                            [...lines]
                                .reverse()
                                .find(
                                    (
                                        line,
                                    ): line is Extract<
                                        ChatLine,
                                        { kind: 'message' }
                                    > =>
                                        line.kind === 'message' &&
                                        line.role === 'assistant',
                                )?.text ?? null
                        }
                        onAttachFile={(file) => {
                            void handleAttachFile(file);
                        }}
                        onDeleteAttachment={(attachmentUuid) => {
                            void handleDeleteAttachment(attachmentUuid);
                        }}
                        onSendNaturalQuery={(prompt) => {
                            void sendPromptText(prompt);
                        }}
                        streaming={streaming}
                    />
                </Stack>
            ) : (
                <Group
                    align="stretch"
                    className={classes.layout}
                    gap="md"
                    p="md"
                    wrap="nowrap"
                >
                    <AgentBiLeftSidebar
                        activeThread={activeThread}
                        availableSchemas={availableSchemas}
                        collapsed={leftSidebarCollapsed}
                        isLoadingThreads={isLoading}
                        onChangeSelectedSchemas={handleChangeSelectedSchemas}
                        onChangeThreadTitle={setTitle}
                        onCloneThread={(threadUuid) => {
                            void cloneThreadById?.(threadUuid).then(
                                (cloned) => {
                                    setSelectedThread(cloned.threadUuid);
                                    setLines([]);
                                },
                            );
                        }}
                        onCreateThread={() => void handleCreate()}
                        onDeleteThread={(threadUuid) => {
                            void removeThread?.(threadUuid).then(() => {
                                if (selectedThread === threadUuid) {
                                    setSelectedThread(null);
                                    setLines([]);
                                }
                            });
                        }}
                        onOpenLiveContext={() => setDrawerOpen(true)}
                        onOpenSkills={() => setSkillsOpen(true)}
                        onRenameThread={(threadUuid, nextTitle) => {
                            void renameThreadById?.(threadUuid, nextTitle);
                        }}
                        onSelectThread={(threadUuid) => {
                            setSelectedThread(threadUuid);
                            setLines([]);
                        }}
                        onShareThread={(threadUuid) => {
                            void createThreadShare(
                                activeProjectUuid,
                                threadUuid,
                            ).then((share) => {
                                const msg = `Token de enlace compartido: ${share.shareToken}`;
                                setShareNotice(msg);
                                if (
                                    typeof navigator !== 'undefined' &&
                                    navigator.clipboard
                                ) {
                                    void navigator.clipboard.writeText(
                                        share.shareToken,
                                    );
                                }
                            });
                        }}
                        onToggleCollapse={() =>
                            setLeftSidebarCollapsed((prev) => !prev)
                        }
                        onTogglePinThread={(threadUuid, pinned) => {
                            void togglePinThreadById?.(threadUuid, pinned);
                        }}
                        selectedSchemas={selectedSchemas}
                        threads={threads ?? []}
                        threadsError={error}
                        threadTitle={title}
                    />
                    <Stack gap="md" className={classes.canvas}>
                        <AgentBiCanvasBoard
                            tabs={tabs}
                            activeTabId={activeTabId}
                            projectUuid={goldProjectUuid}
                            onSelectTab={setActiveTabId}
                            onAddTab={handleAddTab}
                            onRemoveTab={handleRemoveTab}
                            onRemoveCard={handleRemoveCard}
                            onUpdateCardMode={handleUpdateCardMode}
                            onUpdateCardMetadata={handleUpdateCardMetadata}
                            onUpdateLayouts={handleUpdateLayouts}
                        />
                    </Stack>
                    <Stack
                        gap="md"
                        data-testid="agent-bi-right-sidebar"
                        className={
                            sidebarCollapsed
                                ? classes.sidebarCollapsed
                                : classes.sidebar
                        }
                    >
                        {sidebarCollapsed ? (
                            <ActionIcon
                                variant="light"
                                color="indigo"
                                size="lg"
                                aria-label={t('rightSidebar.expand')}
                                title={t('rightSidebar.expand')}
                                onClick={() => setSidebarCollapsed(false)}
                            >
                                <IconLayoutSidebarRightExpand size={18} />
                            </ActionIcon>
                        ) : (
                            <>
                                <Group justify="space-between" wrap="nowrap">
                                    <Group gap="xs" wrap="nowrap">
                                        <ThemeIcon
                                            variant="gradient"
                                            gradient={{
                                                from: 'indigo',
                                                to: 'cyan',
                                                deg: 135,
                                            }}
                                            size="md"
                                            radius="md"
                                        >
                                            <IconSparkles size={16} />
                                        </ThemeIcon>
                                        <Text fw={700} fz="lg" c="indigo.9">
                                            {t('rightSidebar.title')}
                                        </Text>
                                    </Group>
                                    <Group gap="xs" wrap="nowrap">
                                        <SegmentedControl
                                            size="xs"
                                            aria-label={t('locale.label')}
                                            value={locale}
                                            onChange={(value) =>
                                                setLocale(
                                                    value === 'en'
                                                        ? 'en'
                                                        : 'es',
                                                )
                                            }
                                            data={[
                                                {
                                                    label: t('locale.es'),
                                                    value: 'es',
                                                },
                                                {
                                                    label: t('locale.en'),
                                                    value: 'en',
                                                },
                                            ]}
                                        />
                                        <ActionIcon
                                            variant="light"
                                            color="indigo"
                                            size="sm"
                                            aria-label={t(
                                                'rightSidebar.collapse',
                                            )}
                                            title={t('rightSidebar.collapse')}
                                            onClick={() =>
                                                setSidebarCollapsed(true)
                                            }
                                        >
                                            <IconLayoutSidebarRightCollapse
                                                size={16}
                                            />
                                        </ActionIcon>
                                    </Group>
                                </Group>
                                <Stack
                                    gap="sm"
                                    className={classes.messagesPane}
                                >
                                    {(storedMessages ?? []).length > 0 ? (
                                        <Stack gap="xs">
                                            {(storedMessages ?? []).map(
                                                (message) => {
                                                    const meta =
                                                        message.metadata;
                                                    const persistedSteps =
                                                        Array.isArray(
                                                            meta?.toolSteps,
                                                        )
                                                            ? (meta.toolSteps as AgentBiToolStep[])
                                                            : undefined;
                                                    const persistedThinking =
                                                        typeof meta?.thinking ===
                                                        'string'
                                                            ? meta.thinking
                                                            : undefined;
                                                    const persistedArtifacts =
                                                        Array.isArray(
                                                            meta?.artifacts,
                                                        )
                                                            ? meta.artifacts
                                                                  .map((a) =>
                                                                      parseAgentBiQueryPreview(
                                                                          a,
                                                                      ),
                                                                  )
                                                                  .filter(
                                                                      (
                                                                          p,
                                                                      ): p is AgentBiQueryPreview =>
                                                                          p !==
                                                                          null,
                                                                  )
                                                            : [];
                                                    return (
                                                        <Stack
                                                            key={
                                                                message.messageUuid
                                                            }
                                                            gap={6}
                                                        >
                                                            <AgentBiChatMessage
                                                                className={
                                                                    message.role ===
                                                                    'user'
                                                                        ? classes.msgUser
                                                                        : classes.msgAssistant
                                                                }
                                                                feedback={
                                                                    feedbackByMessage[
                                                                        message
                                                                            .messageUuid
                                                                    ]
                                                                }
                                                                messageUuid={
                                                                    message.messageUuid
                                                                }
                                                                onFeedback={
                                                                    handleFeedback
                                                                }
                                                                senderRole={
                                                                    message.role
                                                                }
                                                                roleLabel={
                                                                    message.role ===
                                                                    'user'
                                                                        ? t(
                                                                              'rightSidebar.role.user',
                                                                          )
                                                                        : t(
                                                                              'rightSidebar.role.assistant',
                                                                          )
                                                                }
                                                                text={
                                                                    message.content
                                                                }
                                                                thinking={
                                                                    persistedThinking
                                                                }
                                                                toolSteps={
                                                                    persistedSteps
                                                                }
                                                            />
                                                            {persistedArtifacts.map(
                                                                (
                                                                    preview,
                                                                    idx,
                                                                ) => (
                                                                    <Paper
                                                                        key={`${message.messageUuid}-art-${idx}`}
                                                                        p="xs"
                                                                        withBorder
                                                                    >
                                                                        <Group
                                                                            justify="space-between"
                                                                            wrap="nowrap"
                                                                        >
                                                                            <Text
                                                                                fz="xs"
                                                                                fw={
                                                                                    500
                                                                                }
                                                                                truncate
                                                                            >
                                                                                {deriveChartTitle(
                                                                                    preview,
                                                                                    locale,
                                                                                )}
                                                                            </Text>
                                                                            <Button
                                                                                size="compact-xs"
                                                                                color="teal"
                                                                                variant="light"
                                                                                onClick={() =>
                                                                                    pinCardToTab(
                                                                                        {
                                                                                            preview,
                                                                                        },
                                                                                    )
                                                                                }
                                                                            >
                                                                                {t(
                                                                                    'chart.pinToTab',
                                                                                )}
                                                                            </Button>
                                                                        </Group>
                                                                    </Paper>
                                                                ),
                                                            )}
                                                        </Stack>
                                                    );
                                                },
                                            )}
                                        </Stack>
                                    ) : null}
                                    {lines.map((line) =>
                                        line.kind === 'query-artifact' ? (
                                            <Paper
                                                key={line.id}
                                                p="xs"
                                                withBorder
                                            >
                                                <Group
                                                    justify="space-between"
                                                    wrap="nowrap"
                                                >
                                                    <Text
                                                        fz="xs"
                                                        fw={500}
                                                        truncate
                                                    >
                                                        {deriveChartTitle(
                                                            line.preview,
                                                            locale,
                                                        )}
                                                    </Text>
                                                    <Button
                                                        size="compact-xs"
                                                        color="teal"
                                                        variant="light"
                                                        onClick={() =>
                                                            pinCardToTab({
                                                                preview:
                                                                    line.preview,
                                                            })
                                                        }
                                                    >
                                                        {t('chart.pinToTab')}
                                                    </Button>
                                                </Group>
                                            </Paper>
                                        ) : (
                                            <AgentBiChatMessage
                                                key={line.id}
                                                className={
                                                    line.role === 'user'
                                                        ? classes.msgUser
                                                        : line.role === 'error'
                                                          ? classes.msgError
                                                          : classes.msgAssistant
                                                }
                                                feedback={
                                                    line.messageUuid
                                                        ? feedbackByMessage[
                                                              line.messageUuid
                                                          ]
                                                        : undefined
                                                }
                                                isStreaming={line.isStreaming}
                                                messageUuid={line.messageUuid}
                                                onFeedback={handleFeedback}
                                                onRetry={
                                                    line.role === 'assistant' &&
                                                    line.promptText
                                                        ? () => {
                                                              void sendPromptText(
                                                                  line.promptText!,
                                                              );
                                                          }
                                                        : undefined
                                                }
                                                senderRole={line.role}
                                                roleLabel={
                                                    line.role === 'user'
                                                        ? t(
                                                              'rightSidebar.role.user',
                                                          )
                                                        : line.role === 'error'
                                                          ? t(
                                                                'rightSidebar.role.error',
                                                            )
                                                          : t(
                                                                'rightSidebar.role.assistant',
                                                            )
                                                }
                                                statusMessage={
                                                    line.statusMessage
                                                }
                                                text={line.text}
                                                thinking={line.thinking}
                                                toolSteps={line.toolSteps}
                                            />
                                        ),
                                    )}
                                    {pending !== null ? (
                                        <AgentBiApprovalCard
                                            approvalUuid={pending.approvalUuid}
                                            input={pending.input}
                                            onDecide={(decision) =>
                                                void handleDecide(decision)
                                            }
                                            tool={pending.tool}
                                        />
                                    ) : null}
                                </Stack>
                                {shareNotice ? (
                                    <Alert
                                        color="indigo"
                                        fz="xs"
                                        withCloseButton
                                        onClose={() => setShareNotice(null)}
                                    >
                                        {shareNotice}
                                    </Alert>
                                ) : null}
                                <AgentBiRichComposer
                                    attachments={attachments}
                                    draft={draft}
                                    explores={goldExplores.map((e) => e.name)}
                                    inputAriaLabel={t('rightSidebar.inputAria')}
                                    inputPlaceholder={t(
                                        'rightSidebar.inputPlaceholder',
                                    )}
                                    onAttachFile={(file) => {
                                        void handleAttachFile(file);
                                    }}
                                    onChangeDraft={setDraft}
                                    onDeleteAttachment={(attachmentUuid) => {
                                        void handleDeleteAttachment(
                                            attachmentUuid,
                                        );
                                    }}
                                    onSelectPersona={setSelectedPersonaUuid}
                                    onSend={() => void handleSend()}
                                    onSendPrompt={(prompt) =>
                                        void sendPromptText(prompt)
                                    }
                                    onStop={handleStopStream}
                                    personas={personas}
                                    selectedPersonaUuid={selectedPersonaUuid}
                                    sendLabel={t('rightSidebar.send')}
                                    skills={projectSkills}
                                    streaming={streaming}
                                    suggestions={suggestions}
                                />
                            </>
                        )}
                    </Stack>
                </Group>
            )}
            <ProjectSkillsModal
                opened={skillsOpen}
                onClose={() => setSkillsOpen(false)}
                projectUuid={goldProjectUuid}
            />
            <AgentBiPersonasModal
                opened={personasOpen}
                onClose={() => setPersonasOpen(false)}
                projectUuid={goldProjectUuid}
                availableExplores={goldExplores.map((e) => e.name)}
                onPersonasUpdated={setPersonas}
            />
            <AgentBiGovernanceModal
                opened={governanceOpen}
                onClose={() => setGovernanceOpen(false)}
                projectUuid={goldProjectUuid}
            />
            <AgentBiEnterpriseSuiteModal
                opened={suiteOpen}
                onClose={() => setSuiteOpen(false)}
                projectUuid={goldProjectUuid}
            />
            <AgentBiMetricBuilderModal
                opened={builderOpen}
                onClose={() => setBuilderOpen(false)}
                projectUuid={goldProjectUuid}
                onPinMetric={(payload) => {
                    pinCardToTab(payload);
                    setViewMode('workspace');
                }}
            />
            <AgentBiContextualDrawer
                opened={drawerOpen}
                onClose={() => setDrawerOpen(false)}
                context={dashboardContext}
            />
        </Stack>
    );
};

export default AgentBiWorkspacePage;
