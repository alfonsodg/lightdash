import type { CatalogVisibility } from '@lightdash/agent-bi';

export interface TurnCatalogSnapshot {
    exploreNames: string[];
    fingerprint: string;
}

/**
 * Catalog visibility for one chat turn (one request). The account, its
 * abilities and its user attributes are fixed for the request, so the
 * visibility can only change when the compiled explores change. Each call
 * reads the cheap catalog snapshot; explore permissions are resolved again
 * only when its fingerprint changes (#29). Callers still compare successive
 * results with assertCatalogVisibilityUnchanged.
 *
 * `loadVisibleFields` returns the fields the caller may see in an explore,
 * or undefined when the caller may not see the explore at all.
 */
export const createTurnCatalogVisibility = ({
    getSnapshot,
    loadVisibleFields,
}: {
    getSnapshot: () => Promise<TurnCatalogSnapshot>;
    loadVisibleFields: (
        exploreName: string,
    ) => Promise<ReadonlySet<string> | undefined>;
}): (() => Promise<CatalogVisibility>) => {
    let resolved: {
        fingerprint: string;
        visibility: Promise<CatalogVisibility>;
    } | null = null;

    const resolve = async (
        exploreNames: string[],
    ): Promise<CatalogVisibility> => {
        const entries = await Promise.all(
            exploreNames.map(
                async (exploreName) =>
                    [
                        exploreName,
                        await loadVisibleFields(exploreName),
                    ] as const,
            ),
        );
        const allowedExplores = new Set<string>();
        const allowedFieldsByExplore = new Map<string, ReadonlySet<string>>();
        for (const [exploreName, fields] of entries) {
            if (fields !== undefined) {
                allowedExplores.add(exploreName);
                allowedFieldsByExplore.set(exploreName, fields);
            }
        }
        return { allowedExplores, allowedFieldsByExplore };
    };

    return async () => {
        const snapshot = await getSnapshot();
        if (
            resolved !== null &&
            resolved.fingerprint === snapshot.fingerprint
        ) {
            return resolved.visibility;
        }
        const visibility = resolve(snapshot.exploreNames);
        const current = { fingerprint: snapshot.fingerprint, visibility };
        resolved = current;
        visibility.catch(() => {
            if (resolved === current) {
                resolved = null;
            }
        });
        return visibility;
    };
};
