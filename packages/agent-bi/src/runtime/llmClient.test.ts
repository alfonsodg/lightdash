// Slice 2 (TDD red): OpenAI-compatible chat client over injectable fetch.
import { describe, expect, it } from 'vitest';
import { createOpenAiChatClient, isMalformedToolCallJson } from './llmClient';

const chatCompletion = (message: unknown) =>
    new Response(
        JSON.stringify({
            choices: [
                {
                    finish_reason: 'tool_calls',
                    index: 0,
                    message,
                },
            ],
            created: 1,
            id: 'chatcmpl-1',
            model: 'mock-model',
            object: 'chat.completion',
            usage: { completion_tokens: 5, prompt_tokens: 10 },
        }),
        {
            headers: { 'content-type': 'application/json' },
            status: 200,
        },
    );

const setup = (message: unknown) => {
    const seen: Array<{ body: unknown; url: string }> = [];
    const fetchImpl = async (
        url: string | URL | Request,
        init?: RequestInit,
    ) => {
        seen.push({
            body:
                typeof init?.body === 'string'
                    ? JSON.parse(init.body)
                    : init?.body,
            url: String(url),
        });
        return chatCompletion(message);
    };
    const client = createOpenAiChatClient({
        apiKey: 'test-key',
        baseUrl: 'https://llm.example',
        fetchImpl,
        model: 'mock-model',
    });
    return { client, seen };
};

describe('openai chat client', () => {
    it('rejects missing endpoint and key', () => {
        expect(() =>
            createOpenAiChatClient({ apiKey: '', baseUrl: '' }),
        ).toThrow(/AGENT_LLM_BASE_URL/);
        expect(() =>
            createOpenAiChatClient({
                apiKey: '',
                baseUrl: 'https://x.example',
            }),
        ).toThrow(/AGENT_LLM_API_KEY/);
    });

    it('maps tool calls and usage from the wire', async () => {
        const { client, seen } = setup({
            content: null,
            role: 'assistant',
            tool_calls: [
                {
                    function: {
                        arguments: '{"projectUuid":"p"}',
                        name: 'list_explores',
                    },
                    id: 'call_1',
                    type: 'function',
                },
            ],
        });
        const result = await client.complete({
            messages: [{ content: 'hi', role: 'user' }],
            tools: [
                {
                    description: 'Lists explores.',
                    inputSchema: { type: 'object' },
                    name: 'list_explores',
                },
            ],
        });
        expect(result.toolCalls).toEqual([
            {
                arguments: '{"projectUuid":"p"}',
                id: 'call_1',
                name: 'list_explores',
            },
        ]);
        expect(result.usage).toEqual({
            completionTokens: 5,
            promptTokens: 10,
        });
        expect(seen).toHaveLength(1);
        expect(seen[0]?.url).toContain('https://llm.example');
    });

    it('returns assistant text when there are no tool calls', async () => {
        const { client } = setup({
            content: 'Hello there.',
            role: 'assistant',
        });
        const result = await client.complete({
            messages: [{ content: 'hi', role: 'user' }],
        });
        expect(result.content).toBe('Hello there.');
        expect(result.toolCalls).toEqual([]);
    });

    it('lets abort errors through', async () => {
        const { client } = setup({
            content: 'Hello there.',
            role: 'assistant',
        });
        const controller = new AbortController();
        controller.abort();
        await expect(
            client.complete({
                messages: [{ content: 'hi', role: 'user' }],
                signal: controller.signal,
            }),
        ).rejects.toThrow();
    });

    it('aggregates text and tool_calls across multiple choices', async () => {
        const client = createOpenAiChatClient({
            apiKey: 'test-key',
            baseUrl: 'https://llm.example',
            fetchImpl: async () =>
                new Response(
                    JSON.stringify({
                        choices: [
                            {
                                index: 0,
                                message: {
                                    content: 'Inspecting orders first.',
                                    role: 'assistant',
                                },
                            },
                            {
                                finish_reason: 'tool_calls',
                                index: 1,
                                message: {
                                    role: 'assistant',
                                    tool_calls: [
                                        {
                                            function: {
                                                arguments:
                                                    '{"exploreId":"orders","projectUuid":"p"}',
                                                name: 'get_explore',
                                            },
                                            id: 'call_2',
                                            type: 'function',
                                        },
                                    ],
                                },
                            },
                        ],
                        created: 1,
                        id: 'chatcmpl-split',
                        model: 'deepseek-v4.1-flash',
                        object: 'chat.completion',
                        usage: { completion_tokens: 15, prompt_tokens: 20 },
                    }),
                    {
                        headers: { 'content-type': 'application/json' },
                        status: 200,
                    },
                ),
            model: 'deepseek-v4.1-flash',
        });

        const result = await client.complete({
            messages: [{ content: 'hi', role: 'user' }],
        });
        expect(result.content).toBe('Inspecting orders first.');
        expect(result.finishReason).toBe('tool_calls');
        expect(result.toolCalls).toEqual([
            {
                arguments: '{"exploreId":"orders","projectUuid":"p"}',
                id: 'call_2',
                name: 'get_explore',
            },
        ]);
    });

    it('routes through ai-orchestrator-chat with x-api-key and parses tool_call and final_answer', async () => {
        const calls: Array<{ headers: unknown; url: string; body: string }> =
            [];
        let turn = 0;
        const client = createOpenAiChatClient({
            apiKey: 'test-api-key',
            baseUrl: 'http://127.0.0.1:8801',
            fetchImpl: async (input, init) => {
                turn += 1;
                calls.push({
                    body: String(init?.body ?? ''),
                    headers: init?.headers,
                    url: String(input),
                });
                const answer =
                    turn === 1
                        ? JSON.stringify({
                              tool_call: {
                                  arguments: { projectUuid: 'p1' },
                                  name: 'list_explores',
                              },
                          })
                        : JSON.stringify({
                              final_answer: 'Hay 7 explores disponibles.',
                          });
                return new Response(
                    JSON.stringify({
                        answer,
                        answer_status: 'generated',
                        answer_timing_ms: 42.1,
                    }),
                    {
                        headers: { 'content-type': 'application/json' },
                        status: 200,
                    },
                );
            },
        });

        const first = await client.complete({
            messages: [{ content: 'Lista explores', role: 'user' }],
            tools: [
                {
                    description: 'List project explores',
                    inputSchema: { type: 'object' },
                    name: 'list_explores',
                },
            ],
        });
        expect(calls[0].url).toBe('http://127.0.0.1:8801/api/v1/chat');
        expect(calls[0].headers).toEqual(
            expect.objectContaining({ 'x-api-key': 'test-api-key' }),
        );
        expect(JSON.parse(calls[0].body)).toEqual(
            expect.objectContaining({
                consumer: 'agent-bi',
                response_format: 'text',
            }),
        );
        expect(first.finishReason).toBe('tool_calls');
        expect(first.toolCalls[0].name).toBe('list_explores');

        const largePayload = 'x'.repeat(9000);
        const second = await client.complete({
            messages: [
                { content: 'Lista explores', role: 'user' },
                { content: largePayload, role: 'tool', toolCallId: 'orch_1' },
            ],
            tools: [
                {
                    description: 'List project explores',
                    inputSchema: { type: 'object' },
                    name: 'list_explores',
                },
            ],
        });
        const secondBody = JSON.parse(calls[1].body) as {
            context: string;
            prompt: string;
        };
        expect(secondBody.prompt.length).toBeLessThan(200);
        expect(secondBody.context).toContain(largePayload);
        expect(second.finishReason).toBe('stop');
        expect(second.content).toBe('Hay 7 explores disponibles.');
    });

    it('preserves /api/v1/chat/fast path when routing through ai-orchestrator-chat fast lane', async () => {
        const urls: string[] = [];
        const client = createOpenAiChatClient({
            apiKey: 'test-api-key',
            baseUrl: 'http://127.0.0.1:8801/api/v1/chat/fast',
            fetchImpl: async (input) => {
                urls.push(String(input));
                return new Response(
                    JSON.stringify({
                        answer: 'Respuesta rápida 9B.',
                        answer_status: 'generated',
                        answer_timing_ms: 180.5,
                    }),
                    {
                        headers: { 'content-type': 'application/json' },
                        status: 200,
                    },
                );
            },
        });

        const res = await client.complete({
            messages: [{ content: 'Hola', role: 'user' }],
        });
        expect(urls).toEqual(['http://127.0.0.1:8801/api/v1/chat/fast']);
        expect(res.content).toBe('Respuesta rápida 9B.');
    });

    it('recovers tool_call JSON when 9B omits a trailing closing brace', async () => {
        const client = createOpenAiChatClient({
            apiKey: 'test-api-key',
            baseUrl: 'http://127.0.0.1:8801/api/v1/chat/fast',
            fetchImpl: async () =>
                new Response(
                    JSON.stringify({
                        answer: '{"tool_call":{"name":"run_metric_query","arguments":{"exploreName":"fact_worklogs","limit":5}}',
                        answer_status: 'generated',
                        answer_timing_ms: 120,
                    }),
                    {
                        headers: { 'content-type': 'application/json' },
                        status: 200,
                    },
                ),
        });

        const res = await client.complete({
            messages: [{ content: 'Top 5', role: 'user' }],
            tools: [
                {
                    description: 'Run metric query',
                    inputSchema: { type: 'object' },
                    name: 'run_metric_query',
                },
            ],
        });
        expect(res.finishReason).toBe('tool_calls');
        expect(res.toolCalls[0].name).toBe('run_metric_query');
        expect(JSON.parse(res.toolCalls[0].arguments)).toEqual({
            exploreName: 'fact_worklogs',
            limit: 5,
        });
    });

    it('trims older history first so current tool evidence and tools stay within context budget', async () => {
        const bodies: Array<{ context: string; prompt: string }> = [];
        const client = createOpenAiChatClient({
            apiKey: 'test-api-key',
            baseUrl: 'http://127.0.0.1:8801/api/v1/chat',
            fetchImpl: async (_input, init) => {
                bodies.push(
                    JSON.parse(String(init?.body ?? '{}')) as {
                        context: string;
                        prompt: string;
                    },
                );
                return new Response(
                    JSON.stringify({
                        answer: JSON.stringify({ final_answer: 'Listo.' }),
                        answer_status: 'generated',
                        answer_timing_ms: 50,
                    }),
                    {
                        headers: { 'content-type': 'application/json' },
                        status: 200,
                    },
                );
            },
        });

        const res = await client.complete({
            messages: [
                { content: 'SYSTEM_RULES_MARKER', role: 'system' },
                { content: `OLD_HISTORY_${'a'.repeat(185_000)}`, role: 'user' },
                {
                    content: null,
                    role: 'assistant',
                    toolCalls: [
                        {
                            arguments: '{"exploreId":"fact_worklogs"}',
                            id: 'call_recent',
                            name: 'get_explore',
                        },
                    ],
                },
                {
                    content: 'CURRENT_TOOL_EVIDENCE_MARKER',
                    role: 'tool',
                    toolCallId: 'call_recent',
                },
            ],
            tools: [
                {
                    description: 'Run metric query',
                    inputSchema: { type: 'object' },
                    name: 'run_metric_query',
                },
            ],
        });

        expect(res.content).toBe('Listo.');
        expect(bodies[0].context.length).toBeLessThanOrEqual(180_000);
        expect(bodies[0].context).toContain('SYSTEM_RULES_MARKER');
        expect(bodies[0].context).toContain('CURRENT_TOOL_EVIDENCE_MARKER');
        expect(bodies[0].context).toContain('AVAILABLE_TOOLS:');
        expect(bodies[0].context).toContain('run_metric_query');
        expect(bodies[0].context).not.toContain('OLD_HISTORY_');
    });

    it('rejects explicitly when current tool evidence exceeds the orchestrator context budget', async () => {
        const client = createOpenAiChatClient({
            apiKey: 'test-api-key',
            baseUrl: 'http://127.0.0.1:8801/api/v1/chat',
            fetchImpl: async () => {
                throw new Error('fetch should not be called');
            },
        });

        await expect(
            client.complete({
                messages: [
                    { content: 'SYSTEM_RULES', role: 'system' },
                    {
                        content: 'E'.repeat(181_000),
                        role: 'tool',
                        toolCallId: 'call_huge',
                    },
                ],
                tools: [
                    {
                        description: 'Run metric query',
                        inputSchema: { type: 'object' },
                        name: 'run_metric_query',
                    },
                ],
            }),
        ).rejects.toThrow(/context budget/i);
    });

    it('streams incremental text deltas when onTextDelta is provided and suppresses raw tool_call JSON', async () => {
        const sseBody = [
            'data: {"id":"cmpl-1","object":"chat.completion.chunk","created":1,"model":"gpt-test","choices":[{"index":0,"delta":{"role":"assistant","content":"Hello "},"finish_reason":null}]}\n\n',
            'data: {"id":"cmpl-1","object":"chat.completion.chunk","created":1,"model":"gpt-test","choices":[{"index":0,"delta":{"content":"world!"},"finish_reason":null}]}\n\n',
            'data: {"id":"cmpl-1","object":"chat.completion.chunk","created":1,"model":"gpt-test","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"completion_tokens":4}}\n\n',
            'data: [DONE]\n\n',
        ].join('');

        let capturedStreamFlag: boolean | undefined;
        const client = createOpenAiChatClient({
            apiKey: 'test-key',
            baseUrl: 'http://127.0.0.1:9999/v1',
            fetchImpl: async (_url, init) => {
                const parsed = JSON.parse(String(init?.body ?? '{}')) as {
                    stream?: boolean;
                };
                capturedStreamFlag = parsed.stream;
                return new Response(sseBody, {
                    headers: { 'content-type': 'text/event-stream' },
                    status: 200,
                });
            },
            model: 'gpt-test',
        });

        const deltas: string[] = [];
        const result = await client.complete({
            messages: [{ content: 'Say hello', role: 'user' }],
            onTextDelta: (chunk) => deltas.push(chunk),
        });

        expect(capturedStreamFlag).toBe(true);
        expect(deltas).toEqual(['Hello ', 'world!']);
        expect(result.content).toBe('Hello world!');
        expect(result.finishReason).toBe('stop');
    });

    it('recovers tool_call JSON with trailing commas in orchestrator mode and detects unrecoverable tool_call JSON (#24)', async () => {
        const client = createOpenAiChatClient({
            apiKey: 'test-api-key',
            baseUrl: 'http://127.0.0.1:8801/api/v1/chat/fast',
            fetchImpl: async () =>
                new Response(
                    JSON.stringify({
                        answer: '{"tool_call":{"name":"run_metric_query","arguments":{"exploreName":"orders","limit":5,}}}',
                        answer_status: 'generated',
                        answer_timing_ms: 80,
                    }),
                    {
                        headers: { 'content-type': 'application/json' },
                        status: 200,
                    },
                ),
        });

        const res = await client.complete({
            messages: [{ content: 'Top 5', role: 'user' }],
            tools: [
                {
                    description: 'Run metric query',
                    inputSchema: { type: 'object' },
                    name: 'run_metric_query',
                },
            ],
        });
        expect(res.finishReason).toBe('tool_calls');
        expect(res.toolCalls[0].name).toBe('run_metric_query');
        expect(JSON.parse(res.toolCalls[0].arguments)).toEqual({
            exploreName: 'orders',
            limit: 5,
        });

        expect(
            isMalformedToolCallJson(
                '{"tool_call":{"name":"run_metric_query","arguments":{"exploreName":',
            ),
        ).toBe(true);
        expect(
            isMalformedToolCallJson(
                '```json\n{"tool_call":{"name":"run_metric_query"}}\n```',
            ),
        ).toBe(true);
        expect(
            isMalformedToolCallJson(
                'Here is a normal explanation referencing "tool_call" in prose.',
            ),
        ).toBe(false);
    });

    it('suppresses streaming deltas when OpenAI stream emits raw malformed tool_call JSON (#24)', async () => {
        const sseBody = [
            'data: {"id":"cmpl-2","object":"chat.completion.chunk","created":1,"model":"gpt-test","choices":[{"index":0,"delta":{"role":"assistant","content":"{\\"tool_call\\":"},"finish_reason":null}]}\n\n',
            'data: {"id":"cmpl-2","object":"chat.completion.chunk","created":1,"model":"gpt-test","choices":[{"index":0,"delta":{"content":"{\\"name\\":\\"run_metric_query\\",\\"arguments\\":{\\"exploreName\\":\\"orders"},"finish_reason":"stop"}]}\n\n',
            'data: [DONE]\n\n',
        ].join('');

        const client = createOpenAiChatClient({
            apiKey: 'test-key',
            baseUrl: 'http://127.0.0.1:9999/v1',
            fetchImpl: async () =>
                new Response(sseBody, {
                    headers: { 'content-type': 'text/event-stream' },
                    status: 200,
                }),
            model: 'gpt-test',
        });

        const deltas: string[] = [];
        const result = await client.complete({
            messages: [{ content: 'Query orders', role: 'user' }],
            onTextDelta: (chunk) => deltas.push(chunk),
            tools: [
                {
                    description: 'Run metric query',
                    inputSchema: { type: 'object' },
                    name: 'run_metric_query',
                },
            ],
        });

        expect(deltas).toEqual([]);
        expect(result.toolCalls).toEqual([]);
        expect(isMalformedToolCallJson(result.content)).toBe(true);
    });

    it('unwraps final_answer JSON even when string contains unescaped newlines or nested final_answer (#36)', async () => {
        const rawWithNewline = '{\n  "final_answer": "Linea 1\nLinea 2"\n}';
        const client = createOpenAiChatClient({
            apiKey: 'test-key',
            baseUrl: 'http://127.0.0.1:8801/api/v1/chat',
            fetchImpl: async () =>
                new Response(JSON.stringify({ answer: rawWithNewline }), {
                    headers: { 'content-type': 'application/json' },
                    status: 200,
                }),
        });
        const res = await client.complete({
            messages: [{ content: 'Test', role: 'user' }],
            tools: [{ description: 'x', inputSchema: {}, name: 'run_metric_query' }],
        });
        expect(res.content).toBe('Linea 1\nLinea 2');

        const nested = JSON.stringify({
            final_answer: JSON.stringify({ final_answer: 'Texto limpio' }),
        });
        const nestedClient = createOpenAiChatClient({
            apiKey: 'test-key',
            baseUrl: 'http://127.0.0.1:8801/api/v1/chat',
            fetchImpl: async () =>
                new Response(JSON.stringify({ answer: nested }), {
                    headers: { 'content-type': 'application/json' },
                    status: 200,
                }),
        });
        const nestedRes = await nestedClient.complete({
            messages: [{ content: 'Test', role: 'user' }],
            tools: [{ description: 'x', inputSchema: {}, name: 'run_metric_query' }],
        });
        expect(nestedRes.content).toBe('Texto limpio');
    });
});
