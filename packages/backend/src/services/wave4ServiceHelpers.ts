import type {
    ExternalMcpRuntimeConfig,
    ExternalToolBinding,
    ScheduledDeliveryTarget,
} from '@lightdash/agent-bi';
import { ParameterError } from '@lightdash/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const MAX_ATTACHMENT_BYTES = 512 * 1024;
const ALLOWED_ATTACHMENT_MIMES = new Set([
    'application/json',
    'image/jpeg',
    'image/png',
    'text/csv',
    'text/markdown',
    'text/plain',
    'text/tab-separated-values',
]);

const sanitizeToken = (value: string): string =>
    value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 24) || 'mcp';

/**
 * Validates outbound HTTP/HTTPS URLs and blocks cloud metadata endpoints.
 */
export function assertSafeOutboundUrl(rawUrl: string): URL {
    let parsed: URL;
    try {
        parsed = new URL(rawUrl);
    } catch {
        throw new ParameterError('Outbound URL is invalid.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new ParameterError('Outbound URL must use http or https.');
    }
    const host = parsed.hostname.toLowerCase();
    if (
        host === '169.254.169.254' ||
        host === 'metadata.google.internal' ||
        host === 'metadata'
    ) {
        throw new ParameterError('Outbound URL target is blocked.');
    }
    return parsed;
}

const buildAuthHeaders = (
    server: ExternalMcpRuntimeConfig,
): Record<string, string> | undefined => {
    if (!server.authHeaderEnv || server.authMode === 'none') {
        return undefined;
    }
    if (!/^[A-Z][A-Z0-9_]{1,80}$/.test(server.authHeaderEnv)) {
        return undefined;
    }
    const rawSecret = process.env[server.authHeaderEnv];
    if (!rawSecret) {
        return undefined;
    }
    if (server.authMode === 'bearer') {
        return {
            Authorization: rawSecret.startsWith('Bearer ')
                ? rawSecret
                : `Bearer ${rawSecret}`,
        };
    }
    return { 'x-api-key': rawSecret };
};

/**
 * Connects to enabled project MCP servers with a short timeout and returns
 * runtime `ExternalToolBinding` wrappers ready for `runAgentTurn`. Fails soft
 * per unreachable server so core analytics remain responsive (#12).
 */
export async function discoverExternalMcpToolBindings(
    servers: ExternalMcpRuntimeConfig[],
    onAuditCall?: (serverName: string, toolName: string) => Promise<void>,
): Promise<ExternalToolBinding[]> {
    const bindings: ExternalToolBinding[] = [];

    await Promise.all(
        servers.slice(0, 6).map(async (server) => {
            let parsed: URL;
            try {
                parsed = assertSafeOutboundUrl(server.endpointUrl);
            } catch {
                return;
            }
            const headers = buildAuthHeaders(server);
            const transport = new StreamableHTTPClientTransport(
                parsed,
                headers ? { requestInit: { headers } } : undefined,
            );
            const client = new Client({
                name: 'lightdash-agent-bi-runtime',
                version: '1.0.0',
            });
            try {
                await Promise.race([
                    client.connect(transport),
                    new Promise<never>((_, reject) => {
                        setTimeout(
                            () => reject(new Error('MCP discovery timeout')),
                            4000,
                        );
                    }),
                ]);
                const listed = await client.listTools();
                const prefix = sanitizeToken(server.name);
                for (const tool of listed.tools.slice(0, 12)) {
                    const boundName = `ext_mcp__${prefix}__${sanitizeToken(tool.name)}`;
                    const remoteName = tool.name;
                    bindings.push({
                        description: `[MCP:${server.name}] ${tool.description ?? remoteName}`,
                        execute: async (toolInput) => {
                            const callTransport =
                                new StreamableHTTPClientTransport(
                                    parsed,
                                    headers
                                        ? { requestInit: { headers } }
                                        : undefined,
                                );
                            const callClient = new Client({
                                name: 'lightdash-agent-bi-call',
                                version: '1.0.0',
                            });
                            try {
                                await callClient.connect(callTransport);
                                const args =
                                    typeof toolInput === 'object' &&
                                    toolInput !== null
                                        ? (toolInput as Record<string, unknown>)
                                        : {};
                                const output = await Promise.race([
                                    callClient.callTool({
                                        arguments: args,
                                        name: remoteName,
                                    }),
                                    new Promise<never>((_, reject) => {
                                        setTimeout(
                                            () =>
                                                reject(
                                                    new Error(
                                                        'MCP call timeout',
                                                    ),
                                                ),
                                            10_000,
                                        );
                                    }),
                                ]);
                                await onAuditCall?.(server.name, remoteName);
                                return output;
                            } finally {
                                await callTransport
                                    .close()
                                    .catch(() => undefined);
                            }
                        },
                        inputSchema: (tool.inputSchema ?? {
                            properties: {},
                            type: 'object',
                        }) as Record<string, unknown>,
                        name: boundName,
                    });
                }
            } catch {
                // Fail soft per unreachable external MCP server.
            } finally {
                await transport.close().catch(() => undefined);
            }
        }),
    );

    return bindings;
}

/**
 * Dispatches a generated scheduled summary digest to its configured channel (#13).
 */
export async function dispatchScheduledDelivery(
    target: ScheduledDeliveryTarget,
    digest: string,
): Promise<{ deliveryStatus: string; lastDeliveryError: string | null }> {
    if (target.channel === 'in_app') {
        return { deliveryStatus: 'delivered_in_app', lastDeliveryError: null };
    }
    if (target.channel === 'email') {
        return {
            deliveryStatus: 'queued_in_app_no_smtp',
            lastDeliveryError: null,
        };
    }

    const rawUrl = target.targetUrl?.trim();
    if (!rawUrl) {
        return {
            deliveryStatus: 'skipped_no_target_url',
            lastDeliveryError: null,
        };
    }

    try {
        const parsed = assertSafeOutboundUrl(rawUrl);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
            const payload =
                target.channel === 'slack'
                    ? { text: `*${target.title}*\n${digest}` }
                    : {
                          digest,
                          exploreName: target.exploreName,
                          generatedAt: new Date().toISOString(),
                          projectUuid: target.projectUuid,
                          summaryUuid: target.summaryUuid,
                          title: target.title,
                      };
            const response = await fetch(parsed.toString(), {
                body: JSON.stringify(payload),
                headers: { 'content-type': 'application/json' },
                method: 'POST',
                signal: controller.signal,
            });
            if (!response.ok) {
                return {
                    deliveryStatus: 'failed',
                    lastDeliveryError: `HTTP ${response.status}`,
                };
            }
            return { deliveryStatus: 'sent', lastDeliveryError: null };
        } finally {
            clearTimeout(timer);
        }
    } catch (error) {
        return {
            deliveryStatus: 'failed',
            lastDeliveryError:
                error instanceof Error
                    ? error.message.slice(0, 180)
                    : 'Delivery error',
        };
    }
}

/**
 * Validates thread file upload size/MIME and extracts bounded plain text preview (#15).
 */
export function parseThreadAttachmentUpload(input: {
    contentBase64: string;
    filename: string;
    mimeType: string;
}): { extractedText: string; sizeBytes: number } {
    const normalizedMime = input.mimeType.split(';')[0].trim().toLowerCase();
    if (!ALLOWED_ATTACHMENT_MIMES.has(normalizedMime)) {
        throw new ParameterError(
            `Unsupported attachment MIME type: ${normalizedMime}`,
        );
    }
    const buf = Buffer.from(input.contentBase64, 'base64');
    if (buf.length === 0 || buf.length > MAX_ATTACHMENT_BYTES) {
        throw new ParameterError(
            'Attachment size must be between 1 byte and 512 KB.',
        );
    }
    if (normalizedMime.startsWith('image/')) {
        return {
            extractedText: `[Image attachment: ${input.filename} (${normalizedMime}, ${buf.length} bytes)]`,
            sizeBytes: buf.length,
        };
    }
    const decoded = buf.toString('utf8').replace(/\0/g, '').slice(0, 24_000);
    return {
        extractedText: decoded,
        sizeBytes: buf.length,
    };
}
