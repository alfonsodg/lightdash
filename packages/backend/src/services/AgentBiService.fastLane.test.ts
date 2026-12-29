// Optional fast model lane wiring (#30): configuration from env and routing
// of a thread turn through runAgentTurn.
import type { AgentPrincipal, LlmChatClient } from '@lightdash/agent-bi';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentBiModel } from '../models/AgentBiModel';
import { AgentBiService } from './AgentBiService';

const ORG = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const THREAD = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';

const FAST_ENV = [
    'AGENT_BI_FAST_LLM_API_KEY',
    'AGENT_BI_FAST_LLM_ENDPOINT',
    'AGENT_BI_FAST_MODEL',
    'AGENT_LLM_FAST_API_KEY',
    'AGENT_LLM_FAST_BASE_URL',
    'AGENT_LLM_FAST_MODEL',
] as const;

const threadRow = {
    created_at: '2026-01-02T03:04:05.000Z',
    created_by: USER,
    organization_uuid: ORG,
    project_uuid: PROJECT,
    thread_uuid: THREAD,
    title: 'Test thread',
    updated_at: '2026-01-02T03:04:05.000Z',
};

const principal: AgentPrincipal = {
    ability: { can: () => true },
    authType: 'session',
    cacheKey: 'fast-lane-service-test',
    organizationUuid: ORG,
    userAttributesHash: 'abcd1234',
    userUuid: USER,
};

const makeService = () => {
    let messageSeq = 0;
    const queue: Array<Array<Record<string, unknown>>> = [
        [threadRow],
        [threadRow],
        [threadRow],
        [],
        [{ skill_uuid: 's-1' }],
        [],
        [threadRow],
    ];
    const agentBiModel = {
        query: async (text: string, params?: unknown[]) => {
            if (text.startsWith('INSERT INTO "agent_ext"."messages"')) {
                messageSeq += 1;
                const [threadUuid, role, content] = (params ?? []) as [
                    string,
                    string,
                    string,
                ];
                return {
                    rows: [
                        {
                            content,
                            created_at: '2026-01-02T03:04:05.000Z',
                            message_uuid: `m-${messageSeq}`,
                            role,
                            thread_uuid: threadUuid,
                        },
                    ],
                };
            }
            return { rows: queue.shift() ?? [] };
        },
    } as unknown as AgentBiModel;
    return new AgentBiService({
        agentBiModel,
        projectModel: { get: async () => ({}) } as never,
        siteUrl: 'https://instance.example',
    });
};

const answering = (
    text: string,
): { calls: Array<string | undefined>; client: LlmChatClient } => {
    const calls: Array<string | undefined> = [];
    return {
        calls,
        client: {
            complete: async (request) => {
                calls.push(request.model);
                return {
                    content: text,
                    finishReason: 'stop',
                    toolCalls: [],
                    usage: { completionTokens: 1, promptTokens: 1 },
                };
            },
        },
    };
};

describe('AgentBiService fast model lane', () => {
    afterEach(() => {
        for (const key of FAST_ENV) delete process.env[key];
    });

    it('is not built unless both the endpoint and the model are set', () => {
        const service = makeService();
        expect(service.buildFastLlmLane()).toBeNull();

        process.env.AGENT_BI_FAST_LLM_ENDPOINT = 'https://fast.example/v1';
        expect(service.buildFastLlmLane()).toBeNull();

        process.env.AGENT_BI_FAST_MODEL = 'small-model';
        process.env.AGENT_BI_FAST_LLM_API_KEY = 'fast-key';
        const lane = service.buildFastLlmLane();
        expect(lane?.model).toBe('small-model');
        expect(typeof lane?.llm.complete).toBe('function');
    });

    it('stays off when the configured fast lane cannot build a client', () => {
        const service = makeService();
        const primaryKey = process.env.AGENT_LLM_API_KEY;
        delete process.env.AGENT_LLM_API_KEY;
        process.env.AGENT_BI_FAST_LLM_ENDPOINT = 'https://fast.example/v1';
        process.env.AGENT_BI_FAST_MODEL = 'small-model';
        try {
            expect(service.buildFastLlmLane()).toBeNull();
        } finally {
            if (primaryKey !== undefined) {
                process.env.AGENT_LLM_API_KEY = primaryKey;
            }
        }
    });

    it('answers a simple first-turn question on the fast lane', async () => {
        const service = makeService();
        const primary = answering('primary answer');
        const fast = answering('fast answer');

        const outcome = await service.runThreadTurn({
            access: { organizationUuid: ORG, requesterUuid: USER },
            fastLane: { llm: fast.client, model: 'small-model' },
            llm: primary.client,
            model: 'large-model',
            onEvent: () => {},
            principal,
            projectUuid: PROJECT,
            threadUuid: THREAD,
            userText: 'How many orders were placed last week?',
        });

        expect(outcome.text).toBe('fast answer');
        expect(outcome.lane).toBe('fast');
        expect(fast.calls).toEqual(['small-model']);
        expect(primary.calls).toEqual([]);
    });

    it('keeps the primary model when the fast lane is disabled', async () => {
        const service = makeService();
        const primary = answering('primary answer');

        const outcome = await service.runThreadTurn({
            access: { organizationUuid: ORG, requesterUuid: USER },
            fastLane: null,
            llm: primary.client,
            model: 'large-model',
            onEvent: () => {},
            principal,
            projectUuid: PROJECT,
            threadUuid: THREAD,
            userText: 'How many orders were placed last week?',
        });

        expect(outcome.text).toBe('primary answer');
        expect(outcome.lane).toBeUndefined();
        expect(primary.calls).toEqual(['large-model']);
    });
});
