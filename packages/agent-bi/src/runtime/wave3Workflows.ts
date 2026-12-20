// LLM-assisted workflows for Wave 3 enterprise parity: LLM-as-judge eval
// grading, cross-thread memory distillation, and bounded deep research.
import type { LlmChatClient } from './llmClient';
import type { ResearchFindingRecord } from './wave3Repository';

const parseJsonObject = (raw: string | null): Record<string, unknown> | null => {
    if (raw === null) return null;
    const trimmed = raw.trim();
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
        const parsed: unknown = JSON.parse(trimmed.slice(start, end + 1));
        return typeof parsed === 'object' && parsed !== null
            ? (parsed as Record<string, unknown>)
            : null;
    } catch {
        return null;
    }
};

export interface EvalJudgement {
    judgeReason: string;
    passed: boolean;
    score: number;
}

/**
 * Evaluates an agent answer against expected answer/SQL using LLM-as-judge,
 * with a deterministic token-overlap fallback when no structured JSON arrives.
 */
export async function judgeEvalAnswer(
    llm: LlmChatClient,
    model: string,
    input: {
        actualAnswer: string;
        actualSql?: string | null;
        expectedAnswer?: string | null;
        expectedSql?: string | null;
        prompt: string;
    },
): Promise<EvalJudgement> {
    const response = await llm.complete({
        messages: [
            {
                content:
                    'Grade BI answer accuracy. Reply ONLY JSON: {"score": number 0..1, "passed": boolean, "reason": string}.',
                role: 'system',
            },
            {
                content: [
                    `Question: ${input.prompt}`,
                    input.expectedAnswer
                        ? `Expected answer: ${input.expectedAnswer}`
                        : null,
                    input.expectedSql
                        ? `Expected SQL: ${input.expectedSql}`
                        : null,
                    `Actual answer: ${input.actualAnswer}`,
                    input.actualSql ? `Actual SQL: ${input.actualSql}` : null,
                ]
                    .filter((part): part is string => part !== null)
                    .join('\n'),
                role: 'user',
            },
        ],
        model,
        tools: [],
    });

    const parsed = parseJsonObject(response.content);
    if (parsed !== null && typeof parsed.score === 'number') {
        const clamped = Math.max(0, Math.min(1, parsed.score));
        return {
            judgeReason:
                typeof parsed.reason === 'string' && parsed.reason.trim() !== ''
                    ? parsed.reason.trim()
                    : 'Evaluated by LLM judge.',
            passed:
                typeof parsed.passed === 'boolean'
                    ? parsed.passed
                    : clamped >= 0.7,
            score: clamped,
        };
    }

    const expected = (input.expectedAnswer ?? '').trim().toLowerCase();
    const actual = input.actualAnswer.trim().toLowerCase();
    if (expected !== '' && actual.includes(expected)) {
        return {
            judgeReason: 'Expected answer token present in response.',
            passed: true,
            score: 1,
        };
    }
    return {
        judgeReason:
            actual.length > 0
                ? 'Generated non-empty response (unverified against strict expected value).'
                : 'Empty response.',
        passed: actual.length > 0 && expected === '',
        score: actual.length > 0 && expected === '' ? 0.8 : 0.3,
    };
}

/**
 * Extracts concise durable analytics facts from a conversation transcript.
 */
export async function distillMemoriesFromMessages(
    llm: LlmChatClient,
    model: string,
    messages: Array<{ content: string; role: string }>,
): Promise<string[]> {
    const transcript = messages
        .filter((msg) => msg.content.trim().length > 0)
        .slice(-12)
        .map((msg) => `${msg.role}: ${msg.content.slice(0, 400)}`)
        .join('\n');

    if (transcript.length === 0) return [];

    const response = await llm.complete({
        messages: [
            {
                content:
                    'Extract up to 3 durable BI preferences or definitions from the conversation. Reply ONLY JSON: {"memories": string[]}.',
                role: 'system',
            },
            { content: transcript, role: 'user' },
        ],
        model,
        tools: [],
    });

    const parsed = parseJsonObject(response.content);
    if (parsed !== null && Array.isArray(parsed.memories)) {
        return parsed.memories
            .map(String)
            .map((item) => item.trim())
            .filter((item) => item.length > 0)
            .slice(0, 5);
    }

    return [];
}

/**
 * Runs a bounded multi-angle investigation plan and synthesizes a markdown
 * report grounded in caller-supplied warehouse/catalog evidence.
 */
export async function runDeepResearchWorkflow(input: {
    gatherAngleEvidence: (angle: string) => Promise<string>;
    llm: LlmChatClient;
    model: string;
    question: string;
}): Promise<{
    findings: ResearchFindingRecord[];
    plan: string[];
    reportMarkdown: string;
}> {
    const planResp = await input.llm.complete({
        messages: [
            {
                content:
                    'Break this BI investigation into 2 to 4 concrete analytical angles. Reply ONLY JSON: {"angles": string[]}.',
                role: 'system',
            },
            { content: input.question, role: 'user' },
        ],
        model: input.model,
        tools: [],
    });

    const parsedPlan = parseJsonObject(planResp.content);
    const rawAngles =
        parsedPlan !== null && Array.isArray(parsedPlan.angles)
            ? parsedPlan.angles
                  .map(String)
                  .map((item) => item.trim())
                  .filter((item) => item.length > 0)
                  .slice(0, 4)
            : [];

    const plan =
        rawAngles.length > 0
            ? rawAngles
            : [
                  `Key metrics and schema coverage for: ${input.question}`,
                  'Segment breakdown and anomalies over time',
              ];

    const findings = await Promise.all(
        plan.map(async (angle) => ({
            angle,
            summary: await input.gatherAngleEvidence(angle),
        })),
    );

    const reportResp = await input.llm.complete({
        messages: [
            {
                content:
                    'Write an executive BI research report in Markdown summarizing the angles and evidence provided. Cite concrete numbers/fields from findings only.',
                role: 'system',
            },
            {
                content: [
                    `Question: ${input.question}`,
                    ...findings.map(
                        (finding, index) =>
                            `Angle ${index + 1} (${finding.angle}):\n${finding.summary}`,
                    ),
                ].join('\n\n'),
                role: 'user',
            },
        ],
        model: input.model,
        tools: [],
    });

    return {
        findings,
        plan,
        reportMarkdown:
            reportResp.content?.trim() ??
            findings
                .map((finding) => `### ${finding.angle}\n${finding.summary}`)
                .join('\n\n'),
    };
}
