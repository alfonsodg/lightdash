import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadAnalyticsDataset } from './analyticsDatasetAdapter';

describe('analyticsDatasetAdapter generic explore mapping', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('maps arbitrary explore rows into weeklyPoints and hierarchyRows', async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    status: 'ok',
                    results: {
                        columns: {},
                        dimensions: [
                            'orders_period',
                            'orders_region',
                            'orders_channel',
                            'orders_category',
                        ],
                        metrics: ['orders_revenue', 'orders_count'],
                        rows: [
                            {
                                orders_period: '2026-W12',
                                orders_region: 'North',
                                orders_channel: 'Web',
                                orders_category: 'Hardware',
                                orders_revenue: 1240,
                                orders_count: 35,
                            },
                            {
                                orders_period: '2026-W13',
                                orders_region: 'South',
                                orders_channel: 'Retail',
                                orders_category: 'Software',
                                orders_revenue: 980,
                                orders_count: 28,
                            },
                        ],
                    },
                }),
                { status: 200 },
            ),
        );
        vi.stubGlobal('fetch', fetchMock);

        const dataset = await loadAnalyticsDataset('proj-demo', [
            {
                baseTable: 'orders',
                name: 'orders',
                label: 'Orders',
                dimensions: [
                    {
                        id: 'orders_period',
                        label: 'Period',
                        table: 'orders',
                        type: 'string',
                    },
                    {
                        id: 'orders_region',
                        label: 'Region',
                        table: 'orders',
                        type: 'string',
                    },
                    {
                        id: 'orders_channel',
                        label: 'Channel',
                        table: 'orders',
                        type: 'string',
                    },
                    {
                        id: 'orders_category',
                        label: 'Category',
                        table: 'orders',
                        type: 'string',
                    },
                ],
                metrics: [
                    {
                        id: 'orders_revenue',
                        label: 'Revenue',
                        table: 'orders',
                        type: 'sum',
                    },
                    {
                        id: 'orders_count',
                        label: 'Count',
                        table: 'orders',
                        type: 'count',
                    },
                ],
            },
        ]);

        expect(dataset.weeklyPoints).toHaveLength(2);
        expect(dataset.weeklyPoints[0]).toMatchObject({
            week: '2026-W12',
            area: 'North',
            frente: 'Web',
            disciplina: 'Hardware',
            proyecto: 'Orders',
            hhGastadas: 1240,
        });
        expect(dataset.proyectos).toEqual(['Orders']);
        expect(dataset.hierarchyRows).toHaveLength(2);
    });
});
