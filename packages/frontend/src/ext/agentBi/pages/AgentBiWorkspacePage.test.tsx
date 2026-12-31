import { FilterOperator } from '@lightdash/common';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import MantineBaseProvider from '../../../providers/MantineBaseProvider';
import { decideApproval } from '../api';
import { streamThreadTurn } from '../hooks/useAgentBiStream';
import { AgentBiLocaleProvider } from '../i18n/AgentBiLocaleContext';
import AgentBiWorkspacePage from './AgentBiWorkspacePage';

vi.mock('../hooks/useAgentBiThreads', () => ({
    useAgentBiThreads: () => ({
        create: vi.fn(),
        data: [{ threadUuid: 'thread-1', title: 'Thread' }],
        error: null,
        isLoading: false,
    }),
}));

vi.mock('../hooks/useAgentBiMessages', () => ({
    useAgentBiMessages: () => ({ data: [] }),
}));

vi.mock('../components/ProjectSkillsModal', () => ({
    default: () => null,
}));

vi.mock('../components/AgentBiChartRenderer', () => ({
    default: ({ output }: { output: { kind: string } }) => (
        <div data-testid={`chart-kind-${output.kind}`} />
    ),
}));

vi.mock('../api', () => ({
    decideApproval: vi.fn(async () => {}),
    fetchMetricPreview: vi.fn(async () => null),
    fetchProjectExplores: vi.fn(async () => []),
    fetchProjectSchemas: vi.fn(async () => ['operations', 'analytics']),
}));

vi.mock('../hooks/useProjectExplores', () => ({
    useProjectExplores: () => ({
        data: [],
        error: null,
        isLoading: false,
        refetch: vi.fn(),
    }),
}));

vi.mock('../hooks/useAgentBiStream', () => ({
    streamThreadTurn: vi.fn(async () => {}),
}));

describe('AgentBiWorkspacePage', () => {
    it('opens without a dashboard store', () => {
        render(
            <MantineBaseProvider env="test">
                <MemoryRouter>
                    <AgentBiWorkspacePage />
                </MemoryRouter>
            </MantineBaseProvider>,
        );

        expect(
            screen.getByTestId('agent-bi-overview-board'),
        ).toBeInTheDocument();
        fireEvent.click(screen.getByText('Personalizado'));
        expect(
            screen.getByLabelText('Escribe tu consulta'),
        ).toBeInTheDocument();
    });

    it('sends the current dashboard context with a question', async () => {
        const filters = {
            dimensions: [
                {
                    id: 'region',
                    label: undefined,
                    operator: FilterOperator.EQUALS,
                    target: { fieldId: 'orders_region', tableName: 'orders' },
                    values: ['EU'],
                },
            ],
            metrics: [],
            tableCalculations: [],
        };
        render(
            <MantineBaseProvider env="test">
                <MemoryRouter>
                    <AgentBiWorkspacePage
                        dashboardContext={{
                            activeTab: 'Overview',
                            dashboardFilters: filters,
                            dashboardSlug: 'revenue',
                            dateZoom: 'month',
                            parameters: { currency: 'EUR' },
                        }}
                    />
                </MemoryRouter>
            </MantineBaseProvider>,
        );
        fireEvent.click(screen.getByText('Personalizado'));
        fireEvent.change(screen.getByLabelText('Escribe tu consulta'), {
            target: { value: 'What changed?' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
        await waitFor(() =>
            expect(streamThreadTurn).toHaveBeenCalledWith(
                expect.objectContaining({
                    pinnedContext: { kind: 'dashboard', slug: 'revenue' },
                    runtimeOverrides: {
                        activeTab: 'Overview',
                        dateZoom: 'month',
                        filters,
                        locale: 'es',
                        parameters: { currency: 'EUR' },
                    },
                    userText: 'What changed?',
                }),
                expect.any(Function),
                expect.any(AbortSignal),
            ),
        );
    });

    it('renders query artifacts delivered by the stream', async () => {
        vi.mocked(streamThreadTurn).mockReset();
        vi.mocked(streamThreadTurn).mockImplementationOnce(
            async (_input, onEvent) => {
                onEvent({
                    type: 'chart_artifact',
                    data: {
                        kind: 'query',
                        preview: {
                            columns: {
                                orders_count: {
                                    format: null,
                                    label: 'Orders',
                                    type: 'number',
                                },
                                orders_status: {
                                    format: null,
                                    label: 'Status',
                                    type: 'string',
                                },
                            },
                            dimensions: ['orders_status'],
                            metrics: ['orders_count'],
                            rows: [
                                {
                                    orders_count: 3,
                                    orders_status: 'complete',
                                },
                            ],
                        },
                        tool: 'run_metric_query',
                        uuid: 'query-1',
                    },
                });
            },
        );
        render(
            <MantineBaseProvider env="test">
                <MemoryRouter>
                    <AgentBiWorkspacePage />
                </MemoryRouter>
            </MantineBaseProvider>,
        );
        fireEvent.click(screen.getByText('Personalizado'));
        fireEvent.change(screen.getByLabelText('Escribe tu consulta'), {
            target: { value: 'Count orders by status.' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

        expect(
            await screen.findByTestId('chart-kind-echarts'),
        ).toBeInTheDocument();
    });

    it('resumes an approved action with its original context', async () => {
        vi.mocked(streamThreadTurn).mockReset();
        vi.mocked(streamThreadTurn).mockImplementationOnce(
            async (_input, onEvent) => {
                onEvent({
                    type: 'approval_required',
                    data: {
                        approvalUuid: 'approval-1',
                        input: { sql: 'select 1' },
                        tool: 'run_sql',
                    },
                });
            },
        );
        const view = (dashboardSlug: string) => (
            <MantineBaseProvider env="test">
                <MemoryRouter>
                    <AgentBiWorkspacePage
                        dashboardContext={{
                            dashboardSlug,
                            activeTab: 'Overview',
                            dateZoom: 'month',
                            dashboardFilters: {
                                dimensions: [],
                                metrics: [],
                                tableCalculations: [],
                            },
                            parameters: { currency: 'EUR' },
                        }}
                    />
                </MemoryRouter>
            </MantineBaseProvider>
        );
        const { rerender } = render(view('revenue'));
        fireEvent.click(screen.getByText('Personalizado'));
        fireEvent.change(screen.getByLabelText('Escribe tu consulta'), {
            target: { value: 'Run it' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
        await screen.findByRole('button', { name: 'Aprobar' });
        rerender(view('other-dashboard'));
        fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
        await waitFor(() => expect(decideApproval).toHaveBeenCalled());
        await waitFor(() =>
            expect(streamThreadTurn).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    pinnedContext: { kind: 'dashboard', slug: 'revenue' },
                    resumeApproved: {
                        approvalUuid: 'approval-1',
                        input: { sql: 'select 1' },
                        tool: 'run_sql',
                    },
                }),
                expect.any(Function),
                expect.any(AbortSignal),
            ),
        );
        expect(vi.mocked(streamThreadTurn).mock.calls[1][0]).not.toHaveProperty(
            'userText',
        );
    });

    it('renders 3 panels and collapses/expands both sidebars independently', () => {
        localStorage.clear();
        render(
            <MantineBaseProvider env="test">
                <MemoryRouter>
                    <AgentBiWorkspacePage />
                </MemoryRouter>
            </MantineBaseProvider>,
        );

        fireEvent.click(screen.getByText('Personalizado'));
        expect(screen.getByTestId('agent-bi-left-sidebar')).toBeInTheDocument();
        expect(screen.getByText('Esquemas de sesión')).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Agregar pestaña' }),
        ).toBeInTheDocument();
        expect(
            screen.getByTestId('agent-bi-right-sidebar'),
        ).toBeInTheDocument();

        fireEvent.click(
            screen.getByRole('button', {
                name: 'Colapsar espacios de trabajo',
            }),
        );
        expect(
            screen.getByRole('button', {
                name: 'Expandir espacios de trabajo',
            }),
        ).toBeInTheDocument();
        expect(
            screen.getByLabelText('Escribe tu consulta'),
        ).toBeInTheDocument();

        fireEvent.click(
            screen.getByRole('button', { name: 'Colapsar asistente' }),
        );
        expect(
            screen.getByRole('button', { name: 'Expandir asistente' }),
        ).toBeInTheDocument();

        fireEvent.click(
            screen.getByRole('button', {
                name: 'Expandir espacios de trabajo',
            }),
        );
        expect(screen.getByText('Espacios de trabajo')).toBeInTheDocument();
        fireEvent.click(
            screen.getByRole('button', { name: 'Expandir asistente' }),
        );
        expect(
            screen.getByLabelText('Escribe tu consulta'),
        ).toBeInTheDocument();
    });

    it('switches UI labels live between ES and EN when toggled', () => {
        localStorage.clear();
        render(
            <MantineBaseProvider env="test">
                <MemoryRouter>
                    <AgentBiLocaleProvider>
                        <AgentBiWorkspacePage />
                    </AgentBiLocaleProvider>
                </MemoryRouter>
            </MantineBaseProvider>,
        );

        fireEvent.click(screen.getByText('Personalizado'));
        expect(screen.getByText('Espacios de trabajo')).toBeInTheDocument();
        fireEvent.click(screen.getByText('EN'));
        expect(screen.getByText('Workspaces')).toBeInTheDocument();
        expect(screen.getByText('Session Schemas')).toBeInTheDocument();
        expect(screen.getByLabelText('Ask a question')).toBeInTheDocument();
    });

    it('switches between General, Detallado, and Personalizado and opens metric builder', async () => {
        localStorage.clear();
        render(
            <MantineBaseProvider env="test">
                <MemoryRouter>
                    <AgentBiLocaleProvider>
                        <AgentBiWorkspacePage />
                    </AgentBiLocaleProvider>
                </MemoryRouter>
            </MantineBaseProvider>,
        );

        fireEvent.click(screen.getByText('General'));
        expect(
            screen.getByTestId('agent-bi-overview-board'),
        ).toBeInTheDocument();
        expect(
            screen.getByText(
                'Vista portafolio · Seguimiento del parte diario de mano de obra',
            ),
        ).toBeInTheDocument();

        fireEvent.click(screen.getByText('Detallado'));
        expect(screen.getByTestId('agent-bi-focused-view')).toBeInTheDocument();
        expect(
            await screen.findByText('Resumen gerencial'),
        ).toBeInTheDocument();
        expect(screen.getByText('HH obreras')).toBeInTheDocument();

        fireEvent.click(screen.getByText('Crear métrica'));
        expect(
            screen.getByText('Crear métrica personalizada'),
        ).toBeInTheDocument();
    });

    it('allows warehouse queries on follow-up questions sent from floating overview assistant', async () => {
        vi.mocked(streamThreadTurn).mockReset();
        vi.mocked(streamThreadTurn).mockResolvedValueOnce(undefined);
        render(
            <MantineBaseProvider env="test">
                <MemoryRouter>
                    <AgentBiLocaleProvider>
                        <AgentBiWorkspacePage />
                    </AgentBiLocaleProvider>
                </MemoryRouter>
            </MantineBaseProvider>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Asistente IA' }));
        const input = screen.getByPlaceholderText(
            /Pregunta sobre métricas, tablas/i,
        );
        fireEvent.change(input, {
            target: { value: '¿Cuántas HH se gastaron el 15/12?' },
        });
        fireEvent.click(
            screen.getByRole('button', { name: 'Enviar consulta' }),
        );

        await waitFor(() => expect(streamThreadTurn).toHaveBeenCalled());
        const sentUserText = vi.mocked(streamThreadTurn).mock.calls[0]?.[0]
            ?.userText as string;
        expect(sentUserText).toContain('¿Cuántas HH se gastaron el 15/12?');
        expect(sentUserText).not.toContain('No uses herramientas externas');
        expect(sentUserText).not.toContain('Do not call any tools');
    });
});
