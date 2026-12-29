// Per-turn catalog visibility (#29): explore permissions are resolved once per
// turn and again only when the compiled explores change.
import { describe, expect, it, vi } from 'vitest';
import { createTurnCatalogVisibility } from './agentBiCatalogVisibility';

describe('createTurnCatalogVisibility', () => {
    const setup = () => {
        let fingerprint = 'fp-1';
        const getSnapshot = vi.fn(async () => ({
            exploreNames: ['orders', 'private'],
            fingerprint,
        }));
        const loadVisibleFields = vi.fn(async (exploreName: string) =>
            exploreName === 'private'
                ? undefined
                : new Set(['orders.status', 'orders.revenue']),
        );
        const getVisibility = createTurnCatalogVisibility({
            getSnapshot,
            loadVisibleFields,
        });
        return {
            getSnapshot,
            getVisibility,
            loadVisibleFields,
            setFingerprint: (next: string) => {
                fingerprint = next;
            },
        };
    };

    it('keeps only the explores and fields the caller may see', async () => {
        const { getVisibility } = setup();

        const visibility = await getVisibility();

        expect(visibility.allowedExplores).toEqual(new Set(['orders']));
        expect(visibility.allowedFieldsByExplore?.get('orders')).toEqual(
            new Set(['orders.status', 'orders.revenue']),
        );
    });

    it('resolves explore permissions once for repeated checks in a turn', async () => {
        const { getSnapshot, getVisibility, loadVisibleFields } = setup();

        const first = await getVisibility();
        const again = await Promise.all([
            getVisibility(),
            getVisibility(),
            getVisibility(),
        ]);

        expect(loadVisibleFields).toHaveBeenCalledTimes(2);
        expect(getSnapshot).toHaveBeenCalledTimes(4);
        again.forEach((visibility) => expect(visibility).toBe(first));
    });

    it('resolves permissions again when the compiled explores change', async () => {
        const { getVisibility, loadVisibleFields, setFingerprint } = setup();

        await getVisibility();
        setFingerprint('fp-2');
        await getVisibility();

        expect(loadVisibleFields).toHaveBeenCalledTimes(4);
    });

    it('propagates unexpected explore errors', async () => {
        const getVisibility = createTurnCatalogVisibility({
            getSnapshot: async () => ({
                exploreNames: ['orders'],
                fingerprint: 'fp-1',
            }),
            loadVisibleFields: async () => {
                throw new Error('database unavailable');
            },
        });

        await expect(getVisibility()).rejects.toThrow('database unavailable');
    });
});
