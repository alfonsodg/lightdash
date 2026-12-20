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

const createPersonaSchema = z.object({
    allowedExplores: z.array(z.string().trim().min(1)).max(50).optional(),
    description: z.string().max(500).optional(),
    instructions: z.string().max(4000).default(''),
    isDefault: z.boolean().optional(),
    name: z.string().trim().min(1).max(120),
    slug: z.string().trim().max(60).optional(),
});

const updatePersonaSchema = z.object({
    allowedExplores: z.array(z.string().trim().min(1)).max(50).optional(),
    description: z.string().max(500).optional(),
    instructions: z.string().max(4000).optional(),
    isDefault: z.boolean().optional(),
    name: z.string().trim().min(1).max(120).optional(),
});

/**
 * Express sub-router for Multi-Agent Personas, versioned instructions, and
 * explore scoping (#9) persisted in `agent_ext.agents`.
 */
export const createPersonasExtRouter = (): Router => {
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

    router.get('/personas', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const items = await service
                .getAgentPersonaStore()
                .list(projectUuid);
            res.json({ results: items, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.post('/personas', async (req, res, next) => {
        try {
            const { projectUuid } = req.params as { projectUuid: string };
            const parsed = createPersonaSchema.safeParse(req.body);
            if (!parsed.success) {
                throw new ParameterError('Invalid persona payload.');
            }
            const service = getService(req);
            const userUuid = getUserUuid(req);
            const { organizationUuid } = await service.requireProjectEditor(
                getAccount(req),
                projectUuid,
            );
            const created = await service.getAgentPersonaStore().create({
                allowedExplores: parsed.data.allowedExplores,
                createdBy: userUuid,
                description: parsed.data.description,
                instructions: parsed.data.instructions,
                isDefault: parsed.data.isDefault,
                name: parsed.data.name,
                organizationUuid,
                projectUuid,
                slug: parsed.data.slug,
            });
            await service.recordWorkspaceAudit({
                action: 'agent_bi.persona.create',
                actorUuid: userUuid,
                metadata: { agentUuid: created.agentUuid, slug: created.slug },
                organizationUuid,
                projectUuid,
            });
            res.status(201).json({ results: created, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.patch('/personas/:agentUuid', async (req, res, next) => {
        try {
            const { agentUuid, projectUuid } = req.params as {
                agentUuid: string;
                projectUuid: string;
            };
            const parsed = updatePersonaSchema.safeParse(req.body);
            if (!parsed.success) {
                throw new ParameterError('Invalid persona update payload.');
            }
            const service = getService(req);
            const userUuid = getUserUuid(req);
            const { organizationUuid } = await service.requireProjectEditor(
                getAccount(req),
                projectUuid,
            );
            const updated = await service.getAgentPersonaStore().update({
                agentUuid,
                allowedExplores: parsed.data.allowedExplores,
                description: parsed.data.description,
                instructions: parsed.data.instructions,
                isDefault: parsed.data.isDefault,
                name: parsed.data.name,
                projectUuid,
                updatedBy: userUuid,
            });
            if (!updated) {
                throw new NotFoundError('Persona not found.');
            }
            await service.recordWorkspaceAudit({
                action: 'agent_bi.persona.update',
                actorUuid: userUuid,
                metadata: { agentUuid, version: updated.version },
                organizationUuid,
                projectUuid,
            });
            res.json({ results: updated, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.get('/personas/:agentUuid/versions', async (req, res, next) => {
        try {
            const { agentUuid, projectUuid } = req.params as {
                agentUuid: string;
                projectUuid: string;
            };
            const service = getService(req);
            await service.requireProjectViewer(getAccount(req), projectUuid);
            const versions = await service
                .getAgentPersonaStore()
                .listVersions(agentUuid);
            res.json({ results: versions, status: 'ok' });
        } catch (error) {
            next(error);
        }
    });

    router.delete('/personas/:agentUuid', async (req, res, next) => {
        try {
            const { agentUuid, projectUuid } = req.params as {
                agentUuid: string;
                projectUuid: string;
            };
            const service = getService(req);
            const userUuid = getUserUuid(req);
            const { organizationUuid } = await service.requireProjectEditor(
                getAccount(req),
                projectUuid,
            );
            const deleted = await service
                .getAgentPersonaStore()
                .remove(projectUuid, agentUuid);
            if (!deleted) {
                throw new NotFoundError('Persona not found.');
            }
            await service.recordWorkspaceAudit({
                action: 'agent_bi.persona.delete',
                actorUuid: userUuid,
                metadata: { agentUuid },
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
