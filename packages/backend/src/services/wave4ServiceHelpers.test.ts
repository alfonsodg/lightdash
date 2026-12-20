import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
    assertSafeOutboundUrl,
    discoverExternalMcpToolBindings,
    dispatchScheduledDelivery,
    parseThreadAttachmentUpload,
} from './wave4ServiceHelpers';

vi.unstubAllGlobals();

describe('wave4ServiceHelpers (#12-#15)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        delete process.env.TEST_MCP_TOKEN;
    });

    it('blocks cloud metadata SSRF targets and non-HTTP URLs', () => {
        expect(() =>
            assertSafeOutboundUrl('http://169.254.169.254/latest/meta-data'),
        ).toThrow('Outbound URL target is blocked.');
        expect(() => assertSafeOutboundUrl('file:///etc/passwd')).toThrow(
            'Outbound URL must use http or https.',
        );
        expect(
            assertSafeOutboundUrl('https://mcp.example.com/sse').hostname,
        ).toBe('mcp.example.com');
    });

    it('discovers and executes dynamic external MCP tools over Streamable HTTP (#12)', async () => {
        const createDemoServer = () => {
            const srv = new McpServer({ name: 'demo-ext', version: '1.0.0' });
            srv.registerTool(
                'lookup_crew',
                {
                    description: 'Looks up crew count',
                    inputSchema: { crew: z.string() },
                },
                async ({ crew }) => ({
                    content: [{ text: `Crew ${crew}: 24`, type: 'text' }],
                }),
            );
            return srv;
        };

        const httpServer = createServer(async (req, res) => {
            const chunks: Buffer[] = [];
            for await (const ch of req) {
                chunks.push(ch as Buffer);
            }
            const parsed =
                chunks.length > 0
                    ? JSON.parse(Buffer.concat(chunks).toString('utf8'))
                    : undefined;
            const mcpServer = createDemoServer();
            const transport = new StreamableHTTPServerTransport({
                sessionIdGenerator: undefined,
            });
            res.on('close', () => {
                void transport.close();
                void mcpServer.close();
            });
            await mcpServer.connect(transport);
            await transport.handleRequest(req, res, parsed);
        });
        httpServer.listen(0, '127.0.0.1');
        await once(httpServer, 'listening');
        const { port } = httpServer.address() as AddressInfo;

        try {
            process.env.TEST_MCP_TOKEN = 'secret-tok';
            const audit = vi.fn().mockResolvedValue(undefined);
            const bindings = await discoverExternalMcpToolBindings(
                [
                    {
                        authHeaderEnv: 'TEST_MCP_TOKEN',
                        authMode: 'bearer',
                        enabled: true,
                        endpointUrl: `http://127.0.0.1:${port}/mcp`,
                        mcpUuid: 'mcp-1',
                        name: 'FieldDocs',
                        projectUuid: 'proj-1',
                    },
                    {
                        authHeaderEnv: null,
                        authMode: 'none',
                        enabled: true,
                        endpointUrl: 'http://127.0.0.1:59997/unreachable',
                        mcpUuid: 'mcp-2',
                        name: 'OfflineServer',
                        projectUuid: 'proj-1',
                    },
                ],
                audit,
            );

            expect(bindings).toHaveLength(1);
            expect(bindings[0].name).toBe('ext_mcp__fielddocs__lookup_crew');
            const result = await bindings[0].execute({ crew: '00038' });
            expect(JSON.stringify(result)).toContain('Crew 00038: 24');
            expect(audit).toHaveBeenCalledWith('FieldDocs', 'lookup_crew');
        } finally {
            await new Promise<void>((resolve) => {
                httpServer.close(() => {
                    resolve();
                });
            });
        }
    });

    it('dispatches Webhook/Slack scheduled summary payloads and captures HTTP errors (#13)', async () => {
        const mockFetch = vi
            .fn()
            .mockResolvedValueOnce({ ok: true, status: 200 })
            .mockResolvedValueOnce({ ok: false, status: 500 });
        vi.stubGlobal('fetch', mockFetch);

        const baseTarget = {
            channel: 'slack',
            createdBy: 'user-1',
            cron: '0 8 * * 1-5',
            deliveryStatus: null,
            enabled: true,
            exploreName: 'orders',
            lastDeliveryError: null,
            lastRunAt: null,
            lastSummary: null,
            nextRunAt: null,
            organizationUuid: 'org-1',
            projectUuid: 'proj-1',
            prompt: 'Daily brief',
            summaryUuid: 'sum-1',
            targetUrl: 'https://hooks.example.com/services/123',
            title: 'Daily Orders',
        };

        const sent = await dispatchScheduledDelivery(baseTarget, 'Orders +12%');
        expect(sent).toEqual({
            deliveryStatus: 'sent',
            lastDeliveryError: null,
        });
        expect(mockFetch).toHaveBeenCalledWith(
            'https://hooks.example.com/services/123',
            expect.objectContaining({ method: 'POST' }),
        );

        const failed = await dispatchScheduledDelivery(
            { ...baseTarget, channel: 'webhook' },
            'Orders +12%',
        );
        expect(failed).toEqual({
            deliveryStatus: 'failed',
            lastDeliveryError: 'HTTP 500',
        });

        const inApp = await dispatchScheduledDelivery(
            { ...baseTarget, channel: 'in_app', targetUrl: null },
            'Orders +12%',
        );
        expect(inApp.deliveryStatus).toBe('delivered_in_app');
    });

    it('validates thread file attachment MIME allowlist and size limits (#15)', () => {
        const csv = parseThreadAttachmentUpload({
            contentBase64: Buffer.from('col1,col2\na,10\n').toString('base64'),
            filename: 'report.csv',
            mimeType: 'text/csv; charset=utf-8',
        });
        expect(csv.sizeBytes).toBe(15);
        expect(csv.extractedText).toContain('col1,col2');

        expect(() =>
            parseThreadAttachmentUpload({
                contentBase64: Buffer.from('mz').toString('base64'),
                filename: 'bin.exe',
                mimeType: 'application/x-msdownload',
            }),
        ).toThrow('Unsupported attachment MIME type');

        const big = Buffer.alloc(600 * 1024, 'a').toString('base64');
        expect(() =>
            parseThreadAttachmentUpload({
                contentBase64: big,
                filename: 'huge.csv',
                mimeType: 'text/csv',
            }),
        ).toThrow('Attachment size');
    });
});
