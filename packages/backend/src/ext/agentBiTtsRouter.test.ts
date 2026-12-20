import express from 'express';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTtsExtRouter, sanitizeTtsText } from './agentBiTtsRouter';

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
        isAuthenticated: (_req: unknown, _res: unknown, next: () => void) =>
            next(),
    };
});

vi.unstubAllGlobals();

const mockGetFeatureFlag = vi.fn();
const mockRequireProjectViewer = vi.fn();

async function withTestServer(
    fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
        (req as unknown as Record<string, unknown>).user = {
            userUuid: 'user-1',
        };
        (req as unknown as Record<string, unknown>).account = {
            user: { id: 'user-1' },
        };
        (req as unknown as Record<string, unknown>).services = {
            getFeatureFlagService: () => ({
                get: mockGetFeatureFlag,
            }),
            getAgentBiService: () => ({
                requireProjectViewer: mockRequireProjectViewer,
            }),
        };
        next();
    });
    app.use('/projects/:projectUuid/tts', createTtsExtRouter());
    app.use(
        (
            err: Error & { statusCode?: number },
            _req: express.Request,
            res: express.Response,
            _next: express.NextFunction,
        ) => {
            res.status(err.statusCode ?? 400).json({ error: err.message });
        },
    );

    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const addr = server.address() as AddressInfo;
    try {
        await fn(`http://127.0.0.1:${addr.port}`);
    } finally {
        await new Promise<void>((resolve) => {
            server.close(() => resolve());
        });
    }
}

describe('agentBiTtsRouter', () => {
    const originalEnv = process.env.AGENT_BI_TTS_URL;

    beforeEach(() => {
        vi.clearAllMocks();
        mockGetFeatureFlag.mockResolvedValue({ enabled: true });
        mockRequireProjectViewer.mockResolvedValue(undefined);
    });

    afterEach(() => {
        if (originalEnv === undefined) {
            delete process.env.AGENT_BI_TTS_URL;
        } else {
            process.env.AGENT_BI_TTS_URL = originalEnv;
        }
    });

    it('sanitizes markdown symbols for natural speech', () => {
        expect(
            sanitizeTtsText(
                '**PF acumulado**: `0.96` en [Inicio](https://x.y) # resumen',
            ),
        ).toBe('PF acumulado : 0.96 en Inicio resumen');
    });

    it('returns 503 when AGENT_BI_TTS_URL is not configured', async () => {
        delete process.env.AGENT_BI_TTS_URL;
        await withTestServer(async (baseUrl) => {
            const res = await fetch(`${baseUrl}/projects/proj-1/tts`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: 'Hola mundo' }),
            });
            expect(res.status).toBe(503);
        });
    });

    it('proxies synthesized audio/wav from configured TTS upstream', async () => {
        const wavBytes = Buffer.from([82, 73, 70, 70]);
        let capturedBody = '';
        const upstreamServer = http.createServer((req, res) => {
            const chunks: Buffer[] = [];
            req.on('data', (c) => chunks.push(c));
            req.on('end', () => {
                capturedBody = Buffer.concat(chunks).toString('utf8');
                res.writeHead(200, { 'Content-Type': 'audio/wav' });
                res.end(wavBytes);
            });
        });
        upstreamServer.listen(0, '127.0.0.1');
        await once(upstreamServer, 'listening');
        const upstreamAddr = upstreamServer.address() as AddressInfo;
        process.env.AGENT_BI_TTS_URL = `http://127.0.0.1:${upstreamAddr.port}`;

        try {
            await withTestServer(async (baseUrl) => {
                const res = await fetch(`${baseUrl}/projects/proj-1/tts`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        text: '**El PF es 0.96.**',
                        speed: 1.05,
                    }),
                });
                expect(res.status).toBe(200);
                expect(res.headers.get('content-type')).toContain('audio/wav');
                const body = Buffer.from(await res.arrayBuffer());
                expect(body).toEqual(wavBytes);
                expect(JSON.parse(capturedBody)).toEqual({
                    text: 'El PF es 0.96.',
                    voice: 'em_alex',
                    speed: 1.05,
                });
            });
        } finally {
            await new Promise<void>((resolve) => {
                upstreamServer.close(() => resolve());
            });
        }
    });
});
