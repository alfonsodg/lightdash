import { describe, expect, it } from 'vitest';
import { AGENT_BI_PREVIEW_MAX_ROWS } from '../api';
import { DEFAULT_DETALLADO_GOLD_CONFIG } from './detalladoConfigSchema';
import { ONLY_WORKERS_FILTER_VALUE } from './goldQueryFilters';
import {
    buildPersonalizadoChartModel,
    buildPersonalizadoFilters,
    buildPersonalizadoTableModel,
    computePersonalizadoQueryLimit,
} from './personalizadoQueryHelpers';

describe('personalizadoQueryHelpers (#18)', () => {
    it('requests full aggregated rows instead of truncating at topN * 8', () => {
        expect(
            computePersonalizadoQueryLimit({
                chartType: 'stack',
                metric: 'fact_worklogs_total_hours',
                seriesBy: 'dim_discipline_name',
                title: 'Hours by week and discipline',
                topN: 15,
                xAxis: 'dim_period_week',
            }),
        ).toBe(AGENT_BI_PREVIEW_MAX_ROWS);

        expect(
            computePersonalizadoQueryLimit({
                chartType: 'bar',
                metric: 'fact_worklogs_total_hours',
                seriesBy: '',
                title: 'Hours by crew',
                topN: 10,
                xAxis: 'dim_crew_name',
            }),
        ).toBe(AGENT_BI_PREVIEW_MAX_ROWS);
    });

    it('sorts week X-axis ascending, preserves full totalVal, and picks top-6 series by total sum descending', () => {
        const rows = [
            // Insert low-total series first on W10 (as if row-sorted by one peak cell)
            {
                dim_period_semana: 10,
                dim_discipline_name: 'SURVEY',
                fact_worklogs_total_hours: 100,
            },
            {
                dim_period_semana: 7,
                dim_discipline_name: 'CIVIL',
                fact_worklogs_total_hours: 500,
            },
            {
                dim_period_semana: 10,
                dim_discipline_name: 'CIVIL',
                fact_worklogs_total_hours: 600,
            },
            {
                dim_period_semana: 8,
                dim_discipline_name: 'MECH',
                fact_worklogs_total_hours: 400,
            },
            {
                dim_period_semana: 9,
                dim_discipline_name: 'ELEC',
                fact_worklogs_total_hours: 350,
            },
            {
                dim_period_semana: 9,
                dim_discipline_name: 'GENERAL',
                fact_worklogs_total_hours: 300,
            },
            {
                dim_period_semana: 9,
                dim_discipline_name: 'QA',
                fact_worklogs_total_hours: 250,
            },
            {
                dim_period_semana: 9,
                dim_discipline_name: 'SAFETY',
                fact_worklogs_total_hours: 200,
            },
            {
                dim_period_semana: 9,
                dim_discipline_name: 'MINOR',
                fact_worklogs_total_hours: 10,
            },
        ];

        const model = buildPersonalizadoChartModel(rows, {
            xKey: 'dim_period_semana',
            sKey: 'dim_discipline_name',
            mKey: 'fact_worklogs_total_hours',
            chartType: 'stack',
            topN: 15,
        });

        expect(model.xLabels).toEqual(['7', '8', '9', '10']);
        expect(model.totalVal).toBe(2710);
        // Top 6 series by sum DESC: CIVIL(1100), MECH(400), ELEC(350), GENERAL(300), QA(250), SAFETY(200)
        expect(model.seriesData.map((s) => s.name)).toEqual([
            'CIVIL',
            'MECH',
            'ELEC',
            'GENERAL',
            'QA',
            'SAFETY',
        ]);
    });

    it('builds multi-series table model including every series and row total (#20)', () => {
        const model = buildPersonalizadoChartModel(
            [
                { x: 'S60', s: 'CIVIL', m: 120 },
                { x: 'S60', s: 'MECH', m: 80 },
                { x: 'S61', s: 'CIVIL', m: 150 },
            ],
            {
                xKey: 'x',
                sKey: 's',
                mKey: 'm',
                chartType: 'table',
                topN: 10,
            },
        );
        const tbl = buildPersonalizadoTableModel(model);
        expect(tbl.seriesHeaders).toEqual(['CIVIL', 'MECH']);
        expect(tbl.showTotal).toBe(true);
        expect(tbl.rows).toEqual([
            { label: 'S60', values: [120, 80], total: 200 },
            { label: 'S61', values: [150, 0], total: 150 },
        ]);
    });

    it('keeps the most recent topN weeks in ascending order on week axes (#44)', () => {
        const rows = [33, 45, 52, 66, 67, 68].map((w) => ({
            dim_period_semana: w,
            metric_hh: w * 10,
        }));
        const model = buildPersonalizadoChartModel(rows, {
            xKey: 'dim_period_semana',
            sKey: '',
            mKey: 'metric_hh',
            chartType: 'bar',
            topN: 3,
        });
        expect(model.xLabels).toEqual(['66', '67', '68']);
    });

    it('compiles Personalizado WHERE filters for CR, week range, discipline, workers-only, and frente (#22)', () => {
        const cfg = {
            ...DEFAULT_DETALLADO_GOLD_CONFIG,
            exploreName: 'fact_worklogs',
            fields: {
                ...DEFAULT_DETALLADO_GOLD_CONFIG.fields,
                proyectoCode: 'dim_project_code',
                semana: 'dim_period_week',
                disciplina: 'dim_discipline',
                categoriaObrero: 'dim_worker_category',
                frente: 'dim_zone',
                totalHoras: 'fact_worklogs_total_hours',
                empleadosCount: 'fact_worklogs_workers',
                partesCount: 'fact_worklogs_reports',
            },
        };
        const field = (id: string) => ({
            id,
            label: id,
            table: 't',
            type: 'string',
        });
        const explore = {
            baseTable: 'fact_worklogs',
            name: 'fact_worklogs',
            label: 'fact_worklogs',
            dimensions: Object.values(cfg.fields).filter(Boolean).map(field),
            metrics: [cfg.fields.totalHoras].map(field),
        };

        const filters = buildPersonalizadoFilters(explore, cfg, {
            proyectoCode: 'PROJ-1',
            weekRange: [60, 67],
            disciplina: 'Sin clasificar',
            categoriaFilter: ONLY_WORKERS_FILTER_VALUE,
            nonWorkerExclude: ['NON_WORKER'],
            frente: 'ZONE-A',
        });

        expect(filters).toEqual([
            {
                fieldId: 'dim_project_code',
                operator: 'equals',
                values: ['PROJ-1'],
            },
            {
                fieldId: 'dim_period_week',
                operator: 'inBetween',
                values: [60, 67],
            },
            {
                fieldId: 'dim_discipline',
                operator: 'isNull',
            },
            {
                fieldId: 'dim_worker_category',
                operator: 'notEquals',
                values: ['NON_WORKER'],
            },
            {
                fieldId: 'dim_zone',
                operator: 'equals',
                values: ['ZONE-A'],
            },
        ]);
    });
});
