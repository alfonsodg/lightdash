import { useEffect, useMemo, useState } from 'react';
import { useAgentBiPresets } from './useAgentBiPresets';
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
 * Resolves the target analytics project UUID and active preset explore for
 * Agent BI views. Uses external project presets when configured and falls back
 * transparently to the active Lightdash project without hardcoded tenant names.
 */
export const useGoldProjectUuid = (
    projectUuid: string,
    overrideProjectUuid?: string,
) => {
    const {
        isLoading: loadingPresets,
        preset,
        presets,
    } = useAgentBiPresets(projectUuid);
    const activePreset = preset ?? presets[0] ?? null;
    const targetExplore =
        activePreset?.matchExplore ??
        activePreset?.detallado?.exploreName ??
        '';
    const namePattern = activePreset?.matchProjectNamePattern ?? '';

    const { data: currentExplores, isLoading: loadingCurrent } =
        useProjectExplores(projectUuid);
    const currentHasTarget = useMemo(() => {
        if (!targetExplore) return false;
        return (currentExplores ?? []).some(
            (e) => e.name.toLowerCase() === targetExplore.toLowerCase(),
        );
    }, [currentExplores, targetExplore]);

    const needsLookup =
        !overrideProjectUuid?.trim() &&
        !loadingCurrent &&
        !loadingPresets &&
        !currentHasTarget &&
        namePattern.length > 0 &&
        projectUuid.length > 0;

    const [orgProjects, setOrgProjects] = useState<OrgProjectSummary[]>(
        () => orgProjectsCache ?? [],
    );
    const [orgLookupDone, setOrgLookupDone] = useState(
        () => orgProjectsCache !== null,
    );

    useEffect(() => {
        if (!needsLookup || orgProjectsCache !== null) return;
        let cancelled = false;
        void fetchOrgProjectsOnce()
            .then((list) => {
                if (!cancelled) setOrgProjects(list);
            })
            .finally(() => {
                if (!cancelled) setOrgLookupDone(true);
            });
        return () => {
            cancelled = true;
        };
    }, [needsLookup]);

    const waitingForOrgLookup = needsLookup && !orgLookupDone;

    const resolvedProjectUuid = useMemo(() => {
        if (overrideProjectUuid?.trim()) return overrideProjectUuid.trim();
        if (currentHasTarget || !namePattern) return projectUuid;
        try {
            const regex = new RegExp(namePattern, 'i');
            const candidate = orgProjects.find(
                (p) => p.projectUuid && regex.test(p.name ?? ''),
            );
            return candidate?.projectUuid ?? projectUuid;
        } catch {
            return projectUuid;
        }
    }, [
        currentHasTarget,
        namePattern,
        orgProjects,
        overrideProjectUuid,
        projectUuid,
    ]);

    const { data: resolvedExplores, isLoading: loadingResolved } =
        useProjectExplores(waitingForOrgLookup ? '' : resolvedProjectUuid);

    const hasGold = useMemo(() => {
        if (!targetExplore) return false;
        return (resolvedExplores ?? []).some(
            (e) => e.name.toLowerCase() === targetExplore.toLowerCase(),
        );
    }, [resolvedExplores, targetExplore]);

    const isResolving =
        loadingCurrent ||
        loadingPresets ||
        waitingForOrgLookup ||
        (resolvedProjectUuid !== projectUuid && loadingResolved);

    return {
        explores: resolvedExplores ?? [],
        goldProjectUuid: resolvedProjectUuid,
        hasGold,
        isLoading: isResolving,
        preset: activePreset,
    };
};
