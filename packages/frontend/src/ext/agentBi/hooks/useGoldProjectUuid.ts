import { useEffect, useMemo, useState } from 'react';
import { useProjectExplores } from './useProjectExplores';

type OrgProjectSummary = {
    name?: string;
    projectUuid?: string;
};

let orgProjectsCache: OrgProjectSummary[] | null = null;
let orgProjectsInFlight: Promise<OrgProjectSummary[]> | null = null;

async function fetchOrgProjectsOnce(): Promise<OrgProjectSummary[]> {
    if (orgProjectsCache) return orgProjectsCache;
    if (orgProjectsInFlight) return orgProjectsInFlight;
    orgProjectsInFlight = (async () => {
        try {
            const res = await fetch('/api/v1/org/projects');
            if (!res.ok) return [];
            const json = (await res.json()) as {
                results?: OrgProjectSummary[];
            };
            const list = Array.isArray(json.results) ? json.results : [];
            orgProjectsCache = list;
            return list;
        } catch {
            return [];
        } finally {
            orgProjectsInFlight = null;
        }
    })();
    return orgProjectsInFlight;
}

/**
 * Resolves the ClickHouse bi_gold project UUID so Agent BI views always query
 * Gold (fct_tareo) even when opened from another project route.
 */
export const useGoldProjectUuid = (
    projectUuid: string,
    overrideProjectUuid?: string,
) => {
    const { data: currentExplores, isLoading: loadingCurrent } =
        useProjectExplores(projectUuid);
    const currentHasGold = useMemo(
        () => (currentExplores ?? []).some((e) => /^fct_tareo$/i.test(e.name)),
        [currentExplores],
    );

    const needsLookup =
        !overrideProjectUuid?.trim() &&
        !loadingCurrent &&
        !currentHasGold &&
        projectUuid.length > 0;

    const [orgProjects, setOrgProjects] = useState<OrgProjectSummary[]>(
        () => orgProjectsCache ?? [],
    );
    const [loadingOrg, setLoadingOrg] = useState(false);

    useEffect(() => {
        if (!needsLookup || orgProjectsCache) return;
        let cancelled = false;
        setLoadingOrg(true);
        void fetchOrgProjectsOnce()
            .then((list) => {
                if (!cancelled) setOrgProjects(list);
            })
            .finally(() => {
                if (!cancelled) setLoadingOrg(false);
            });
        return () => {
            cancelled = true;
        };
    }, [needsLookup]);

    const resolvedProjectUuid = useMemo(() => {
        if (overrideProjectUuid?.trim()) return overrideProjectUuid.trim();
        if (currentHasGold) return projectUuid;
        const goldCandidate = orgProjects.find(
            (p) => p.projectUuid && /gold|clickhouse/i.test(p.name ?? ''),
        );
        return goldCandidate?.projectUuid ?? projectUuid;
    }, [currentHasGold, orgProjects, overrideProjectUuid, projectUuid]);

    const { data: resolvedExplores, isLoading: loadingResolved } =
        useProjectExplores(resolvedProjectUuid);

    const hasGold = useMemo(
        () => (resolvedExplores ?? []).some((e) => /^fct_tareo$/i.test(e.name)),
        [resolvedExplores],
    );

    return {
        explores: resolvedExplores ?? currentExplores ?? [],
        goldProjectUuid: resolvedProjectUuid,
        hasGold,
        isLoading:
            loadingCurrent ||
            (needsLookup && loadingOrg) ||
            (resolvedProjectUuid !== projectUuid && loadingResolved),
    };
};
