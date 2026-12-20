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
    if (!id) {
        throw new ForbiddenError();
    }
    return id;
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
        if (code === 'NOT_FOUND') return new NotFoundError(message);
        if (code === 'FORBIDDEN') return new ForbiddenError();
        if (code === 'INVALID_INPUT') return new ParameterError(message);
    }
    return error instanceof Error ? error : new Error('Unknown error');
};

const upsertViewConfigBodySchema = z.object({
    config: z.record(z.string(), z.unknown()),
});

const createTemplateBodySchema = z.object({
    badge: z.string().max(40).optional(),
    category: z.enum(['org', 'area', 'mine']).optional(),
    description: z.string().max(500).optional(),
    spec: z.record(z.string(), z.unknown()),
    tags: z.array(z.string().max(40)).max(20).optional(),
    title: z.string().trim().min(1).max(200),
    visibility: z.enum(['personal', 'project']).optional(),
});

/**
 * Express sub-router exposing RBAC-checked PostgreSQL persistence endpoints
 * for Agent BI view configurations, custom templates, and user favorites.
 */
export const createViewConfigsExtRouter = (): Router => {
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

    router.get('/view-configs/:scope', async (req, res, next) => {
        try {
            const { projectUuid, scope } = req.params as {
                projectUuid: string;
                scope: string;
            };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const record = await service
                .getViewConfigStore()
                .getViewConfig(projectUuid, scope);
            res.json({ status: 'ok', results: record });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.put('/view-configs/:scope', async (req, res, next) => {
        try {
            const { projectUuid, scope } = req.params as {
                projectUuid: string;
                scope: string;
            };
            const parsed = upsertViewConfigBodySchema.safeParse(req.body);
            if (!parsed.success) {
                throw new ParameterError('Invalid view configuration payload.');
            }
            const service = getService(req);
            const { organizationUuid } = await service.requireProjectEditor(
                getAccount(req),
                projectUuid,
            );
            const actorUuid = getUserUuid(req);
            const saved = await service.getViewConfigStore().upsertViewConfig({
                configJson: parsed.data.config,
                organizationUuid,
                projectUuid,
                scope,
                updatedBy: actorUuid,
            });
            await service.recordWorkspaceAudit({
                action: 'agent_bi.view_config.upsert',
                actorUuid,
                metadata: { configUuid: saved.configUuid, scope },
                organizationUuid,
                projectUuid,
            });
            res.json({ status: 'ok', results: saved });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.delete('/view-configs/:scope', async (req, res, next) => {
        try {
            const { projectUuid, scope } = req.params as {
                projectUuid: string;
                scope: string;
            };
            const service = getService(req);
            const { organizationUuid } = await service.requireProjectEditor(
                getAccount(req),
                projectUuid,
            );
            const actorUuid = getUserUuid(req);
            const deleted = await service
                .getViewConfigStore()
                .deleteViewConfig(projectUuid, scope);
            await service.recordWorkspaceAudit({
                action: 'agent_bi.view_config.delete',
                actorUuid,
                metadata: { deleted, scope },
                organizationUuid,
                projectUuid,
            });
            res.json({ status: 'ok', results: { deleted } });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.get('/templates', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const templates = await service
                .getViewConfigStore()
                .listTemplates(projectUuid, getUserUuid(req));
            res.json({ status: 'ok', results: templates });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.post('/templates', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const parsed = createTemplateBodySchema.safeParse(req.body);
            if (!parsed.success) {
                throw new ParameterError('Invalid template payload.');
            }
            const service = getService(req);
            const account = getAccount(req);
            const { organizationUuid } =
                parsed.data.visibility === 'project'
                    ? await service.requireProjectEditor(account, projectUuid)
                    : await service.requireProjectViewer(account, projectUuid);
            const actorUuid = getUserUuid(req);
            const created = await service.getViewConfigStore().createTemplate({
                badge: parsed.data.badge,
                category: parsed.data.category,
                createdBy: actorUuid,
                description: parsed.data.description,
                organizationUuid,
                projectUuid,
                specJson: parsed.data.spec,
                tags: parsed.data.tags,
                title: parsed.data.title,
                visibility: parsed.data.visibility,
            });
            await service.recordWorkspaceAudit({
                action: 'agent_bi.template.create',
                actorUuid,
                metadata: {
                    templateUuid: created.templateUuid,
                    visibility: created.visibility,
                },
                organizationUuid,
                projectUuid,
            });
            res.status(201).json({ status: 'ok', results: created });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.delete('/templates/:templateUuid', async (req, res, next) => {
        try {
            const { projectUuid, templateUuid } = req.params as {
                projectUuid: string;
                templateUuid: string;
            };
            const service = getService(req);
            const account = getAccount(req);
            const { organizationUuid } = await service.requireProjectViewer(
                account,
                projectUuid,
            );
            const canManageProject = await service.canEditProjectWorkspace(
                account,
                projectUuid,
            );
            const actorUuid = getUserUuid(req);
            const deleted = await service.getViewConfigStore().deleteTemplate({
                canManageProject,
                projectUuid,
                templateUuid,
                userUuid: actorUuid,
            });
            await service.recordWorkspaceAudit({
                action: 'agent_bi.template.delete',
                actorUuid,
                metadata: { deleted, templateUuid },
                organizationUuid,
                projectUuid,
            });
            res.json({ status: 'ok', results: { deleted } });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.get('/templates/favorites', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const favorites = await service
                .getViewConfigStore()
                .listFavorites(projectUuid, getUserUuid(req));
            res.json({ status: 'ok', results: favorites });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.put('/templates/:templateId/favorite', async (req, res, next) => {
        try {
            const { projectUuid, templateId } = req.params as {
                projectUuid: string;
                templateId: string;
            };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            await service
                .getViewConfigStore()
                .setFavorite(projectUuid, getUserUuid(req), templateId, true);
            res.json({ status: 'ok', results: { favorite: true, templateId } });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    router.delete('/templates/:templateId/favorite', async (req, res, next) => {
        try {
            const { projectUuid, templateId } = req.params as {
                projectUuid: string;
                templateId: string;
            };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            await service
                .getViewConfigStore()
                .setFavorite(projectUuid, getUserUuid(req), templateId, false);
            res.json({
                status: 'ok',
                results: { favorite: false, templateId },
            });
        } catch (error) {
            next(toHttpError(error));
        }
    });

    return router;
};
