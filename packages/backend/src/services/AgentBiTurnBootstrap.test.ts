// Turn bootstrap (#29): org settings are read once per turn and the persona,
// verified answers, settings and Wave 3/4 lookups start together.
import { describe, expect, it, vi } from 'vitest';
import {
    loadTurnBootstrap,
    type TurnBootstrapStores,
} from './AgentBiTurnBootstrap';

const ORG = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const THREAD = '44444444-4444-4444-8444-444444444444';
const USER = '33333333-3333-4333-8333-333333333333';

const input = {
    catalogQuery: 'How many orders?',
    organizationUuid: ORG,
    projectUuid: PROJECT,
    threadUuid: THREAD,
    userUuid: USER,
};

const deferred = <T>() => {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>((done) => {
        resolve = done;
    });
    return { promise, resolve };
};

const makeStores = (
    overrides: Partial<{
        getOrgSettings: () => Promise<unknown>;
        getDefault: () => Promise<unknown>;
        search: () => Promise<unknown>;
    }> = {},
) => {
    const stores = {
        governanceStore: {
            getOrgSettings: vi.fn(
                overrides.getOrgSettings ??
                    (async () => ({
                        capabilityToggles: {
                            auto_memory: false,
                            raw_sql: true,
                        },
                        defaultModel: 'org-model',
                    })),
            ),
        },
        personaStore: {
            get: vi.fn(async () => null),
            getDefault: vi.fn(
                overrides.getDefault ??
                    (async () => ({
                        allowedExplores: ['orders'],
                        instructions: 'Be brief.',
                        name: 'Analyst',
                    })),
            ),
        },
        verifiedAnswerStore: {
            search: vi.fn(
                overrides.search ??
                    (async () => [
                        {
                            answerSummary: '42 orders',
                            compiledSql: 'SELECT 42',
                            exploreName: 'orders',
                            question: 'How many orders?',
                        },
                    ]),
            ),
        },
        wave3Store: {
            findRelevantKnowledgeDocs: vi.fn(async () => [
                { content: 'Orders exclude tests.', title: 'Glossary' },
            ]),
            listMemories: vi.fn(async () => [{ content: 'Use UTC.' }]),
        },
        wave4Store: {
            listEnabledExternalMcps: vi.fn(async () => []),
            listThreadAttachments: vi.fn(async () => [
                { extractedText: 'a,b', filename: 'a.csv' },
            ]),
        },
    };
    return stores as typeof stores & TurnBootstrapStores;
};

describe('loadTurnBootstrap', () => {
    it('reads org settings once and applies toggles, model and auto memory', async () => {
        const stores = makeStores();

        const bootstrap = await loadTurnBootstrap(stores, input);

        expect(stores.governanceStore.getOrgSettings).toHaveBeenCalledTimes(1);
        expect(stores.governanceStore.getOrgSettings).toHaveBeenCalledWith(ORG);
        expect(bootstrap.orgDefaultModel).toBe('org-model');
        expect(bootstrap.autoMemoryEnabled).toBe(false);
        expect(bootstrap.capabilityToggles.raw_sql).toBe(true);
        expect(bootstrap.activePersona).toEqual({
            allowedExplores: ['orders'],
            instructions: 'Be brief.',
            name: 'Analyst',
        });
        expect(bootstrap.verifiedAnswers).toHaveLength(1);
        expect(bootstrap.memories).toEqual(['Use UTC.']);
        expect(bootstrap.knowledgeDocs).toEqual([
            { content: 'Orders exclude tests.', title: 'Glossary' },
        ]);
        expect(bootstrap.attachments).toEqual([
            { extractedText: 'a,b', filename: 'a.csv' },
        ]);
    });

    it('starts every lookup before any of them finishes', async () => {
        const settings = deferred<null>();
        const persona = deferred<null>();
        const answers = deferred<never[]>();
        const stores = makeStores({
            getDefault: () => persona.promise,
            getOrgSettings: () => settings.promise,
            search: () => answers.promise,
        });

        const pending = loadTurnBootstrap(stores, input);
        await Promise.resolve();

        expect(stores.personaStore.getDefault).toHaveBeenCalledTimes(1);
        expect(stores.verifiedAnswerStore.search).toHaveBeenCalledTimes(1);
        expect(stores.governanceStore.getOrgSettings).toHaveBeenCalledTimes(1);
        expect(stores.wave3Store.listMemories).toHaveBeenCalledTimes(1);
        expect(stores.wave4Store.listThreadAttachments).toHaveBeenCalledTimes(
            1,
        );

        settings.resolve(null);
        persona.resolve(null);
        answers.resolve([]);
        const bootstrap = await pending;
        expect(bootstrap.autoMemoryEnabled).toBe(true);
        expect(bootstrap.orgDefaultModel).toBeNull();
    });

    it('uses the requested persona instead of the default one', async () => {
        const stores = makeStores();

        await loadTurnBootstrap(stores, { ...input, personaUuid: 'p-1' });

        expect(stores.personaStore.get).toHaveBeenCalledWith(PROJECT, 'p-1');
        expect(stores.personaStore.getDefault).not.toHaveBeenCalled();
    });

    it('keeps the other lookups when one of them fails', async () => {
        const stores = makeStores({
            getDefault: async () => {
                throw new Error('missing table');
            },
            getOrgSettings: async () => {
                throw new Error('timeout');
            },
        });

        const bootstrap = await loadTurnBootstrap(stores, input);

        expect(bootstrap.activePersona).toBeNull();
        expect(bootstrap.autoMemoryEnabled).toBe(true);
        expect(bootstrap.orgDefaultModel).toBeNull();
        expect(bootstrap.verifiedAnswers).toHaveLength(1);
        expect(bootstrap.memories).toEqual(['Use UTC.']);
    });
});
