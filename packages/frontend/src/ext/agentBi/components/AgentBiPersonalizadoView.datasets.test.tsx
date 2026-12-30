import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MantineBaseProvider from '../../../providers/MantineBaseProvider';
import { AgentBiPersonalizadoView } from './AgentBiPersonalizadoView';

const { MOCK_PRESET, mockFetchMetricPreview } = vi.hoisted(() => ({
    mockFetchMetricPreview: vi.fn(
        async (
            _proj: unknown,
            body: {
                exploreName: string;
                dimensions: string[];
                metrics: string[];
            },
        ) => ({
            results: {
                columns: {},
                dimensions: body.dimensions,
                metrics: body.metrics,
                rows: [],
            },
        }),
    ),
    MOCK_PRESET: {
        id: 'multi-preset',
        label: 'Multi Dataset',
        personalizado: {
            datasets: [
                {
                    exploreName: 'fact_worklogs',
                    id: 'worklogs',
                    label: 'Worklogs (Hours)',
                    metricOptions: [
                        { label: 'Total Hours', value: 'worklogs_hours' },
                    ],
                    officialTemplates: [
                        {
                            author: 'Ops',
                            badge: 'Official',
                            category: 'org' as const,
                            description: 'Hours template',
                            favorites: 1,
                            forks: 0,
                            id: 'tpl-w',
                            spec: {
                                chartType: 'bar' as const,
                                metric: 'worklogs_hours',
                                seriesBy: '',
                                title: 'Worklogs Weekly',
                                topN: 10,
                                xAxis: 'dim_week',
                            },
                            tags: [],
                            title: 'Worklogs Weekly',
                        },
                    ],
                    sourceLabel: 'Warehouse Worklogs',
                    subtitle: 'Source: fact_worklogs',
                    suggestedCommands: [
                        {
                            label: 'Weekly Hours',
                            spec: {
                                chartType: 'bar' as const,
                                metric: 'worklogs_hours',
                                seriesBy: '',
                                title: 'Weekly Hours',
                                topN: 10,
                                xAxis: 'dim_week',
                            },
                        },
                    ],
                },
                {
                    exploreName: 'fact_progress',
                    id: 'progress',
                    label: 'Progress (Production)',
                    metricOptions: [
                        {
                            label: 'Earned Hours',
                            value: 'progress_earned_hh',
                        },
                    ],
                    officialTemplates: [
                        {
                            author: 'OT',
                            badge: 'Official',
                            category: 'org' as const,
                            description: 'Progress template',
                            favorites: 2,
                            forks: 0,
                            id: 'tpl-p',
                            spec: {
                                chartType: 'bar' as const,
                                metric: 'progress_earned_hh',
                                seriesBy: '',
                                title: 'Earned Hours Weekly',
                                topN: 10,
                                xAxis: 'dim_week',
                            },
                            tags: [],
                            title: 'Earned Hours Weekly',
                        },
                    ],
                    sourceLabel: 'Warehouse Progress',
                    subtitle: 'Source: fact_progress',
                    suggestedCommands: [
                        {
                            label: 'Earned Hours by Week',
                            spec: {
                                chartType: 'bar' as const,
                                metric: 'progress_earned_hh',
                                seriesBy: '',
                                title: 'Earned Hours by Week',
                                topN: 10,
                                xAxis: 'dim_week',
                            },
                        },
                    ],
                },
            ],
            exploreName: 'fact_worklogs',
        },
    },
}));

vi.mock('echarts-for-react', () => ({
    default: () => <div data-testid="mock-echarts" />,
}));

vi.mock('../api', async (importOriginal) => {
    const actual = (await importOriginal()) as Record<string, unknown>;
    return {
        ...actual,
        fetchMetricPreview: (
            ...args: Parameters<typeof mockFetchMetricPreview>
        ) => mockFetchMetricPreview(...args),
        fetchRemoteFavorites: vi.fn(async () => []),
        fetchRemoteTemplates: vi.fn(async () => []),
    };
});

vi.mock('../hooks/useAgentBiPresets', () => ({
    useAgentBiPresets: () => ({
        isLoading: false,
        preset: MOCK_PRESET,
        presets: [MOCK_PRESET],
    }),
}));

describe('AgentBiPersonalizadoView datasets (#32)', () => {
    it('switches dataset explore, templates, and suggested commands dynamically', async () => {
        render(
            <MantineBaseProvider env="test">
                <AgentBiPersonalizadoView
                    explores={[
                        {
                            baseTable: 'fact_worklogs',
                            dimensions: [
                                {
                                    id: 'dim_week',
                                    label: 'Week',
                                    table: 'dim_period',
                                    type: 'number',
                                },
                            ],
                            label: 'Worklogs',
                            metrics: [
                                {
                                    id: 'worklogs_hours',
                                    label: 'Total Hours',
                                    table: 'fact_worklogs',
                                    type: 'sum',
                                },
                            ],
                            name: 'fact_worklogs',
                        },
                        {
                            baseTable: 'fact_progress',
                            dimensions: [
                                {
                                    id: 'dim_week',
                                    label: 'Week',
                                    table: 'dim_period',
                                    type: 'number',
                                },
                            ],
                            label: 'Progress',
                            metrics: [
                                {
                                    id: 'progress_earned_hh',
                                    label: 'Earned Hours',
                                    table: 'fact_progress',
                                    type: 'sum',
                                },
                            ],
                            name: 'fact_progress',
                        },
                    ]}
                    goldProjectUuid="proj-gold"
                    externalPreview={null}
                    lastAssistantText=""
                    streaming={false}
                    onSendNaturalQuery={vi.fn()}
                />
            </MantineBaseProvider>,
        );

        expect(screen.getByText('Source: fact_worklogs')).toBeInTheDocument();
        expect(screen.getByText('Worklogs Weekly')).toBeInTheDocument();

        const selector = screen.getByLabelText('Fuente / Explore');
        fireEvent.click(selector);
        fireEvent.click(await screen.findByText('Progress (Production)'));

        expect(
            await screen.findByText('Source: fact_progress'),
        ).toBeInTheDocument();
        expect(screen.getByText('Earned Hours Weekly')).toBeInTheDocument();

        const mismatchedCalls = mockFetchMetricPreview.mock.calls.filter(
            ([, payload]) => {
                const req = payload as {
                    exploreName: string;
                    metrics: string[];
                };
                return (
                    req.exploreName === 'fact_progress' &&
                    req.metrics.includes('worklogs_hours')
                );
            },
        );
        expect(mismatchedCalls).toEqual([]);
    });
});
