// Wave 3 (#11) HTTP endpoints mounted at /api/ext/v1/projects/:projectUuid.
import express, { type ErrorRequestHandler } from 'express';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { defaultSessionUser } from '../auth/account/account.mock';
import { createWave3ExtRouter } from './wave3ExtRouter';

vi.mock('../controllers/authentication', async (importOriginal) => {
    const actual =
        await importOriginal<typeof import('../controllers/authentication')>();
    return {
        ...actual,
        allowApiKeyAuthentication: (
            _req: unknown,
            _res: unknown,
            next: () => void,
        ) => next(),
    };
});

vi.unstubAllGlobals();

const PROJECT_UUID = '22222222-2222-4222-8222-222222222222';
const EVAL_UUID = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const SUMMARY_UUID = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const MCP_UUID = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';

const startApp = (service: Record<string, unknown>) => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
        req.user = {
            ...defaultSessionUser,
            userUuid: '11111111-1111-4111-8111-111111111111',
        };
        req.services = {
            getAgentBiService: () => service,
            getFeatureFlagService: () => ({
                get: async () => ({ enabled: true }),
            }),
        } as unknown as Express.Request['services'];
        next();
    });
    app.use('/projects/:projectUuid', createWave3ExtRouter());
    const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
        const status =
            (err as { statusCode?: number }).statusCode ??
            (err.name === 'ForbiddenError' ? 403 : 400);
        res.status(status).json({
            status: 'error',
            error: { message: err.message },
        });
    };
    app.use(errorHandler);
    return app;
};

const listen = async (app: express.Express) => {
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const addr = server.address() as AddressInfo;
    return {
        base: `http://127.0.0.1:${addr.port}/projects/${PROJECT_UUID}`,
        stop: () =>
            new Promise<void>((resolve) => {
                server.close(() => {
                    resolve();
                });
            }),
    };
};

describe('wave3ExtRouter (#11)', () => {
    it('supports evals, memories, docs, deep research, schedules, and external MCP probing', async () => {
        const service = {
            canEditProjectWorkspace: vi.fn().mockResolvedValue(true),
            distillThreadMemories: vi.fn().mockResolvedValue([]),
            getWave3EvalStore: () => ({
                addEvalPrompt: vi.fn().mockResolvedValue({ promptUuid: 'p1' }),
                createEval: vi.fn().mockResolvedValue({ evalUuid: EVAL_UUID }),
                deleteEval: vi.fn().mockResolvedValue(true),
                listEvalPrompts: vi.fn().mockResolvedValue([]),
                listEvalResults: vi.fn().mockResolvedValue([]),
                listEvalRuns: vi.fn().mockResolvedValue([]),
                listEvals: vi
                    .fn()
                    .mockResolvedValue([{ evalUuid: EVAL_UUID, title: 'KPI' }]),
            }),
            getWave3Store: () => ({
                createKnowledgeDoc: vi
                    .fn()
                    .mockResolvedValue({ docUuid: 'd1' }),
                createMemory: vi
                    .fn()
                    .mockResolvedValue({ memoryUuid: 'm1', scope: 'user' }),
                createScheduledSummary: vi
                    .fn()
                    .mockResolvedValue({ summaryUuid: SUMMARY_UUID }),
                deleteExternalMcp: vi.fn().mockResolvedValue(true),
                deleteKnowledgeDoc: vi.fn().mockResolvedValue(true),
                deleteMemory: vi.fn().mockResolvedValue(true),
                deleteScheduledSummary: vi.fn().mockResolvedValue(true),
                listExternalMcps: vi.fn().mockResolvedValue([]),
                listKnowledgeDocs: vi.fn().mockResolvedValue([]),
                listMemories: vi.fn().mockResolvedValue([]),
                listResearchRuns: vi.fn().mockResolvedValue([]),
                listScheduledSummaries: vi.fn().mockResolvedValue([]),
                upsertExternalMcp: vi
                    .fn()
                    .mockResolvedValue({ mcpUuid: MCP_UUID }),
            }),
            probeExternalMcpServer: vi.fn().mockResolvedValue({
                ok: true,
                server: { mcpUuid: MCP_UUID, lastStatus: 'ok (1 tools)' },
                tools: ['list_tables'],
            }),
            recordWorkspaceAudit: vi.fn().mockResolvedValue(undefined),
            requireProjectViewer: vi.fn().mockResolvedValue({
                organizationUuid: 'org-1',
            }),
            runDeepResearch: vi.fn().mockResolvedValue({
                plan: ['Angle 1'],
                reportMarkdown: '## Report',
                researchUuid: 'r1',
            }),
            runEvalSuite: vi.fn().mockResolvedValue({
                results: [{ passed: true, score: 1 }],
                run: { runUuid: 'run-1', status: 'completed' },
            }),
            triggerScheduledSummary: vi.fn().mockResolvedValue({
                lastSummary: 'Daily KPIs look stable.',
                summaryUuid: SUMMARY_UUID,
            }),
        };

        const { base, stop } = await listen(startApp(service));
        try {
            const evalsRes = await fetch(`${base}/evals`);
            expect(evalsRes.status).toBe(200);
            expect((await evalsRes.json()).evals).toHaveLength(1);

            const runEvalRes = await fetch(`${base}/evals/${EVAL_UUID}/runs`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({}),
            });
            expect(runEvalRes.status).toBe(201);
            expect((await runEvalRes.json()).run.status).toBe('completed');

            const researchRes = await fetch(`${base}/research`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ question: 'Why did HH drop?' }),
            });
            expect(researchRes.status).toBe(201);
            expect((await researchRes.json()).run.reportMarkdown).toContain(
                'Report',
            );

            const probeRes = await fetch(
                `${base}/external-mcps/${MCP_UUID}/probe`,
                { method: 'POST' },
            );
            expect(probeRes.status).toBe(200);
            expect((await probeRes.json()).tools).toEqual(['list_tables']);
        } finally {
            await stop();
        }
    });

    it('blocks non-editors from creating project-scoped memories or eval suites', async () => {
        const service = {
            canEditProjectWorkspace: vi.fn().mockResolvedValue(false),
            requireProjectViewer: vi.fn().mockResolvedValue({
                organizationUuid: 'org-1',
            }),
        };
        const { base, stop } = await listen(startApp(service));
        try {
            const res = await fetch(`${base}/evals`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title: 'Blocked' }),
            });
            expect(res.status).toBe(403);

            const memRes = await fetch(`${base}/memories`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    content: 'Project rule',
                    scope: 'project',
                }),
            });
            expect(memRes.status).toBe(403);
        } finally {
            await stop();
        }
    });
});
