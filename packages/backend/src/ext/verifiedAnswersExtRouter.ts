import {
    FeatureFlags,
    ForbiddenError,
    NotFoundError,
    ParameterError,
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

const createBodySchema = z.object({
    answerSummary: z.string().max(1200).optional(),
    chartConfigJson: z.record(z.string(), z.unknown()).optional(),
    compiledSql: z.string().max(8000).nullable().optional(),
    exploreName: z.string().trim().max(160).nullable().optional(),
    metricQueryJson: z.record(z.string(), z.unknown()).optional(),
    question: z.string().trim().min(1).max(400),
});

/**
 * Express sub-router for managing Verified Answers / Golden SQL examples (#8)
 * in `agent_ext.verified_answers` with project editor RBAC and audit trails.
 */
export const createVerifiedAnswersExtRouter = (): Router => {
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

    router.get('/verified-answers', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const items = await service
                .getVerifiedAnswerStore()
                .list(projectUuid);
            res.json({ results: items, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.post('/verified-answers', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const parsed = createBodySchema.safeParse(req.body);
            if (!parsed.success) {
                throw new ParameterError('Invalid verified answer payload.');
            }
            const service = getService(req);
            const userUuid = getUserUuid(req);
            const { organizationUuid } = await service.requireProjectEditor(
                getAccount(req),
                projectUuid,
            );
            const created = await service.getVerifiedAnswerStore().create({
                answerSummary: parsed.data.answerSummary,
                chartConfigJson: parsed.data.chartConfigJson,
                compiledSql: parsed.data.compiledSql,
                exploreName: parsed.data.exploreName,
                metricQueryJson: parsed.data.metricQueryJson,
                organizationUuid,
                projectUuid,
                question: parsed.data.question,
                verifiedBy: userUuid,
            });
            await service.recordWorkspaceAudit({
                action: 'agent_bi.verified_answer.create',
                actorUuid: userUuid,
                metadata: { verifiedUuid: created.verifiedUuid },
                organizationUuid,
                projectUuid,
            });
            res.status(201).json({ results: created, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.delete('/verified-answers/:verifiedUuid', async (req, res, next) => {
        try {
            const { projectUuid, verifiedUuid } = req.params as {
                projectUuid: string;
                verifiedUuid: string;
            };
            const service = getService(req);
            const userUuid = getUserUuid(req);
            const { organizationUuid } = await service.requireProjectEditor(
                getAccount(req),
                projectUuid,
            );
            const deleted = await service
                .getVerifiedAnswerStore()
                .remove(projectUuid, verifiedUuid);
            if (!deleted) {
                throw new NotFoundError('Verified answer not found.');
            }
            await service.recordWorkspaceAudit({
                action: 'agent_bi.verified_answer.delete',
                actorUuid: userUuid,
                metadata: { verifiedUuid },
                organizationUuid,
                projectUuid,
            });
            res.json({ results: { deleted: true }, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    return router;
};
