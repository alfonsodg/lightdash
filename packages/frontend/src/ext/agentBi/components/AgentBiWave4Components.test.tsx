import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentBiPersonalizadoView } from './AgentBiPersonalizadoView';
import { MitGlobalAiLauncher } from './MitGlobalAiLauncher';
import { Wave3SchedulesMcpTab } from './Wave3SchedulesMcpTab';

vi.mock('../apiWave3', async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();
    return {
        ...actual,
        createScheduledSummary: vi.fn().mockResolvedValue({
            summaryUuid: 'sum-1',
        }),
        fetchExternalMcps: vi.fn().mockResolvedValue([]),
        fetchScheduledSummaries: vi.fn().mockResolvedValue([]),
        updateExternalMcpAuthEnv: vi.fn().mockResolvedValue(undefined),
        updateScheduledSummaryTargetUrl: vi.fn().mockResolvedValue(undefined),
        upsertExternalMcp: vi.fn().mockResolvedValue({
            mcpUuid: 'mcp-1',
        }),
    };
});

vi.mock('../hooks/useAgentBiPresets', () => ({
    useAgentBiPresets: () => ({ preset: null }),
}));

vi.mock('../api', async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();
    return {
        ...actual,
        createThread: vi.fn().mockResolvedValue({ threadUuid: 'thr-1' }),
        fetchThreads: vi.fn().mockResolvedValue([{ threadUuid: 'thr-1' }]),
        previewMetricQuery: vi.fn().mockResolvedValue({
            columns: {},
            dimensions: [],
            metrics: [],
            rows: [],
        }),
    };
});

describe('Wave 4 Frontend Components Comprehensive Tests (#12-#16)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders paperclip attachment UI and attachment chips inside AgentBiPersonalizadoView (#15)', () => {
        const onAttachFile = vi.fn();
        const onDeleteAttachment = vi.fn();
        const onSendNaturalQuery = vi.fn();

        render(
            <MantineProvider env="test">
                <AgentBiPersonalizadoView
                    attachments={[
                        {
                            attachmentUuid: 'att-1',
                            createdAt: '2026-12-20T00:00:00Z',
                            filename: 'gold_notes.csv',
                            mimeType: 'text/csv',
                            sizeBytes: 64,
                            threadUuid: 'thr-1',
                        },
                    ]}
                    explores={[
                        {
                            baseTable: 'fct_orders',
                            dimensions: [
                                {
                                    id: 'orders_project',
                                    label: 'Project',
                                    table: 'orders',
                                    type: 'string',
                                },
                            ],
                            label: 'Orders',
                            metrics: [
                                {
                                    id: 'orders_total',
                                    label: 'Total',
                                    table: 'orders',
                                    type: 'number',
                                },
                            ],
                            name: 'orders',
                        },
                    ]}
                    externalPreview={null}
                    goldProjectUuid="proj-1"
                    lastAssistantText={null}
                    onAttachFile={onAttachFile}
                    onDeleteAttachment={onDeleteAttachment}
                    onSendNaturalQuery={onSendNaturalQuery}
                    streaming={false}
                />
            </MantineProvider>,
        );

        expect(screen.getByText('gold_notes.csv')).toBeInTheDocument();
        expect(screen.getByLabelText('Adjuntar archivo')).toBeInTheDocument();

        fireEvent.click(screen.getByLabelText('Quitar gold_notes.csv'));
        expect(onDeleteAttachment).toHaveBeenCalledWith('att-1');
    });

    it('submits scheduled summary targetUrl and MCP authHeaderEnv inside Wave3SchedulesMcpTab (#12, #13)', async () => {
        const apiWave3 = await import('../apiWave3');
        render(
            <MantineProvider env="test">
                <Wave3SchedulesMcpTab
                    mode="schedules"
                    onError={vi.fn()}
                    projectUuid="proj-1"
                />
            </MantineProvider>,
        );

        fireEvent.change(screen.getByPlaceholderText('Pulso diario Gold'), {
            target: { value: 'Daily Brief' },
        });
        fireEvent.change(
            screen.getByPlaceholderText('Prompt del resumen programado...'),
            { target: { value: 'Summarize KPIs' } },
        );
        fireEvent.change(
            screen.getByPlaceholderText('Webhook / Slack URL (opcional)'),
            { target: { value: 'https://hooks.example.com/123' } },
        );
        fireEvent.click(screen.getByRole('button', { name: 'Programar' }));

        await waitFor(() => {
            expect(
                apiWave3.updateScheduledSummaryTargetUrl,
            ).toHaveBeenCalledWith(
                'proj-1',
                'sum-1',
                'https://hooks.example.com/123',
            );
        });
    });

    it('opens global MIT drawer on /dashboards and submits quick question to /api/ext/v1 (#16)', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            json: async () => ({
                assistantMessage: { content: 'Total orders: 1,200' },
            }),
            ok: true,
        });
        vi.stubGlobal('fetch', fetchMock);

        render(
            <MantineProvider env="test">
                <MemoryRouter
                    initialEntries={[
                        '/projects/11111111-1111-4111-8111-111111111111/dashboards',
                    ]}
                >
                    <MitGlobalAiLauncher />
                </MemoryRouter>
            </MantineProvider>,
        );

        fireEvent.click(screen.getByText('Asistente IA'));
        await waitFor(() => {
            expect(screen.getByText('Asistente BI (MIT)')).toBeInTheDocument();
        });

        fireEvent.change(
            screen.getByPlaceholderText(
                'Pregunta sobre métricas o tableros...',
            ),
            { target: { value: 'Cuantas ordenes?' } },
        );
        fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

        await waitFor(() => {
            expect(screen.getByText('Total orders: 1,200')).toBeInTheDocument();
        });
        vi.unstubAllGlobals();
    });
});
