import { describe, expect, it } from 'vitest';
import { AGENT_BI_PREVIEW_MAX_ROWS } from '../api';
import {
    buildPersonalizadoChartModel,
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
});
