import type { OrchestratorEvent } from '@lightdash/agent-bi';
import {
    AuthorizationError,
    ConflictError,
    FeatureFlags,
    ForbiddenError,
    LightdashError,
    NotFoundError,
    ParameterError,
    type Account,
    type SessionUser,
} from '@lightdash/common';
import express, { type Request, type Response, type Router } from 'express';
import { z } from 'zod';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
} from '../controllers/authentication';
import Logger from '../logging/logger';
import type { AgentBiService } from '../services/AgentBiService';
import { resolvePreflightPrincipal } from './agentBiPreflight';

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

const toHttpError = (error: unknown): Error => {
    if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        typeof (error as { code: unknown }).code === 'string'
    ) {
        const { code } = error as { code: string };
        const message =
            error instanceof Error ? error.message : 'Unknown error';
        if (code === 'NOT_FOUND') {
            return new NotFoundError(message);
        }
        if (code === 'FORBIDDEN') {
            return new ForbiddenError();
        }
        if (code === 'INVALID_INPUT') {
            return new ParameterError(message);
        }
        if (code === 'ALREADY_DECIDED') {
            return new ConflictError(message);
        }
    }
    if (error instanceof Error) {
        return error;
    }
    return new Error('Unknown error');
};

const SAFE_DOMAIN_ERROR_CODES = new Set([
    'ALREADY_DECIDED',
    'APPROVAL_REQUIRED',
    'FORBIDDEN',
    'INVALID_INPUT',
    'NOT_FOUND',
    'TOOL_ERROR',
]);

const GENERIC_SSE_ERROR_MESSAGE =
    'An unexpected error occurred while processing the request.';

const toSseErrorMessage = (error: unknown): string => {
    if (error instanceof LightdashError) {
        return error.message;
    }
    if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        typeof (error as { code: unknown }).code === 'string' &&
        SAFE_DOMAIN_ERROR_CODES.has((error as { code: string }).code)
    ) {
        if ((error as { code: string }).code === 'FORBIDDEN') {
            return 'Forbidden';
        }
        return error instanceof Error ? error.message : 'Request failed.';
    }
    Logger.error('Unexpected error during thread SSE stream', {
        error:
            error instanceof Error
                ? {
                      message: error.message,
                      name: error.name,
                      stack: error.stack,
                  }
                : error,
    });
    return GENERIC_SSE_ERROR_MESSAGE;
};

const writeSseEvent = (res: Response, type: string, data: unknown): void => {
    res.write(`event: ${type}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
};

const turnContextSchema = z.object({
    pinnedContext: z
        .object({
            kind: z.enum(['chart', 'dashboard']),
            slug: z.string().trim().min(1),
        })
        .strict()
        .nullish(),
    runtimeOverrides: z
        .object({
            activeTab: z.string().optional(),
            allowedSchemas: z.array(z.string().trim().min(1)).optional(),
            dateZoom: z.string().optional(),
            filters: z.record(z.string(), z.unknown()).optional(),
            locale: z.enum(['es', 'en']).optional(),
            parameters: z.record(z.string(), z.unknown()).optional(),
            personaUuid: z.string().uuid().optional(),
        })
        .strict()
        .nullish(),
});

export const createThreadsExtRouter = (): Router => {
    const router = express.Router({ mergeParams: true });

    router.use(allowApiKeyAuthentication, isAuthenticated);
    router.use(async (req, _res, next) => {
        try {
            const { enabled } = await req.services.getFeatureFlagService().get({
                featureFlagId: FeatureFlags.AgentBi,
                user: req.user!,
            });
            if (!enabled) {
                throw new NotFoundError('Not found');
            }
            next();
        } catch (error) {
            next(error);
        }
    });

    const resolveAccess = async (req: Request, projectUuid: string) => {
        const service = getService(req);
        const account = getAccount(req);
        const { organizationUuid } = await service.requireProjectViewer(
            account,
            projectUuid,
        );
        const principal = resolvePreflightPrincipal(req);
        const isOrgAdmin = service.isProjectAuditor(
            account,
            organizationUuid,
            projectUuid,
        );
        return {
            access: {
                isOrgAdmin,
                organizationUuid,
                requesterUuid: principal.userUuid,
            },
            principal,
        };
    };

    router.get('/', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            const account = getAccount(req);
            const { organizationUuid } = await service.requireProjectViewer(
                account,
                projectUuid,
            );
            const store = service.getThreadStore();
            const threads = await store.listThreads({
                isOrgAdmin: service.isProjectAuditor(
                    account,
                    organizationUuid,
                    projectUuid,
                ),
                organizationUuid,
                projectUuid,
                requesterUuid: resolvePreflightPrincipal(req).userUuid,
            });
            res.status(200).json({ results: threads, status: 'ok' });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.post('/', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const { title } = req.body as { title?: unknown };
            const service = getService(req);
            const account = getAccount(req);
            const { organizationUuid } = await service.requireThreadCreator(
                account,
                projectUuid,
            );
            const principal = resolvePreflightPrincipal(req);
            const store = service.getThreadStore();
            const thread = await store.createThread({
                createdBy: principal.userUuid,
                organizationUuid,
                projectUuid,
                title: typeof title === 'string' ? title : '',
            });
            res.status(200).json({ results: thread, status: 'ok' });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.get('/:threadUuid', async (req, res, next) => {
        try {
            const { projectUuid, threadUuid } = req.params as {
                projectUuid: string;
                threadUuid: string;
            };
            const { access } = await resolveAccess(req, projectUuid);
            const service = getService(req);
            const thread = await service
                .getThreadStore()
                .getThread(threadUuid, access);
            if (thread === null || thread.projectUuid !== projectUuid) {
                throw new NotFoundError('Thread was not found.');
            }
            res.status(200).json({ results: thread, status: 'ok' });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.patch('/:threadUuid', async (req, res, next) => {
        try {
            const { projectUuid, threadUuid } = req.params as {
                projectUuid: string;
                threadUuid: string;
            };
            const { title } = req.body as { title?: unknown };
            if (typeof title !== 'string' || title.trim().length === 0) {
                throw new ParameterError('A non-empty title is required.');
            }
            const { access } = await resolveAccess(req, projectUuid);
            const service = getService(req);
            const existing = await service
                .getThreadStore()
                .getThread(threadUuid, access);
            if (existing === null || existing.projectUuid !== projectUuid) {
                throw new NotFoundError('Thread was not found.');
            }
            const updated = await service
                .getThreadStore()
                .renameThread(threadUuid, title, access);
            res.status(200).json({ results: updated, status: 'ok' });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.delete('/:threadUuid', async (req, res, next) => {
        try {
            const { projectUuid, threadUuid } = req.params as {
                projectUuid: string;
                threadUuid: string;
            };
            const { access } = await resolveAccess(req, projectUuid);
            const service = getService(req);
            const existing = await service
                .getThreadStore()
                .getThread(threadUuid, access);
            if (existing === null || existing.projectUuid !== projectUuid) {
                throw new NotFoundError('Thread was not found.');
            }
            await service.getThreadStore().deleteThread(threadUuid, access);
            res.status(200).json({ results: { deleted: true }, status: 'ok' });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.put('/:threadUuid/pin', async (req, res, next) => {
        try {
            const { projectUuid, threadUuid } = req.params as {
                projectUuid: string;
                threadUuid: string;
            };
            const { access } = await resolveAccess(req, projectUuid);
            const service = getService(req);
            const existing = await service
                .getThreadStore()
                .getThread(threadUuid, access);
            if (existing === null || existing.projectUuid !== projectUuid) {
                throw new NotFoundError('Thread was not found.');
            }
            const updated = await service
                .getThreadStore()
                .setThreadPinned(threadUuid, true, access);
            res.status(200).json({ results: updated, status: 'ok' });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.delete('/:threadUuid/pin', async (req, res, next) => {
        try {
            const { projectUuid, threadUuid } = req.params as {
                projectUuid: string;
                threadUuid: string;
            };
            const { access } = await resolveAccess(req, projectUuid);
            const service = getService(req);
            const existing = await service
                .getThreadStore()
                .getThread(threadUuid, access);
            if (existing === null || existing.projectUuid !== projectUuid) {
                throw new NotFoundError('Thread was not found.');
            }
            const updated = await service
                .getThreadStore()
                .setThreadPinned(threadUuid, false, access);
            res.status(200).json({ results: updated, status: 'ok' });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.get('/:threadUuid/feedback', async (req, res, next) => {
        try {
            const { projectUuid, threadUuid } = req.params as {
                projectUuid: string;
                threadUuid: string;
            };
            const { access } = await resolveAccess(req, projectUuid);
            const service = getService(req);
            const existing = await service
                .getThreadStore()
                .getThread(threadUuid, access);
            if (existing === null || existing.projectUuid !== projectUuid) {
                throw new NotFoundError('Thread was not found.');
            }
            const feedback = await service
                .getThreadStore()
                .listThreadFeedback(threadUuid, access);
            res.status(200).json({ results: feedback, status: 'ok' });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.patch(
        '/:threadUuid/messages/:messageUuid/feedback',
        async (req, res, next) => {
            try {
                const { messageUuid, projectUuid, threadUuid } = req.params as {
                    messageUuid: string;
                    projectUuid: string;
                    threadUuid: string;
                };
                const { comment, rating } = req.body as {
                    comment?: unknown;
                    rating?: unknown;
                };
                if (rating !== 'up' && rating !== 'down') {
                    throw new ParameterError('rating must be up or down.');
                }
                const { access } = await resolveAccess(req, projectUuid);
                const service = getService(req);
                const existing = await service
                    .getThreadStore()
                    .getThread(threadUuid, access);
                if (existing === null || existing.projectUuid !== projectUuid) {
                    throw new NotFoundError('Thread was not found.');
                }
                const saved = await service
                    .getThreadStore()
                    .upsertMessageFeedback(
                        {
                            comment:
                                typeof comment === 'string'
                                    ? comment
                                    : undefined,
                            messageUuid,
                            rating,
                        },
                        access,
                    );
                res.status(200).json({ results: saved, status: 'ok' });
            } catch (error) {
                next(toHttpError(error));
            }
        },
    );

    router.post('/:threadUuid/shares', async (req, res, next) => {
        try {
            const { projectUuid, threadUuid } = req.params as {
                projectUuid: string;
                threadUuid: string;
            };
            const { access, principal } = await resolveAccess(req, projectUuid);
            const service = getService(req);
            const existing = await service
                .getThreadStore()
                .getThread(threadUuid, access);
            if (existing === null || existing.projectUuid !== projectUuid) {
                throw new NotFoundError('Thread was not found.');
            }
            const share = await service.getGovernanceStore().createThreadShare({
                createdBy: principal.userUuid,
                organizationUuid: access.organizationUuid,
                projectUuid,
                threadUuid,
            });
            res.status(201).json({ results: share, status: 'ok' });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.delete('/:threadUuid/shares/:shareToken', async (req, res, next) => {
        try {
            const { projectUuid, shareToken, threadUuid } = req.params as {
                projectUuid: string;
                shareToken: string;
                threadUuid: string;
            };
            const { access } = await resolveAccess(req, projectUuid);
            const service = getService(req);
            const existing = await service
                .getThreadStore()
                .getThread(threadUuid, access);
            if (existing === null || existing.projectUuid !== projectUuid) {
                throw new NotFoundError('Thread was not found.');
            }
            await service
                .getGovernanceStore()
                .revokeThreadShare(access.organizationUuid, shareToken);
            res.status(200).json({
                results: { revoked: true },
                status: 'ok',
            });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.post('/:threadUuid/clone', async (req, res, next) => {
        try {
            const { projectUuid, threadUuid } = req.params as {
                projectUuid: string;
                threadUuid: string;
            };
            const { access, principal } = await resolveAccess(req, projectUuid);
            const service = getService(req);
            const store = service.getThreadStore();
            const source = await store.getThread(threadUuid, access);
            if (source === null || source.projectUuid !== projectUuid) {
                throw new NotFoundError('Thread was not found.');
            }
            const messages = await store.listMessages(threadUuid, access);
            const cloned = await store.createThread({
                createdBy: principal.userUuid,
                organizationUuid: access.organizationUuid,
                projectUuid,
                title: `${source.title || 'Workspace'} (copia)`.slice(0, 140),
            });
            for (const msg of messages) {
                // eslint-disable-next-line no-await-in-loop
                await store.createMessage(
                    {
                        content: msg.content,
                        metadata: msg.metadata,
                        role: msg.role,
                        threadUuid: cloned.threadUuid,
                    },
                    access,
                );
            }
            res.status(201).json({ results: cloned, status: 'ok' });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.get('/:threadUuid/messages', async (req, res, next) => {
        try {
            const { projectUuid, threadUuid } = req.params as {
                projectUuid: string;
                threadUuid: string;
            };
            const { access } = await resolveAccess(req, projectUuid);
            const service = getService(req);
            const thread = await service
                .getThreadStore()
                .getThread(threadUuid, access);
            if (thread === null || thread.projectUuid !== projectUuid) {
                throw new NotFoundError('Thread was not found.');
            }
            const messages = await service
                .getThreadStore()
                .listMessages(threadUuid, access);
            res.status(200).json({ results: messages, status: 'ok' });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.post('/:threadUuid/messages/stream', async (req, res, next) => {
        try {
            const { projectUuid, threadUuid } = req.params as {
                projectUuid: string;
                threadUuid: string;
            };
            const { model, userText, resumeApproved } = req.body as {
                model?: unknown;
                resumeApproved?: {
                    approvalUuid: string;
                    input: unknown;
                    tool: string;
                };
                userText?: unknown;
            };
            const context = turnContextSchema.safeParse(req.body);
            const hasViewOverrides =
                context.success &&
                context.data.runtimeOverrides != null &&
                (context.data.runtimeOverrides.activeTab !== undefined ||
                    context.data.runtimeOverrides.dateZoom !== undefined ||
                    context.data.runtimeOverrides.filters !== undefined ||
                    context.data.runtimeOverrides.parameters !== undefined);
            if (
                !context.success ||
                (hasViewOverrides && context.data.pinnedContext == null)
            ) {
                throw new ParameterError('Invalid live view context.');
            }
            if (
                userText !== undefined &&
                (typeof userText !== 'string' || userText.length === 0)
            ) {
                throw new ParameterError('A non-empty userText is required.');
            }
            const { access, principal } = await resolveAccess(req, projectUuid);
            const { userUuid } = principal;
            if (typeof userUuid !== 'string') {
                throw new ForbiddenError();
            }
            const service = getService(req);
            const getCatalogVisibility = async () => {
                const exploreNames =
                    await service.getCatalogExploreNames(projectUuid);
                const allowedExplores = new Set<string>();
                const allowedFieldsByExplore = new Map<
                    string,
                    ReadonlySet<string>
                >();
                const projectService = req.services.getProjectService();
                const { account } = req;
                if (account === undefined) throw new ForbiddenError();
                const visibleExplores = await Promise.all(
                    exploreNames.map(async (exploreName) => {
                        try {
                            const explore = await projectService.getExplore(
                                account,
                                projectUuid,
                                exploreName,
                            );
                            const fields = new Set<string>();
                            for (const table of Object.values(explore.tables)) {
                                for (const [fieldName, field] of Object.entries(
                                    table.dimensions ?? {},
                                )) {
                                    if (!field.hidden) {
                                        fields.add(
                                            `${table.name}.${fieldName}`,
                                        );
                                    }
                                }
                                for (const [fieldName, field] of Object.entries(
                                    table.metrics ?? {},
                                )) {
                                    if (!field.hidden) {
                                        fields.add(
                                            `${table.name}.${fieldName}`,
                                        );
                                    }
                                }
                            }
                            return { exploreName, fields };
                        } catch (error) {
                            if (
                                error instanceof AuthorizationError ||
                                error instanceof ForbiddenError ||
                                error instanceof NotFoundError
                            ) {
                                return undefined;
                            }
                            throw error;
                        }
                    }),
                );
                for (const visibleExplore of visibleExplores) {
                    if (visibleExplore !== undefined) {
                        allowedExplores.add(visibleExplore.exploreName);
                        allowedFieldsByExplore.set(
                            visibleExplore.exploreName,
                            visibleExplore.fields,
                        );
                    }
                }
                return { allowedExplores, allowedFieldsByExplore };
            };
            const { pinnedContext, runtimeOverrides } = context.data;
            const authorizeContext = async (): Promise<void> => {
                if (pinnedContext == null) return;
                if (pinnedContext.kind === 'dashboard') {
                    if (req.user === undefined) throw new ForbiddenError();
                    const dashboard = await req.services
                        .getDashboardService()
                        .getByIdOrSlug(req.user, pinnedContext.slug, {
                            projectUuid,
                        });
                    if (dashboard.projectUuid !== projectUuid) {
                        throw new ForbiddenError();
                    }
                } else {
                    if (req.account === undefined) throw new ForbiddenError();
                    const chart = await req.services
                        .getSavedChartService()
                        .get(pinnedContext.slug, req.account, { projectUuid });
                    if (chart.projectUuid !== projectUuid) {
                        throw new ForbiddenError();
                    }
                }
            };
            await authorizeContext();
            const headers: Record<string, string> = {};
            const { authorization, cookie } = req.headers;
            if (typeof authorization === 'string' && authorization.length > 0) {
                headers.Authorization = authorization;
            } else if (typeof cookie === 'string' && cookie.length > 0) {
                headers.Cookie = cookie;
            }
            const abortController = new AbortController();
            req.on('close', () => {
                if (!res.writableEnded) {
                    abortController.abort();
                }
            });
            res.writeHead(200, {
                Connection: 'keep-alive',
                'Content-Type': 'text/event-stream',
                'X-Accel-Buffering': 'no',
            });
            const onEvent = (event: OrchestratorEvent): void => {
                if (res.writableEnded || abortController.signal.aborted) {
                    return;
                }
                writeSseEvent(res, event.type, event);
                if (
                    event.type === 'done' ||
                    event.type === 'error' ||
                    event.type === 'approval_required'
                ) {
                    res.end();
                }
            };
            await service.runThreadTurn({
                access,
                authorizeContext,
                headers,
                getCatalogVisibility,
                model:
                    typeof model === 'string' && model.trim().length > 0
                        ? model.trim().slice(0, 120)
                        : undefined,
                onEvent,
                principal: {
                    ...principal,
                    userUuid,
                },
                pinnedContext,
                projectUuid,
                resumeApproved,
                runtimeOverrides,
                signal: abortController.signal,
                threadUuid,
                userText:
                    typeof userText === 'string' && userText.length > 0
                        ? userText
                        : undefined,
            });
        } catch (error) {
            if (!res.headersSent) {
                next(toHttpError(error));
                return;
            }
            try {
                writeSseEvent(res, 'error', {
                    message: toSseErrorMessage(error),
                    type: 'error',
                });
                res.end();
            } catch {
                next(error);
            }
        }
    });

    router.post(
        '/:threadUuid/approvals/:approvalUuid',
        async (req, res, next) => {
            try {
                const { approvalUuid, projectUuid, threadUuid } =
                    req.params as {
                        approvalUuid: string;
                        projectUuid: string;
                        threadUuid: string;
                    };
                const { decision } = req.body as { decision?: unknown };
                if (decision !== 'approved' && decision !== 'rejected') {
                    throw new ParameterError(
                        'decision must be approved or rejected.',
                    );
                }
                const service = getService(req);
                const account = getAccount(req);
                const { organizationUuid } = await service.requireProjectViewer(
                    account,
                    projectUuid,
                );
                const principal = resolvePreflightPrincipal(req);
                const approval = await service.resolveThreadApproval(
                    account,
                    principal,
                    projectUuid,
                    threadUuid,
                    approvalUuid,
                    decision,
                );
                res.status(200).json({ results: approval, status: 'ok' });
            } catch (error) {
                next(toHttpError(error));
            }
        },
    );

    return router;
};
