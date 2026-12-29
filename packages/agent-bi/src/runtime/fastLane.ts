// Optional fast model lane (#30). A deployment may point simple questions at
// a smaller or faster model. Routing is deterministic and conservative: only
// short first-turn read-only questions that ask for one number qualify, and
// any fast model failure falls back to the primary model for the rest of the
// turn. With no fast lane configured, nothing here runs.
import {
    isMalformedToolCallJson,
    type LlmChatClient,
    type LlmChatResult,
} from './llmClient';

export interface FastLane {
    llm: LlmChatClient;
    model: string;
}

export type LlmLane = 'fast' | 'primary';

export interface FastLaneEligibilityInput {
    attachmentCount: number;
    externalToolCount: number;
    hasAllowedSchemas: boolean;
    hasHistory: boolean;
    hasPinnedContext: boolean;
    needsFullToolkit: boolean;
    resumed: boolean;
    userText: string;
}

export const FAST_LANE_MAX_QUESTION_CHARS = 200;

// The question asks for a single quantity ("how many", "cuántos", ...).
const SINGLE_QUANTITY_RE =
    /\b(how\s+(many|much)|cu[aá]nt[oa]s?|number\s+of|n[uú]mero\s+de|count\s+of|total\s+(of|de))\b/i;

// Anything that suggests more than one metric, a breakdown, a comparison, a
// ranking, a ratio, a trend or an explanation keeps the primary model.
const MULTI_PART_RE =
    /\b(and|or|y|e|o|u|vs|versus|compar\w*|rank\w*|top|best|worst|most|least|highest|lowest|m[aá]s|menos|mayor\w*|menor\w*|mejor\w*|peor\w*|by|per|each|every|por|cada|breakdown|split|desglos\w*|share|ratio|percent\w*|porcentaje\w*|proporci[oó]n\w*|trend\w*|tendencia\w*|evoluci[oó]n|over\s+time|why|explain\w*|explica\w*|analy[sz]\w*|anali[sz]\w*|forecast\w*|proyecci[oó]n\w*|predict\w*|predic\w*|difference|diferencia\w*|change\w*|cambio\w*|variaci[oó]n\w*|growth|crecimiento)\b|%/i;

/** True when a turn may run on the fast lane. */
export const isFastLaneEligible = (
    input: FastLaneEligibilityInput,
): boolean => {
    if (
        input.resumed ||
        input.needsFullToolkit ||
        input.hasHistory ||
        input.hasAllowedSchemas ||
        input.hasPinnedContext ||
        input.attachmentCount > 0 ||
        input.externalToolCount > 0
    ) {
        return false;
    }
    const text = input.userText.trim();
    if (text.length === 0 || text.length > FAST_LANE_MAX_QUESTION_CHARS) {
        return false;
    }
    if ((text.match(/\?/g) ?? []).length > 1) {
        return false;
    }
    return SINGLE_QUANTITY_RE.test(text) && !MULTI_PART_RE.test(text);
};

const isAbortError = (error: unknown): boolean =>
    error instanceof Error && error.name === 'AbortError';

/**
 * An LLM client that answers on the fast lane and switches to the primary
 * model, for this and every later call of the turn, when the fast model
 * fails or returns malformed tool call JSON. A failure after the fast model
 * already streamed text is not retried, so the user never sees two answers.
 */
export const createFastLaneClient = (options: {
    fast: FastLane;
    onFallback?: (reason: string) => void;
    primary: FastLane;
}): { client: LlmChatClient; currentLane: () => LlmLane } => {
    let lane: LlmLane = 'fast';
    const usePrimary = (
        request: Parameters<LlmChatClient['complete']>[0],
        reason: string,
    ): Promise<LlmChatResult> => {
        lane = 'primary';
        options.onFallback?.(reason);
        return options.primary.llm.complete({
            ...request,
            model: options.primary.model,
        });
    };
    const client: LlmChatClient = {
        complete: async (request) => {
            if (lane === 'primary') {
                return options.primary.llm.complete({
                    ...request,
                    model: options.primary.model,
                });
            }
            let streamed = false;
            const { onTextDelta } = request;
            let result: LlmChatResult;
            try {
                result = await options.fast.llm.complete({
                    ...request,
                    model: options.fast.model,
                    onTextDelta:
                        onTextDelta === undefined
                            ? undefined
                            : (delta) => {
                                  streamed = true;
                                  onTextDelta(delta);
                              },
                });
            } catch (error) {
                if (
                    isAbortError(error) ||
                    request.signal?.aborted ||
                    streamed
                ) {
                    throw error;
                }
                return usePrimary(request, 'fast model error');
            }
            if (
                !streamed &&
                result.toolCalls.length === 0 &&
                isMalformedToolCallJson(result.content)
            ) {
                return usePrimary(request, 'malformed tool call');
            }
            return result;
        },
    };
    return { client, currentLane: () => lane };
};
