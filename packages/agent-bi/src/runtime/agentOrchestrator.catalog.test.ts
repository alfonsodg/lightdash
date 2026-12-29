// Catalog visibility checks per turn (#29): no back-to-back re-check between
// a tool result and the next model step, while every check that follows
// model or tool work still enforces an unchanged visibility.
import { describe, expect, it } from 'vitest';
import type { AgentPrincipal } from '../auth/agentPrincipal';
import type { CatalogVisibility } from '../catalog/catalogIndexer';
import { defaultCapabilityToggles } from '../policy/capabilityPolicy';
import { runAgentTurn, type OrchestratorDeps } from './agentOrchestrator';
import type { LlmChatResult } from './llmClient';

const principal: AgentPrincipal = {
    ability: { can: () => true },
    authType: 'session',
    cacheKey: 'catalog-refresh-test',
    organizationUuid: '11111111-1111-4111-8111-111111111111',
    userAttributesHash: 'abcd1234',
    userUuid: '22222222-2222-4222-8222-222222222222',
};

const toolCall = (id: string, name: string): LlmChatResult => ({
    content: null,
    finishReason: 'tool_calls',
    toolCalls: [{ arguments: '{}', id, name }],
    usage: { completionTokens: 1, promptTokens: 1 },
});

const answer = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    toolCalls: [],
    usage: { completionTokens: 1, promptTokens: 1 },
});

const turnDeps = (
    script: LlmChatResult[],
    visibilityAt: (call: number) => CatalogVisibility,
): { calls: () => number; deps: OrchestratorDeps } => {
    let index = 0;
    let checks = 0;
    return {
        calls: () => checks,
        deps: {
            approvals: null,
            catalogMatches: [],
            getCatalogContext: async () => {
                const visibility = visibilityAt(checks);
                checks += 1;
                return { catalogMatches: [], visibility };
            },
            llm: {
                complete: async () => {
                    const next = script[Math.min(index, script.length - 1)];
                    index += 1;
                    return next;
                },
            },
            maxTurns: 6,
            model: 'mock-model',
            policyToggles: defaultCapabilityToggles(),
            principal,
            projectUuid: '33333333-3333-4333-8333-333333333333',
            skills: [],
            tools: { execute: async () => ({ rows: [] }) },
        },
    };
};

const orders = (): CatalogVisibility => ({
    allowedExplores: new Set(['orders']),
});

describe('runAgentTurn catalog visibility checks', () => {
    it('checks visibility four times in a query-then-answer turn', async () => {
        const { calls, deps } = turnDeps(
            [toolCall('c-1', 'run_metric_query'), answer('Done.')],
            orders,
        );

        const outcome = await runAgentTurn({
            ...deps,
            onEvent: () => {},
            userText: 'How many orders?',
        });

        expect(outcome.status).toBe('completed');
        // Turn start, after the tool-calling step, after the tool, after the
        // answer. The step that follows the tool reuses the post-tool check.
        expect(calls()).toBe(4);
    });

    it('still aborts when visibility changes while a tool runs', async () => {
        const { deps } = turnDeps(
            [toolCall('c-1', 'run_metric_query'), answer('Hidden data')],
            (call) =>
                call < 2 ? orders() : { allowedExplores: new Set<string>() },
        );
        const events: Array<{ type: string }> = [];

        await expect(
            runAgentTurn({
                ...deps,
                onEvent: (event) => events.push(event),
                userText: 'How many orders?',
            }),
        ).rejects.toThrow('Catalog access changed during the turn.');
        expect(events.some((event) => event.type === 'text_delta')).toBe(false);
    });
});
