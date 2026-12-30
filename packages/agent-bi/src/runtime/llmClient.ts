// OpenAI-compatible chat client (Ollama, vLLM, LiteLLM, OpenRouter,
// OpenAI). Transport-agnostic: tests inject fetch, production passes
// credentials for the configured endpoint only.
import OpenAI from 'openai';
import type {
    ChatCompletionAssistantMessageParam,
    ChatCompletionMessageParam,
    ChatCompletionTool,
} from 'openai/resources/chat/completions';

export interface LlmChatMessage {
    content: string | null;
    role: 'assistant' | 'system' | 'tool' | 'user';
    toolCallId?: string;
    toolCalls?: Array<{ arguments: string; id: string; name: string }>;
}

export interface LlmChatTool {
    description: string;
    inputSchema: Record<string, unknown>;
    name: string;
}

export interface LlmUsage {
    completionTokens: number;
    promptTokens: number;
}

export interface LlmChatResult {
    content: string | null;
    finishReason: string;
    toolCalls: Array<{ arguments: string; id: string; name: string }>;
    usage: LlmUsage;
}

export type LlmChatErrorCode = 'UPSTREAM_ERROR';

export class LlmChatError extends Error {
    readonly code: LlmChatErrorCode;

    constructor(code: LlmChatErrorCode, message: string) {
        super(message);
        this.code = code;
        this.name = 'LlmChatError';
    }
}

export interface LlmChatClient {
    complete(input: {
        maxTokens?: number;
        messages: LlmChatMessage[];
        model?: string;
        onTextDelta?: (delta: string) => void;
        onThinkingDelta?: (delta: string) => void;
        signal?: AbortSignal | null;
        tools?: LlmChatTool[];
    }): Promise<LlmChatResult>;
}

const toSdkMessage = (message: LlmChatMessage): ChatCompletionMessageParam => {
    if (message.role === 'assistant' && message.toolCalls !== undefined) {
        const assistant: ChatCompletionAssistantMessageParam = {
            content: message.content,
            role: 'assistant',
            tool_calls: message.toolCalls.map((call) => ({
                function: {
                    arguments: call.arguments,
                    name: call.name,
                },
                id: call.id,
                type: 'function' as const,
            })),
        };
        return assistant;
    }
    if (message.role === 'tool') {
        return {
            content: message.content ?? '',
            role: 'tool',
            tool_call_id: message.toolCallId ?? '',
        };
    }
    return { content: message.content ?? '', role: message.role };
};

const toSdkTool = (tool: LlmChatTool): ChatCompletionTool => ({
    function: {
        description: tool.description,
        name: tool.name,
        parameters: tool.inputSchema,
    },
    type: 'function',
});

const isOrchestratorChatEndpoint = (baseUrl: string): boolean =>
    /\/api\/v1\/chat(?:\/fast)?(?:\/stream)?$/i.test(baseUrl) ||
    /:8801(?:\/|$)/.test(baseUrl);

const resolveOrchestratorChatUrl = (baseUrl: string): string => {
    const trimmed = baseUrl.replace(/\/+$/, '');
    if (/\/api\/v1\/chat(?:\/fast)?$/i.test(trimmed)) {
        return trimmed;
    }
    if (/\/api\/v1\/chat(?:\/fast)?\/stream$/i.test(trimmed)) {
        return trimmed.replace(/\/stream$/i, '');
    }
    return `${trimmed}/api/v1/chat`;
};

const ORCHESTRATOR_CONTEXT_LIMIT = 180_000;
const TRIMMED_HISTORY_MARKER =
    '[Earlier conversation history trimmed to preserve current evidence.]';

const fitOlderHistory = (
    olderHistory: string[],
    budgetChars: number,
): string[] => {
    if (olderHistory.length === 0 || budgetChars <= 0) {
        return [];
    }
    const kept: string[] = [];
    let used = 0;
    for (let i = olderHistory.length - 1; i >= 0; i -= 1) {
        const entry = olderHistory[i];
        const cost = entry.length + 2; // accounts for "\n\n" separator
        if (used + cost > budgetChars) {
            break;
        }
        kept.unshift(entry);
        used += cost;
    }
    if (
        kept.length < olderHistory.length &&
        used + TRIMMED_HISTORY_MARKER.length + 2 <= budgetChars
    ) {
        kept.unshift(TRIMMED_HISTORY_MARKER);
    }
    return kept;
};

const buildOrchestratorPromptAndContext = (
    messages: LlmChatMessage[],
    tools?: LlmChatTool[],
): { context: string; prompt: string } => {
    const systemText = messages
        .filter((m) => m.role === 'system' && m.content)
        .map((m) => m.content ?? '')
        .join('\n\n');
    const historyLines = messages
        .filter((m) => m.role !== 'system')
        .map((m) => {
            if (
                m.role === 'assistant' &&
                m.toolCalls &&
                m.toolCalls.length > 0
            ) {
                return `ASSISTANT_TOOL_CALL: ${JSON.stringify(m.toolCalls)}`;
            }
            if (m.role === 'tool') {
                return `TOOL_RESULT (${m.toolCallId ?? ''}): ${m.content ?? ''}`;
            }
            return `${m.role.toUpperCase()}: ${m.content ?? ''}`;
        });

    const hasTools = tools !== undefined && tools.length > 0;
    const toolSpec = hasTools
        ? `\nAVAILABLE_TOOLS:\n${JSON.stringify(
              tools.map((t) => ({
                  description: t.description,
                  name: t.name,
                  parameters: t.inputSchema,
              })),
          )}\nLightdash query rules:\n- For run_metric_query dimensions/metrics/sorts, ALWAYS use underscore fieldId "<tableName>_<fieldName>" (e.g. "orders_total_amount", "customers_segment"), NEVER dot notation ("table.field").\n- Each joined dimension table uses its OWN table prefix (e.g. "customers_segment", NOT "orders_segment").\n- Follow any active Project Skills or catalog schema hints provided in the system prompt.\n- After run_metric_query succeeds, reply concisely without echoing a full raw markdown table when the UI already renders the chart/table.\nRespond ONLY with valid JSON: either {"tool_call":{"name":"<tool>","arguments":{...}}} or {"final_answer":"<markdown_response>"}.`
        : '';

    const lastMsg = messages.at(-1);
    const contextHistory =
        lastMsg?.role === 'tool' ? historyLines : historyLines.slice(0, -1);

    // Protect current-turn tool call + tool result so older history is trimmed first (#40).
    let protectedCount = 0;
    if (lastMsg?.role === 'tool' && contextHistory.length > 0) {
        protectedCount = 1;
        if (
            contextHistory.length >= 2 &&
            contextHistory[contextHistory.length - 2].startsWith(
                'ASSISTANT_TOOL_CALL:',
            )
        ) {
            protectedCount = 2;
        }
    }
    const olderHistory = contextHistory.slice(
        0,
        contextHistory.length - protectedCount,
    );
    const currentEvidence = contextHistory.slice(
        contextHistory.length - protectedCount,
    );

    const requiredParts = [systemText, ...currentEvidence, toolSpec].filter(
        Boolean,
    );
    const requiredContext = requiredParts.join('\n\n');
    if (requiredContext.length > ORCHESTRATOR_CONTEXT_LIMIT) {
        throw new LlmChatError(
            'UPSTREAM_ERROR',
            'Current tool evidence and required context exceed the orchestrator context budget.',
        );
    }

    const remainingBudget = ORCHESTRATOR_CONTEXT_LIMIT - requiredContext.length;
    const keptOlder = fitOlderHistory(olderHistory, remainingBudget);
    const context = [systemText, ...keptOlder, ...currentEvidence, toolSpec]
        .filter(Boolean)
        .join('\n\n');

    const prompt = (
        lastMsg?.role === 'tool'
            ? `Continue using the latest TOOL_RESULT (${lastMsg.toolCallId ?? ''}) in context. Respond ONLY with valid JSON.`
            : lastMsg?.content?.trim() || 'Analyze the provided context.'
    ).slice(0, 7800);

    return { context, prompt };
};

const extractJsonObject = (text: string): string => {
    const trimmed = text
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '');
    const start = trimmed.indexOf('{');
    if (start < 0) {
        return trimmed;
    }
    const end = trimmed.lastIndexOf('}');
    const candidate =
        end > start ? trimmed.slice(start, end + 1) : trimmed.slice(start);
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (const ch of candidate) {
        if (escaped) {
            escaped = false;
        } else if (ch === '\\' && inString) {
            escaped = true;
        } else if (ch === '"') {
            inString = !inString;
        } else if (!inString) {
            if (ch === '{') depth += 1;
            else if (ch === '}') depth -= 1;
        }
    }
    return depth > 0 ? `${candidate}${'}'.repeat(depth)}` : candidate;
};

const stripTrailingJsonCommas = (candidate: string): string => {
    let out = '';
    let inString = false;
    let escaped = false;
    for (let i = 0; i < candidate.length; i += 1) {
        const ch = candidate[i];
        if (escaped) {
            out += ch;
            escaped = false;
        } else if (ch === '\\' && inString) {
            out += ch;
            escaped = true;
        } else if (ch === '"') {
            inString = !inString;
            out += ch;
        } else if (!inString && ch === ',') {
            let j = i + 1;
            while (j < candidate.length && /\s/.test(candidate[j])) {
                j += 1;
            }
            if (candidate[j] !== '}' && candidate[j] !== ']') {
                out += ch;
            }
        } else {
            out += ch;
        }
    }
    return out;
};

const escapeControlCharsInJsonStrings = (candidate: string): string => {
    let out = '';
    let inString = false;
    let escaped = false;
    for (let i = 0; i < candidate.length; i += 1) {
        const ch = candidate[i];
        if (escaped) {
            out += ch;
            escaped = false;
        } else if (ch === '\\' && inString) {
            out += ch;
            escaped = true;
        } else if (ch === '"') {
            inString = !inString;
            out += ch;
        } else if (inString && ch === '\n') {
            out += '\\n';
        } else if (inString && ch === '\r') {
            out += '\\r';
        } else if (inString && ch === '\t') {
            out += '\\t';
        } else {
            out += ch;
        }
    }
    return out;
};

/**
 * Returns true when an assistant text payload appears to be raw or malformed
 * `tool_call` or `final_answer` JSON rather than a natural-language user reply.
 */
export const isMalformedToolCallJson = (
    text: string | null | undefined,
): boolean => {
    if (typeof text !== 'string') {
        return false;
    }
    const trimmed = text.trim();
    if (!trimmed.includes('"tool_call"')) {
        return false;
    }
    return trimmed.startsWith('{') || /^```(?:json)?\b/i.test(trimmed);
};

/**
 * Returns true when an assistant text payload still contains raw `final_answer`
 * JSON wrapper instead of clean prose.
 */
export const isMalformedFinalAnswerJson = (
    text: string | null | undefined,
): boolean => {
    if (typeof text !== 'string') {
        return false;
    }
    const trimmed = text.trim();
    if (!trimmed.includes('"final_answer"')) {
        return false;
    }
    return trimmed.startsWith('{') || /^```(?:json)?\b/i.test(trimmed);
};

/**
 * Returns true when an assistant reply is empty or punctuation-only (e.g. `""`, `";"`).
 */
export const isEmptyOrTrivialReply = (
    text: string | null | undefined,
): boolean => {
    if (typeof text !== 'string') {
        return true;
    }
    const trimmed = text.trim();
    return trimmed.length === 0 || /^[.;:,\-–—!?`"'\\/\s]+$/.test(trimmed);
};

const parseOrchestratorAnswer = (
    answer: string,
    hasTools: boolean,
): LlmChatResult => {
    if (hasTools) {
        const cleaned = extractJsonObject(answer);
        const candidates = [
            cleaned,
            stripTrailingJsonCommas(cleaned),
            escapeControlCharsInJsonStrings(cleaned),
            stripTrailingJsonCommas(escapeControlCharsInJsonStrings(cleaned)),
        ];
        for (const candidate of candidates) {
            try {
                const parsed = JSON.parse(candidate) as {
                    final_answer?: unknown;
                    tool_call?: { arguments?: unknown; name?: unknown };
                };
                if (
                    parsed.tool_call &&
                    typeof parsed.tool_call.name === 'string' &&
                    parsed.tool_call.name.length > 0
                ) {
                    return {
                        content: null,
                        finishReason: 'tool_calls',
                        toolCalls: [
                            {
                                arguments: JSON.stringify(
                                    parsed.tool_call.arguments ?? {},
                                ),
                                id: `orch_${Date.now()}`,
                                name: parsed.tool_call.name,
                            },
                        ],
                        usage: { completionTokens: 0, promptTokens: 0 },
                    };
                }
                if (typeof parsed.final_answer === 'string') {
                    const inner = parsed.final_answer.trim();
                    if (inner.startsWith('{') && inner.includes('"final_answer"')) {
                        try {
                            const nested = JSON.parse(
                                escapeControlCharsInJsonStrings(inner),
                            ) as { final_answer?: unknown };
                            if (typeof nested.final_answer === 'string') {
                                return {
                                    content: nested.final_answer,
                                    finishReason: 'stop',
                                    toolCalls: [],
                                    usage: { completionTokens: 0, promptTokens: 0 },
                                };
                            }
                        } catch {
                            // Keep outer string if inner JSON is partial text.
                        }
                    }
                    return {
                        content: parsed.final_answer,
                        finishReason: 'stop',
                        toolCalls: [],
                        usage: { completionTokens: 0, promptTokens: 0 },
                    };
                }
            } catch {
                // Try repaired candidate or fall back to returning raw text answer.
            }
        }
    }
    return {
        content: answer,
        finishReason: 'stop',
        toolCalls: [],
        usage: { completionTokens: 0, promptTokens: 0 },
    };
};

const createOrchestratorChatClient = (options: {
    apiKey: string;
    baseUrl: string;
    fetchImpl?: typeof globalThis.fetch;
    timeoutMs?: number;
}): LlmChatClient => {
    const endpoint = resolveOrchestratorChatUrl(options.baseUrl);
    const fetchFn = options.fetchImpl ?? globalThis.fetch;
    return {
        complete: async (input) => {
            const hasTools =
                input.tools !== undefined && input.tools.length > 0;
            const { context, prompt } = buildOrchestratorPromptAndContext(
                input.messages,
                input.tools,
            );
            const timeoutController =
                options.timeoutMs && options.timeoutMs > 0
                    ? AbortSignal.timeout(options.timeoutMs)
                    : undefined;
            let signal: AbortSignal | undefined = timeoutController;
            if (input.signal) {
                signal = timeoutController
                    ? AbortSignal.any([input.signal, timeoutController])
                    : input.signal;
            }

            let response: Response;
            try {
                response = await fetchFn(endpoint, {
                    body: JSON.stringify({
                        consumer: process.env.AGENT_LLM_CONSUMER || 'agent-bi',
                        context,
                        profile: process.env.AGENT_LLM_PROFILE || 'default',
                        prompt,
                        // Use 'text' so orchestrator answer_validation never trips 502/circuit-breaker
                        // when 9B returns prose or fenced JSON; parseOrchestratorAnswer handles both.
                        response_format: 'text',
                    }),
                    headers: {
                        'content-type': 'application/json',
                        'x-api-key': options.apiKey,
                    },
                    method: 'POST',
                    signal,
                });
            } catch (error) {
                if (
                    typeof DOMException !== 'undefined' &&
                    error instanceof DOMException &&
                    error.name === 'AbortError'
                ) {
                    throw error;
                }
                const message =
                    error instanceof Error && error.message !== ''
                        ? error.message
                        : 'The orchestrator request failed.';
                throw new LlmChatError('UPSTREAM_ERROR', message);
            }

            if (!response.ok) {
                const body = await response.text().catch(() => '');
                throw new LlmChatError(
                    'UPSTREAM_ERROR',
                    `Orchestrator HTTP ${response.status}: ${body || response.statusText}`,
                );
            }
            const payload = (await response.json()) as {
                answer?: unknown;
            };
            const answer =
                typeof payload.answer === 'string' ? payload.answer : '';
            return parseOrchestratorAnswer(answer, hasTools);
        },
    };
};

export const createOpenAiChatClient = (options: {
    apiKey: string;
    baseUrl: string;
    fetchImpl?: typeof globalThis.fetch;
    model?: string;
    timeoutMs?: number;
}): LlmChatClient => {
    const baseUrl = options.baseUrl.trim().replace(/\/+$/, '');
    if (baseUrl === '') {
        throw new LlmChatError(
            'UPSTREAM_ERROR',
            'Missing AGENT_LLM_BASE_URL for the model endpoint.',
        );
    }
    if (options.apiKey === '') {
        throw new LlmChatError(
            'UPSTREAM_ERROR',
            'Missing AGENT_LLM_API_KEY for the model endpoint.',
        );
    }
    if (isOrchestratorChatEndpoint(baseUrl)) {
        return createOrchestratorChatClient({
            apiKey: options.apiKey,
            baseUrl,
            fetchImpl: options.fetchImpl,
            timeoutMs: options.timeoutMs,
        });
    }
    const client = new OpenAI({
        apiKey: options.apiKey,
        baseURL: baseUrl,
        fetch: options.fetchImpl,
        maxRetries: 0,
        timeout: options.timeoutMs,
    });
    return {
        complete: async (input) => {
            const model = input.model ?? options.model;
            if (model === undefined || model === '') {
                throw new LlmChatError(
                    'UPSTREAM_ERROR',
                    'Missing AGENT_LLM_MODEL for the model endpoint.',
                );
            }
            if (input.onTextDelta !== undefined) {
                let stream;
                try {
                    stream = await client.chat.completions.create(
                        {
                            max_tokens: input.maxTokens,
                            messages: input.messages.map(toSdkMessage),
                            model,
                            stream: true,
                            tools:
                                input.tools !== undefined &&
                                input.tools.length > 0
                                    ? input.tools.map(toSdkTool)
                                    : undefined,
                        },
                        { signal: input.signal ?? undefined },
                    );
                } catch (error) {
                    if (
                        typeof DOMException !== 'undefined' &&
                        error instanceof DOMException &&
                        error.name === 'AbortError'
                    ) {
                        throw error;
                    }
                    const message =
                        error instanceof Error && error.message !== ''
                            ? error.message
                            : 'The model request failed.';
                    throw new LlmChatError('UPSTREAM_ERROR', message);
                }

                const contentParts: string[] = [];
                const toolCallMap = new Map<
                    number,
                    { arguments: string; id: string; name: string }
                >();
                const hasTools =
                    input.tools !== undefined && input.tools.length > 0;
                let bufferingJson = false;
                let emittedAnyDelta = false;
                let finishReason = 'stop';
                let promptTokens = 0;
                let completionTokens = 0;

                for await (const chunk of stream) {
                    if (chunk.usage) {
                        promptTokens =
                            chunk.usage.prompt_tokens ?? promptTokens;
                        completionTokens =
                            chunk.usage.completion_tokens ?? completionTokens;
                    }
                    for (const choice of chunk.choices ?? []) {
                        if (choice.finish_reason) {
                            finishReason = choice.finish_reason;
                        }
                        const { delta } = choice;
                        const reasoning =
                            delta !== undefined &&
                            delta !== null &&
                            'reasoning_content' in delta
                                ? (
                                      delta as {
                                          reasoning_content?: unknown;
                                      }
                                  ).reasoning_content
                                : undefined;
                        if (
                            typeof reasoning === 'string' &&
                            reasoning.length > 0 &&
                            input.onThinkingDelta !== undefined
                        ) {
                            input.onThinkingDelta(reasoning);
                        }
                        if (delta?.tool_calls && delta.tool_calls.length > 0) {
                            for (const tc of delta.tool_calls) {
                                const prev = toolCallMap.get(tc.index) ?? {
                                    arguments: '',
                                    id: tc.id ?? `call_${tc.index}`,
                                    name: '',
                                };
                                toolCallMap.set(tc.index, {
                                    arguments:
                                        prev.arguments +
                                        (tc.function?.arguments ?? ''),
                                    id: tc.id ?? prev.id,
                                    name: prev.name + (tc.function?.name ?? ''),
                                });
                            }
                        }
                        if (
                            typeof delta?.content === 'string' &&
                            delta.content.length > 0
                        ) {
                            contentParts.push(delta.content);
                            if (
                                !emittedAnyDelta &&
                                !bufferingJson &&
                                hasTools
                            ) {
                                const soFar = contentParts.join('').trimStart();
                                if (
                                    soFar.startsWith('{') ||
                                    soFar.startsWith('`')
                                ) {
                                    bufferingJson = true;
                                }
                            }
                            if (toolCallMap.size === 0 && !bufferingJson) {
                                emittedAnyDelta = true;
                                input.onTextDelta(delta.content);
                            }
                        }
                    }
                }

                const toolCalls = Array.from(toolCallMap.entries())
                    .sort(([a], [b]) => a - b)
                    .map(([, call]) => call);
                const fullContent =
                    contentParts.length > 0 ? contentParts.join('') : null;

                if (
                    toolCalls.length === 0 &&
                    hasTools &&
                    fullContent !== null &&
                    bufferingJson
                ) {
                    const recovered = parseOrchestratorAnswer(
                        fullContent,
                        true,
                    );
                    if (recovered.toolCalls.length > 0) {
                        return {
                            ...recovered,
                            usage: { completionTokens, promptTokens },
                        };
                    }
                    if (!isMalformedToolCallJson(fullContent)) {
                        const textToEmit = recovered.content ?? fullContent;
                        input.onTextDelta(textToEmit);
                        return {
                            content: textToEmit,
                            finishReason,
                            toolCalls: [],
                            usage: { completionTokens, promptTokens },
                        };
                    }
                }

                return {
                    content: fullContent,
                    finishReason:
                        toolCalls.length > 0 ? 'tool_calls' : finishReason,
                    toolCalls,
                    usage: { completionTokens, promptTokens },
                };
            }

            let completion;
            try {
                completion = await client.chat.completions.create(
                    {
                        max_tokens: input.maxTokens,
                        messages: input.messages.map(toSdkMessage),
                        model,
                        stream: false,
                        tools:
                            input.tools !== undefined && input.tools.length > 0
                                ? input.tools.map(toSdkTool)
                                : undefined,
                    },
                    { signal: input.signal ?? undefined },
                );
            } catch (error) {
                if (
                    typeof DOMException !== 'undefined' &&
                    error instanceof DOMException &&
                    error.name === 'AbortError'
                ) {
                    throw error;
                }
                const message =
                    error instanceof Error && error.message !== ''
                        ? error.message
                        : 'The model request failed.';
                throw new LlmChatError('UPSTREAM_ERROR', message);
            }
            if (completion.choices.length === 0) {
                throw new LlmChatError(
                    'UPSTREAM_ERROR',
                    'The model returned no choices.',
                );
            }
            const toolCalls = completion.choices.flatMap((choice) =>
                (choice.message.tool_calls ?? [])
                    .filter(
                        (
                            call,
                        ): call is Extract<typeof call, { type: 'function' }> =>
                            call.type === 'function',
                    )
                    .map((call) => ({
                        arguments: call.function.arguments,
                        id: call.id,
                        name: call.function.name,
                    })),
            );
            const contentParts = completion.choices
                .map((choice) => choice.message.content)
                .filter(
                    (part): part is string =>
                        typeof part === 'string' && part.length > 0,
                );
            const toolChoice = completion.choices.find(
                (choice) => (choice.message.tool_calls?.length ?? 0) > 0,
            );
            const finishReason =
                toolChoice?.finish_reason ??
                completion.choices.at(-1)?.finish_reason ??
                completion.choices[0].finish_reason;
            return {
                content:
                    contentParts.length > 0 ? contentParts.join('\n') : null,
                finishReason,
                toolCalls,
                usage: {
                    completionTokens: completion.usage?.completion_tokens ?? 0,
                    promptTokens: completion.usage?.prompt_tokens ?? 0,
                },
            };
        },
    };
};
