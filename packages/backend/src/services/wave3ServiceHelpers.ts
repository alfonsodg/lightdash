import {
    createThreadStore,
    distillMemoriesFromMessages,
    judgeEvalAnswer,
    runDeepResearchWorkflow,
    type EvalResultRecord,
    type EvalRunRecord,
    type LlmChatClient,
    type MemoryRecord,
    type ResearchRunRecord,
    type ScheduledSummaryRecord,
    type ThreadQueryClient,
    type Wave3EvalStore,
    type Wave3Store,
} from '@lightdash/agent-bi';
import { NotFoundError, ParameterError } from '@lightdash/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

/**
 * Executes an evaluation suite sequentially over its stored prompts and grades
 * each response with LLM-as-judge.
 */
export async function executeEvalSuiteHelper(input: {
    createdBy: string;
    evalStore: Wave3EvalStore;
    evalUuid: string;
    llm: LlmChatClient;
    model: string;
    projectUuid: string;
    runPrompt: (prompt: string) => Promise<{
        actualSql: string | null;
        answer: string;
    }>;
}): Promise<{ results: EvalResultRecord[]; run: EvalRunRecord }> {
    const suites = await input.evalStore.listEvals(input.projectUuid);
    const suite = suites.find((item) => item.evalUuid === input.evalUuid);
    if (!suite) {
        throw new NotFoundError('Evaluation suite was not found.');
    }
    const prompts = await input.evalStore.listEvalPrompts(input.evalUuid);
    const run = await input.evalStore.createEvalRun({
        createdBy: input.createdBy,
        evalUuid: input.evalUuid,
        model: input.model,
        totalCount: prompts.length,
    });

    const results: EvalResultRecord[] = [];
    let passedCount = 0;
    let totalScore = 0;

    for (const item of prompts) {
        // Sequential execution preserves warehouse load limits and per-prompt trace clarity.
        // eslint-disable-next-line no-await-in-loop
        const execution = await input.runPrompt(item.prompt);
        // eslint-disable-next-line no-await-in-loop
        const judgement = await judgeEvalAnswer(input.llm, input.model, {
            actualAnswer: execution.answer,
            actualSql: execution.actualSql,
            expectedAnswer: item.expectedAnswer,
            expectedSql: item.expectedSql,
            prompt: item.prompt,
        });
        if (judgement.passed) {
            passedCount += 1;
        }
        totalScore += judgement.score;
        // eslint-disable-next-line no-await-in-loop
        const recorded = await input.evalStore.recordEvalResult({
            actualAnswer: execution.answer,
            actualSql: execution.actualSql,
            judgeReason: judgement.judgeReason,
            passed: judgement.passed,
            promptUuid: item.promptUuid,
            runUuid: run.runUuid,
            score: judgement.score,
        });
        results.push(recorded);
    }

    const avgScore =
        prompts.length > 0
            ? Number((totalScore / prompts.length).toFixed(3))
            : 0;
    const completed = await input.evalStore.completeEvalRun({
        avgScore,
        passedCount,
        runUuid: run.runUuid,
        status: 'completed',
    });

    return {
        results,
        run: completed ?? run,
    };
}

/**
 * Distills durable facts from a project thread's messages and saves them as
 * user-scoped memories inside `agent_ext.memories`.
 */
export async function distillThreadMemoriesHelper(input: {
    llm: LlmChatClient;
    model: string;
    organizationUuid: string;
    projectUuid: string;
    threadQueryClient: ThreadQueryClient;
    threadUuid: string;
    userUuid: string;
    wave3Store: Wave3Store;
}): Promise<MemoryRecord[]> {
    const store = createThreadStore(input.threadQueryClient);
    const messages = await store.listMessages(input.threadUuid, {
        isOrgAdmin: false,
        organizationUuid: input.organizationUuid,
        requesterUuid: input.userUuid,
    });
    const facts = await distillMemoriesFromMessages(
        input.llm,
        input.model,
        messages.map((msg) => ({ content: msg.content, role: msg.role })),
    );

    const created: MemoryRecord[] = [];
    for (const fact of facts) {
        // eslint-disable-next-line no-await-in-loop
        const saved = await input.wave3Store.createMemory({
            content: fact,
            organizationUuid: input.organizationUuid,
            projectUuid: input.projectUuid,
            scope: 'user',
            sourceThreadUuid: input.threadUuid,
            userUuid: input.userUuid,
        });
        created.push(saved);
    }
    return created;
}

/**
 * Runs a bounded multi-angle investigation over catalog + optional live tool
 * execution and persists the markdown report.
 */
export async function executeDeepResearchHelper(input: {
    createdBy: string;
    gatherAngleEvidence: (angle: string) => Promise<string>;
    llm: LlmChatClient;
    model: string;
    organizationUuid: string;
    projectUuid: string;
    question: string;
    wave3Store: Wave3Store;
}): Promise<ResearchRunRecord> {
    const result = await runDeepResearchWorkflow({
        gatherAngleEvidence: input.gatherAngleEvidence,
        llm: input.llm,
        model: input.model,
        question: input.question,
    });

    return input.wave3Store.saveResearchRun({
        createdBy: input.createdBy,
        findings: result.findings,
        organizationUuid: input.organizationUuid,
        plan: result.plan,
        projectUuid: input.projectUuid,
        question: input.question,
        reportMarkdown: result.reportMarkdown,
        status: 'completed',
    });
}

/**
 * Triggers an immediate summary execution for a configured schedule and saves
 * the generated markdown digest.
 */
export async function triggerScheduledSummaryHelper(input: {
    llm: LlmChatClient;
    model: string;
    projectUuid: string;
    runSummaryPrompt: (prompt: string) => Promise<string>;
    summaryUuid: string;
    wave3Store: Wave3Store;
}): Promise<ScheduledSummaryRecord> {
    const schedules = await input.wave3Store.listScheduledSummaries(
        input.projectUuid,
    );
    const schedule = schedules.find(
        (item) => item.summaryUuid === input.summaryUuid,
    );
    if (!schedule) {
        throw new NotFoundError('Scheduled summary was not found.');
    }

    const digest = await input.runSummaryPrompt(
        schedule.exploreName
            ? `Explore ${schedule.exploreName}: ${schedule.prompt}`
            : schedule.prompt,
    );
    const updated = await input.wave3Store.recordScheduledSummaryRun(
        input.projectUuid,
        input.summaryUuid,
        digest,
    );
    if (!updated) {
        throw new NotFoundError('Scheduled summary was not found.');
    }
    return updated;
}

/**
 * Validates and probes an outbound MCP server over Streamable HTTP with a
 * bounded timeout, recording connectivity and discovered tools.
 */
export async function probeExternalMcpHelper(input: {
    mcpUuid: string;
    projectUuid: string;
    wave3Store: Wave3Store;
}): Promise<{ ok: boolean; tools: string[]; status: string }> {
    const servers = await input.wave3Store.listExternalMcps(input.projectUuid);
    const target = servers.find((item) => item.mcpUuid === input.mcpUuid);
    if (!target) {
        throw new NotFoundError('External MCP server was not found.');
    }

    let parsedUrl: URL;
    try {
        parsedUrl = new URL(target.endpointUrl);
    } catch {
        throw new ParameterError('External MCP endpoint URL is invalid.');
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new ParameterError(
            'External MCP endpoint must use http or https.',
        );
    }

    const transport = new StreamableHTTPClientTransport(parsedUrl);
    const client = new Client({
        name: 'lightdash-agent-bi-probe',
        version: '1.0.0',
    });

    try {
        await Promise.race([
            client.connect(transport),
            new Promise<never>((_, reject) => {
                setTimeout(() => reject(new Error('Connection timeout')), 8000);
            }),
        ]);
        const listed = await client.listTools();
        const tools = listed.tools.map((tool) => tool.name);
        const status = `ok (${tools.length} tools)`;
        await input.wave3Store.recordExternalMcpStatus(
            input.projectUuid,
            input.mcpUuid,
            status,
        );
        return { ok: true, status, tools };
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Probe failed';
        const status = `error: ${message.slice(0, 120)}`;
        await input.wave3Store.recordExternalMcpStatus(
            input.projectUuid,
            input.mcpUuid,
            status,
        );
        return { ok: false, status, tools: [] };
    } finally {
        await transport.close().catch(() => undefined);
    }
}
