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

const updateSettingsSchema = z.object({
    capabilityToggles: z.record(z.string(), z.boolean()),
    defaultModel: z.string().trim().max(120).nullable().optional(),
    llmEndpoint: z.string().trim().max(400).nullable().optional(),
});

/**
 * Express sub-router for Wave 2C (#10): contextual prompt suggestions,
 * shared thread snapshots, and org admin governance console (usage, audit logs,
 * feedback review, capability toggles, and default model config).
 */
export const createGovernanceExtRouter = (): Router => {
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

    router.get('/suggestions', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const verified = await service
                .getVerifiedAnswerStore()
                .list(projectUuid, 6);
            const explores = await service.getCatalogExploreNames(projectUuid);
            const suggestions: Array<{ label: string; prompt: string }> =
                verified.slice(0, 4).map((v) => ({
                    label: v.question,
                    prompt: v.question,
                }));
            for (const explore of explores.slice(0, 3)) {
                suggestions.push({
                    label: `Top ${explore}`,
                    prompt: `Resume los indicadores principales y el top 10 de ${explore}`,
                });
            }
            res.json({ results: suggestions.slice(0, 8), status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.get('/shares/:shareToken', async (req, res, next) => {
        try {
            const { projectUuid, shareToken } = req.params as {
                projectUuid: string;
                shareToken: string;
            };
            const service = getService(req);
            const { organizationUuid } = await service.requireProjectViewer(
                getAccount(req),
                projectUuid,
            );
            const snapshot = await service
                .getGovernanceStore()
                .getSharedThread(organizationUuid, shareToken);
            if (!snapshot || snapshot.projectUuid !== projectUuid) {
                throw new NotFoundError('Shared thread not found or revoked.');
            }
            res.json({ results: snapshot, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.get('/governance/summary', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            const { organizationUuid } = await service.requireProjectAdmin(
                getAccount(req),
                projectUuid,
            );
            const gov = service.getGovernanceStore();
            const [usage, auditLogs, feedback, settings] = await Promise.all([
                gov.getUsageSummary(organizationUuid),
                gov.listAuditLogs(80),
                gov.listProjectFeedback(organizationUuid, projectUuid, 80),
                gov.getOrgSettings(organizationUuid),
            ]);
            res.json({
                results: { auditLogs, feedback, settings, usage },
                status: 'ok',
            });
        } catch (error) {
            next(error);
        }
    });

    router.put('/governance/settings', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const parsed = updateSettingsSchema.safeParse(req.body);
            if (!parsed.success) {
                throw new ParameterError(
                    'Invalid governance settings payload.',
                );
            }
            const service = getService(req);
            const userUuid = getUserUuid(req);
            const { organizationUuid } = await service.requireProjectAdmin(
                getAccount(req),
                projectUuid,
            );
            const saved = await service.getGovernanceStore().upsertOrgSettings({
                capabilityToggles: parsed.data.capabilityToggles,
                defaultModel: parsed.data.defaultModel,
                llmEndpoint: parsed.data.llmEndpoint,
                organizationUuid,
                updatedBy: userUuid,
            });
            await service.recordWorkspaceAudit({
                action: 'agent_bi.governance.update',
                actorUuid: userUuid,
                metadata: { defaultModel: saved.defaultModel },
                organizationUuid,
                projectUuid,
            });
            res.json({ results: saved, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    return router;
};
