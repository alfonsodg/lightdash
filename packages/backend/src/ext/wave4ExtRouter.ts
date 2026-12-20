import {
    FeatureFlags,
    ForbiddenError,
    NotFoundError,
    type Account,
    type SessionUser,
} from '@lightdash/common';
import express, { type Request, type Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
} from '../controllers/authentication';
import type { AgentBiService } from '../services/AgentBiService';

const getService = (req: Request): AgentBiService =>
    req.services.getAgentBiService() as AgentBiService;

const getAccount = (req: Request): Account | SessionUser => {
    const { account } = req as unknown as { account?: unknown };
    if (account !== undefined && account !== null) {
        return account as Account;
    }
    if (req.user === undefined) {
        throw new ForbiddenError();
    }
    return req.user as unknown as SessionUser;
};

const getUserUuid = (req: Request): string => {
    const id = req.user?.userUuid;
    if (!id) throw new ForbiddenError();
    return id;
};

const attachmentUploadSchema = z.object({
    contentBase64: z.string().min(1).max(800_000),
    filename: z.string().trim().min(1).max(200),
    mimeType: z.string().trim().min(3).max(100),
});

const deliveryTargetSchema = z.object({
    targetUrl: z.string().url().max(500).nullable(),
});

const mcpAuthSchema = z.object({
    authHeaderEnv: z
        .string()
        .trim()
        .regex(/^[A-Z][A-Z0-9_]{1,80}$/)
        .nullable(),
});

/**
 * Project-scoped Wave 4 endpoints mounted at `/api/ext/v1/projects/:projectUuid`
 * covering thread file attachments, scheduled summary target URLs, and MCP auth env bindings.
 */
export const createWave4ExtRouter = (): Router => {
    const router = express.Router({ mergeParams: true });
    router.use(allowApiKeyAuthentication, isAuthenticated);
    router.use(async (req, _res, next) => {
        try {
            const { enabled } = await req.services.getFeatureFlagService().get({
                featureFlagId: FeatureFlags.AgentBi,
                user: req.user!,
            });
            if (!enabled) throw new NotFoundError('Not found');
            next();
        } catch (error) {
            next(error);
        }
    });

    router.get('/threads/:threadUuid/attachments', async (req, res, next) => {
        try {
            const { projectUuid, threadUuid } = req.params as {
                projectUuid: string;
                threadUuid: string;
            };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const attachments = await service
                .getWave4Store()
                .listThreadAttachments(projectUuid, threadUuid);
            res.json({ attachments, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.post('/threads/:threadUuid/attachments', async (req, res, next) => {
        try {
            const { projectUuid, threadUuid } = req.params as {
                projectUuid: string;
                threadUuid: string;
            };
            const service = getService(req);
            const { organizationUuid } = await service.requireProjectViewer(
                getAccount(req),
                projectUuid,
            );
            const body = attachmentUploadSchema.parse(req.body);
            const attachment = await service.createThreadAttachment({
                contentBase64: body.contentBase64,
                filename: body.filename,
                mimeType: body.mimeType,
                organizationUuid,
                projectUuid,
                threadUuid,
                uploadedBy: getUserUuid(req),
            });
            res.status(201).json({ attachment, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.delete(
        '/threads/:threadUuid/attachments/:attachmentUuid',
        async (req, res, next) => {
            try {
                const { attachmentUuid, projectUuid, threadUuid } =
                    req.params as {
                        attachmentUuid: string;
                        projectUuid: string;
                        threadUuid: string;
                    };
                const service = getService(req);
                await service.requireProjectViewer(
                    getAccount(req),
                    projectUuid,
                );
                const deleted = await service
                    .getWave4Store()
                    .deleteThreadAttachment(
                        projectUuid,
                        threadUuid,
                        attachmentUuid,
                    );
                res.json({ deleted, status: 'ok' });
            } catch (error) {
                next(error);
            }
        },
    );

    router.patch(
        '/scheduled-summaries/:summaryUuid/delivery',
        async (req, res, next) => {
            try {
                const { projectUuid, summaryUuid } = req.params as {
                    projectUuid: string;
                    summaryUuid: string;
                };
                const service = getService(req);
                await service.requireProjectEditor(
                    getAccount(req),
                    projectUuid,
                );
                const body = deliveryTargetSchema.parse(req.body);
                await service
                    .getWave4Store()
                    .updateScheduledTargetUrl(
                        projectUuid,
                        summaryUuid,
                        body.targetUrl,
                    );
                res.json({ status: 'ok' });
            } catch (error) {
                next(error);
            }
        },
    );

    router.patch('/external-mcps/:mcpUuid/auth', async (req, res, next) => {
        try {
            const { mcpUuid, projectUuid } = req.params as {
                mcpUuid: string;
                projectUuid: string;
            };
            const service = getService(req);
            await service.requireProjectEditor(getAccount(req), projectUuid);
            const body = mcpAuthSchema.parse(req.body);
            await service
                .getWave4Store()
                .updateExternalMcpRuntimeAuth(
                    projectUuid,
                    mcpUuid,
                    body.authHeaderEnv,
                );
            res.json({ status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    return router;
};

const verifySlackSignature = (
    rawBody: Buffer,
    timestampHeader: string | undefined,
    signatureHeader: string | undefined,
    secret: string,
): boolean => {
    if (!timestampHeader || !signatureHeader) return false;
    const ts = Number.parseInt(timestampHeader, 10);
    if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) {
        return false;
    }
    const base = `v0:${timestampHeader}:${rawBody.toString('utf8')}`;
    const expected = `v0=${crypto
        .createHmac('sha256', secret)
        .update(base)
        .digest('hex')}`;
    const a = Buffer.from(signatureHeader, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/**
 * Bidirectional Slack Events API adapter mounted at `/api/ext/v1/integrations/slack` (#16).
 */
export const createSlackEventsExtRouter = (): Router => {
    const router = express.Router({ mergeParams: true });
    router.post(
        '/events',
        express.raw({ limit: '256kb', type: 'application/json' }),
        async (req, res) => {
            const secret = process.env.AGENT_BI_SLACK_SIGNING_SECRET;
            if (!secret) {
                res.status(503).json({
                    error: {
                        message:
                            'Slack signing secret is not configured on this server.',
                    },
                    status: 'error',
                });
                return;
            }
            const rawFromMiddleware = (req as { rawBody?: Buffer }).rawBody;
            let rawBody: Buffer;
            if (rawFromMiddleware) {
                rawBody = rawFromMiddleware;
            } else if (Buffer.isBuffer(req.body)) {
                rawBody = req.body;
            } else {
                rawBody = Buffer.from(
                    typeof req.body === 'string'
                        ? req.body
                        : JSON.stringify(req.body ?? {}),
                    'utf8',
                );
            }
            const verified = verifySlackSignature(
                rawBody,
                req.header('x-slack-request-timestamp'),
                req.header('x-slack-signature'),
                secret,
            );
            if (!verified) {
                res.status(401).json({
                    error: { message: 'Invalid Slack signature.' },
                    status: 'error',
                });
                return;
            }

            const payload = JSON.parse(rawBody.toString('utf8')) as {
                challenge?: string;
                event?: { channel?: string; text?: string; type?: string };
                type?: string;
            };
            if (payload.type === 'url_verification') {
                res.json({ challenge: payload.challenge ?? '' });
                return;
            }
            res.status(200).json({ ok: true });

            if (
                payload.type === 'event_callback' &&
                payload.event?.type === 'app_mention' &&
                payload.event.text &&
                req.services?.getAgentBiService
            ) {
                const service =
                    req.services.getAgentBiService() as AgentBiService;
                void service
                    .handleSlackMentionEvent({
                        channel: payload.event.channel ?? '',
                        text: payload.event.text,
                    })
                    .catch(() => undefined);
            }
        },
    );
    return router;
};
