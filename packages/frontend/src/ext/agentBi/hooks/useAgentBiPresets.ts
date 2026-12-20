import { useEffect, useState } from 'react';
import { fetchProjectPresets, type AgentBiExternalPreset } from '../api';

type PresetsResult = {
    preset: AgentBiExternalPreset | null;
    presets: AgentBiExternalPreset[];
};

const presetsCache = new Map<string, PresetsResult>();
const presetsInFlight = new Map<string, Promise<PresetsResult>>();

const loadPresetsOnce = async (projectUuid: string): Promise<PresetsResult> => {
    const cached = presetsCache.get(projectUuid);
    if (cached) return cached;
    const inflight = presetsInFlight.get(projectUuid);
    if (inflight) return inflight;
    const promise = fetchProjectPresets(projectUuid)
        .then((res) => {
            presetsCache.set(projectUuid, res);
            return res;
        })
        .catch(() => ({ preset: null, presets: [] }))
        .finally(() => {
            presetsInFlight.delete(projectUuid);
        });
    presetsInFlight.set(projectUuid, promise);
    return promise;
};

/**
 * Loads optional external Agent BI view presets configured via AGENT_BI_PRESETS_PATH
 * for the active Lightdash project. Returns null preset cleanly when none is configured.
 */
export const useAgentBiPresets = (projectUuid: string) => {
    const [data, setData] = useState<PresetsResult>(
        () => presetsCache.get(projectUuid) ?? { preset: null, presets: [] },
    );
    const [isLoading, setIsLoading] = useState(
        () => projectUuid.length > 0 && !presetsCache.has(projectUuid),
    );

    useEffect(() => {
        if (!projectUuid) {
            setIsLoading(false);
            return;
        }
        const cached = presetsCache.get(projectUuid);
        if (cached) {
            setData(cached);
            setIsLoading(false);
            return;
        }
        let cancelled = false;
        setIsLoading(true);
        void loadPresetsOnce(projectUuid).then((res) => {
            if (!cancelled) {
                setData(res);
                setIsLoading(false);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [projectUuid]);

    return {
        isLoading,
        preset: data.preset,
        presets: data.presets,
    };
};
