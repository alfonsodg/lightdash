import {
    CartesianSeriesType,
    ChartType,
    FeatureFlags,
    NotFoundError,
    ParameterError,
    type CreateSavedChart,
} from '@lightdash/common';
import express, { type Request, type Router } from 'express';
import { z } from 'zod';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
} from '../controllers/authentication';

export const saveChartBodySchema = z.object({
    chartType: z
        .enum([
            'bar',
            'stack',
            'horizontal_bar',
            'line',
            'area',
            'pie',
            'donut',
            'scatter',
            'table',
            'kpi',
        ])
        .default('bar'),
    description: z.string().max(500).optional(),
    dimensions: z.array(z.string().min(1)).max(10).default([]),
    exploreName: z.string().trim().min(1),
    filters: z.record(z.string(), z.unknown()).optional(),
    limit: z.number().int().min(1).max(5000).default(500),
    metrics: z.array(z.string().min(1)).min(1).max(10),
    name: z.string().trim().min(1).max(200),
    spaceUuid: z.string().uuid(),
});

export type SaveChartBody = z.output<typeof saveChartBodySchema>;

const buildChartConfig = (
    input: SaveChartBody,
    primaryDim: string | undefined,
    primaryMetric: string,
): CreateSavedChart['chartConfig'] => {
    if (input.chartType === 'table') {
        return { config: {}, type: ChartType.TABLE };
    }
    if (input.chartType === 'kpi') {
        return {
            config: { selectedField: primaryMetric },
            type: ChartType.BIG_NUMBER,
        };
    }
    if (input.chartType === 'pie' || input.chartType === 'donut') {
        return {
            config: {
                groupFieldIds: primaryDim ? [primaryDim] : [],
                isDonut: input.chartType === 'donut',
                metricId: primaryMetric,
            },
            type: ChartType.PIE,
        };
    }
    const seriesTypeMap: Partial<
        Record<SaveChartBody['chartType'], CartesianSeriesType>
    > = {
        area: CartesianSeriesType.AREA,
        line: CartesianSeriesType.LINE,
        scatter: CartesianSeriesType.SCATTER,
    };
    const seriesType =
        seriesTypeMap[input.chartType] ?? CartesianSeriesType.BAR;
    return {
        config: {
            eChartsConfig: {
                series: input.metrics.map((metric) => ({
                    encode: {
                        xRef: { field: primaryDim ?? metric },
                        yRef: { field: metric },
                    },
                    stack: input.chartType === 'stack' ? 'total' : undefined,
                    type: seriesType,
                })),
            },
            layout: {
                flipAxes: input.chartType === 'horizontal_bar',
                xField: primaryDim,
                yField: input.metrics,
            },
        },
        type: ChartType.CARTESIAN,
    };
};

/** Builds a valid MIT CreateSavedChart payload from a Personalizado or AI artifact spec. */
export const buildSavedChartPayload = (
    input: SaveChartBody,
): CreateSavedChart => {
    const primaryDim = input.dimensions[0];
    const primaryMetric = input.metrics[0];
    const columnOrder = [...input.dimensions, ...input.metrics];
    const chartConfig = buildChartConfig(input, primaryDim, primaryMetric);

    return {
        chartConfig,
        description: input.description,
        metricQuery: {
            additionalMetrics: [],
            dimensions: input.dimensions,
            exploreName: input.exploreName,
            filters: (input.filters ??
                {}) as CreateSavedChart['metricQuery']['filters'],
            limit: input.limit,
            metrics: input.metrics,
            sorts: primaryMetric
                ? [{ descending: true, fieldId: primaryMetric }]
                : [],
            tableCalculations: [],
        },
        name: input.name,
        spaceUuid: input.spaceUuid,
        tableConfig: {
            columnOrder,
        },
        tableName: input.exploreName,
    };
};

const requireFlag = async (req: Request): Promise<void> => {
    const { enabled } = await req.services.getFeatureFlagService().get({
        featureFlagId: FeatureFlags.AgentBi,
        user: req.user!,
    });
    if (!enabled) {
        throw new NotFoundError('Not found');
    }
};

/**
 * Express sub-router exposing project space listing and Saved Chart creation
 * for promoting Agent BI Personalizado visualizations into Lightdash Spaces.
 */
export const createSavedChartsExtRouter = (): Router => {
    const router = express.Router({ mergeParams: true });

    router.use(allowApiKeyAuthentication, isAuthenticated);

    router.get('/spaces', async (req, res, next) => {
        try {
            await requireFlag(req);
            const { projectUuid } = req.params as { projectUuid: string };
            await req.services
                .getAgentBiService()
                .requireProjectViewer(req.account!, projectUuid);
            const spaces = await req.services
                .getProjectService()
                .getSpaces(req.user!, projectUuid);
            res.json({
                results: spaces.map((s) => ({
                    name: s.name,
                    slug: s.slug,
                    spaceUuid: s.uuid,
                })),
                status: 'ok',
            });
        } catch (error) {
            next(error);
        }
    });

    router.post('/saved-charts', async (req, res, next) => {
        try {
            await requireFlag(req);
            const { projectUuid } = req.params as { projectUuid: string };
            const parsed = saveChartBodySchema.safeParse(req.body);
            if (!parsed.success) {
                throw new ParameterError('Invalid saved chart payload.');
            }
            const payload = buildSavedChartPayload(parsed.data);
            const saved = await req.services
                .getSavedChartService()
                .create(req.account!, projectUuid, payload);
            res.status(201).json({
                results: {
                    name: saved.name,
                    slug: saved.slug,
                    url: `/projects/${projectUuid}/saved/${saved.uuid}`,
                    uuid: saved.uuid,
                },
                status: 'ok',
            });
        } catch (error) {
            next(error);
        }
    });

    return router;
};
