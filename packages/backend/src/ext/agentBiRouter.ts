import { FeatureFlags, NotFoundError } from '@lightdash/common';
import express, { type Router } from 'express';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
} from '../controllers/authentication';
import { createCatalogExtRouter } from './agentBiCatalogRouter';
import {
    evaluatePreflightCapabilities,
    listPreflightCapabilityNames,
    resolvePreflightPrincipal,
} from './agentBiPreflight';
import { createTtsExtRouter } from './agentBiTtsRouter';
import { createGovernanceExtRouter } from './governanceExtRouter';
import { createMcpExtRouter } from './mcpExtRouter';
import { createPersonasExtRouter } from './personasExtRouter';
import { createSavedChartsExtRouter } from './savedChartsExtRouter';
import { createSkillsExtRouter } from './skillsExtRouter';
import { createThreadsExtRouter } from './threadsExtRouter';
import { createVerifiedAnswersExtRouter } from './verifiedAnswersExtRouter';
import { createViewConfigsExtRouter } from './viewConfigsExtRouter';
import { createWave3ExtRouter } from './wave3ExtRouter';
import {
    createSlackEventsExtRouter,
    createWave4ExtRouter,
} from './wave4ExtRouter';

export const agentBiRouter: Router = express.Router({ mergeParams: true });

agentBiRouter.use(
    '/mcp',
    createMcpExtRouter({
        createMcpDeps: (req) =>
            req.services.getAgentBiService().buildMcpServerDeps(req),
    }),
);

agentBiRouter.use('/projects/:projectUuid/threads', createThreadsExtRouter());

agentBiRouter.use('/projects/:projectUuid/skills', createSkillsExtRouter());

agentBiRouter.use('/projects/:projectUuid/tts', createTtsExtRouter());

agentBiRouter.use('/projects/:projectUuid', createCatalogExtRouter());

agentBiRouter.use('/projects/:projectUuid', createViewConfigsExtRouter());

agentBiRouter.use('/projects/:projectUuid', createSavedChartsExtRouter());

agentBiRouter.use('/projects/:projectUuid', createVerifiedAnswersExtRouter());

agentBiRouter.use('/projects/:projectUuid', createPersonasExtRouter());

agentBiRouter.use('/projects/:projectUuid', createGovernanceExtRouter());

agentBiRouter.use('/projects/:projectUuid', createWave3ExtRouter());

agentBiRouter.use('/projects/:projectUuid', createWave4ExtRouter());

agentBiRouter.use('/integrations/slack', createSlackEventsExtRouter());
// Returns optional external view/domain presets matched to the active project
// (loaded from AGENT_BI_PRESETS_PATH when configured; null when unset).
agentBiRouter.get(
    '/projects/:projectUuid/presets',
    allowApiKeyAuthentication,
    isAuthenticated,
    async (req, res, next) => {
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

            let exploreNames: string[] = [];
            let projectName: string | undefined;
            try {
                const project = await req.services
                    .getProjectService()
                    .getProject(projectUuid, req.account!);
                projectName = project.name;
            } catch {
                // Best-effort project name lookup for pattern matching.
            }
            try {
                const explores = await req.services
                    .getProjectService()
                    .getAllExploresSummary(req.account!, projectUuid, false);
                exploreNames = explores
                    .filter((e) => !('errors' in e))
                    .map((e) => e.name);
            } catch {
                // Best-effort explore listing for explore matching.
            }

            const results = req.services.getAgentBiService().getProjectPresets({
                exploreNames,
                projectName,
                projectUuid,
            });
            res.json({
                status: 'ok',
                results,
            });
        } catch (error) {
            next(error);
        }
    },
);

agentBiRouter.get(
    '/projects/:projectUuid/schemas',
    allowApiKeyAuthentication,
    isAuthenticated,
    async (req, res, next) => {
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

            const schemas = new Set<string>();
            try {
                const sqlResult = await req.services
                    .getProjectService()
                    .runSqlQuery(
                        req.user!,
                        projectUuid,
                        "SELECT schema_name FROM information_schema.schemata WHERE schema_name NOT IN ('pg_catalog', 'information_schema', 'pg_toast') AND schema_name NOT LIKE 'pg_temp_%' ORDER BY schema_name",
                        {
                            kind: 'connection',
                            warehouseConnectionUuid: null,
                        },
                    );
                for (const row of sqlResult.rows ?? []) {
                    const name =
                        typeof row.schema_name === 'string'
                            ? row.schema_name.trim()
                            : '';
                    if (name.length > 0) {
                        schemas.add(name);
                    }
                }
            } catch {
                // Fallback to catalog database/schema names if information_schema query fails.
            }

            if (schemas.size === 0) {
                const catalog = await req.services
                    .getProjectService()
                    .getCatalog(req.user!, projectUuid);
                for (const dbOrTable of Object.values(catalog)) {
                    for (const table of Object.values(
                        dbOrTable as Record<string, { schemaName?: unknown }>,
                    )) {
                        const schemaName = table?.schemaName;
                        if (
                            typeof schemaName === 'string' &&
                            schemaName.trim().length > 0
                        ) {
                            schemas.add(schemaName.trim());
                        }
                    }
                }
            }

            res.json({
                status: 'ok',
                results: Array.from(schemas).sort(),
            });
        } catch (error) {
            next(error);
        }
    },
);

// Health gate for the isolated analytics-agent extension. Authentication
// runs first so unauthenticated callers get 401 before flag evaluation.
agentBiRouter.get(
    '/health',
    allowApiKeyAuthentication,
    isAuthenticated,
    async (req, res, next) => {
        try {
            const { enabled } = await req.services.getFeatureFlagService().get({
                user: req.user!,
                featureFlagId: FeatureFlags.AgentBi,
            });
            if (!enabled) {
                throw new NotFoundError('Not found');
            }
            res.json({ status: 'ok', results: { enabled: true } });
        } catch (error) {
            next(error);
        }
    },
);

// Preflight surface for the isolated analytics-agent extension. Auth runs
// first so unauthenticated callers get 401 before flag evaluation; the
// resolved principal and its effective capabilities are per user, and the
// response carries no tokens, secrets or ability internals.
agentBiRouter.get(
    '/preflight',
    allowApiKeyAuthentication,
    isAuthenticated,
    async (req, res, next) => {
        try {
            const { enabled } = await req.services.getFeatureFlagService().get({
                user: req.user!,
                featureFlagId: FeatureFlags.AgentBi,
            });
            if (!enabled) {
                throw new NotFoundError('Not found');
            }
            const principal = resolvePreflightPrincipal(req);
            res.json({
                status: 'ok',
                results: {
                    principal: {
                        userUuid: principal.userUuid,
                        organizationUuid: principal.organizationUuid,
                        authType: principal.authType,
                        userAttributesHash: principal.userAttributesHash,
                        cacheKey: principal.cacheKey,
                    },
                    capabilities: listPreflightCapabilityNames(principal),
                    verdicts: evaluatePreflightCapabilities(principal),
                },
            });
        } catch (error) {
            next(error);
        }
    },
);

export default agentBiRouter;
