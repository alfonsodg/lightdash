// Typed fetch wrappers for the agent-bi extension HTTP API.
// Base path: /api/ext/v1. All responses follow { status, results }.
type ExtResponse<T> = {
    results: T;
    status: string;
};

export interface AgentBiThread {
    createdAt: string;
    createdBy: string;
    organizationUuid: string;
    projectUuid: string;
    threadUuid: string;
    title: string;
    updatedAt: string;
}

export interface AgentBiMessage {
    content: string;
    createdAt: string;
    messageUuid: string;
    role: 'assistant' | 'system' | 'tool' | 'user';
    threadUuid: string;
}

export interface AgentBiSkill {
    createdAt: string;
    enabled: boolean;
    manifest: unknown;
    projectUuid: string;
    skillUuid: string;
    slug: string;
    updatedAt: string;
    version: string;
}

const base = '/api/ext/v1';

const parseBody = async <T>(response: Response): Promise<T> => {
    if (!response.ok) {
        let message = 'Request failed';
        try {
            const errorBody = (await response.json()) as {
                message?: string;
            };
            if (typeof errorBody.message === 'string') {
                message = errorBody.message;
            }
        } catch {
            message = 'Request failed';
        }
        throw new Error(message);
    }
    return response.json() as Promise<T>;
};

export const fetchAgentBiHealth = async (): Promise<boolean> => {
    const response = await fetch(`${base}/health`);
    if (!response.ok) {
        return false;
    }
    const body = (await response.json()) as ExtResponse<{ enabled: boolean }>;
    return body.results.enabled === true;
};

export const fetchThreads = async (
    projectUuid: string,
): Promise<AgentBiThread[]> => {
    const response = await fetch(`${base}/projects/${projectUuid}/threads`);
    const body = await parseBody<ExtResponse<AgentBiThread[]>>(response);
    return body.results;
};

export const fetchProjectSchemas = async (
    projectUuid: string,
): Promise<string[]> => {
    const response = await fetch(`${base}/projects/${projectUuid}/schemas`);
    const body = await parseBody<ExtResponse<string[]>>(response);
    return body.results;
};

export const createThread = async (
    projectUuid: string,
    title: string,
): Promise<AgentBiThread> => {
    const response = await fetch(`${base}/projects/${projectUuid}/threads`, {
        body: JSON.stringify({ title }),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
    });
    const body = await parseBody<ExtResponse<AgentBiThread>>(response);
    return body.results;
};

export const fetchMessages = async (
    projectUuid: string,
    threadUuid: string,
): Promise<AgentBiMessage[]> => {
    const response = await fetch(
        `${base}/projects/${projectUuid}/threads/${threadUuid}/messages`,
    );
    const body = await parseBody<ExtResponse<AgentBiMessage[]>>(response);
    return body.results;
};

export const fetchSkills = async (
    projectUuid: string,
): Promise<AgentBiSkill[]> => {
    const response = await fetch(`${base}/projects/${projectUuid}/skills`);
    const body = await parseBody<ExtResponse<AgentBiSkill[]>>(response);
    return body.results;
};

export const createSkill = async (
    projectUuid: string,
    input: { manifest: unknown; slug: string; version?: string },
): Promise<AgentBiSkill> => {
    const response = await fetch(`${base}/projects/${projectUuid}/skills`, {
        body: JSON.stringify(input),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
    });
    const body = await parseBody<ExtResponse<AgentBiSkill>>(response);
    return body.results;
};

export const deleteSkill = async (
    projectUuid: string,
    skillUuid: string,
): Promise<void> => {
    const response = await fetch(
        `${base}/projects/${projectUuid}/skills/${skillUuid}`,
        { method: 'DELETE' },
    );
    await parseBody<ExtResponse<{ skillUuid: string }>>(response);
};

export interface ExploreFieldSummary {
    id: string;
    label: string;
    table: string;
    type: string;
}

export interface AgentBiExploreSummary {
    baseTable: string;
    dimensions: ExploreFieldSummary[];
    label: string;
    metrics: ExploreFieldSummary[];
    name: string;
}

export const decideApproval = async (
    projectUuid: string,
    threadUuid: string,
    approvalUuid: string,
    decision: 'approved' | 'rejected',
): Promise<unknown> => {
    const response = await fetch(
        `${base}/projects/${projectUuid}/threads/${threadUuid}/approvals/${approvalUuid}`,
        {
            body: JSON.stringify({ decision }),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
        },
    );
    const body = await parseBody<ExtResponse<unknown>>(response);
    return body.results;
};

export const fetchProjectExplores = async (
    projectUuid: string,
): Promise<AgentBiExploreSummary[]> => {
    const response = await fetch(`${base}/projects/${projectUuid}/explores`);
    const body =
        await parseBody<ExtResponse<AgentBiExploreSummary[]>>(response);
    return body.results;
};

export const AGENT_BI_PREVIEW_MAX_ROWS = 100000;

export const fetchMetricPreview = async (
    projectUuid: string,
    input: {
        dimensions: string[];
        exploreName: string;
        limit?: number;
        metrics: string[];
    },
): Promise<unknown> => {
    const response = await fetch(
        `${base}/projects/${projectUuid}/metric-preview`,
        {
            body: JSON.stringify(input),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
        },
    );
    const body = await parseBody<ExtResponse<unknown>>(response);
    return body.results;
};

/**
 * Synthesizes speech audio (WAV) for an Agent BI assistant response via the backend TTS proxy.
 */
export const synthesizeAgentBiSpeech = async (
    projectUuid: string,
    text: string,
    signal?: AbortSignal,
): Promise<Blob> => {
    const response = await fetch(`${base}/projects/${projectUuid}/tts`, {
        body: JSON.stringify({ text }),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
        signal,
    });
    if (!response.ok) {
        const message = await response.text().catch(() => '');
        throw new Error(message || `TTS request failed (${response.status})`);
    }
    return response.blob();
};

export interface AgentBiPresetSelectorOption {
    label: string;
    value: string;
}

export interface AgentBiPresetBuilderSpec {
    chartType: 'bar' | 'stack' | 'line' | 'table' | 'kpi';
    metric: string;
    seriesBy: string;
    title: string;
    topN: number;
    xAxis: string;
}

export interface AgentBiPresetTemplateItem {
    author: string;
    badge: string;
    category: 'org' | 'area' | 'mine';
    description: string;
    favorites: number;
    forks: number;
    id: string;
    spec: AgentBiPresetBuilderSpec;
    tags: string[];
    title: string;
}

export interface AgentBiExternalPreset {
    detallado?: {
        classification: {
            adicionalKeywords: string;
            campamentoKeywords: string;
            indirectosKeywords: string;
            otrosKeywords: string;
            standByKeywords: string;
        };
        exploreName: string;
        fields: {
            cantidadHoras?: string;
            categoriaObrero: string;
            cuadrilla: string;
            disciplina: string;
            empleadosCount: string;
            faseFinal: string;
            faseOrigen: string;
            frente: string;
            partesCount: string;
            proyectoCode: string;
            proyectoName: string;
            registrosCount?: string;
            semana: string;
            totalHoras: string;
        };
        sourceProjectUuid?: string;
        thresholds: {
            minHhCuadrilla: number;
            refaseoCriticoPct: number;
            refaseoToleranciaPct: number;
            revisarAlertPct: number;
        };
    };
    id: string;
    label: string;
    matchExplore?: string;
    matchProjectNamePattern?: string;
    matchProjectUuid?: string;
    palette?: {
        colors: string[];
        name: string;
    };
    personalizado?: {
        defaultCommandIndex?: number;
        defaultFavoriteIds?: string[];
        dimensionOptions?: AgentBiPresetSelectorOption[];
        exploreName: string;
        metricOptions?: AgentBiPresetSelectorOption[];
        officialTemplates?: AgentBiPresetTemplateItem[];
        seriesOptions?: AgentBiPresetSelectorOption[];
        sourceLabel?: string;
        subtitle?: string;
        suggestedCommands?: Array<{
            label: string;
            spec: AgentBiPresetBuilderSpec;
        }>;
    };
}

/** Fetches optional externally configured Agent BI view presets for a project. */
export const fetchProjectPresets = async (
    projectUuid: string,
    base = '/api/ext/v1',
): Promise<{
    preset: AgentBiExternalPreset | null;
    presets: AgentBiExternalPreset[];
}> => {
    try {
        const res = await fetch(`${base}/projects/${projectUuid}/presets`);
        if (!res.ok) return { preset: null, presets: [] };
        const json = (await res.json()) as {
            results?: {
                preset?: AgentBiExternalPreset | null;
                presets?: AgentBiExternalPreset[];
            };
        };
        return {
            preset: json.results?.preset ?? null,
            presets: Array.isArray(json.results?.presets)
                ? json.results.presets
                : [],
        };
    } catch {
        return { preset: null, presets: [] };
    }
};
/** Fetches a persisted project view config (`agent_ext.view_configs`) by scope. */
export const fetchRemoteViewConfig = async <T = Record<string, unknown>>(
    projectUuid: string,
    scope: string,
    base = '/api/ext/v1',
): Promise<T | null> => {
    try {
        const res = await fetch(
            `${base}/projects/${projectUuid}/view-configs/${encodeURIComponent(scope)}`,
        );
        if (!res.ok) return null;
        const json = (await res.json()) as {
            results?: { configJson?: T } | null;
        };
        return json.results?.configJson ?? null;
    } catch {
        return null;
    }
};

/** Persists a project view config (`agent_ext.view_configs`) for editor+ users. */
export const saveRemoteViewConfig = async (
    projectUuid: string,
    scope: string,
    config: Record<string, unknown>,
    base = '/api/ext/v1',
): Promise<boolean> => {
    try {
        const res = await fetch(
            `${base}/projects/${projectUuid}/view-configs/${encodeURIComponent(scope)}`,
            {
                body: JSON.stringify({ config }),
                headers: { 'content-type': 'application/json' },
                method: 'PUT',
            },
        );
        return res.ok;
    } catch {
        return false;
    }
};

/** Deletes a persisted project view config (`agent_ext.view_configs`). */
export const deleteRemoteViewConfig = async (
    projectUuid: string,
    scope: string,
    base = '/api/ext/v1',
): Promise<boolean> => {
    try {
        const res = await fetch(
            `${base}/projects/${projectUuid}/view-configs/${encodeURIComponent(scope)}`,
            { method: 'DELETE' },
        );
        return res.ok;
    } catch {
        return false;
    }
};

export interface RemoteSavedTemplate {
    badge: string;
    category: 'org' | 'area' | 'mine';
    description: string;
    specJson: AgentBiPresetBuilderSpec;
    tags: string[];
    templateUuid: string;
    title: string;
    visibility: 'personal' | 'project';
}

/** Lists persisted templates (`agent_ext.templates`) visible to the current user. */
export const fetchRemoteTemplates = async (
    projectUuid: string,
    base = '/api/ext/v1',
): Promise<RemoteSavedTemplate[] | null> => {
    try {
        const res = await fetch(`${base}/projects/${projectUuid}/templates`);
        if (!res.ok) return null;
        const json = (await res.json()) as { results?: RemoteSavedTemplate[] };
        return Array.isArray(json.results) ? json.results : [];
    } catch {
        return null;
    }
};

/** Persists a new custom template (`agent_ext.templates`). */
export const createRemoteTemplate = async (
    projectUuid: string,
    payload: {
        badge?: string;
        category?: 'org' | 'area' | 'mine';
        description?: string;
        spec: AgentBiPresetBuilderSpec;
        tags?: string[];
        title: string;
        visibility?: 'personal' | 'project';
    },
    base = '/api/ext/v1',
): Promise<RemoteSavedTemplate | null> => {
    try {
        const res = await fetch(`${base}/projects/${projectUuid}/templates`, {
            body: JSON.stringify(payload),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
        });
        if (!res.ok) return null;
        const json = (await res.json()) as { results?: RemoteSavedTemplate };
        return json.results ?? null;
    } catch {
        return null;
    }
};

/** Fetches persisted template favorites (`agent_ext.template_favorites`) for the user. */
export const fetchRemoteFavorites = async (
    projectUuid: string,
    base = '/api/ext/v1',
): Promise<string[] | null> => {
    try {
        const res = await fetch(
            `${base}/projects/${projectUuid}/templates/favorites`,
        );
        if (!res.ok) return null;
        const json = (await res.json()) as { results?: string[] };
        return Array.isArray(json.results) ? json.results : [];
    } catch {
        return null;
    }
};

/** Persists or removes a template favorite (`agent_ext.template_favorites`). */
export const setRemoteFavorite = async (
    projectUuid: string,
    templateId: string,
    favorite: boolean,
    base = '/api/ext/v1',
): Promise<boolean> => {
    try {
        const res = await fetch(
            `${base}/projects/${projectUuid}/templates/${encodeURIComponent(templateId)}/favorite`,
            { method: favorite ? 'PUT' : 'DELETE' },
        );
        return res.ok;
    } catch {
        return false;
    }
};

export interface AgentBiSpaceSummary {
    name: string;
    slug: string;
    spaceUuid: string;
}

export interface AgentBiSavedChartResult {
    name: string;
    slug: string;
    url: string;
    uuid: string;
}

/** Lists accessible Lightdash spaces in a project for saving charts. */
export const fetchProjectSpaces = async (
    projectUuid: string,
    base = '/api/ext/v1',
): Promise<AgentBiSpaceSummary[]> => {
    try {
        const res = await fetch(`${base}/projects/${projectUuid}/spaces`);
        if (!res.ok) return [];
        const json = (await res.json()) as { results?: AgentBiSpaceSummary[] };
        return Array.isArray(json.results) ? json.results : [];
    } catch {
        return [];
    }
};

/** Saves a Personalizado builder or AI query visualization as a Lightdash Saved Chart. */
export const saveChartToLightdash = async (
    projectUuid: string,
    payload: {
        chartType: 'bar' | 'stack' | 'line' | 'table' | 'kpi';
        description?: string;
        dimensions: string[];
        exploreName: string;
        limit?: number;
        metrics: string[];
        name: string;
        spaceUuid: string;
    },
    base = '/api/ext/v1',
): Promise<AgentBiSavedChartResult> => {
    const res = await fetch(`${base}/projects/${projectUuid}/saved-charts`, {
        body: JSON.stringify(payload),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
    });
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(
            text || `No se pudo guardar el gráfico (${res.status})`,
        );
    }
    const json = (await res.json()) as { results: AgentBiSavedChartResult };
    return json.results;
};
