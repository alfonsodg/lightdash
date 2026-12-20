// Typed HTTP fetch wrappers for Wave 3 (#11) Agent BI enterprise parity
// endpoints mounted at /api/ext/v1/projects/:projectUuid.

const BASE_EXT = '/api/ext/v1';

export interface AgentBiEvalSuite {
    createdAt: string;
    createdBy: string;
    description: string;
    evalUuid: string;
    organizationUuid: string;
    projectUuid: string;
    title: string;
    updatedAt: string;
}

export interface AgentBiEvalPrompt {
    createdAt: string;
    evalUuid: string;
    expectedAnswer: string | null;
    expectedSql: string | null;
    prompt: string;
    promptUuid: string;
}

export interface AgentBiEvalRun {
    avgScore: number;
    completedAt: string | null;
    createdAt: string;
    createdBy: string;
    evalUuid: string;
    model: string;
    passedCount: number;
    runUuid: string;
    status: string;
    totalCount: number;
}

export interface AgentBiEvalResult {
    actualAnswer: string;
    actualSql: string | null;
    createdAt: string;
    judgeReason: string;
    passed: boolean;
    promptUuid: string;
    resultUuid: string;
    runUuid: string;
    score: number;
}

export interface AgentBiMemory {
    content: string;
    createdAt: string;
    memoryUuid: string;
    scope: 'project' | 'user';
    sourceThreadUuid: string | null;
    updatedAt: string;
}

export interface AgentBiKnowledgeDoc {
    alwaysInclude: boolean;
    content: string;
    createdAt: string;
    docUuid: string;
    mimeType: string;
    title: string;
}

export interface AgentBiResearchRun {
    completedAt: string | null;
    createdAt: string;
    findings: Array<{ angle: string; summary: string }>;
    plan: string[];
    question: string;
    reportMarkdown: string;
    researchUuid: string;
    status: string;
}

export interface AgentBiScheduledSummary {
    channel: string;
    createdAt: string;
    cron: string;
    deliveryStatus?: string | null;
    enabled: boolean;
    exploreName: string | null;
    lastDeliveryError?: string | null;
    lastRunAt: string | null;
    lastSummary: string | null;
    nextRunAt?: string | null;
    prompt: string;
    summaryUuid: string;
    targetUrl?: string | null;
    title: string;
}

export interface AgentBiExternalMcp {
    authHeaderEnv?: string | null;
    authMode: string;
    createdAt: string;
    enabled: boolean;
    endpointUrl: string;
    lastCheckedAt: string | null;
    lastStatus: string | null;
    mcpUuid: string;
    name: string;
}

export interface AgentBiThreadAttachment {
    attachmentUuid: string;
    createdAt: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    threadUuid: string;
}

const requestJson = async <T>(url: string, init?: RequestInit): Promise<T> => {
    const response = await fetch(url, init);
    if (!response.ok) {
        let message = 'Request failed';
        try {
            const payload = (await response.json()) as {
                error?: { message?: string };
                message?: string;
            };
            message = payload.error?.message ?? payload.message ?? message;
        } catch {
            // Keep generic message.
        }
        throw new Error(message);
    }
    return response.json() as Promise<T>;
};

export const fetchEvals = async (
    projectUuid: string,
): Promise<AgentBiEvalSuite[]> => {
    const data = await requestJson<{ evals?: AgentBiEvalSuite[] }>(
        `${BASE_EXT}/projects/${projectUuid}/evals`,
    );
    return data.evals ?? [];
};

export const createEvalSuite = async (
    projectUuid: string,
    payload: { description?: string; title: string },
): Promise<AgentBiEvalSuite> => {
    const data = await requestJson<{ eval: AgentBiEvalSuite }>(
        `${BASE_EXT}/projects/${projectUuid}/evals`,
        {
            body: JSON.stringify(payload),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
        },
    );
    return data.eval;
};

export const fetchEvalDetails = async (
    projectUuid: string,
    evalUuid: string,
): Promise<{ prompts: AgentBiEvalPrompt[]; runs: AgentBiEvalRun[] }> => {
    const data = await requestJson<{
        prompts?: AgentBiEvalPrompt[];
        runs?: AgentBiEvalRun[];
    }>(`${BASE_EXT}/projects/${projectUuid}/evals/${evalUuid}/prompts`);
    return {
        prompts: data.prompts ?? [],
        runs: data.runs ?? [],
    };
};

export const addEvalPrompt = async (
    projectUuid: string,
    evalUuid: string,
    payload: {
        expectedAnswer?: string | null;
        expectedSql?: string | null;
        prompt: string;
    },
): Promise<AgentBiEvalPrompt> => {
    const data = await requestJson<{ prompt: AgentBiEvalPrompt }>(
        `${BASE_EXT}/projects/${projectUuid}/evals/${evalUuid}/prompts`,
        {
            body: JSON.stringify(payload),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
        },
    );
    return data.prompt;
};

export const runEvalSuite = async (
    projectUuid: string,
    evalUuid: string,
): Promise<{ results: AgentBiEvalResult[]; run: AgentBiEvalRun }> =>
    requestJson<{ results: AgentBiEvalResult[]; run: AgentBiEvalRun }>(
        `${BASE_EXT}/projects/${projectUuid}/evals/${evalUuid}/runs`,
        { method: 'POST' },
    );

export const fetchMemories = async (
    projectUuid: string,
): Promise<AgentBiMemory[]> => {
    const data = await requestJson<{ memories?: AgentBiMemory[] }>(
        `${BASE_EXT}/projects/${projectUuid}/memories`,
    );
    return data.memories ?? [];
};

export const createMemory = async (
    projectUuid: string,
    payload: { content: string; scope: 'project' | 'user' },
): Promise<AgentBiMemory> => {
    const data = await requestJson<{ memory: AgentBiMemory }>(
        `${BASE_EXT}/projects/${projectUuid}/memories`,
        {
            body: JSON.stringify(payload),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
        },
    );
    return data.memory;
};

export const deleteMemory = async (
    projectUuid: string,
    memoryUuid: string,
): Promise<void> => {
    await requestJson(
        `${BASE_EXT}/projects/${projectUuid}/memories/${memoryUuid}`,
        { method: 'DELETE' },
    );
};

export const fetchKnowledgeDocs = async (
    projectUuid: string,
): Promise<AgentBiKnowledgeDoc[]> => {
    const data = await requestJson<{ docs?: AgentBiKnowledgeDoc[] }>(
        `${BASE_EXT}/projects/${projectUuid}/knowledge-docs`,
    );
    return data.docs ?? [];
};

export const createKnowledgeDoc = async (
    projectUuid: string,
    payload: { alwaysInclude?: boolean; content: string; title: string },
): Promise<AgentBiKnowledgeDoc> => {
    const data = await requestJson<{ doc: AgentBiKnowledgeDoc }>(
        `${BASE_EXT}/projects/${projectUuid}/knowledge-docs`,
        {
            body: JSON.stringify(payload),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
        },
    );
    return data.doc;
};

export const deleteKnowledgeDoc = async (
    projectUuid: string,
    docUuid: string,
): Promise<void> => {
    await requestJson(
        `${BASE_EXT}/projects/${projectUuid}/knowledge-docs/${docUuid}`,
        { method: 'DELETE' },
    );
};

export const fetchResearchRuns = async (
    projectUuid: string,
): Promise<AgentBiResearchRun[]> => {
    const data = await requestJson<{ runs?: AgentBiResearchRun[] }>(
        `${BASE_EXT}/projects/${projectUuid}/research`,
    );
    return data.runs ?? [];
};

export const runDeepResearch = async (
    projectUuid: string,
    question: string,
): Promise<AgentBiResearchRun> => {
    const data = await requestJson<{ run: AgentBiResearchRun }>(
        `${BASE_EXT}/projects/${projectUuid}/research`,
        {
            body: JSON.stringify({ question }),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
        },
    );
    return data.run;
};

export const fetchScheduledSummaries = async (
    projectUuid: string,
): Promise<AgentBiScheduledSummary[]> => {
    const data = await requestJson<{ summaries?: AgentBiScheduledSummary[] }>(
        `${BASE_EXT}/projects/${projectUuid}/scheduled-summaries`,
    );
    return data.summaries ?? [];
};

export const createScheduledSummary = async (
    projectUuid: string,
    payload: {
        channel?: string;
        cron?: string;
        exploreName?: string | null;
        prompt: string;
        title: string;
    },
): Promise<AgentBiScheduledSummary> => {
    const data = await requestJson<{ summary: AgentBiScheduledSummary }>(
        `${BASE_EXT}/projects/${projectUuid}/scheduled-summaries`,
        {
            body: JSON.stringify(payload),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
        },
    );
    return data.summary;
};

export const triggerScheduledSummary = async (
    projectUuid: string,
    summaryUuid: string,
): Promise<AgentBiScheduledSummary> => {
    const data = await requestJson<{ summary: AgentBiScheduledSummary }>(
        `${BASE_EXT}/projects/${projectUuid}/scheduled-summaries/${summaryUuid}/run`,
        { method: 'POST' },
    );
    return data.summary;
};

export const fetchExternalMcps = async (
    projectUuid: string,
): Promise<AgentBiExternalMcp[]> => {
    const data = await requestJson<{ servers?: AgentBiExternalMcp[] }>(
        `${BASE_EXT}/projects/${projectUuid}/external-mcps`,
    );
    return data.servers ?? [];
};

export const upsertExternalMcp = async (
    projectUuid: string,
    payload: {
        authMode?: string;
        endpointUrl: string;
        name: string;
    },
): Promise<AgentBiExternalMcp> => {
    const data = await requestJson<{ server: AgentBiExternalMcp }>(
        `${BASE_EXT}/projects/${projectUuid}/external-mcps`,
        {
            body: JSON.stringify(payload),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
        },
    );
    return data.server;
};

export const probeExternalMcp = async (
    projectUuid: string,
    mcpUuid: string,
): Promise<{
    ok: boolean;
    server: AgentBiExternalMcp | null;
    tools: string[];
}> =>
    requestJson<{
        ok: boolean;
        server: AgentBiExternalMcp | null;
        tools: string[];
    }>(`${BASE_EXT}/projects/${projectUuid}/external-mcps/${mcpUuid}/probe`, {
        method: 'POST',
    });

export const updateExternalMcpAuthEnv = async (
    projectUuid: string,
    mcpUuid: string,
    authHeaderEnv: string | null,
): Promise<void> => {
    await requestJson(
        `${BASE_EXT}/projects/${projectUuid}/external-mcps/${mcpUuid}/auth`,
        {
            body: JSON.stringify({ authHeaderEnv }),
            headers: { 'content-type': 'application/json' },
            method: 'PATCH',
        },
    );
};

export const updateScheduledSummaryTargetUrl = async (
    projectUuid: string,
    summaryUuid: string,
    targetUrl: string | null,
): Promise<void> => {
    await requestJson(
        `${BASE_EXT}/projects/${projectUuid}/scheduled-summaries/${summaryUuid}/delivery`,
        {
            body: JSON.stringify({ targetUrl }),
            headers: { 'content-type': 'application/json' },
            method: 'PATCH',
        },
    );
};

export const fetchThreadAttachments = async (
    projectUuid: string,
    threadUuid: string,
): Promise<AgentBiThreadAttachment[]> => {
    const data = await requestJson<{
        attachments?: AgentBiThreadAttachment[];
    }>(`${BASE_EXT}/projects/${projectUuid}/threads/${threadUuid}/attachments`);
    return data.attachments ?? [];
};

export const uploadThreadAttachment = async (
    projectUuid: string,
    threadUuid: string,
    payload: {
        contentBase64: string;
        filename: string;
        mimeType: string;
    },
): Promise<AgentBiThreadAttachment> => {
    const data = await requestJson<{ attachment: AgentBiThreadAttachment }>(
        `${BASE_EXT}/projects/${projectUuid}/threads/${threadUuid}/attachments`,
        {
            body: JSON.stringify(payload),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
        },
    );
    return data.attachment;
};

export const deleteThreadAttachment = async (
    projectUuid: string,
    threadUuid: string,
    attachmentUuid: string,
): Promise<void> => {
    await requestJson(
        `${BASE_EXT}/projects/${projectUuid}/threads/${threadUuid}/attachments/${attachmentUuid}`,
        { method: 'DELETE' },
    );
};
