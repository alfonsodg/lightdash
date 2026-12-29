import {
    defaultCapabilityToggles,
    type AgentCapabilityToggles,
    type AgentPersonaStore,
    type ExternalMcpRuntimeConfig,
    type GovernanceStore,
    type OrchestratorAttachment,
    type OrchestratorKnowledgeDoc,
    type OrchestratorVerifiedAnswer,
    type VerifiedAnswerStore,
    type Wave3Store,
    type Wave4Store,
} from '@lightdash/agent-bi';

export interface TurnBootstrapStores {
    governanceStore: Pick<GovernanceStore, 'getOrgSettings'>;
    personaStore: Pick<AgentPersonaStore, 'get' | 'getDefault'>;
    verifiedAnswerStore: Pick<VerifiedAnswerStore, 'search'>;
    wave3Store: Pick<Wave3Store, 'findRelevantKnowledgeDocs' | 'listMemories'>;
    wave4Store: Pick<
        Wave4Store,
        'listEnabledExternalMcps' | 'listThreadAttachments'
    >;
}

export interface TurnBootstrapInput {
    catalogQuery: string;
    organizationUuid: string;
    personaUuid?: string;
    projectUuid: string;
    threadUuid: string;
    userUuid: string;
}

export interface TurnBootstrap {
    activePersona: {
        allowedExplores: string[];
        instructions: string;
        name: string;
    } | null;
    attachments: OrchestratorAttachment[];
    autoMemoryEnabled: boolean;
    capabilityToggles: AgentCapabilityToggles;
    externalMcpConfigs: ExternalMcpRuntimeConfig[];
    knowledgeDocs: OrchestratorKnowledgeDoc[];
    memories: string[];
    orgDefaultModel: string | null;
    verifiedAnswers: OrchestratorVerifiedAnswer[];
}

const settle = async <T>(work: () => Promise<T>, fallback: T): Promise<T> => {
    try {
        return await work();
    } catch {
        return fallback;
    }
};

/**
 * Per-turn context lookups for a thread turn (#29). They are independent, so
 * they run concurrently; the org settings are read once and feed both the
 * capability toggles and the auto-memory switch. Every lookup is best effort,
 * as before: a failure keeps that part at its default. The Wave 3/4 lookups
 * succeed or fall back together, as they did when they shared one try block.
 */
export const loadTurnBootstrap = async (
    stores: TurnBootstrapStores,
    input: TurnBootstrapInput,
): Promise<TurnBootstrap> => {
    const [persona, verified, orgSettings, wave] = await Promise.all([
        settle(
            () =>
                input.personaUuid
                    ? stores.personaStore.get(
                          input.projectUuid,
                          input.personaUuid,
                      )
                    : stores.personaStore.getDefault(input.projectUuid),
            null,
        ),
        settle(
            () =>
                stores.verifiedAnswerStore.search(
                    input.projectUuid,
                    input.catalogQuery,
                    3,
                ),
            [],
        ),
        settle(
            () => stores.governanceStore.getOrgSettings(input.organizationUuid),
            null,
        ),
        settle(
            () =>
                Promise.all([
                    stores.wave3Store.listMemories(
                        input.projectUuid,
                        input.userUuid,
                    ),
                    stores.wave3Store.findRelevantKnowledgeDocs(
                        input.projectUuid,
                        input.catalogQuery,
                        4,
                    ),
                    stores.wave4Store.listThreadAttachments(
                        input.projectUuid,
                        input.threadUuid,
                    ),
                    stores.wave4Store.listEnabledExternalMcps(
                        input.projectUuid,
                    ),
                ]),
            null,
        ),
    ]);
    const [memories, docs, attachments, mcpConfigs] = wave ?? [[], [], [], []];
    return {
        activePersona: persona
            ? {
                  allowedExplores: persona.allowedExplores,
                  instructions: persona.instructions,
                  name: persona.name,
              }
            : null,
        attachments: attachments.map((att) => ({
            extractedText: att.extractedText,
            filename: att.filename,
        })),
        autoMemoryEnabled: orgSettings?.capabilityToggles.auto_memory !== false,
        capabilityToggles: {
            ...defaultCapabilityToggles(),
            ...(orgSettings?.capabilityToggles ?? {}),
        },
        externalMcpConfigs: mcpConfigs,
        knowledgeDocs: docs.map((doc) => ({
            content: doc.content,
            title: doc.title,
        })),
        memories: memories.map((item) => item.content),
        orgDefaultModel: orgSettings?.defaultModel ?? null,
        verifiedAnswers: verified.map((hit) => ({
            answerSummary: hit.answerSummary,
            compiledSql: hit.compiledSql,
            exploreName: hit.exploreName,
            question: hit.question,
        })),
    };
};
