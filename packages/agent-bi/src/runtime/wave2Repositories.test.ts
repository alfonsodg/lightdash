import { describe, expect, it } from 'vitest';
import { createAgentPersonaStore } from './agentPersonaRepository';
import { createGovernanceStore } from './governanceRepository';
import { createVerifiedAnswerStore } from './verifiedAnswerRepository';

const ORG = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';

const mockDb = () => {
    const queries: Array<{ params: unknown[]; text: string }> = [];
    const queued: Array<Array<Record<string, unknown>>> = [];
    const db = {
        query: async (text: string, params?: unknown[]) => {
            queries.push({ params: params ?? [], text });
            return { rows: queued.shift() ?? [] };
        },
    };
    return { db, queries, queued };
};

describe('Wave 2 repositories', () => {
    it('creates and searches verified answers', async () => {
        const { db, queries, queued } = mockDb();
        const row = {
            answer_summary: 'Total revenue grouped by month.',
            chart_config_json: { type: 'line' },
            compiled_sql: 'SELECT month, SUM(amount) FROM orders GROUP BY 1',
            created_at: '2026-12-20T00:00:00.000Z',
            explore_name: 'orders',
            metric_query_json: { metrics: ['orders_revenue'] },
            organization_uuid: ORG,
            project_uuid: PROJECT,
            question: 'Monthly revenue',
            updated_at: '2026-12-20T00:00:00.000Z',
            verified_by: USER,
            verified_uuid: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
        };
        queued.push([row], [row]);
        const store = createVerifiedAnswerStore(db);
        const created = await store.create({
            answerSummary: 'Total revenue grouped by month.',
            compiledSql: 'SELECT month, SUM(amount) FROM orders GROUP BY 1',
            exploreName: 'orders',
            organizationUuid: ORG,
            projectUuid: PROJECT,
            question: 'Monthly revenue',
            verifiedBy: USER,
        });
        expect(created.question).toBe('Monthly revenue');
        const matches = await store.search(PROJECT, 'revenue');
        expect(matches).toHaveLength(1);
        expect(queries[1]?.text).toContain('plainto_tsquery');
    });

    it('creates and updates a versioned persona', async () => {
        const { db, queries, queued } = mockDb();
        const base = {
            agent_uuid: 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
            allowed_explores: ['orders'],
            created_at: '2026-12-20T00:00:00.000Z',
            created_by: USER,
            description: 'Finance analyst',
            instructions: 'Focus on margin.',
            is_default: true,
            name: 'Finance Copilot',
            organization_uuid: ORG,
            project_uuid: PROJECT,
            slug: 'finance-copilot',
            updated_at: '2026-12-20T00:00:00.000Z',
            version: 1,
        };
        queued.push([], [base], [], [base], [{ ...base, version: 2 }], []);
        const store = createAgentPersonaStore(db);
        const created = await store.create({
            allowedExplores: ['orders'],
            createdBy: USER,
            description: 'Finance analyst',
            instructions: 'Focus on margin.',
            isDefault: true,
            name: 'Finance Copilot',
            organizationUuid: ORG,
            projectUuid: PROJECT,
        });
        expect(created.version).toBe(1);
        const updated = await store.update({
            agentUuid: created.agentUuid,
            instructions: 'Focus on gross and net margin.',
            projectUuid: PROJECT,
            updatedBy: USER,
        });
        expect(updated?.version).toBe(2);
        expect(
            queries.some((q) =>
                q.text.includes('agent_instruction_versions'),
            ),
        ).toBe(true);
    });

    it('creates thread shares, records usage, and persists org settings', async () => {
        const { db, queries, queued } = mockDb();
        queued.push([
            {
                created_at: '2026-12-20T00:00:00.000Z',
                created_by: USER,
                organization_uuid: ORG,
                project_uuid: PROJECT,
                revoked_at: null,
                share_token: 'tok123',
                thread_uuid: 'cccccccc-cccc-4ccc-cccc-cccccccccccc',
            },
        ]);
        queued.push([]);
        queued.push([
            {
                capability_toggles: { raw_sql: true },
                default_model: 'qwen-35b',
                llm_endpoint: null,
                organization_uuid: ORG,
                updated_at: '2026-12-20T00:00:00.000Z',
                updated_by: USER,
            },
        ]);
        const store = createGovernanceStore(db);
        const share = await store.createThreadShare({
            createdBy: USER,
            organizationUuid: ORG,
            projectUuid: PROJECT,
            threadUuid: 'cccccccc-cccc-4ccc-cccc-cccccccccccc',
        });
        expect(share.shareToken).toBe('tok123');
        await store.recordUsage({
            completionTokens: 120,
            model: 'qwen-35b',
            organizationUuid: ORG,
            projectUuid: PROJECT,
            promptTokens: 500,
        });
        const settings = await store.upsertOrgSettings({
            capabilityToggles: { raw_sql: true },
            defaultModel: 'qwen-35b',
            organizationUuid: ORG,
            updatedBy: USER,
        });
        expect(settings.defaultModel).toBe('qwen-35b');
        expect(
            queries.some((q) => q.text.includes('INSERT INTO "agent_ext"."usage_logs"')),
        ).toBe(true);
    });
});
