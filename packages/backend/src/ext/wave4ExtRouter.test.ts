import express, { type ErrorRequestHandler } from 'express';
// Wave 4 (#12-#16) HTTP endpoints & Slack webhook signature verification tests.
import crypto from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultSessionUser } from '../auth/account/account.mock';
import {
    createSlackEventsExtRouter,
    createWave4ExtRouter,
} from './wave4ExtRouter';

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
const THREAD_UUID = '33333333-3333-4333-8333-333333333333';
const SUMMARY_UUID = '44444444-4444-4444-8444-444444444444';
const MCP_UUID = '55555555-5555-4555-8555-555555555555';

const startApp = (service: Record<string, unknown>) => {
    const app = express();
    app.use('/integrations/slack', createSlackEventsExtRouter());
    app.use(express.json({ limit: '1mb' }));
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
    app.use('/projects/:projectUuid', createWave4ExtRouter());
    const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
        const status =
            (err as { statusCode?: number }).statusCode ??
            (err.name === 'ForbiddenError' ? 403 : 400);
        res.status(status).json({
            error: { message: err.message },
            status: 'error',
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
        base: `http://127.0.0.1:${addr.port}`,
        stop: () =>
            new Promise<void>((resolve) => {
                server.close(() => {
                    resolve();
                });
            }),
    };
};

describe('wave4ExtRouter (#12-#16)', () => {
    afterEach(() => {
        delete process.env.AGENT_BI_SLACK_SIGNING_SECRET;
    });

    it('manages thread attachments, delivery targets, and MCP auth env names', async () => {
        const service = {
            createThreadAttachment: vi.fn().mockResolvedValue({
                attachmentUuid: 'att-1',
                filename: 'sample.csv',
                mimeType: 'text/csv',
                sizeBytes: 12,
            }),
            getWave4Store: () => ({
                deleteThreadAttachment: vi.fn().mockResolvedValue(true),
                listThreadAttachments: vi.fn().mockResolvedValue([]),
                updateExternalMcpRuntimeAuth: vi
                    .fn()
                    .mockResolvedValue(undefined),
                updateScheduledTargetUrl: vi.fn().mockResolvedValue(undefined),
            }),
            requireProjectEditor: vi.fn().mockResolvedValue({
                organizationUuid: 'org-1',
            }),
            requireProjectViewer: vi.fn().mockResolvedValue({
                organizationUuid: 'org-1',
            }),
        };

        const { base, stop } = await listen(startApp(service));
        try {
            const upRes = await fetch(
                `${base}/projects/${PROJECT_UUID}/threads/${THREAD_UUID}/attachments`,
                {
                    body: JSON.stringify({
                        contentBase64:
                            Buffer.from('col1\n123\n').toString('base64'),
                        filename: 'sample.csv',
                        mimeType: 'text/csv',
                    }),
                    headers: { 'Content-Type': 'application/json' },
                    method: 'POST',
                },
            );
            expect(upRes.status).toBe(201);
            expect((await upRes.json()).attachment.filename).toBe('sample.csv');

            const targetRes = await fetch(
                `${base}/projects/${PROJECT_UUID}/scheduled-summaries/${SUMMARY_UUID}/delivery`,
                {
                    body: JSON.stringify({
                        targetUrl: 'https://hooks.example.com/services/a/b',
                    }),
                    headers: { 'Content-Type': 'application/json' },
                    method: 'PATCH',
                },
            );
            expect(targetRes.status).toBe(200);

            const authRes = await fetch(
                `${base}/projects/${PROJECT_UUID}/external-mcps/${MCP_UUID}/auth`,
                {
                    body: JSON.stringify({ authHeaderEnv: 'MCP_DOCS_TOKEN' }),
                    headers: { 'Content-Type': 'application/json' },
                    method: 'PATCH',
                },
            );
            expect(authRes.status).toBe(200);
        } finally {
            await stop();
        }
    });

    it('rejects unsigned Slack webhook requests with 401 and accepts valid HMAC signatures', async () => {
        process.env.AGENT_BI_SLACK_SIGNING_SECRET = 'test-signing-secret';
        const { base, stop } = await listen(startApp({}));
        try {
            const payload = JSON.stringify({
                challenge: 'challenge-xyz',
                type: 'url_verification',
            });
            const badRes = await fetch(`${base}/integrations/slack/events`, {
                body: payload,
                headers: { 'Content-Type': 'application/json' },
                method: 'POST',
            });
            expect(badRes.status).toBe(401);

            const ts = String(Math.floor(Date.now() / 1000));
            const sig = `v0=${crypto
                .createHmac('sha256', 'test-signing-secret')
                .update(`v0:${ts}:${payload}`)
                .digest('hex')}`;
            const okRes = await fetch(`${base}/integrations/slack/events`, {
                body: payload,
                headers: {
                    'Content-Type': 'application/json',
                    'x-slack-request-timestamp': ts,
                    'x-slack-signature': sig,
                },
                method: 'POST',
            });
            expect(okRes.status).toBe(200);
            expect((await okRes.json()).challenge).toBe('challenge-xyz');
        } finally {
            await stop();
        }
    });
});
