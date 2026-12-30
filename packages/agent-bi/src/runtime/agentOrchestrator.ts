// Streaming tool-calling loop over the agent tool catalogue. The loop is
// transport-agnostic: it emits events and the host renders them (SSE,
// stdio, tests). Policy stays with the tools; approvals suspend the run.
import { z } from 'zod';
import type { AgentPrincipal } from '../auth/agentPrincipal';
import type {
    CatalogDocument,
    CatalogVisibility,
} from '../catalog/catalogIndexer';
import { getAgentBiConfig } from '../config/agentBiConfig';
import { evaluateCapability } from '../policy/capabilityPolicy';
import type { AgentCapabilityToggles } from '../policy/capabilityPolicy';
import { TOOL_CATALOG, type ToolCatalogAllDeps } from '../tools/toolCatalog';
import {
    assertCatalogVisibilityUnchanged,
    NEEDS_APPROVAL,
    toArtifact,
    toUntrustedToolText,
    type QueryArtifactPreview,
} from './agentOrchestratorHelpers';
import {
    buildSystemPrompt,
    type OrchestratorAttachment,
    type OrchestratorKnowledgeDoc,
    type OrchestratorPersona,
    type OrchestratorSkill,
    type OrchestratorVerifiedAnswer,
    type RuntimeOverrides,
    type RuntimePinnedContext,
} from './agentPrompt';
import {
    createFastLaneClient,
    isFastLaneEligible,
    type FastLane,
    type LlmLane,
} from './fastLane';
import {
    isEmptyOrTrivialReply,
    isMalformedFinalAnswerJson,
    isMalformedToolCallJson,
    type LlmChatClient,
    type LlmChatMessage,
    type LlmChatResult,
} from './llmClient';
import { compactThreadHistory } from './threadCompaction';

export {
    buildSystemPrompt,
    escapeUntrusted,
    type OrchestratorSkill,
    type RuntimeOverrides,
    type RuntimePinnedContext,
} from './agentPrompt';
export type LlmScript = LlmChatResult[];

export interface ApprovalRequester {
    requestApproval(
        tool: string,
        input: unknown,
    ): Promise<{ approvalUuid: string }>;
}

export type OrchestratorEvent =
    | { message: string; type: 'status' }
    | { text: string; type: 'thinking_delta' }
    | { id: string; input: unknown; tool: string; type: 'tool_call' }
    | {
          durationMs?: number;
          error?: string;
          id: string;
          ok: boolean;
          tool: string;
          type: 'tool_result';
      }
    | {
          kind: string;
          preview?: QueryArtifactPreview;
          slug?: string;
          tool: string;
          type: 'chart_artifact';
          uuid?: string;
      }
    | {
          approvalUuid: string;
          input: unknown;
          tool: string;
          type: 'approval_required';
      }
    | { text: string; type: 'text_delta' }
    | {
          messageUuid?: string;
          status: 'completed' | 'max_turns';
          text: string | null;
          type: 'done';
          usage: { completionTokens: number; promptTokens: number };
      }
    | { message: string; type: 'error' };

export interface OrchestratorOutcome {
    approvalUuid?: string;
    /** Set only when a fast lane is configured: the lane that finished the turn. */
    lane?: LlmLane;
    status: 'approval_required' | 'completed' | 'error' | 'max_turns';
    text: string | null;
    usage: { completionTokens: number; promptTokens: number };
}

export interface OrchestratorToolExecutor {
    execute(
        toolName: string,
        input: unknown,
        principal: AgentPrincipal,
        options?: {
            allowedSchemas?: readonly string[];
            visibility?: CatalogVisibility;
        },
    ): Promise<unknown>;
}

export interface ExternalToolBinding {
    description: string;
    execute: (input: unknown) => Promise<unknown>;
    inputSchema: Record<string, unknown>;
    name: string;
}

export interface OrchestratorDeps {
    approvals: ApprovalRequester | null;
    attachments?: OrchestratorAttachment[];
    authorizeContext?: () => Promise<void>;
    catalogMatches: CatalogDocument[];
    externalTools?: ExternalToolBinding[];
    /** Optional fast model lane for simple single-metric questions (#30). */
    fastLane?: FastLane | null;
    signal?: AbortSignal;
    getCatalogContext?: () => Promise<{
        catalogMatches: CatalogDocument[];
        visibility: CatalogVisibility;
    }>;
    history?: LlmChatMessage[];
    knowledgeDocs?: OrchestratorKnowledgeDoc[];
    llm: LlmChatClient;
    maxTurns?: number;
    memories?: string[];
    model: string;
    persona?: OrchestratorPersona | null;
    pinnedContext?: RuntimePinnedContext | null;
    policyToggles: AgentCapabilityToggles;
    principal: AgentPrincipal;
    projectUuid: string;
    runtimeOverrides?: RuntimeOverrides | null;
    skills: OrchestratorSkill[];
    tools: OrchestratorToolExecutor;
    verifiedAnswers?: OrchestratorVerifiedAnswer[];
}

export type AgentToolDepsForOrchestrator = ToolCatalogAllDeps;

const DATA_QUERY_TOOLS = new Set([
    'list_explores',
    'get_explore',
    'search_catalog_fields',
    'get_metric_metadata',
    'search_field_values',
    'run_metric_query',
    'run_compose_pipeline',
]);

const FULL_TOOLKIT_INTENT_RE =
    /\b(crear|create|guardar|save|editar|edit|actualizar|update|borrar|delete|eliminar|dashboard|tablero|saved.?chart|export|csv|xlsx|sql|inspect|compose|underlying)\b/i;

type AgentTurnInput = OrchestratorDeps & {
    onEvent: (event: OrchestratorEvent) => void;
    resumeApproved?: {
        approvalUuid: string;
        input: unknown;
        tool: string;
    } | null;
    userText: string;
};

// The host may already have stored the current question in the thread, so a
// single trailing user message with the same text is not a prior turn.
const hasPriorTurns = (input: AgentTurnInput): boolean => {
    const history = input.history ?? [];
    const last = history.at(-1);
    const prior =
        last !== undefined &&
        last.role === 'user' &&
        last.content?.trim() === input.userText.trim()
            ? history.slice(0, -1)
            : history;
    return prior.length > 0;
};

const needsFullToolkitFor = (input: AgentTurnInput): boolean =>
    Boolean(input.resumeApproved) ||
    FULL_TOOLKIT_INTENT_RE.test(input.userText);

const runTurnLoop = async (
    input: AgentTurnInput,
    llm: LlmChatClient,
): Promise<OrchestratorOutcome> => {
    const emit = input.onEvent;
    const maxTurns = input.maxTurns ?? getAgentBiConfig().maxTurns;
    const usage = { completionTokens: 0, promptTokens: 0 };
    const trackUsage = (delta: {
        completionTokens: number;
        promptTokens: number;
    }): void => {
        usage.completionTokens += delta.completionTokens;
        usage.promptTokens += delta.promptTokens;
    };

    const needsFullToolkit = needsFullToolkitFor(input);
    const allowedDataTools = new Set(DATA_QUERY_TOOLS);
    if (input.runtimeOverrides?.allowedSchemas?.length) {
        allowedDataTools.add('run_sql');
        allowedDataTools.add('inspect_warehouse_columns');
    }
    const offered = TOOL_CATALOG.filter(
        (entry) =>
            (needsFullToolkit || allowedDataTools.has(entry.name)) &&
            evaluateCapability(input.principal, entry.capability, {
                toggles: input.policyToggles,
            }).allowed,
    );
    const externalTools = input.externalTools ?? [];
    const externalToolMap = new Map(
        externalTools.map((tool) => [tool.name, tool]),
    );
    const buildPrompt = (catalogMatches: CatalogDocument[]) =>
        buildSystemPrompt({
            attachments: input.attachments,
            catalogMatches,
            knowledgeDocs: input.knowledgeDocs,
            memories: input.memories,
            persona: input.persona ?? null,
            pinnedContext: input.pinnedContext ?? null,
            projectUuid: input.projectUuid,
            runtimeOverrides: input.runtimeOverrides ?? null,
            skills: input.skills,
            toolNames: [
                ...offered.map((entry) => entry.name),
                ...externalTools.map((entry) => entry.name),
            ],
            verifiedAnswers: input.verifiedAnswers,
        });
    const llmTools = [
        ...offered.map((entry) => ({
            description: entry.description,
            inputSchema: z.toJSONSchema(entry.inputSchema) as Record<
                string,
                unknown
            >,
            name: entry.name,
        })),
        ...externalTools.map((entry) => ({
            description: entry.description,
            inputSchema: entry.inputSchema,
            name: entry.name,
        })),
    ];

    const compacted = compactThreadHistory(input.history ?? []);
    const history: LlmChatMessage[] = [
        ...compacted.messages,
        { content: input.userText, role: 'user' },
    ];
    let catalogVisibilitySnapshot: CatalogVisibility | undefined;
    let catalogVisibilitySeen = false;
    let lastCatalogContext:
        | { catalogMatches: CatalogDocument[]; visibility: CatalogVisibility }
        | undefined;
    // True between a visibility check and the next model or tool call. The
    // model step that directly follows a tool result reuses the check made
    // right after the tool instead of repeating it (#29).
    let catalogCheckedSinceLastWork = false;
    const refreshCatalogContext = async () => {
        const current = await input.getCatalogContext?.();
        if (catalogVisibilitySeen) {
            assertCatalogVisibilityUnchanged(
                catalogVisibilitySnapshot,
                current?.visibility,
            );
        }
        if (current !== undefined) {
            catalogVisibilitySnapshot = current.visibility;
            catalogVisibilitySeen = true;
            lastCatalogContext = current;
        }
        catalogCheckedSinceLastWork = true;
        return current;
    };
    emit({ message: 'Starting turn.', type: 'status' });

    const executeAndRecord = async (
        tool: string,
        toolInput: unknown,
        toolCallId: string,
        recordAssistantCall = false,
    ): Promise<{ ok: boolean }> => {
        await input.authorizeContext?.();
        const catalogContext =
            lastCatalogContext ?? (await refreshCatalogContext());
        catalogCheckedSinceLastWork = false;
        emit({ id: toolCallId, input: toolInput, tool, type: 'tool_call' });
        const pushAssistantCallIfNeeded = (): void => {
            if (!recordAssistantCall) {
                return;
            }
            history.push({
                content: null,
                role: 'assistant',
                toolCalls: [
                    {
                        arguments: JSON.stringify(toolInput ?? null),
                        id: toolCallId,
                        name: tool,
                    },
                ],
            });
        };
        let result: unknown;
        const startedAt = Date.now();
        try {
            const externalTool = externalToolMap.get(tool);
            if (externalTool) {
                result = await externalTool.execute(toolInput);
            } else {
                const allowedSchemas = input.runtimeOverrides?.allowedSchemas;
                result = await input.tools.execute(
                    tool,
                    toolInput,
                    input.principal,
                    catalogContext === undefined && !allowedSchemas?.length
                        ? undefined
                        : {
                              ...(allowedSchemas?.length
                                  ? { allowedSchemas }
                                  : {}),
                              ...(catalogContext !== undefined
                                  ? { visibility: catalogContext.visibility }
                                  : {}),
                          },
                );
            }
        } catch (error) {
            const message =
                error instanceof Error ? error.message : 'Tool failed.';
            emit({
                durationMs: Date.now() - startedAt,
                error: message,
                id: toolCallId,
                ok: false,
                tool,
                type: 'tool_result',
            });
            pushAssistantCallIfNeeded();
            history.push({
                content: `Error: ${message}`,
                role: 'tool',
                toolCallId,
            });
            return { ok: false };
        }
        await input.authorizeContext?.();
        await refreshCatalogContext();
        emit({
            durationMs: Date.now() - startedAt,
            id: toolCallId,
            ok: true,
            tool,
            type: 'tool_result',
        });
        const artifact = toArtifact(tool, result, toolInput);
        if (artifact !== null) {
            emit({ ...artifact, type: 'chart_artifact' });
        }
        pushAssistantCallIfNeeded();
        history.push({
            content: toUntrustedToolText(tool, result),
            role: 'tool',
            toolCallId,
        });
        return { ok: true };
    };

    const suspendForApproval = async (
        tool: string,
        toolInput: unknown,
    ): Promise<OrchestratorOutcome> => {
        await input.authorizeContext?.();
        if (input.approvals === null) {
            const message = `Tool ${tool} needs human approval, which is not configured.`;
            emit({ message, type: 'error' });
            return { status: 'error', text: null, usage: { ...usage } };
        }
        const { approvalUuid } = await input.approvals.requestApproval(
            tool,
            toolInput,
        );
        emit({
            approvalUuid,
            input: toolInput,
            tool,
            type: 'approval_required',
        });
        return {
            approvalUuid,
            status: 'approval_required',
            text: null,
            usage: { ...usage },
        };
    };

    if (input.resumeApproved !== undefined && input.resumeApproved !== null) {
        const resumed = input.resumeApproved;
        await executeAndRecord(
            resumed.tool,
            resumed.input,
            resumed.approvalUuid,
            true,
        );
    }

    const MAX_MALFORMED_TOOL_CALL_RETRIES = 2;
    let malformedToolCallRetries = 0;
    let text: string | null = null;
    let turns = 0;
    for (;;) {
        if (input.signal?.aborted) {
            emit({
                status: 'completed',
                text,
                type: 'done',
                usage: { ...usage },
            });
            return { status: 'completed', text, usage: { ...usage } };
        }
        // eslint-disable-next-line no-await-in-loop
        await input.authorizeContext?.();
        if (turns >= maxTurns) {
            emit({
                status: 'max_turns',
                text,
                type: 'done',
                usage: { ...usage },
            });
            return { status: 'max_turns', text, usage: { ...usage } };
        }
        turns += 1;
        // Sequential: each turn depends on the previous tool results.
        let catalogContext = lastCatalogContext;
        if (!catalogCheckedSinceLastWork || catalogContext === undefined) {
            // eslint-disable-next-line no-await-in-loop
            catalogContext = await refreshCatalogContext();
        }
        catalogCheckedSinceLastWork = false;
        let streamedTextInTurn = false;
        // eslint-disable-next-line no-await-in-loop
        const result = await llm.complete({
            messages: [
                {
                    content: buildPrompt(
                        catalogContext?.catalogMatches ?? input.catalogMatches,
                    ),
                    role: 'system',
                },
                ...history,
            ],
            model: input.model,
            onTextDelta: (delta) => {
                streamedTextInTurn = true;
                emit({ text: delta, type: 'text_delta' });
            },
            onThinkingDelta: (delta) => {
                emit({ text: delta, type: 'thinking_delta' });
            },
            signal: input.signal,
            tools: llmTools.map((tool) => ({
                description: tool.description,
                inputSchema: tool.inputSchema,
                name: tool.name,
            })),
        });
        // eslint-disable-next-line no-await-in-loop
        await input.authorizeContext?.();
        // eslint-disable-next-line no-await-in-loop
        await refreshCatalogContext();
        trackUsage(result.usage);
        if (result.toolCalls.length === 0) {
            if (isMalformedToolCallJson(result.content)) {
                if (
                    malformedToolCallRetries < MAX_MALFORMED_TOOL_CALL_RETRIES
                ) {
                    malformedToolCallRetries += 1;
                    history.push({
                        content: result.content ?? '',
                        role: 'assistant',
                    });
                    history.push({
                        content:
                            'Your previous response contained malformed or incomplete tool_call JSON. Reply ONLY with valid JSON: either {"tool_call":{"name":"<tool>","arguments":{...}}} or {"final_answer":"<direct user response>"}.',
                        role: 'user',
                    });
                } else {
                    const message =
                        'The model returned malformed tool call JSON after corrective retries.';
                    emit({ message, type: 'error' });
                    return {
                        status: 'error',
                        text: null,
                        usage: { ...usage },
                    };
                }
            } else if (
                isMalformedFinalAnswerJson(result.content) ||
                isEmptyOrTrivialReply(result.content)
            ) {
                if (
                    malformedToolCallRetries < MAX_MALFORMED_TOOL_CALL_RETRIES
                ) {
                    malformedToolCallRetries += 1;
                    history.push({
                        content: result.content ?? '',
                        role: 'assistant',
                    });
                    history.push({
                        content:
                            'Your previous reply was empty or left raw JSON instead of prose. Reply with a complete, clear non-empty answer in plain prose using the tool outputs in context (or explain clearly why a query could not be completed). Wrap it cleanly as {"final_answer":"<complete reply>"} without raw newlines inside JSON.',
                        role: 'user',
                    });
                } else {
                    const message =
                        'The model returned an empty or malformed response after corrective retries.';
                    emit({ message, type: 'error' });
                    return {
                        status: 'error',
                        text: null,
                        usage: { ...usage },
                    };
                }
            } else {
                text = result.content;
                if (!streamedTextInTurn && text !== null) {
                    emit({ text, type: 'text_delta' });
                }
                emit({
                    status: 'completed',
                    text,
                    type: 'done',
                    usage: { ...usage },
                });
                return { status: 'completed', text, usage: { ...usage } };
            }
        } else {
            history.push({
                content: result.content,
                role: 'assistant',
                toolCalls: result.toolCalls.map((call) => ({
                    arguments: call.arguments,
                    id: call.id,
                    name: call.name,
                })),
            });
            for (const call of result.toolCalls) {
                let parsed: unknown = {};
                try {
                    parsed = JSON.parse(call.arguments);
                } catch {
                    parsed = {};
                }
                if (NEEDS_APPROVAL.has(call.name)) {
                    return suspendForApproval(call.name, parsed);
                }
                // Sequential: tool calls run in order so later calls see earlier results.
                // eslint-disable-next-line no-await-in-loop
                await executeAndRecord(call.name, parsed, call.id);
            }
        }
    }
};

export const runAgentTurn = async (
    input: AgentTurnInput,
): Promise<OrchestratorOutcome> => {
    const { fastLane } = input;
    if (fastLane === undefined || fastLane === null) {
        return runTurnLoop(input, input.llm);
    }
    const eligible = isFastLaneEligible({
        attachmentCount: input.attachments?.length ?? 0,
        externalToolCount: input.externalTools?.length ?? 0,
        hasAllowedSchemas: Boolean(
            input.runtimeOverrides?.allowedSchemas?.length,
        ),
        hasHistory: hasPriorTurns(input),
        hasPinnedContext:
            input.pinnedContext !== undefined && input.pinnedContext !== null,
        needsFullToolkit: needsFullToolkitFor(input),
        resumed: Boolean(input.resumeApproved),
        userText: input.userText,
    });
    if (!eligible) {
        const outcome = await runTurnLoop(input, input.llm);
        return { ...outcome, lane: 'primary' };
    }
    const lanes = createFastLaneClient({
        fast: fastLane,
        onFallback: (reason) => {
            input.onEvent({
                message: `Fast model lane failed (${reason}); continuing on the primary model.`,
                type: 'status',
            });
        },
        primary: { llm: input.llm, model: input.model },
    });
    input.onEvent({ message: 'Using the fast model lane.', type: 'status' });
    const outcome = await runTurnLoop(input, lanes.client);
    return { ...outcome, lane: lanes.currentLane() };
};
