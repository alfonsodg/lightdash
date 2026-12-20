// Long-thread context compaction keeping recent turns verbatim (#14).
import type { LlmChatMessage } from './llmClient';

export interface CompactionOptions {
    keepRecent?: number;
    maxChars?: number;
    maxMessages?: number;
}

export interface CompactionResult {
    compacted: boolean;
    droppedCount: number;
    messages: LlmChatMessage[];
}

const DEFAULT_KEEP_RECENT = 8;
const DEFAULT_MAX_MESSAGES = 14;
const DEFAULT_MAX_CHARS = 14_000;

const messageCharSize = (msg: LlmChatMessage): number =>
    (msg.content?.length ?? 0) +
    (msg.toolCalls ? JSON.stringify(msg.toolCalls).length : 0);

/**
 * Compacts older turns of long conversation histories into one concise summary
 * message while leaving shorter threads untouched so KV-cache prefixes hold.
 */
export function compactThreadHistory(
    history: LlmChatMessage[],
    options: CompactionOptions = {},
): CompactionResult {
    const keepRecent = options.keepRecent ?? DEFAULT_KEEP_RECENT;
    const maxMessages = options.maxMessages ?? DEFAULT_MAX_MESSAGES;
    const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;

    const totalChars = history.reduce((sum, msg) => sum + messageCharSize(msg), 0);
    if (history.length <= maxMessages && totalChars <= maxChars) {
        return { compacted: false, droppedCount: 0, messages: history };
    }
    if (history.length <= keepRecent) {
        return { compacted: false, droppedCount: 0, messages: history };
    }

    const splitIdx = Math.max(1, history.length - keepRecent);
    const older = history.slice(0, splitIdx);
    const recent = history.slice(splitIdx);

    const bulletLines = older
        .filter((msg) => msg.content !== null && msg.content.trim().length > 0)
        .slice(-12)
        .map((msg) => `- [${msg.role}] ${msg.content!.trim().slice(0, 180)}`);

    const summaryContent = [
        `[Compacted conversation summary of ${older.length} earlier messages]`,
        ...bulletLines,
    ].join('\n');

    return {
        compacted: true,
        droppedCount: older.length,
        messages: [{ content: summaryContent, role: 'system' }, ...recent],
    };
}
