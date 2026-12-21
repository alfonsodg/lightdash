import { FilterOperator } from '@lightdash/common';
import {
    buildMetricPreviewFilters,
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

describe('agentBiCatalogRouter metric preview bound and filters (#17)', () => {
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

    it('validates typed filters and rejects unsupported operators', () => {
        const valid = metricPreviewSchema.safeParse({
            dimensions: [],
            exploreName: 'fact_worklogs',
            filters: [
                {
                    fieldId: 'fact_worklogs_hours_bucket',
                    operator: 'greaterThan',
                    values: [0],
                },
                {
                    fieldId: 'dim_period_week',
                    operator: 'inBetween',
                    values: [60, 67],
                },
                {
                    fieldId: 'dim_project_code',
                    operator: 'equals',
                    values: ['PROJ-001'],
                },
            ],
            limit: 1,
            metrics: ['fact_worklogs_workers_count'],
        });
        expect(valid.success).toBe(true);

        const invalid = metricPreviewSchema.safeParse({
            exploreName: 'fact_worklogs',
            filters: [
                {
                    fieldId: 'dim_project_code',
                    operator: 'rawSqlInjection',
                    values: ['1=1'],
                },
            ],
            metrics: ['fact_worklogs_total_hours'],
        });
        expect(invalid.success).toBe(false);
    });

    it('translates metric preview filter rules into Lightdash Filters', () => {
        const compiled = buildMetricPreviewFilters([
            {
                fieldId: 'fact_worklogs_hours_bucket',
                operator: 'greaterThan',
                values: [0],
            },
            {
                fieldId: 'dim_period_week',
                operator: 'inBetween',
                values: [60, 67],
            },
        ]);
        expect(compiled.dimensions).toBeDefined();
        const rules =
            compiled.dimensions && 'and' in compiled.dimensions
                ? compiled.dimensions.and
                : [];
        expect(rules).toHaveLength(2);
        expect(rules[0]).toMatchObject({
            operator: FilterOperator.GREATER_THAN,
            target: { fieldId: 'fact_worklogs_hours_bucket' },
            values: [0],
        });
        expect(rules[1]).toMatchObject({
            operator: FilterOperator.IN_BETWEEN,
            target: { fieldId: 'dim_period_week' },
            values: [60, 67],
        });
    });

    it('supports isNull operator for unclassified category filters (#20)', () => {
        const parsed = metricPreviewSchema.safeParse({
            dimensions: ['dim_period_week'],
            exploreName: 'fact_worklogs',
            filters: [{ fieldId: 'dim_discipline', operator: 'isNull' }],
            metrics: ['fact_worklogs_total_hours'],
        });
        expect(parsed.success).toBe(true);

        const compiled = buildMetricPreviewFilters([
            { fieldId: 'dim_discipline', operator: 'isNull' },
        ]);
        const rules =
            compiled.dimensions && 'and' in compiled.dimensions
                ? compiled.dimensions.and
                : [];
        expect(rules[0]).toMatchObject({
            operator: FilterOperator.NULL,
            target: { fieldId: 'dim_discipline' },
        });
    });
});
