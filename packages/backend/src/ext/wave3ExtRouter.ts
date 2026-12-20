import {
    FeatureFlags,
    ForbiddenError,
    NotFoundError,
    type Account,
    type SessionUser,
} from '@lightdash/common';
import express, { type Request, type Router } from 'express';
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

const requireEditor = async (
    service: AgentBiService,
    account: Account | SessionUser,
    projectUuid: string,
): Promise<string> => {
    const { organizationUuid } = await service.requireProjectViewer(
        account,
        projectUuid,
    );
    const canEdit = await service.canEditProjectWorkspace(account, projectUuid);
    if (!canEdit) {
        throw new ForbiddenError('Editor permissions required.');
    }
    return organizationUuid;
};

const evalSchema = z.object({
    description: z.string().trim().max(500).optional(),
    title: z.string().trim().min(1).max(160),
});

const evalPromptSchema = z.object({
    expectedAnswer: z.string().trim().max(2000).nullable().optional(),
    expectedSql: z.string().trim().max(4000).nullable().optional(),
    prompt: z.string().trim().min(1).max(2000),
});

const memorySchema = z.object({
    content: z.string().trim().min(1).max(1000),
    scope: z.enum(['user', 'project']).default('user'),
});

const distillSchema = z.object({
    threadUuid: z.string().uuid(),
});

const knowledgeDocSchema = z.object({
    alwaysInclude: z.boolean().optional(),
    content: z.string().trim().min(1).max(32000),
    mimeType: z.string().trim().max(80).optional(),
    title: z.string().trim().min(1).max(200),
});

const researchSchema = z.object({
    question: z.string().trim().min(3).max(2000),
});

const scheduleSchema = z.object({
    channel: z.enum(['in_app', 'webhook', 'slack', 'email']).optional(),
    cron: z.string().trim().min(5).max(80).optional(),
    exploreName: z.string().trim().max(120).nullable().optional(),
    prompt: z.string().trim().min(3).max(2000),
    title: z.string().trim().min(1).max(160),
});

const externalMcpSchema = z.object({
    authMode: z.enum(['none', 'bearer', 'header']).optional(),
    enabled: z.boolean().optional(),
    endpointUrl: z.string().url().max(500),
    name: z.string().trim().min(1).max(100),
});

/**
 * Express sub-router for Wave 3 (#11) enterprise parity capabilities:
 * evaluation suites + LLM-as-judge, cross-thread memory & knowledge docs,
 * deep research investigations, scheduled summaries, and outbound MCP registry.
 */
export const createWave3ExtRouter = (): Router => {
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

    router.get('/evals', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const evals = await service
                .getWave3EvalStore()
                .listEvals(projectUuid);
            res.json({ evals, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.post('/evals', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            const organizationUuid = await requireEditor(
                service,
                getAccount(req),
                projectUuid,
            );
            const body = evalSchema.parse(req.body);
            const created = await service.getWave3EvalStore().createEval({
                createdBy: getUserUuid(req),
                description: body.description,
                organizationUuid,
                projectUuid,
                title: body.title,
            });
            await service.recordWorkspaceAudit({
                action: 'eval.create',
                actorUuid: getUserUuid(req),
                metadata: { evalUuid: created.evalUuid },
                organizationUuid,
                projectUuid,
            });
            res.status(201).json({ eval: created, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.delete('/evals/:evalUuid', async (req, res, next) => {
        try {
            const { evalUuid, projectUuid } = req.params as {
                evalUuid: string;
                projectUuid: string;
            };
            const service = getService(req);
            await requireEditor(service, getAccount(req), projectUuid);
            const deleted = await service
                .getWave3EvalStore()
                .deleteEval(projectUuid, evalUuid);
            res.json({ deleted, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.get('/evals/:evalUuid/prompts', async (req, res, next) => {
        try {
            const { evalUuid, projectUuid } = req.params as {
                evalUuid: string;
                projectUuid: string;
            };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const prompts = await service
                .getWave3EvalStore()
                .listEvalPrompts(evalUuid);
            const runs = await service
                .getWave3EvalStore()
                .listEvalRuns(evalUuid);
            res.json({ prompts, runs, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.post('/evals/:evalUuid/prompts', async (req, res, next) => {
        try {
            const { evalUuid, projectUuid } = req.params as {
                evalUuid: string;
                projectUuid: string;
            };
            const service = getService(req);
            await requireEditor(service, getAccount(req), projectUuid);
            const body = evalPromptSchema.parse(req.body);
            const prompt = await service.getWave3EvalStore().addEvalPrompt({
                evalUuid,
                expectedAnswer: body.expectedAnswer,
                expectedSql: body.expectedSql,
                prompt: body.prompt,
            });
            res.status(201).json({ prompt, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.get('/eval-runs/:runUuid/results', async (req, res, next) => {
        try {
            const { projectUuid, runUuid } = req.params as {
                projectUuid: string;
                runUuid: string;
            };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const results = await service
                .getWave3EvalStore()
                .listEvalResults(runUuid);
            res.json({ results, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.post('/evals/:evalUuid/runs', async (req, res, next) => {
        try {
            const { evalUuid, projectUuid } = req.params as {
                evalUuid: string;
                projectUuid: string;
            };
            const service = getService(req);
            const account = getAccount(req);
            const organizationUuid = await requireEditor(
                service,
                account,
                projectUuid,
            );
            const result = await service.runEvalSuite({
                account,
                actorUuid: getUserUuid(req),
                evalUuid,
                headers: req.headers as Record<string, string>,
                organizationUuid,
                projectUuid,
            });
            res.status(201).json({ ...result, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.get('/memories', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const memories = await service
                .getWave3Store()
                .listMemories(projectUuid, getUserUuid(req));
            res.json({ memories, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.post('/memories', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            const account = getAccount(req);
            const body = memorySchema.parse(req.body);
            const organizationUuid =
                body.scope === 'project'
                    ? await requireEditor(service, account, projectUuid)
                    : (await service.requireProjectViewer(account, projectUuid))
                          .organizationUuid;
            const memory = await service.getWave3Store().createMemory({
                content: body.content,
                organizationUuid,
                projectUuid,
                scope: body.scope,
                userUuid: getUserUuid(req),
            });
            res.status(201).json({ memory, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.post('/memories/distill', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            const { organizationUuid } = await service.requireProjectViewer(
                getAccount(req),
                projectUuid,
            );
            const body = distillSchema.parse(req.body);
            const memories = await service.distillThreadMemories({
                organizationUuid,
                projectUuid,
                threadUuid: body.threadUuid,
                userUuid: getUserUuid(req),
            });
            res.status(201).json({ memories, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.delete('/memories/:memoryUuid', async (req, res, next) => {
        try {
            const { memoryUuid, projectUuid } = req.params as {
                memoryUuid: string;
                projectUuid: string;
            };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const deleted = await service
                .getWave3Store()
                .deleteMemory(projectUuid, memoryUuid);
            res.json({ deleted, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.get('/knowledge-docs', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const docs = await service
                .getWave3Store()
                .listKnowledgeDocs(projectUuid);
            res.json({ docs, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.post('/knowledge-docs', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            const organizationUuid = await requireEditor(
                service,
                getAccount(req),
                projectUuid,
            );
            const body = knowledgeDocSchema.parse(req.body);
            const doc = await service.getWave3Store().createKnowledgeDoc({
                alwaysInclude: body.alwaysInclude,
                content: body.content,
                createdBy: getUserUuid(req),
                mimeType: body.mimeType,
                organizationUuid,
                projectUuid,
                title: body.title,
            });
            res.status(201).json({ doc, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.delete('/knowledge-docs/:docUuid', async (req, res, next) => {
        try {
            const { docUuid, projectUuid } = req.params as {
                docUuid: string;
                projectUuid: string;
            };
            const service = getService(req);
            await requireEditor(service, getAccount(req), projectUuid);
            const deleted = await service
                .getWave3Store()
                .deleteKnowledgeDoc(projectUuid, docUuid);
            res.json({ deleted, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.get('/research', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const runs = await service
                .getWave3Store()
                .listResearchRuns(projectUuid);
            res.json({ runs, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.post('/research', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            const { organizationUuid } = await service.requireProjectViewer(
                getAccount(req),
                projectUuid,
            );
            const body = researchSchema.parse(req.body);
            const run = await service.runDeepResearch({
                account: getAccount(req),
                createdBy: getUserUuid(req),
                headers: req.headers as Record<string, string>,
                organizationUuid,
                projectUuid,
                question: body.question,
            });
            res.status(201).json({ run, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.get('/scheduled-summaries', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const summaries = await service
                .getWave3Store()
                .listScheduledSummaries(projectUuid);
            res.json({ status: 'ok', summaries });
        } catch (error) {
            next(error);
        }
    });

    router.post('/scheduled-summaries', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            const organizationUuid = await requireEditor(
                service,
                getAccount(req),
                projectUuid,
            );
            const body = scheduleSchema.parse(req.body);
            const summary = await service
                .getWave3Store()
                .createScheduledSummary({
                    channel: body.channel,
                    createdBy: getUserUuid(req),
                    cron: body.cron,
                    exploreName: body.exploreName,
                    organizationUuid,
                    projectUuid,
                    prompt: body.prompt,
                    title: body.title,
                });
            res.status(201).json({ status: 'ok', summary });
        } catch (error) {
            next(error);
        }
    });

    router.post(
        '/scheduled-summaries/:summaryUuid/run',
        async (req, res, next) => {
            try {
                const { projectUuid, summaryUuid } = req.params as {
                    projectUuid: string;
                    summaryUuid: string;
                };
                const service = getService(req);
                await requireEditor(service, getAccount(req), projectUuid);
                const summary = await service.triggerScheduledSummary({
                    account: getAccount(req),
                    actorUuid: getUserUuid(req),
                    headers: req.headers as Record<string, string>,
                    projectUuid,
                    summaryUuid,
                });
                res.json({ status: 'ok', summary });
            } catch (error) {
                next(error);
            }
        },
    );

    router.delete(
        '/scheduled-summaries/:summaryUuid',
        async (req, res, next) => {
            try {
                const { projectUuid, summaryUuid } = req.params as {
                    projectUuid: string;
                    summaryUuid: string;
                };
                const service = getService(req);
                await requireEditor(service, getAccount(req), projectUuid);
                const deleted = await service
                    .getWave3Store()
                    .deleteScheduledSummary(projectUuid, summaryUuid);
                res.json({ deleted, status: 'ok' });
            } catch (error) {
                next(error);
            }
        },
    );

    router.get('/external-mcps', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const servers = await service
                .getWave3Store()
                .listExternalMcps(projectUuid);
            res.json({ servers, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.post('/external-mcps', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            const organizationUuid = await requireEditor(
                service,
                getAccount(req),
                projectUuid,
            );
            const body = externalMcpSchema.parse(req.body);
            const server = await service.getWave3Store().upsertExternalMcp({
                authMode: body.authMode,
                createdBy: getUserUuid(req),
                enabled: body.enabled,
                endpointUrl: body.endpointUrl,
                name: body.name,
                organizationUuid,
                projectUuid,
            });
            res.status(201).json({ server, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.post('/external-mcps/:mcpUuid/probe', async (req, res, next) => {
        try {
            const { mcpUuid, projectUuid } = req.params as {
                mcpUuid: string;
                projectUuid: string;
            };
            const service = getService(req);
            await requireEditor(service, getAccount(req), projectUuid);
            const probe = await service.probeExternalMcpServer({
                mcpUuid,
                projectUuid,
            });
            res.json({ ...probe, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.delete('/external-mcps/:mcpUuid', async (req, res, next) => {
        try {
            const { mcpUuid, projectUuid } = req.params as {
                mcpUuid: string;
                projectUuid: string;
            };
            const service = getService(req);
            await requireEditor(service, getAccount(req), projectUuid);
            const deleted = await service
                .getWave3Store()
                .deleteExternalMcp(projectUuid, mcpUuid);
            res.json({ deleted, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    return router;
};
