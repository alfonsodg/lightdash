// Catalog index sync gate (#29): the agent_ext.catalog_index sync runs when
// the compiled explores change, not on every catalog visibility check.
import { describe, expect, it, vi } from 'vitest';
import type { AgentBiModel } from '../models/AgentBiModel';
import { createAgentBiCatalogIndexGate } from './AgentBiCatalogIndex';

const PROJECT = '22222222-2222-4222-8222-222222222222';

const setup = (
    options: {
        fingerprint?: () => string | Error;
        names?: string[];
    } = {},
) => {
    const queries: string[] = [];
    let fingerprint = options.fingerprint ?? (() => 'fp-1');
    const agentBiModel = {
        query: async (text: string) => {
            queries.push(text);
            if (text.includes('FROM cached_explore')) {
                const value = fingerprint();
                if (value instanceof Error) throw value;
                return { rows: [{ fingerprint: value }] };
            }
            if (text.includes('SELECT DISTINCT explore_name')) {
                return {
                    rows: (options.names ?? ['orders']).map((name) => ({
                        explore_name: name,
                    })),
                };
            }
            return { rows: [] };
        },
    } as unknown as AgentBiModel;
    const findExploresFromCache = vi.fn(async () => ({}));
    let clock = 1_000;
    const gate = createAgentBiCatalogIndexGate({
        agentBiModel,
        maxAgeMs: 60_000,
        now: () => clock,
        projectModel: { findExploresFromCache },
    });
    return {
        advance: (ms: number) => {
            clock += ms;
        },
        findExploresFromCache,
        gate,
        queries,
        setFingerprint: (next: () => string | Error) => {
            fingerprint = next;
        },
    };
};

describe('createAgentBiCatalogIndexGate', () => {
    it('syncs once and reuses the snapshot while the explores are unchanged', async () => {
        const { findExploresFromCache, gate } = setup();

        const first = await gate.snapshot(PROJECT);
        const second = await gate.snapshot(PROJECT);
        const third = await gate.snapshot(PROJECT);

        expect(findExploresFromCache).toHaveBeenCalledTimes(1);
        expect(first).toEqual({
            exploreNames: ['orders'],
            fingerprint: 'fp-1',
        });
        expect(second).toEqual(first);
        expect(third).toEqual(first);
    });

    it('syncs again when a compile changes the cached explores', async () => {
        const { findExploresFromCache, gate, setFingerprint } = setup();

        await gate.snapshot(PROJECT);
        setFingerprint(() => 'fp-2');
        const next = await gate.snapshot(PROJECT);

        expect(findExploresFromCache).toHaveBeenCalledTimes(2);
        expect(next.fingerprint).toBe('fp-2');
    });

    it('syncs again after the maximum age even without a change', async () => {
        const { advance, findExploresFromCache, gate } = setup();

        await gate.snapshot(PROJECT);
        advance(60_001);
        await gate.snapshot(PROJECT);

        expect(findExploresFromCache).toHaveBeenCalledTimes(2);
    });

    it('shares one sync between concurrent callers', async () => {
        const { findExploresFromCache, gate } = setup();

        await Promise.all([
            gate.snapshot(PROJECT),
            gate.snapshot(PROJECT),
            gate.snapshot(PROJECT),
        ]);

        expect(findExploresFromCache).toHaveBeenCalledTimes(1);
    });

    it('falls back to syncing on every call when the fingerprint cannot be read', async () => {
        const { findExploresFromCache, gate } = setup({
            fingerprint: () => new Error('permission denied'),
        });

        const first = await gate.snapshot(PROJECT);
        const second = await gate.snapshot(PROJECT);

        expect(findExploresFromCache).toHaveBeenCalledTimes(2);
        expect(first.exploreNames).toEqual(['orders']);
        expect(second.fingerprint).not.toBe(first.fingerprint);
    });
});
