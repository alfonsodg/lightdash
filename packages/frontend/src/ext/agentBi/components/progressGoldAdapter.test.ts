import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentBiExploreSummary } from '../api';
import {
    buildProgressScopeFilters,
    loadProgressDataset,
    type ProgressPresetConfig,
} from './progressGoldAdapter';

const mockRunGoldMetricQuery = vi.fn();

vi.mock('./goldQueryFilters', async (importOriginal) => {
    const actual = (await importOriginal()) as Record<string, unknown>;
    return {
        ...actual,
        runGoldMetricQuery: (...args: unknown[]) =>
            mockRunGoldMetricQuery(...args),
    };
});

const PROGRESS_CONFIG: ProgressPresetConfig = {
    exploreName: 'fact_progress',
    fields: {
        actividadAvance: 'dim_rule_activity',
        area: 'dim_area_name',
        disciplina: 'dim_discipline_name',
        documento: 'fact_progress_doc',
        documentosCount: 'fact_progress_docs',
        fase: 'dim_phase_name',
        faseCode: 'dim_phase_code',
        frente: 'dim_front_name',
        hhGanadas: 'fact_progress_earned_hh',
        lineasCount: 'fact_progress_lines',
        metradoGanado: 'fact_progress_qty',
        partidaVenta: 'dim_item_ref',
        porcentajePonderado: 'fact_progress_weighted_pct',
        proyectoCode: 'dim_project_code',
        proyectoName: 'dim_project_name',
        semana: 'dim_period_week',
        unidadMetrado: 'fact_progress_unit',
    },
};

const EXPLORE: AgentBiExploreSummary = {
    baseTable: 'fact_progress',
    dimensions: Object.values(PROGRESS_CONFIG.fields).map((id) => ({
        id,
        label: id,
        table: 'fact_progress',
        type: 'string',
    })),
    label: 'Progress',
    metrics: [
        {
            id: 'fact_progress_earned_hh',
            label: 'HH',
            table: 'fact_progress',
            type: 'sum',
        },
        {
            id: 'fact_progress_qty',
            label: 'Qty',
            table: 'fact_progress',
            type: 'sum',
        },
        {
            id: 'fact_progress_weighted_pct',
            label: 'Pct',
            table: 'fact_progress',
            type: 'sum',
        },
        {
            id: 'fact_progress_lines',
            label: 'Lines',
            table: 'fact_progress',
            type: 'count',
        },
        {
            id: 'fact_progress_docs',
            label: 'Docs',
            table: 'fact_progress',
            type: 'count_distinct',
        },
    ],
    name: 'fact_progress',
};

describe('progressGoldAdapter (#32)', () => {
    beforeEach(() => {
        mockRunGoldMetricQuery.mockReset();
    });

    it('builds scoped filters including week range, area, front, discipline, and unit', () => {
        const filters = buildProgressScopeFilters(EXPLORE, PROGRESS_CONFIG, {
            area: 'AREA SECA',
            disciplina: 'ESTRUCTURAS',
            frente: '1000 PRELIMINARES',
            proyectoCode: 'P001',
            weekRange: [65, 67],
        });

        expect(filters).toEqual([
            {
                fieldId: 'dim_project_code',
                operator: 'equals',
                values: ['P001'],
            },
            {
                fieldId: 'dim_period_week',
                operator: 'inBetween',
                values: [65, 67],
            },
            {
                fieldId: 'dim_area_name',
                operator: 'equals',
                values: ['AREA SECA'],
            },
            {
                fieldId: 'dim_front_name',
                operator: 'equals',
                values: ['1000 PRELIMINARES'],
            },
            {
                fieldId: 'dim_discipline_name',
                operator: 'equals',
                values: ['ESTRUCTURAS'],
            },
        ]);
    });

    it('aggregates earned hours additively while keeping physical quantities isolated per unit', async () => {
        mockRunGoldMetricQuery
            // weeklyByDisc
            .mockResolvedValueOnce([
                {
                    dim_area_name: 'AREA SECA',
                    dim_discipline_name: 'ESTRUCTURAS',
                    dim_period_week: 66,
                    fact_progress_docs: 12,
                    fact_progress_earned_hh: 1500,
                    fact_progress_lines: 40,
                    fact_progress_weighted_pct: 4.5,
                },
                {
                    dim_area_name: 'AREA SECA',
                    dim_discipline_name: 'CIVIL',
                    dim_period_week: 67,
                    fact_progress_docs: 8,
                    fact_progress_earned_hh: 900,
                    fact_progress_lines: 20,
                    fact_progress_weighted_pct: 2.0,
                },
            ])
            // byUnitWeek
            .mockResolvedValueOnce([
                {
                    dim_discipline_name: 'ESTRUCTURAS',
                    dim_period_week: 66,
                    fact_progress_earned_hh: 1500,
                    fact_progress_qty: 81.84,
                    fact_progress_unit: 'TON',
                },
                {
                    dim_discipline_name: 'CIVIL',
                    dim_period_week: 67,
                    fact_progress_earned_hh: 900,
                    fact_progress_qty: 63.14,
                    fact_progress_unit: 'M',
                },
            ])
            // byFront
            .mockResolvedValueOnce([
                {
                    dim_area_name: 'AREA SECA',
                    dim_front_name: 'FRENTE 1',
                    fact_progress_docs: 20,
                    fact_progress_earned_hh: 2400,
                    fact_progress_lines: 60,
                },
            ])
            // byHierarchy
            .mockResolvedValueOnce([
                {
                    dim_area_name: 'AREA SECA',
                    dim_discipline_name: 'ESTRUCTURAS',
                    dim_front_name: 'FRENTE 1',
                    dim_item_ref: 'Montaje Estructura',
                    dim_phase_code: 'EST-01',
                    dim_phase_name: 'Estructuras',
                    fact_progress_docs: 12,
                    fact_progress_earned_hh: 1500,
                    fact_progress_lines: 40,
                    fact_progress_qty: 81.84,
                    fact_progress_unit: 'TON',
                    fact_progress_weighted_pct: 4.5,
                },
                {
                    dim_area_name: 'AREA SECA',
                    dim_discipline_name: 'CIVIL',
                    dim_front_name: 'FRENTE 1',
                    dim_item_ref: 'Cerco Malla',
                    dim_phase_code: 'CIV-02',
                    dim_phase_name: 'Obras Civiles',
                    fact_progress_docs: 8,
                    fact_progress_earned_hh: 900,
                    fact_progress_lines: 20,
                    fact_progress_qty: 63.14,
                    fact_progress_unit: 'M',
                    fact_progress_weighted_pct: 2.0,
                },
            ])
            // filterDims
            .mockResolvedValueOnce([
                {
                    dim_area_name: 'AREA SECA',
                    dim_discipline_name: 'ESTRUCTURAS',
                    dim_front_name: 'FRENTE 1',
                    dim_period_week: 66,
                    dim_project_code: 'P001',
                    dim_project_name: 'Project One',
                },
            ])
            // exactDocCount
            .mockResolvedValueOnce([
                {
                    fact_progress_docs: 19,
                    fact_progress_earned_hh: 2400,
                    fact_progress_lines: 60,
                    fact_progress_weighted_pct: 6.5,
                },
            ]);

        const ds = await loadProgressDataset(
            'proj-1',
            EXPLORE,
            PROGRESS_CONFIG,
        );

        expect(ds.totals.hhGanadas).toBe(2400);
        expect(ds.totals.documentosCount).toBe(19);
        expect(ds.totals.lineasCount).toBe(60);
        expect(ds.unitSummaries).toEqual([
            { hhGanadas: 1500, metradoGanado: 81.84, unit: 'TON' },
            { hhGanadas: 900, metradoGanado: 63.14, unit: 'M' },
        ]);
        expect(ds.units).toEqual(['TON', 'M']);
        expect(ds.hierarchyRows).toHaveLength(2);
    });
});
