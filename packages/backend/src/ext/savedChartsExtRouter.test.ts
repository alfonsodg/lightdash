import { ChartType } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    buildSavedChartPayload,
    createSavedChartsExtRouter,
    saveChartBodySchema,
} from './savedChartsExtRouter';

const SPACE_UUID = '11111111-1111-4111-8111-111111111111';

describe('savedChartsExtRouter', () => {
    it('exports /spaces and /saved-charts routes', () => {
        const router = createSavedChartsExtRouter();
        const paths = router.stack
            .filter((layer) => layer.route)
            .map((layer) => layer.route?.path);
        expect(paths).toEqual(
            expect.arrayContaining(['/spaces', '/saved-charts']),
        );
    });

    it('builds valid cartesian, table, and big-number saved chart payloads', () => {
        const parsed = saveChartBodySchema.parse({
            chartType: 'line',
            dimensions: ['orders_month'],
            exploreName: 'orders',
            metrics: ['orders_revenue'],
            name: 'Monthly Revenue',
            spaceUuid: SPACE_UUID,
        });
        const cartesian = buildSavedChartPayload(parsed);
        expect(cartesian.chartConfig.type).toBe(ChartType.CARTESIAN);
        expect(cartesian.tableName).toBe('orders');
        expect(cartesian.metricQuery.metrics).toEqual(['orders_revenue']);

        const table = buildSavedChartPayload({ ...parsed, chartType: 'table' });
        expect(table.chartConfig.type).toBe(ChartType.TABLE);

        const kpi = buildSavedChartPayload({ ...parsed, chartType: 'kpi' });
        expect(kpi.chartConfig.type).toBe(ChartType.BIG_NUMBER);

        const donut = buildSavedChartPayload({
            ...parsed,
            chartType: 'donut',
            filters: { dimensions: { and: [], id: 'root' } },
        });
        expect(donut.chartConfig.type).toBe(ChartType.PIE);
        expect(donut.metricQuery.filters).toEqual({
            dimensions: { and: [], id: 'root' },
        });
    });
});
