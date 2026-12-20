import { subject } from '@casl/ability';
import {
    computeNextRunAt,
    createAgentPersonaStore,
    createContentFetchClient,
    createDiscoveryFetchClient,
    createExportFetchClient,
    createGovernanceStore,
    createLightdashV2Client,
    createOpenAiChatClient,
    createSkillStore,
    createThreadStore,
    createToolCatalog,
    createVerifiedAnswerStore,
    createViewConfigStore,
    createWave3EvalStore,
    createWave3Store,
    createWave4Store,
    defaultCapabilityToggles,
    defaultExportPollConfig,
    distillMemoriesFromMessages,
    getAgentBiConfig,
    isCronDue,
    loadAgentBiConfig,
    loadExternalPresets,
    loadExternalSkills,
    recordAuditEvent,
    requestApproval,
    resolveAgentPrincipal,
    resolveApproval,
    runAgentTurn,
    searchCatalogDocuments,
    selectPresetForProject,
    type AgentPersonaStore,
    type AgentPrincipal,
    type ApprovalRequest,
    type AuditQueryClient,
    type CatalogDocument,
    type CatalogFieldSearcher,
    type CatalogVisibility,
    type ContentSqlApproval,
    type ContentValidators,
    type EvalResultRecord,
    type EvalRunRecord,
    type ExternalPreset,
    type ExternalToolBinding,
    type GovernanceStore,
    type LlmChatClient,
    type McpServerDeps,
    type MemoryRecord,
    type OrchestratorAttachment,
    type OrchestratorEvent,
    type OrchestratorKnowledgeDoc,
    type OrchestratorOutcome,
    type RawSqlGuardrails,
    type ResearchRunRecord,
    type RuntimeOverrides,
    type RuntimePinnedContext,
    type ScheduledSummaryRecord,
    type SkillStore,
    type ThreadAttachmentRecord,
    type ThreadStore,
    type VerifiedAnswerStore,
    type ViewConfigStore,
    type Wave3EvalStore,
    type Wave3Store,
    type Wave4Store,
} from '@lightdash/agent-bi';
import {
    ForbiddenError,
    NotFoundError,
    type Account,
    type SessionUser,
} from '@lightdash/common';
import type { Request } from 'express';
import type { AgentBiModel } from '../models/AgentBiModel';
import type { ProjectModel } from '../models/ProjectModel/ProjectModel';
import { syncAgentBiCatalogIndex } from './AgentBiCatalogIndex';
import {
    assertApprovedResumeContext,
    createContentValidators,
    createSpaceAccessVerifier,
    createSqlProvenanceResolvers,
    dryRunRenderer,
    toCatalogDocument,
    toOrchestratorSkills,
    toThreadHistory,
} from './AgentBiServiceHelpers';
import { BaseService } from './BaseService';
import {
    distillThreadMemoriesHelper,
    executeDeepResearchHelper,
    executeEvalSuiteHelper,
    probeExternalMcpHelper,
    triggerScheduledSummaryHelper,
} from './wave3ServiceHelpers';
import {
    discoverExternalMcpToolBindings,
    dispatchScheduledDelivery,
    parseThreadAttachmentUpload,
} from './wave4ServiceHelpers';

export class AgentBiService extends BaseService {
    private readonly agentBiModel: AgentBiModel;

    private readonly projectModel: Pick<
        ProjectModel,
        'get' | 'findExploresFromCache'
    >;

    private readonly siteUrl: string;

    private readonly validators: ContentValidators;

    private readonly catalogDocsCache = new Map<
        string,
        { docs: CatalogDocument[]; expiresAt: number }
    >();

    private readonly turnResponseCache = new Map<
        string,
        {
            events: OrchestratorEvent[];
            text: string | null;
            usage: { completionTokens: number; promptTokens: number };
            expiresAt: number;
        }
    >();

    constructor({
        agentBiModel,
        projectModel,
        siteUrl,
    }: {
        agentBiModel: AgentBiModel;
        projectModel: Pick<ProjectModel, 'get' | 'findExploresFromCache'>;
        siteUrl: string;
    }) {
        super();
        this.agentBiModel = agentBiModel;
        this.projectModel = projectModel;
        this.siteUrl = siteUrl.replace(/\/+$/, '');
        this.validators = createContentValidators();
    }

    buildMcpServerDeps(req: Request): McpServerDeps {
        const headers: Record<string, string> = {};
        const { authorization } = req.headers;
        if (typeof authorization === 'string' && authorization.length > 0) {
            headers.Authorization = authorization;
        }
        return this.buildToolDeps(headers);
    }

    buildToolDeps(headers: Record<string, string>): McpServerDeps {
        const auditClient: AuditQueryClient = {
            query: async (text, params) =>
                this.agentBiModel.query(text, params),
        };
        const catalogSearch: CatalogFieldSearcher = {
            search: async (query, visibility, limit, projectUuid) => {
                const { catalogIndexLimit } = getAgentBiConfig();
                const { rows } = await this.agentBiModel.query(
                    'SELECT project_uuid, resource_type, resource_uuid, content, explore_name, table_name, field_name, field_kind FROM agent_ext.catalog_index WHERE project_uuid = $1 LIMIT $2',
                    [projectUuid, catalogIndexLimit],
                );
                const hits = searchCatalogDocuments(
                    rows.map(toCatalogDocument),
                    query,
                    visibility,
                );
                return typeof limit === 'number'
                    ? hits.slice(0, Math.max(0, limit))
                    : hits;
            },
        };
        const queryClient = createLightdashV2Client({
            baseUrl: this.siteUrl,
            headers,
        });
        const rawSql: RawSqlGuardrails = { readOnlyEnforced: false };
        const sqlApproval: ContentSqlApproval = { readOnlyEnforced: false };
        const { resolveChartSql, resolveDashboardSqlCharts } =
            createSqlProvenanceResolvers(this.agentBiModel);
        const verifySpaceAccess = createSpaceAccessVerifier(this.agentBiModel);
        return {
            auditClient,
            catalogSearch,
            contentFetch: createContentFetchClient({
                baseUrl: this.siteUrl,
                headers,
            }),
            discoveryFetch: createDiscoveryFetchClient({
                baseUrl: this.siteUrl,
                headers,
            }),
            exportFetch: createExportFetchClient({
                baseUrl: this.siteUrl,
                headers,
            }),
            fieldValuesClient: {
                executeFieldValueSearch: queryClient.executeFieldValueSearch,
                pollQueryToReady: queryClient.pollQueryToReady,
            },
            policyContext: { toggles: defaultCapabilityToggles() },
            poll: defaultExportPollConfig(),
            queryClient,
            rawSql,
            renderer: dryRunRenderer,
            resolveChartSql,
            resolveDashboardSqlCharts,
            sqlApproval,
            validators: this.validators,
            verifySpaceAccess,
        };
    }

    getThreadStore(): ThreadStore {
        return createThreadStore({
            query: (text, params) => this.agentBiModel.query(text, params),
        });
    }

    getSkillStore(): SkillStore {
        return createSkillStore({
            query: (text, params) => this.agentBiModel.query(text, params),
        });
    }

    /** Returns the PostgreSQL repository for agent_ext view configs, templates, and favorites. */
    getViewConfigStore(): ViewConfigStore {
        return createViewConfigStore({
            query: (text, params) => this.agentBiModel.query(text, params),
        });
    }

    /** Returns the PostgreSQL repository for Verified Answers / Golden SQL (#8). */
    getVerifiedAnswerStore(): VerifiedAnswerStore {
        return createVerifiedAnswerStore({
            query: (text, params) => this.agentBiModel.query(text, params),
        });
    }

    /** Returns the PostgreSQL repository for Multi-Agent Personas (#9). */
    getAgentPersonaStore(): AgentPersonaStore {
        return createAgentPersonaStore({
            query: (text, params) => this.agentBiModel.query(text, params),
        });
    }

    /** Returns the PostgreSQL repository for thread shares, usage, audit, and org settings (#10). */
    getGovernanceStore(): GovernanceStore {
        return createGovernanceStore({
            query: (text, params) => this.agentBiModel.query(text, params),
        });
    }

    /** Returns the PostgreSQL repository for evaluation suites, prompts, and runs (#11). */
    getWave3EvalStore(): Wave3EvalStore {
        return createWave3EvalStore({
            query: (text, params) => this.agentBiModel.query(text, params),
        });
    }

    /** Returns the PostgreSQL repository for memories, docs, deep research, schedules, and external MCPs (#11). */
    getWave3Store(): Wave3Store {
        return createWave3Store({
            query: (text, params) => this.agentBiModel.query(text, params),
        });
    }

    /** Returns the PostgreSQL repository for Wave 4 thread attachments, delivery state, and MCP auth (#12-#15). */
    getWave4Store(): Wave4Store {
        return createWave4Store({
            query: (text, params) => this.agentBiModel.query(text, params),
        });
    }

    /** Validates and stores an uploaded file attachment for a project thread (#15). */
    async createThreadAttachment(input: {
        contentBase64: string;
        filename: string;
        mimeType: string;
        organizationUuid: string;
        projectUuid: string;
        threadUuid: string;
        uploadedBy: string;
    }): Promise<ThreadAttachmentRecord> {
        const parsed = parseThreadAttachmentUpload(input);
        return this.getWave4Store().createThreadAttachment({
            extractedText: parsed.extractedText,
            filename: input.filename,
            mimeType: input.mimeType,
            organizationUuid: input.organizationUuid,
            projectUuid: input.projectUuid,
            sizeBytes: parsed.sizeBytes,
            threadUuid: input.threadUuid,
            uploadedBy: input.uploadedBy,
        });
    }

    /** Checks whether the caller holds editor+ permissions on the target project. */
    async canEditProjectWorkspace(
        account: Account | SessionUser,
        projectUuid: string,
    ): Promise<boolean> {
        const project = await this.getProjectOrThrow(projectUuid);
        const ability = this.createAuditedAbility(account);
        return (
            ability.can(
                'manage',
                subject('SavedChart', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                }),
            ) ||
            ability.can(
                'update',
                subject('Project', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                }),
            )
        );
    }

    /** Requires admin permissions on the project or organization for governance settings and audit inspection. */
    async requireProjectAdmin(
        account: Account | SessionUser,
        projectUuid: string,
    ): Promise<{ organizationUuid: string }> {
        const project = await this.getProjectOrThrow(projectUuid);
        const ability = this.createAuditedAbility(account);
        const allowed =
            ability.can(
                'manage',
                subject('Project', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                }),
            ) ||
            ability.can(
                'manage',
                subject('Organization', {
                    organizationUuid: project.organizationUuid,
                }),
            );
        if (!allowed) {
            throw new ForbiddenError();
        }
        return { organizationUuid: project.organizationUuid };
    }

    /** Requires editor+ permissions on the target project. */
    async requireProjectEditor(
        account: Account | SessionUser,
        projectUuid: string,
    ): Promise<{ organizationUuid: string }> {
        const project = await this.getProjectOrThrow(projectUuid);
        const canEdit = await this.canEditProjectWorkspace(
            account,
            projectUuid,
        );
        if (!canEdit) {
            throw new ForbiddenError();
        }
        return { organizationUuid: project.organizationUuid };
    }

    /** Appends an audit trail entry into agent_ext.audit_logs for workspace mutations. */
    async recordWorkspaceAudit(input: {
        action: string;
        actorUuid: string;
        metadata?: Record<string, unknown>;
        organizationUuid: string;
        projectUuid: string;
    }): Promise<void> {
        const auditClient: AuditQueryClient = {
            query: (text, params) => this.agentBiModel.query(text, params),
        };
        await recordAuditEvent(auditClient, {
            capability: 'workspace_config',
            input: input.metadata ?? {},
            principal: {
                organizationUuid: input.organizationUuid,
                userUuid: input.actorUuid,
            },
            projectUuid: input.projectUuid,
            tool: input.action,
            verdict: 'allow',
        });
    }

    private async getProjectOrThrow(projectUuid: string) {
        return this.projectModel.get(projectUuid);
    }

    async requireProjectViewer(
        account: Account | SessionUser,
        projectUuid: string,
    ): Promise<{ organizationUuid: string }> {
        const project = await this.getProjectOrThrow(projectUuid);
        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                'view',
                subject('Project', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        return { organizationUuid: project.organizationUuid };
    }

    async requireSkillsEditor(
        account: Account | SessionUser,
        projectUuid: string,
    ): Promise<{ organizationUuid: string }> {
        const project = await this.getProjectOrThrow(projectUuid);
        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                'manage',
                subject('AiAgentSkill', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        return { organizationUuid: project.organizationUuid };
    }

    async requireSkillsViewer(
        account: Account | SessionUser,
        projectUuid: string,
    ): Promise<{ organizationUuid: string }> {
        const project = await this.getProjectOrThrow(projectUuid);
        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                'view',
                subject('AiAgentSkill', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        return { organizationUuid: project.organizationUuid };
    }

    async requireThreadCreator(
        account: Account | SessionUser,
        projectUuid: string,
    ): Promise<{ organizationUuid: string }> {
        const project = await this.getProjectOrThrow(projectUuid);
        const ability = this.createAuditedAbility(account);
        const canCreate = ability.can(
            'create',
            subject('AiAgentThread', {
                organizationUuid: project.organizationUuid,
                projectUuid,
            }),
        );
        if (!canCreate) {
            throw new ForbiddenError();
        }
        return { organizationUuid: project.organizationUuid };
    }

    isProjectAuditor(
        account: Account | SessionUser,
        organizationUuid: string,
        projectUuid: string,
    ): boolean {
        const ability = this.createAuditedAbility(account);
        return ability.can(
            'manage',
            subject('AiAgentThread', { organizationUuid, projectUuid }),
        );
    }

    async searchCatalogForProject(
        projectUuid: string,
        query: string,
        limit = getAgentBiConfig().catalogSearchLimit,
        visibility: CatalogVisibility = { allowedExplores: new Set() },
    ): Promise<CatalogDocument[]> {
        const { catalogIndexLimit } = getAgentBiConfig();
        const cacheKey = `${projectUuid}::${catalogIndexLimit}`;
        const cached = this.catalogDocsCache.get(cacheKey);
        let documents: CatalogDocument[];
        if (cached && cached.expiresAt > Date.now()) {
            documents = cached.docs;
        } else {
            const { rows } = await this.agentBiModel.query(
                'SELECT project_uuid, resource_type, resource_uuid, content, explore_name, table_name, field_name, field_kind FROM agent_ext.catalog_index WHERE project_uuid = $1 LIMIT $2',
                [projectUuid, catalogIndexLimit],
            );
            documents = rows
                .map(toCatalogDocument)
                .filter((document) => document.fieldKind !== null);
            if (documents.length > 0) {
                this.catalogDocsCache.set(cacheKey, {
                    docs: documents,
                    expiresAt: Date.now() + 5 * 60 * 1000,
                });
            }
        }
        return searchCatalogDocuments(documents, query, visibility, {
            limit,
        }).map((hit) => hit.document);
    }

    async getCatalogExploreNames(projectUuid: string): Promise<string[]> {
        await syncAgentBiCatalogIndex({
            agentBiModel: this.agentBiModel,
            projectModel: this.projectModel,
            projectUuid,
        });
        const { rows } = await this.agentBiModel.query(
            'SELECT DISTINCT explore_name FROM agent_ext.catalog_index WHERE project_uuid = $1 AND explore_name <> $2 ORDER BY explore_name',
            [projectUuid, ''],
        );
        return rows
            .map((row) => row.explore_name)
            .filter((name): name is string => typeof name === 'string');
    }

    buildLlmClient(): LlmChatClient {
        const config = loadAgentBiConfig(process.env);
        return createOpenAiChatClient({
            apiKey: config.llmApiKey ?? '',
            baseUrl: config.llmEndpoint ?? '',
            model: config.model,
            timeoutMs: config.llmTimeoutMs,
        });
    }

    async runThreadTurn(input: {
        access: {
            organizationUuid: string;
            requesterUuid: string;
            isOrgAdmin?: boolean;
        };
        authorizeContext?: () => Promise<void>;
        headers?: Record<string, string>;
        getCatalogVisibility?: () => Promise<CatalogVisibility>;
        llm?: LlmChatClient;
        maxTurns?: number;
        model?: string;
        onEvent: (event: OrchestratorEvent) => void;
        pinnedContext?: RuntimePinnedContext | null;
        principal: AgentPrincipal;
        projectUuid: string;
        resumeApproved?: { approvalUuid: string; input: unknown; tool: string };
        runtimeOverrides?: RuntimeOverrides | null;
        signal?: AbortSignal;
        threadUuid: string;
        userText?: string;
    }): Promise<OrchestratorOutcome & { threadUuid: string }> {
        const access = {
            isOrgAdmin: input.access.isOrgAdmin ?? false,
            organizationUuid: input.access.organizationUuid,
            requesterUuid: input.access.requesterUuid,
        };
        await input.authorizeContext?.();
        const store = this.getThreadStore();
        const thread = await store.getThread(input.threadUuid, access);
        if (thread === null || thread.projectUuid !== input.projectUuid) {
            throw new ForbiddenError();
        }
        const context =
            input.pinnedContext == null && input.runtimeOverrides == null
                ? null
                : {
                      pinnedContext: input.pinnedContext ?? null,
                      runtimeOverrides: input.runtimeOverrides ?? null,
                  };
        if (input.resumeApproved !== undefined) {
            await assertApprovedResumeContext(
                store,
                access,
                thread.threadUuid,
                input.resumeApproved,
                context,
            );
        }
        if (input.userText !== undefined && input.userText !== '') {
            await store.createMessage(
                {
                    content: input.userText,
                    role: 'user',
                    threadUuid: thread.threadUuid,
                },
                access,
            );
        }
        const normalizedUserText = (input.userText ?? '')
            .trim()
            .toLowerCase()
            .replace(/\s+/g, ' ');
        const canUseTurnCache =
            input.resumeApproved === undefined &&
            input.llm === undefined &&
            normalizedUserText.length > 0;
        const turnCacheKey = canUseTurnCache
            ? [
                  input.projectUuid,
                  input.principal.userUuid,
                  input.pinnedContext?.kind ?? '',
                  input.pinnedContext?.slug ?? '',
                  JSON.stringify(input.runtimeOverrides ?? null),
                  normalizedUserText,
              ].join('::')
            : null;
        if (turnCacheKey !== null) {
            const cachedTurn = this.turnResponseCache.get(turnCacheKey);
            if (cachedTurn && cachedTurn.expiresAt > Date.now()) {
                await input.getCatalogVisibility?.();
                let savedMessageUuid: string | undefined;
                if (cachedTurn.text !== null) {
                    const cachedArtifacts = cachedTurn.events
                        .filter((e) => e.type === 'chart_artifact')
                        .map((e) => e.preview)
                        .filter((p) => p !== undefined);
                    const saved = await store.createMessage(
                        {
                            content: cachedTurn.text,
                            metadata:
                                cachedArtifacts.length > 0
                                    ? { artifacts: cachedArtifacts }
                                    : {},
                            role: 'assistant',
                            threadUuid: thread.threadUuid,
                        },
                        access,
                    );
                    savedMessageUuid = saved.messageUuid;
                }
                for (const ev of cachedTurn.events) {
                    if (ev.type === 'done' && savedMessageUuid !== undefined) {
                        input.onEvent({ ...ev, messageUuid: savedMessageUuid });
                    } else {
                        input.onEvent(ev);
                    }
                }
                return {
                    status: 'completed',
                    text: cachedTurn.text,
                    usage: cachedTurn.usage,
                    threadUuid: thread.threadUuid,
                };
            }
        }

        const history = toThreadHistory(
            await store.listMessages(thread.threadUuid, access),
        );
        const skillStore = this.getSkillStore();
        const dbSkills = toOrchestratorSkills(
            await skillStore.listSkills({ projectUuid: input.projectUuid }),
        );
        const {
            catalogSearchLimit,
            model: configuredModel,
            skillsPath,
        } = getAgentBiConfig();
        const fileSkills = loadExternalSkills(skillsPath);
        const dbSkillSlugs = new Set(dbSkills.map((s) => s.slug));
        const skills = [
            ...dbSkills,
            ...fileSkills.filter((s) => !dbSkillSlugs.has(s.slug)),
        ];
        const catalogQuery =
            input.userText ??
            (input.resumeApproved === undefined
                ? ''
                : JSON.stringify(input.resumeApproved.input ?? null));
        let activePersona: {
            allowedExplores: string[];
            instructions: string;
            name: string;
        } | null = null;
        let matchedVerifiedAnswers: Array<{
            answerSummary: string;
            compiledSql: string | null;
            exploreName: string | null;
            question: string;
        }> = [];
        let effectiveToggles = defaultCapabilityToggles();
        let orgDefaultModel: string | null = null;
        let injectedMemories: string[] = [];
        let injectedKnowledgeDocs: OrchestratorKnowledgeDoc[] = [];
        let injectedAttachments: OrchestratorAttachment[] = [];
        let externalTools: ExternalToolBinding[] = [];
        let autoMemoryEnabled = true;
        if (input.llm === undefined) {
            try {
                const personaStore = this.getAgentPersonaStore();
                const found = input.runtimeOverrides?.personaUuid
                    ? await personaStore.get(
                          input.projectUuid,
                          input.runtimeOverrides.personaUuid,
                      )
                    : await personaStore.getDefault(input.projectUuid);
                if (found) {
                    activePersona = {
                        allowedExplores: found.allowedExplores,
                        instructions: found.instructions,
                        name: found.name,
                    };
                }
            } catch {
                // Best-effort persona lookup (table may not exist in older schemas).
            }
            try {
                const hits = await this.getVerifiedAnswerStore().search(
                    input.projectUuid,
                    catalogQuery,
                    3,
                );
                matchedVerifiedAnswers = hits.map((h) => ({
                    answerSummary: h.answerSummary,
                    compiledSql: h.compiledSql,
                    exploreName: h.exploreName,
                    question: h.question,
                }));
            } catch {
                // Best-effort verified answers retrieval.
            }
            try {
                const orgCfg = await this.getGovernanceStore().getOrgSettings(
                    access.organizationUuid,
                );
                if (orgCfg) {
                    effectiveToggles = {
                        ...effectiveToggles,
                        ...orgCfg.capabilityToggles,
                    };
                    orgDefaultModel = orgCfg.defaultModel;
                }
            } catch {
                // Best-effort org governance settings lookup.
            }
            try {
                const orgCfg = await this.getGovernanceStore().getOrgSettings(
                    access.organizationUuid,
                );
                if (orgCfg && orgCfg.capabilityToggles.auto_memory === false) {
                    autoMemoryEnabled = false;
                }
            } catch {
                // Keep default auto_memory=true.
            }
            try {
                const wave3 = this.getWave3Store();
                const wave4 = this.getWave4Store();
                const [mems, docs, attachments, mcpConfigs] = await Promise.all(
                    [
                        wave3.listMemories(
                            input.projectUuid,
                            input.principal.userUuid,
                        ),
                        wave3.findRelevantKnowledgeDocs(
                            input.projectUuid,
                            catalogQuery,
                            4,
                        ),
                        wave4.listThreadAttachments(
                            input.projectUuid,
                            thread.threadUuid,
                        ),
                        wave4.listEnabledExternalMcps(input.projectUuid),
                    ],
                );
                injectedMemories = mems.map((item) => item.content);
                injectedKnowledgeDocs = docs.map((doc) => ({
                    content: doc.content,
                    title: doc.title,
                }));
                injectedAttachments = attachments.map((att) => ({
                    extractedText: att.extractedText,
                    filename: att.filename,
                }));
                if (mcpConfigs.length > 0) {
                    externalTools = await discoverExternalMcpToolBindings(
                        mcpConfigs,
                        async (serverName, remoteTool) => {
                            await this.recordWorkspaceAudit({
                                action: 'external_mcp.call',
                                actorUuid: input.principal.userUuid,
                                metadata: { remoteTool, serverName },
                                organizationUuid: access.organizationUuid,
                                projectUuid: input.projectUuid,
                            });
                        },
                    );
                }
            } catch {
                // Best-effort Wave 3/4 memory, knowledge, attachment & external MCP binding.
            }
        }
        const personaScopeSet =
            activePersona && activePersona.allowedExplores.length > 0
                ? new Set(activePersona.allowedExplores)
                : null;
        const { getCatalogVisibility } = input;
        const effectiveCatalogLimit = Math.min(catalogSearchLimit, 4);
        let cachedMatches: CatalogDocument[] | null = null;
        let cachedVisibilityKey: string | null = null;
        const getCatalogContext = getCatalogVisibility
            ? async () => {
                  const rawVisibility = await getCatalogVisibility();
                  const visibility: CatalogVisibility =
                      personaScopeSet !== null
                          ? {
                                ...rawVisibility,
                                allowedExplores: new Set(
                                    Array.from(
                                        rawVisibility.allowedExplores,
                                    ).filter((e) => personaScopeSet.has(e)),
                                ),
                            }
                          : rawVisibility;
                  const visKey = Array.from(visibility.allowedExplores)
                      .sort()
                      .join('|');
                  if (
                      cachedMatches !== null &&
                      cachedVisibilityKey === visKey
                  ) {
                      return { catalogMatches: cachedMatches, visibility };
                  }
                  cachedMatches = await this.searchCatalogForProject(
                      input.projectUuid,
                      catalogQuery,
                      effectiveCatalogLimit,
                      visibility,
                  );
                  cachedVisibilityKey = visKey;
                  return {
                      catalogMatches: cachedMatches,
                      visibility,
                  };
              }
            : undefined;
        const catalogMatches = getCatalogContext
            ? []
            : await this.searchCatalogForProject(
                  input.projectUuid,
                  catalogQuery,
                  catalogSearchLimit,
                  { allowedExplores: new Set() },
              );
        const catalog = createToolCatalog(
            this.buildToolDeps(input.headers ?? {}),
        );
        const recordedEvents: OrchestratorEvent[] = [];
        const toolSteps: Array<{
            durationMs?: number;
            error?: string;
            id: string;
            ok?: boolean;
            tool: string;
        }> = [];
        const persistedArtifacts: unknown[] = [];
        const thinkingChunks: string[] = [];
        let deferredDoneEvent: Extract<
            OrchestratorEvent,
            { type: 'done' }
        > | null = null;
        const outcome = await runAgentTurn({
            approvals: {
                requestApproval: (tool, toolInput) =>
                    requestApproval(store, {
                        access,
                        context,
                        input: toolInput,
                        threadUuid: thread.threadUuid,
                        tool,
                    }).then((approval) => ({
                        approvalUuid: approval.approvalUuid,
                    })),
            },
            attachments: injectedAttachments,
            authorizeContext: input.authorizeContext,
            catalogMatches,
            externalTools,
            history,
            knowledgeDocs: injectedKnowledgeDocs,
            llm: input.llm ?? this.buildLlmClient(),
            maxTurns: input.maxTurns,
            memories: injectedMemories,
            model: input.model ?? orgDefaultModel ?? configuredModel ?? '',
            persona: activePersona
                ? {
                      instructions: activePersona.instructions,
                      name: activePersona.name,
                  }
                : null,
            pinnedContext: input.pinnedContext ?? null,
            policyToggles: effectiveToggles,
            principal: input.principal,
            projectUuid: input.projectUuid,
            resumeApproved: input.resumeApproved ?? null,
            runtimeOverrides: input.runtimeOverrides ?? null,
            signal: input.signal,
            skills,
            tools: {
                execute: (tool, toolInput, principal, options) =>
                    catalog.execute(tool, toolInput, principal, options),
            },
            getCatalogContext,
            userText: input.userText ?? '',
            verifiedAnswers: matchedVerifiedAnswers,
            onEvent: (event) => {
                if (event.type === 'tool_call') {
                    toolSteps.push({ id: event.id, tool: event.tool });
                } else if (event.type === 'tool_result') {
                    const step = toolSteps.find((s) => s.id === event.id);
                    if (step) {
                        step.ok = event.ok;
                        step.durationMs = event.durationMs;
                        step.error = event.error;
                    }
                } else if (event.type === 'thinking_delta') {
                    thinkingChunks.push(event.text);
                } else if (
                    event.type === 'chart_artifact' &&
                    event.preview !== undefined
                ) {
                    persistedArtifacts.push(event.preview);
                }
                if (
                    turnCacheKey !== null &&
                    (event.type === 'chart_artifact' ||
                        event.type === 'text_delta' ||
                        event.type === 'done')
                ) {
                    recordedEvents.push(event);
                }
                if (event.type === 'done') {
                    deferredDoneEvent = event;
                    return;
                }
                input.onEvent(event);
            },
        });
        let savedMessageUuid: string | undefined;
        if (outcome.status === 'completed' && outcome.text !== null) {
            if (turnCacheKey !== null) {
                if (this.turnResponseCache.size >= 100) {
                    const firstKey = this.turnResponseCache.keys().next().value;
                    if (firstKey !== undefined) {
                        this.turnResponseCache.delete(firstKey);
                    }
                }
                this.turnResponseCache.set(turnCacheKey, {
                    events: recordedEvents,
                    text: outcome.text,
                    usage: outcome.usage,
                    expiresAt: Date.now() + 5 * 60 * 1000,
                });
            }
            const turnMetadata: Record<string, unknown> = {};
            if (persistedArtifacts.length > 0) {
                turnMetadata.artifacts = persistedArtifacts;
            }
            if (toolSteps.length > 0) {
                turnMetadata.toolSteps = toolSteps;
            }
            if (thinkingChunks.length > 0) {
                turnMetadata.thinking = thinkingChunks.join('');
            }
            const savedMessage = await store.createMessage(
                {
                    content: outcome.text,
                    metadata: turnMetadata,
                    role: 'assistant',
                    threadUuid: thread.threadUuid,
                },
                access,
            );
            savedMessageUuid = savedMessage.messageUuid;
            if (
                input.llm === undefined &&
                (outcome.usage.promptTokens > 0 ||
                    outcome.usage.completionTokens > 0)
            ) {
                await this.getGovernanceStore()
                    .recordUsage({
                        completionTokens: outcome.usage.completionTokens,
                        model:
                            input.model ??
                            orgDefaultModel ??
                            configuredModel ??
                            'default',
                        organizationUuid: access.organizationUuid,
                        projectUuid: input.projectUuid,
                        promptTokens: outcome.usage.promptTokens,
                        threadUuid: thread.threadUuid,
                        userUuid: input.principal.userUuid,
                    })
                    .catch(() => {
                        // Best-effort token usage logging.
                    });
                if (autoMemoryEnabled && input.userText) {
                    const existingSet = new Set(
                        injectedMemories.map((m) => m.trim().toLowerCase()),
                    );
                    void distillMemoriesFromMessages(
                        this.buildLlmClient(),
                        input.model ??
                            orgDefaultModel ??
                            configuredModel ??
                            'default',
                        [
                            { content: input.userText, role: 'user' },
                            { content: outcome.text, role: 'assistant' },
                        ],
                    )
                        .then(async (facts) => {
                            const wave3 = this.getWave3Store();
                            for (const fact of facts) {
                                const normalized = fact.trim().toLowerCase();
                                if (!existingSet.has(normalized)) {
                                    existingSet.add(normalized);
                                    // eslint-disable-next-line no-await-in-loop
                                    await wave3.createMemory({
                                        content: fact,
                                        organizationUuid:
                                            access.organizationUuid,
                                        projectUuid: input.projectUuid,
                                        scope: 'user',
                                        sourceThreadUuid: thread.threadUuid,
                                        userUuid: input.principal.userUuid,
                                    });
                                }
                            }
                        })
                        .catch(() => {
                            // Best-effort post-turn background distillation.
                        });
                }
            }
        }
        if (deferredDoneEvent !== null) {
            const donePayload: Extract<OrchestratorEvent, { type: 'done' }> =
                savedMessageUuid !== undefined
                    ? {
                          ...(deferredDoneEvent as Extract<
                              OrchestratorEvent,
                              { type: 'done' }
                          >),
                          messageUuid: savedMessageUuid,
                      }
                    : deferredDoneEvent;
            input.onEvent(donePayload);
        }
        return { ...outcome, threadUuid: thread.threadUuid };
    }

    async resolveThreadApproval(
        account: Account | SessionUser,
        principal: AgentPrincipal,
        projectUuid: string,
        threadUuid: string,
        approvalUuid: string,
        decision: 'approved' | 'rejected',
    ): Promise<ApprovalRequest> {
        const { organizationUuid } = await this.requireProjectViewer(
            account,
            projectUuid,
        );
        const access = {
            isOrgAdmin: this.isProjectAuditor(
                account,
                organizationUuid,
                projectUuid,
            ),
            organizationUuid,
            requesterUuid: principal.userUuid,
        };
        const store = this.getThreadStore();
        const thread = await store.getThread(threadUuid, access);
        if (thread === null || thread.projectUuid !== projectUuid) {
            throw new NotFoundError('Thread was not found.');
        }
        return resolveApproval(store, {
            access,
            approvalUuid,
            decision,
        });
    }

    /**
     * Resolves optional external view/domain presets (`AGENT_BI_PRESETS_PATH`)
     * matched to the requested Lightdash project.
     */
    // eslint-disable-next-line class-methods-use-this
    getProjectPresets(context: {
        exploreNames: string[];
        projectName?: string;
        projectUuid: string;
    }): { preset: ExternalPreset | null; presets: ExternalPreset[] } {
        const file = loadExternalPresets(getAgentBiConfig().presetsPath);
        if (!file) {
            return { preset: null, presets: [] };
        }
        return {
            preset: selectPresetForProject(file, context),
            presets: file.presets,
        };
    }

    private async resolveEffectiveModel(projectUuid: string): Promise<string> {
        const configured = getAgentBiConfig().model ?? '';
        try {
            const project = await this.getProjectOrThrow(projectUuid);
            const orgCfg = await this.getGovernanceStore().getOrgSettings(
                project.organizationUuid,
            );
            return orgCfg?.defaultModel ?? configured;
        } catch {
            return configured;
        }
    }

    /** Executes an eval suite with Lightdash tools and grades each result via LLM-as-judge (#11). */
    async runEvalSuite(input: {
        account: Account | SessionUser;
        actorUuid: string;
        evalUuid: string;
        headers?: Record<string, string>;
        organizationUuid: string;
        projectUuid: string;
    }): Promise<{ results: EvalResultRecord[]; run: EvalRunRecord }> {
        const llm = this.buildLlmClient();
        const model = await this.resolveEffectiveModel(input.projectUuid);
        await this.requireProjectEditor(input.account, input.projectUuid);
        const ability = this.createAuditedAbility(input.account);
        const principal = resolveAgentPrincipal({
            ability: {
                can: (action: string, subj: string) =>
                    ability.can(action as never, subj as never),
            },
            authType: 'session',
            organizationUuid: input.organizationUuid,
            userUuid: input.actorUuid,
        });
        const catalog = createToolCatalog(
            this.buildToolDeps(input.headers ?? {}),
        );

        const result = await executeEvalSuiteHelper({
            createdBy: input.actorUuid,
            evalStore: this.getWave3EvalStore(),
            evalUuid: input.evalUuid,
            llm,
            model,
            projectUuid: input.projectUuid,
            runPrompt: async (promptText) => {
                const catalogMatches = await this.searchCatalogForProject(
                    input.projectUuid,
                    promptText,
                    4,
                    { allowedExplores: new Set() },
                );
                let capturedSql: string | null = null;
                const turnOutcome = await runAgentTurn({
                    approvals: null,
                    catalogMatches,
                    llm,
                    maxTurns: 4,
                    model,
                    onEvent: (event) => {
                        if (
                            event.type === 'chart_artifact' &&
                            event.preview?.compiledSql
                        ) {
                            capturedSql = event.preview.compiledSql;
                        }
                    },
                    policyToggles: defaultCapabilityToggles(),
                    principal,
                    projectUuid: input.projectUuid,
                    skills: [],
                    tools: {
                        execute: (tool, toolInput, toolPrincipal, options) =>
                            catalog.execute(
                                tool,
                                toolInput,
                                toolPrincipal,
                                options,
                            ),
                    },
                    userText: promptText,
                });
                return {
                    actualSql: capturedSql,
                    answer: turnOutcome.text ?? '',
                };
            },
        });
        await this.recordWorkspaceAudit({
            action: 'eval.run',
            actorUuid: input.actorUuid,
            metadata: {
                evalUuid: input.evalUuid,
                runUuid: result.run.runUuid,
            },
            organizationUuid: input.organizationUuid,
            projectUuid: input.projectUuid,
        });
        return result;
    }

    /** Distills durable cross-thread facts from a conversation transcript (#11). */
    async distillThreadMemories(input: {
        organizationUuid: string;
        projectUuid: string;
        threadUuid: string;
        userUuid: string;
    }): Promise<MemoryRecord[]> {
        const model = await this.resolveEffectiveModel(input.projectUuid);
        return distillThreadMemoriesHelper({
            llm: this.buildLlmClient(),
            model,
            organizationUuid: input.organizationUuid,
            projectUuid: input.projectUuid,
            threadQueryClient: {
                query: (text, params) => this.agentBiModel.query(text, params),
            },
            threadUuid: input.threadUuid,
            userUuid: input.userUuid,
            wave3Store: this.getWave3Store(),
        });
    }

    /** Runs a bounded multi-angle deep research workflow with live metric queries (#11, #15). */
    async runDeepResearch(input: {
        account?: Account | SessionUser;
        createdBy: string;
        headers?: Record<string, string>;
        organizationUuid: string;
        projectUuid: string;
        question: string;
    }): Promise<ResearchRunRecord> {
        const llm = this.buildLlmClient();
        const model = await this.resolveEffectiveModel(input.projectUuid);
        const liveCatalog = input.account
            ? createToolCatalog(this.buildToolDeps(input.headers ?? {}))
            : null;
        const ability = input.account
            ? this.createAuditedAbility(input.account)
            : null;
        const researchPrincipal =
            ability !== null
                ? resolveAgentPrincipal({
                      ability: {
                          can: (action: string, subj: string) =>
                              ability.can(action as never, subj as never),
                      },
                      authType: 'session',
                      organizationUuid: input.organizationUuid,
                      userUuid: input.createdBy,
                  })
                : null;

        const run = await executeDeepResearchHelper({
            createdBy: input.createdBy,
            gatherAngleEvidence: async (angle) => {
                const docs = await this.searchCatalogForProject(
                    input.projectUuid,
                    angle,
                    4,
                    { allowedExplores: new Set() },
                );
                if (liveCatalog && researchPrincipal) {
                    try {
                        const turn = await runAgentTurn({
                            approvals: null,
                            catalogMatches: docs,
                            llm,
                            maxTurns: 3,
                            model,
                            onEvent: () => {},
                            policyToggles: defaultCapabilityToggles(),
                            principal: researchPrincipal,
                            projectUuid: input.projectUuid,
                            skills: [],
                            tools: {
                                execute: (
                                    tool,
                                    toolInput,
                                    toolPrincipal,
                                    opts,
                                ) =>
                                    liveCatalog.execute(
                                        tool,
                                        toolInput,
                                        toolPrincipal,
                                        opts,
                                    ),
                            },
                            userText: `Query read-only metrics to answer concisely with concrete numbers: ${angle}`,
                        });
                        if (turn.text && turn.text.trim().length > 0) {
                            return turn.text.trim();
                        }
                    } catch {
                        // Fall back cleanly to indexed catalog context.
                    }
                }
                if (docs.length === 0) {
                    return 'No matching catalog metrics indexed for this angle.';
                }
                return docs
                    .map(
                        (doc) =>
                            `- ${doc.exploreName ?? 'explore'}.${doc.fieldName ?? doc.tableName ?? 'field'}: ${doc.content.slice(0, 180)}`,
                    )
                    .join('\n');
            },
            llm,
            model,
            organizationUuid: input.organizationUuid,
            projectUuid: input.projectUuid,
            question: input.question,
            wave3Store: this.getWave3Store(),
        });
        await this.recordWorkspaceAudit({
            action: 'research.run',
            actorUuid: input.createdBy,
            metadata: { researchUuid: run.researchUuid },
            organizationUuid: input.organizationUuid,
            projectUuid: input.projectUuid,
        });
        return run;
    }

    /** Triggers a scheduled AI summary (live query + outbound Webhook/Slack dispatch, #11, #13). */
    async triggerScheduledSummary(input: {
        account?: Account | SessionUser;
        actorUuid: string;
        headers?: Record<string, string>;
        projectUuid: string;
        summaryUuid: string;
    }): Promise<ScheduledSummaryRecord> {
        const llm = this.buildLlmClient();
        const model = await this.resolveEffectiveModel(input.projectUuid);
        const project = await this.getProjectOrThrow(input.projectUuid);
        const wave4 = this.getWave4Store();
        const target = await wave4.getScheduledDeliveryTarget(
            input.projectUuid,
            input.summaryUuid,
        );
        const liveCatalog = input.account
            ? createToolCatalog(this.buildToolDeps(input.headers ?? {}))
            : null;
        const ability = input.account
            ? this.createAuditedAbility(input.account)
            : null;
        const runPrincipal =
            ability !== null
                ? resolveAgentPrincipal({
                      ability: {
                          can: (action: string, subj: string) =>
                              ability.can(action as never, subj as never),
                      },
                      authType: 'session',
                      organizationUuid: project.organizationUuid,
                      userUuid: input.actorUuid,
                  })
                : null;

        const updated = await triggerScheduledSummaryHelper({
            llm,
            model,
            projectUuid: input.projectUuid,
            runSummaryPrompt: async (promptText) => {
                const docs = await this.searchCatalogForProject(
                    input.projectUuid,
                    promptText,
                    4,
                    { allowedExplores: new Set() },
                );
                if (liveCatalog && runPrincipal) {
                    try {
                        const turn = await runAgentTurn({
                            approvals: null,
                            catalogMatches: docs,
                            llm,
                            maxTurns: 3,
                            model,
                            onEvent: () => {},
                            policyToggles: defaultCapabilityToggles(),
                            principal: runPrincipal,
                            projectUuid: input.projectUuid,
                            skills: [],
                            tools: {
                                execute: (
                                    tool,
                                    toolInput,
                                    toolPrincipal,
                                    opts,
                                ) =>
                                    liveCatalog.execute(
                                        tool,
                                        toolInput,
                                        toolPrincipal,
                                        opts,
                                    ),
                            },
                            userText: promptText,
                        });
                        if (turn.text && turn.text.trim().length > 0) {
                            return turn.text.trim();
                        }
                    } catch {
                        // Fall back cleanly to catalog summary.
                    }
                }
                const contextText = docs
                    .map(
                        (doc) =>
                            `- ${doc.exploreName ?? ''}.${doc.fieldName ?? ''}: ${doc.content.slice(0, 160)}`,
                    )
                    .join('\n');
                const resp = await llm.complete({
                    messages: [
                        {
                            content:
                                'Produce a concise executive summary digest for the scheduled BI brief using the available context.',
                            role: 'system',
                        },
                        {
                            content: `Prompt: ${promptText}\n\nCatalog context:\n${contextText || 'None indexed.'}`,
                            role: 'user',
                        },
                    ],
                    model,
                    tools: [],
                });
                return resp.content ?? '';
            },
            summaryUuid: input.summaryUuid,
            wave3Store: this.getWave3Store(),
        });
        if (target) {
            const delivery = await dispatchScheduledDelivery(
                target,
                updated.lastSummary ?? '',
            );
            const nextRun = computeNextRunAt(target.cron, new Date());
            await wave4.recordScheduledDeliveryStatus({
                deliveryStatus: delivery.deliveryStatus,
                lastDeliveryError: delivery.lastDeliveryError,
                nextRunAt: nextRun.toISOString(),
                projectUuid: input.projectUuid,
                summaryUuid: input.summaryUuid,
            });
        }
        await this.recordWorkspaceAudit({
            action: 'schedule.run',
            actorUuid: input.actorUuid,
            metadata: { summaryUuid: input.summaryUuid },
            organizationUuid: project.organizationUuid,
            projectUuid: input.projectUuid,
        });
        return updated;
    }

    /** Evaluates due cron schedules and dispatches digests idempotently (#13). */
    async runDueScheduledSummaries(now: Date = new Date()): Promise<number> {
        const wave4 = this.getWave4Store();
        const enabled = await wave4.listEnabledScheduledDeliveries();
        let executed = 0;
        for (const item of enabled) {
            if (isCronDue(item.cron, item.lastRunAt, now)) {
                try {
                    // Sequential to avoid thundering herd on warehouse/LLM.
                    // eslint-disable-next-line no-await-in-loop
                    await this.triggerScheduledSummary({
                        actorUuid: item.createdBy,
                        projectUuid: item.projectUuid,
                        summaryUuid: item.summaryUuid,
                    });
                    executed += 1;
                } catch {
                    // Logged inside individual trigger/delivery status.
                }
            }
        }
        return executed;
    }

    /** Handles an inbound signed Slack `app_mention` event via env-configured target (#16). */
    async handleSlackMentionEvent(input: {
        channel: string;
        text: string;
    }): Promise<void> {
        const projectUuid = process.env.AGENT_BI_SLACK_PROJECT_UUID;
        const userUuid = process.env.AGENT_BI_SLACK_USER_UUID;
        if (!projectUuid || !userUuid) {
            return;
        }
        const project = await this.getProjectOrThrow(projectUuid);
        const cleanQuestion = input.text.replace(/<@[^>]+>/g, '').trim();
        if (!cleanQuestion) return;

        const store = this.getThreadStore();
        const principal = resolveAgentPrincipal({
            ability: { can: (action: string) => action === 'view' },
            authType: 'session',
            organizationUuid: project.organizationUuid,
            userUuid,
        });
        const thread = await store.createThread({
            createdBy: userUuid,
            organizationUuid: project.organizationUuid,
            projectUuid,
            title: `Slack #${input.channel || 'general'}`,
        });
        const outcome = await this.runThreadTurn({
            access: {
                organizationUuid: project.organizationUuid,
                requesterUuid: userUuid,
            },
            onEvent: () => {},
            principal,
            projectUuid,
            threadUuid: thread.threadUuid,
            userText: cleanQuestion,
        });
        const botToken = process.env.AGENT_BI_SLACK_BOT_TOKEN;
        if (botToken && outcome.text && input.channel) {
            await fetch('https://slack.com/api/chat.postMessage', {
                body: JSON.stringify({
                    channel: input.channel,
                    text: outcome.text,
                }),
                headers: {
                    Authorization: `Bearer ${botToken}`,
                    'content-type': 'application/json',
                },
                method: 'POST',
            }).catch(() => undefined);
        }
    }

    /** Probes an outbound MCP server endpoint and lists exposed tools (#11). */
    async probeExternalMcpServer(input: {
        mcpUuid: string;
        projectUuid: string;
    }): Promise<{
        ok: boolean;
        server: unknown;
        status: string;
        tools: string[];
    }> {
        const probe = await probeExternalMcpHelper({
            mcpUuid: input.mcpUuid,
            projectUuid: input.projectUuid,
            wave3Store: this.getWave3Store(),
        });
        const servers = await this.getWave3Store().listExternalMcps(
            input.projectUuid,
        );
        const server =
            servers.find((item) => item.mcpUuid === input.mcpUuid) ?? null;
        return { ...probe, server };
    }
}
