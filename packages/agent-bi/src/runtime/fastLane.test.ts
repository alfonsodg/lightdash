// Optional fast model lane (#30): conservative routing of simple single-metric
// first-turn questions, with fallback to the primary model.
import { describe, expect, it } from 'vitest';
import type { AgentPrincipal } from '../auth/agentPrincipal';
import { defaultCapabilityToggles } from '../policy/capabilityPolicy';
import { runAgentTurn, type OrchestratorDeps } from './agentOrchestrator';
import {
    createFastLaneClient,
    isFastLaneEligible,
    type FastLaneEligibilityInput,
} from './fastLane';
import {
    LlmChatError,
    type LlmChatClient,
    type LlmChatResult,
} from './llmClient';

const eligibleInput = (
    overrides: Partial<FastLaneEligibilityInput> = {},
): FastLaneEligibilityInput => ({
    attachmentCount: 0,
    externalToolCount: 0,
    hasAllowedSchemas: false,
    hasHistory: false,
    hasPinnedContext: false,
    needsFullToolkit: false,
    resumed: false,
    userText: 'How many orders were placed last week?',
    ...overrides,
});

const text = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    toolCalls: [],
    usage: { completionTokens: 2, promptTokens: 5 },
});

const scripted = (
    results: Array<LlmChatResult | Error>,
): { calls: Array<{ model?: string }>; client: LlmChatClient } => {
    const calls: Array<{ model?: string }> = [];
    let index = 0;
    return {
        calls,
        client: {
            complete: async (request) => {
                calls.push({ model: request.model });
                const next = results[Math.min(index, results.length - 1)];
                index += 1;
                if (next instanceof Error) throw next;
                return next;
            },
        },
    };
};

describe('isFastLaneEligible', () => {
    it('accepts a short first-turn single-metric question', () => {
        expect(isFastLaneEligible(eligibleInput())).toBe(true);
        expect(
            isFastLaneEligible(
                eligibleInput({
                    userText:
                        '¿Cuántos pedidos se registraron en la semana 12?',
                }),
            ),
        ).toBe(true);
    });

    it.each([
        ['a resumed approval', { resumed: true }],
        ['a write or SQL intent', { needsFullToolkit: true }],
        ['a follow-up turn', { hasHistory: true }],
        ['attachments', { attachmentCount: 1 }],
        ['external MCP tools', { externalToolCount: 1 }],
        ['session SQL schemas', { hasAllowedSchemas: true }],
        ['a pinned chart or dashboard', { hasPinnedContext: true }],
    ])('rejects %s', (_label, overrides) => {
        expect(isFastLaneEligible(eligibleInput(overrides))).toBe(false);
    });

    it.each([
        'How many orders and refunds were placed last week?',
        'How many orders were placed per region last week?',
        'What share of orders came from the north?',
        'Why did orders drop last week?',
        'Compare orders this week versus last week',
        '¿Cuántos pedidos se registraron por día en la semana 12?',
        '¿Qué tienda vendió más pedidos en la semana 12?',
        '¿Cuál fue el ingreso total en la semana 12?',
        'How many orders? And how many refunds?',
        `How many orders were placed in ${'a very long period '.repeat(12)}?`,
    ])('keeps "%s" on the primary model', (userText) => {
        expect(isFastLaneEligible(eligibleInput({ userText }))).toBe(false);
    });
});

describe('createFastLaneClient', () => {
    const request = { messages: [{ content: 'q', role: 'user' as const }] };

    it('answers on the fast model while it succeeds', async () => {
        const fast = scripted([text('fast answer')]);
        const primary = scripted([text('primary answer')]);
        const lanes = createFastLaneClient({
            fast: { llm: fast.client, model: 'small' },
            primary: { llm: primary.client, model: 'large' },
        });

        const result = await lanes.client.complete({
            ...request,
            model: 'large',
        });

        expect(result.content).toBe('fast answer');
        expect(fast.calls).toEqual([{ model: 'small' }]);
        expect(primary.calls).toEqual([]);
        expect(lanes.currentLane()).toBe('fast');
    });

    it('falls back to the primary model on a fast model error and stays there', async () => {
        const fast = scripted([new LlmChatError('UPSTREAM_ERROR', 'down')]);
        const primary = scripted([text('primary 1'), text('primary 2')]);
        const reasons: string[] = [];
        const lanes = createFastLaneClient({
            fast: { llm: fast.client, model: 'small' },
            onFallback: (reason) => reasons.push(reason),
            primary: { llm: primary.client, model: 'large' },
        });

        expect((await lanes.client.complete(request)).content).toBe(
            'primary 1',
        );
        expect((await lanes.client.complete(request)).content).toBe(
            'primary 2',
        );
        expect(fast.calls).toHaveLength(1);
        expect(primary.calls).toEqual([{ model: 'large' }, { model: 'large' }]);
        expect(lanes.currentLane()).toBe('primary');
        expect(reasons).toEqual(['fast model error']);
    });

    it('falls back when the fast model returns malformed tool call JSON', async () => {
        const fast = scripted([
            text('{"tool_call": {"name": "run_metric_query", '),
        ]);
        const primary = scripted([text('primary answer')]);
        const lanes = createFastLaneClient({
            fast: { llm: fast.client, model: 'small' },
            primary: { llm: primary.client, model: 'large' },
        });

        expect((await lanes.client.complete(request)).content).toBe(
            'primary answer',
        );
        expect(lanes.currentLane()).toBe('primary');
    });

    it('does not retry after the fast model already streamed text', async () => {
        const primary = scripted([text('primary answer')]);
        const lanes = createFastLaneClient({
            fast: {
                llm: {
                    complete: async (input) => {
                        input.onTextDelta?.('partial');
                        throw new LlmChatError('UPSTREAM_ERROR', 'cut');
                    },
                },
                model: 'small',
            },
            primary: { llm: primary.client, model: 'large' },
        });

        await expect(
            lanes.client.complete({ ...request, onTextDelta: () => {} }),
        ).rejects.toThrow('cut');
        expect(primary.calls).toEqual([]);
    });
});

describe('runAgentTurn fast lane routing', () => {
    const principal: AgentPrincipal = {
        ability: { can: () => true },
        authType: 'session',
        cacheKey: 'fast-lane-test',
        organizationUuid: '11111111-1111-4111-8111-111111111111',
        userAttributesHash: 'abcd1234',
        userUuid: '22222222-2222-4222-8222-222222222222',
    };

    const deps = (
        primary: LlmChatClient,
        fast: LlmChatClient | null,
    ): OrchestratorDeps => ({
        approvals: null,
        catalogMatches: [],
        fastLane: fast === null ? null : { llm: fast, model: 'small' },
        llm: primary,
        maxTurns: 4,
        model: 'large',
        policyToggles: defaultCapabilityToggles(),
        principal,
        projectUuid: '33333333-3333-4333-8333-333333333333',
        skills: [],
        tools: { execute: async () => ({ ok: true }) },
    });

    it('routes a simple question to the fast model and reports the lane', async () => {
        const primary = scripted([text('primary')]);
        const fast = scripted([text('fast')]);
        const events: Array<{ message?: string; type: string }> = [];

        const outcome = await runAgentTurn({
            ...deps(primary.client, fast.client),
            onEvent: (event) => events.push(event as { type: string }),
            userText: 'How many orders were placed last week?',
        });

        expect(outcome.text).toBe('fast');
        expect(outcome.lane).toBe('fast');
        expect(primary.calls).toEqual([]);
        expect(fast.calls).toEqual([{ model: 'small' }]);
        expect(events).toContainEqual({
            message: 'Using the fast model lane.',
            type: 'status',
        });
    });

    it('treats the stored copy of the current question as a first turn', async () => {
        const primary = scripted([text('primary')]);
        const fast = scripted([text('fast')]);
        const userText = 'How many orders were placed last week?';

        const first = await runAgentTurn({
            ...deps(primary.client, fast.client),
            history: [{ content: userText, role: 'user' }],
            onEvent: () => {},
            userText,
        });
        const followUp = await runAgentTurn({
            ...deps(primary.client, fast.client),
            history: [
                { content: 'How many refunds?', role: 'user' },
                { content: '12 refunds.', role: 'assistant' },
                { content: userText, role: 'user' },
            ],
            onEvent: () => {},
            userText,
        });

        expect(first.lane).toBe('fast');
        expect(followUp.lane).toBe('primary');
    });

    it('keeps complex questions on the primary model', async () => {
        const primary = scripted([text('primary')]);
        const fast = scripted([text('fast')]);

        const outcome = await runAgentTurn({
            ...deps(primary.client, fast.client),
            onEvent: () => {},
            userText: 'Compare orders per region this week versus last week',
        });

        expect(outcome.text).toBe('primary');
        expect(outcome.lane).toBe('primary');
        expect(fast.calls).toEqual([]);
        expect(primary.calls).toEqual([{ model: 'large' }]);
    });

    it('falls back to the primary model when the fast model fails', async () => {
        const primary = scripted([text('primary')]);
        const fast = scripted([new LlmChatError('UPSTREAM_ERROR', 'down')]);

        const outcome = await runAgentTurn({
            ...deps(primary.client, fast.client),
            onEvent: () => {},
            userText: 'How many orders were placed last week?',
        });

        expect(outcome.status).toBe('completed');
        expect(outcome.text).toBe('primary');
        expect(outcome.lane).toBe('primary');
    });

    it('leaves the outcome unchanged when no fast lane is configured', async () => {
        const primary = scripted([text('primary')]);

        const outcome = await runAgentTurn({
            ...deps(primary.client, null),
            onEvent: () => {},
            userText: 'How many orders were placed last week?',
        });

        expect(outcome.text).toBe('primary');
        expect(outcome.lane).toBeUndefined();
    });
});
