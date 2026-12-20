import {
    createCatalogExtRouter,
    METRIC_PREVIEW_MAX_LIMIT,
    metricPreviewSchema,
} from './agentBiCatalogRouter';

describe('agentBiCatalogRouter', () => {
    it('exports a valid Express router factory', () => {
        const router = createCatalogExtRouter();
        expect(typeof router).toBe('function');
        expect(Array.isArray(router.stack)).toBe(true);
        expect(router.stack.length).toBe(2);
    });
});

describe('agentBiCatalogRouter metric preview bound', () => {
    it('accepts the Agent BI row bound and rejects values above it', () => {
        const base = {
            exploreName: 'fact_worklogs',
            dimensions: ['a'],
            metrics: ['b'],
        };
        expect(METRIC_PREVIEW_MAX_LIMIT).toBe(100000);
        expect(
            metricPreviewSchema.safeParse({
                ...base,
                limit: METRIC_PREVIEW_MAX_LIMIT,
            }).success,
        ).toBe(true);
        expect(
            metricPreviewSchema.safeParse({
                ...base,
                limit: METRIC_PREVIEW_MAX_LIMIT + 1,
            }).success,
        ).toBe(false);
    });
});
