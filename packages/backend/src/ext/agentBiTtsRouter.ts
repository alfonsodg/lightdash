import { FeatureFlags, NotFoundError, ParameterError } from '@lightdash/common';
import express, { type Router } from 'express';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
} from '../controllers/authentication';

const MAX_TTS_TEXT_LENGTH = 4000;
const TTS_TIMEOUT_MS = 30_000;

/**
 * Strips markdown formatting symbols so CPU TTS reads clean natural prose.
 */
export function sanitizeTtsText(raw: string): string {
    return raw
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[#*_~>|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Creates the Express router proxying Agent BI text-to-speech synthesis requests
 * to the configured local/remote CPU TTS microservice (`AGENT_BI_TTS_URL`).
 */
export function createTtsExtRouter(): Router {
    const router = express.Router({ mergeParams: true });

    router.use(allowApiKeyAuthentication, isAuthenticated);

    router.post('/', async (req, res, next) => {
        try {
            const { enabled } = await req.services.getFeatureFlagService().get({
                user: req.user!,
                featureFlagId: FeatureFlags.AgentBi,
            });
            if (!enabled) {
                throw new NotFoundError('Not found');
            }

            const { projectUuid } = req.params as { projectUuid: string };
            await req.services
                .getAgentBiService()
                .requireProjectViewer(req.account!, projectUuid);

            const ttsBaseUrl = process.env.AGENT_BI_TTS_URL?.trim();
            if (!ttsBaseUrl) {
                res.status(503).json({
                    status: 'error',
                    error: {
                        message:
                            'Agent BI TTS service is not configured (AGENT_BI_TTS_URL)',
                    },
                });
                return;
            }

            const body = req.body as {
                text?: unknown;
                voice?: unknown;
                speed?: unknown;
            };
            const rawText =
                typeof body?.text === 'string'
                    ? sanitizeTtsText(body.text)
                    : '';
            if (!rawText) {
                throw new ParameterError('text is required for TTS synthesis');
            }

            const text = rawText.slice(0, MAX_TTS_TEXT_LENGTH);
            const voice =
                typeof body?.voice === 'string' && body.voice.trim()
                    ? body.voice.trim()
                    : process.env.AGENT_BI_TTS_VOICE?.trim() || 'em_alex';
            const speed =
                typeof body?.speed === 'number' &&
                Number.isFinite(body.speed) &&
                body.speed >= 0.5 &&
                body.speed <= 2.0
                    ? body.speed
                    : 1.0;

            const targetUrl = `${ttsBaseUrl.replace(/\/$/, '')}/synthesize`;
            const upstream = await fetch(targetUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text, voice, speed }),
                signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
            });

            if (!upstream.ok) {
                const detail = await upstream.text().catch(() => '');
                res.status(502).json({
                    status: 'error',
                    error: {
                        message: `TTS upstream failed (${upstream.status}): ${detail.slice(0, 200)}`,
                    },
                });
                return;
            }

            const audioBuffer = Buffer.from(await upstream.arrayBuffer());
            res.setHeader(
                'Content-Type',
                upstream.headers.get('content-type') || 'audio/wav',
            );
            res.setHeader('Cache-Control', 'no-store');
            res.status(200).send(audioBuffer);
        } catch (error) {
            next(error);
        }
    });

    return router;
}
