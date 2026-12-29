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
    pinnedAt?: string | null;
    projectUuid: string;
    threadUuid: string;
    title: string;
    updatedAt: string;
}

export interface AgentBiMessage {
    content: string;
    createdAt: string;
    messageUuid: string;
    metadata?: Record<string, unknown>;
    role: 'assistant' | 'system' | 'tool' | 'user';
    threadUuid: string;
}

export interface AgentBiMessageFeedback {
    comment: string;
    createdAt: string;
    messageUuid: string;
    rating: 'down' | 'up';
    updatedAt: string;
    userUuid: string;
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

export type AgentBiMetricPreviewFilterOperator =
    | 'equals'
    | 'notEquals'
    | 'greaterThan'
    | 'greaterThanOrEqual'
    | 'lessThan'
    | 'lessThanOrEqual'
    | 'inBetween'
    | 'notNull'
    | 'isNull';

export interface AgentBiMetricPreviewFilter {
    fieldId: string;
    operator: AgentBiMetricPreviewFilterOperator;
    values?: Array<string | number>;
}

export const fetchMetricPreview = async (
    projectUuid: string,
    input: {
        dimensions: string[];
        exploreName: string;
        filters?: AgentBiMetricPreviewFilter[];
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

export interface AgentBiPresetPersonalizadoDataset {
    defaultCommandIndex?: number;
    defaultFavoriteIds?: string[];
    dimensionOptions?: AgentBiPresetSelectorOption[];
    exploreName: string;
    id: string;
    label: string;
    metricOptions?: AgentBiPresetSelectorOption[];
    officialTemplates?: AgentBiPresetTemplateItem[];
    seriesOptions?: AgentBiPresetSelectorOption[];
    sourceLabel?: string;
    subtitle?: string;
    suggestedCommands?: Array<{
        label: string;
        spec: AgentBiPresetBuilderSpec;
    }>;
}

export interface AgentBiPresetProgressConfig {
    exploreName: string;
    fields: {
        actividadAvance?: string;
        area: string;
        disciplina: string;
        documento?: string;
        documentosCount: string;
        fase: string;
        faseCode?: string;
        frente: string;
        hhGanadas: string;
        lineasCount: string;
        metradoGanado: string;
        partidaVenta?: string;
        porcentajePonderado: string;
        proyectoCode: string;
        proyectoName: string;
        semana: string;
        unidadMetrado: string;
    };
    performanceNotice?: {
        message: string;
        pendingTables: string[];
        title: string;
    };
    subtitle?: string;
    tabLabel?: string;
    title?: string;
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
        datasets?: AgentBiPresetPersonalizadoDataset[];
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
    progress?: AgentBiPresetProgressConfig;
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

export type SaveChartType =
    | 'bar'
    | 'stack'
    | 'horizontal_bar'
    | 'line'
    | 'area'
    | 'pie'
    | 'donut'
    | 'scatter'
    | 'table'
    | 'kpi';

/** Renames an existing Agent BI thread. */
export const renameThread = async (
    projectUuid: string,
    threadUuid: string,
    title: string,
): Promise<AgentBiThread> => {
    const response = await fetch(
        `${base}/projects/${projectUuid}/threads/${threadUuid}`,
        {
            body: JSON.stringify({ title }),
            headers: { 'content-type': 'application/json' },
            method: 'PATCH',
        },
    );
    const body = await parseBody<ExtResponse<AgentBiThread>>(response);
    return body.results;
};

/** Deletes an existing Agent BI thread and its messages. */
export const deleteThread = async (
    projectUuid: string,
    threadUuid: string,
): Promise<void> => {
    const response = await fetch(
        `${base}/projects/${projectUuid}/threads/${threadUuid}`,
        { method: 'DELETE' },
    );
    await parseBody<ExtResponse<{ deleted: boolean }>>(response);
};

/** Pins or unpins an Agent BI thread so pinned workspaces sort first. */
export const setThreadPinned = async (
    projectUuid: string,
    threadUuid: string,
    pinned: boolean,
): Promise<AgentBiThread> => {
    const response = await fetch(
        `${base}/projects/${projectUuid}/threads/${threadUuid}/pin`,
        { method: pinned ? 'PUT' : 'DELETE' },
    );
    const body = await parseBody<ExtResponse<AgentBiThread>>(response);
    return body.results;
};

/** Fetches the current user's thumbs-up/down feedback for messages in a thread. */
export const fetchThreadFeedback = async (
    projectUuid: string,
    threadUuid: string,
): Promise<AgentBiMessageFeedback[]> => {
    try {
        const response = await fetch(
            `${base}/projects/${projectUuid}/threads/${threadUuid}/feedback`,
        );
        if (!response.ok) return [];
        const body = (await response.json()) as ExtResponse<
            AgentBiMessageFeedback[]
        >;
        return Array.isArray(body.results) ? body.results : [];
    } catch {
        return [];
    }
};

/** Saves thumbs-up/down feedback on an assistant message. */
export const submitMessageFeedback = async (
    projectUuid: string,
    threadUuid: string,
    messageUuid: string,
    rating: 'down' | 'up',
    comment?: string,
): Promise<AgentBiMessageFeedback> => {
    const response = await fetch(
        `${base}/projects/${projectUuid}/threads/${threadUuid}/messages/${messageUuid}/feedback`,
        {
            body: JSON.stringify({ comment, rating }),
            headers: { 'content-type': 'application/json' },
            method: 'PATCH',
        },
    );
    const body = await parseBody<ExtResponse<AgentBiMessageFeedback>>(response);
    return body.results;
};

/** Saves a Personalizado builder or AI query visualization as a Lightdash Saved Chart. */
export const saveChartToLightdash = async (
    projectUuid: string,
    payload: {
        chartType: SaveChartType;
        description?: string;
        dimensions: string[];
        exploreName: string;
        filters?: Record<string, unknown>;
        limit?: number;
        metrics: string[];
        name: string;
        spaceUuid: string;
    },
    apiBase = '/api/ext/v1',
): Promise<AgentBiSavedChartResult> => {
    const res = await fetch(`${apiBase}/projects/${projectUuid}/saved-charts`, {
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

export interface AgentBiVerifiedAnswer {
    answerSummary: string;
    chartConfigJson: Record<string, unknown>;
    compiledSql: string | null;
    createdAt: string;
    exploreName: string | null;
    metricQueryJson: Record<string, unknown>;
    projectUuid: string;
    question: string;
    updatedAt: string;
    verifiedBy: string;
    verifiedUuid: string;
}

export interface AgentBiPersona {
    agentUuid: string;
    allowedExplores: string[];
    createdAt: string;
    description: string;
    instructions: string;
    isDefault: boolean;
    name: string;
    projectUuid: string;
    slug: string;
    updatedAt: string;
    version: number;
}

export interface AgentBiSuggestionChip {
    label: string;
    prompt: string;
}

export interface AgentBiGovernanceSummary {
    auditLogs: Array<{
        action: string;
        actorUuid: string | null;
        auditLogId: number;
        createdAt: string;
        entityType: string;
    }>;
    feedback: Array<{
        comment: string;
        createdAt: string;
        messageContent: string;
        messageUuid: string;
        rating: 'down' | 'up';
        threadTitle: string;
        threadUuid: string;
    }>;
    settings: {
        capabilityToggles: Record<string, boolean>;
        defaultModel: string | null;
        llmEndpoint: string | null;
    } | null;
    usage: Array<{
        completionTokens: number;
        model: string;
        promptTokens: number;
        turns: number;
    }>;
}

/** Lists project Verified Answers / Golden SQL examples (#8). */
export const fetchVerifiedAnswers = async (
    projectUuid: string,
): Promise<AgentBiVerifiedAnswer[]> => {
    try {
        const res = await fetch(
            `${base}/projects/${projectUuid}/verified-answers`,
        );
        if (!res.ok) return [];
        const json = (await res.json()) as ExtResponse<AgentBiVerifiedAnswer[]>;
        return Array.isArray(json.results) ? json.results : [];
    } catch {
        return [];
    }
};

/** Promotes a verified query/chart result into Golden SQL (`agent_ext.verified_answers`). */
export const createVerifiedAnswer = async (
    projectUuid: string,
    payload: {
        answerSummary?: string;
        chartConfigJson?: Record<string, unknown>;
        compiledSql?: string | null;
        exploreName?: string | null;
        metricQueryJson?: Record<string, unknown>;
        question: string;
    },
): Promise<AgentBiVerifiedAnswer> => {
    const res = await fetch(
        `${base}/projects/${projectUuid}/verified-answers`,
        {
            body: JSON.stringify(payload),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
        },
    );
    const body = await parseBody<ExtResponse<AgentBiVerifiedAnswer>>(res);
    return body.results;
};

/** Deletes a Verified Answer (#8). */
export const deleteVerifiedAnswer = async (
    projectUuid: string,
    verifiedUuid: string,
): Promise<void> => {
    const res = await fetch(
        `${base}/projects/${projectUuid}/verified-answers/${verifiedUuid}`,
        { method: 'DELETE' },
    );
    await parseBody<ExtResponse<{ deleted: boolean }>>(res);
};

/** Lists configured multi-agent personas for a project (#9). */
export const fetchPersonas = async (
    projectUuid: string,
): Promise<AgentBiPersona[]> => {
    try {
        const res = await fetch(`${base}/projects/${projectUuid}/personas`);
        if (!res.ok) return [];
        const json = (await res.json()) as ExtResponse<AgentBiPersona[]>;
        return Array.isArray(json.results) ? json.results : [];
    } catch {
        return [];
    }
};

/** Creates a project persona (#9). */
export const createPersona = async (
    projectUuid: string,
    payload: {
        allowedExplores?: string[];
        description?: string;
        instructions: string;
        isDefault?: boolean;
        name: string;
    },
): Promise<AgentBiPersona> => {
    const res = await fetch(`${base}/projects/${projectUuid}/personas`, {
        body: JSON.stringify(payload),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
    });
    const body = await parseBody<ExtResponse<AgentBiPersona>>(res);
    return body.results;
};

/** Updates an existing project persona (#9). */
export const updatePersona = async (
    projectUuid: string,
    agentUuid: string,
    payload: {
        allowedExplores?: string[];
        description?: string;
        instructions?: string;
        isDefault?: boolean;
        name?: string;
    },
): Promise<AgentBiPersona> => {
    const res = await fetch(
        `${base}/projects/${projectUuid}/personas/${agentUuid}`,
        {
            body: JSON.stringify(payload),
            headers: { 'content-type': 'application/json' },
            method: 'PATCH',
        },
    );
    const body = await parseBody<ExtResponse<AgentBiPersona>>(res);
    return body.results;
};

/** Deletes a project persona (#9). */
export const deletePersona = async (
    projectUuid: string,
    agentUuid: string,
): Promise<void> => {
    const res = await fetch(
        `${base}/projects/${projectUuid}/personas/${agentUuid}`,
        { method: 'DELETE' },
    );
    await parseBody<ExtResponse<{ deleted: boolean }>>(res);
};

/** Creates a shareable snapshot token for a thread (#10). */
export const createThreadShare = async (
    projectUuid: string,
    threadUuid: string,
): Promise<{ shareToken: string }> => {
    const res = await fetch(
        `${base}/projects/${projectUuid}/threads/${threadUuid}/shares`,
        { method: 'POST' },
    );
    const body = await parseBody<ExtResponse<{ shareToken: string }>>(res);
    return body.results;
};

/** Clones an existing thread and its messages for the current user (#10). */
export const cloneThread = async (
    projectUuid: string,
    threadUuid: string,
): Promise<AgentBiThread> => {
    const res = await fetch(
        `${base}/projects/${projectUuid}/threads/${threadUuid}/clone`,
        { method: 'POST' },
    );
    const body = await parseBody<ExtResponse<AgentBiThread>>(res);
    return body.results;
};

/** Fetches contextual prompt suggestion chips for a project (#10). */
export const fetchPromptSuggestions = async (
    projectUuid: string,
): Promise<AgentBiSuggestionChip[]> => {
    try {
        const res = await fetch(`${base}/projects/${projectUuid}/suggestions`);
        if (!res.ok) return [];
        const json = (await res.json()) as ExtResponse<AgentBiSuggestionChip[]>;
        return Array.isArray(json.results) ? json.results : [];
    } catch {
        return [];
    }
};

/** Fetches admin governance summary (usage, audit logs, feedback, settings) (#10). */
export const fetchGovernanceSummary = async (
    projectUuid: string,
): Promise<AgentBiGovernanceSummary> => {
    const res = await fetch(
        `${base}/projects/${projectUuid}/governance/summary`,
    );
    const body = await parseBody<ExtResponse<AgentBiGovernanceSummary>>(res);
    return body.results;
};

/** Saves org governance settings (capability toggles, default model) (#10). */
export const saveGovernanceSettings = async (
    projectUuid: string,
    payload: {
        capabilityToggles: Record<string, boolean>;
        defaultModel?: string | null;
        llmEndpoint?: string | null;
    },
): Promise<{
    capabilityToggles: Record<string, boolean>;
    defaultModel: string | null;
}> => {
    const res = await fetch(
        `${base}/projects/${projectUuid}/governance/settings`,
        {
            body: JSON.stringify(payload),
            headers: { 'content-type': 'application/json' },
            method: 'PUT',
        },
    );
    const body = await parseBody<
        ExtResponse<{
            capabilityToggles: Record<string, boolean>;
            defaultModel: string | null;
        }>
    >(res);
    return body.results;
};
