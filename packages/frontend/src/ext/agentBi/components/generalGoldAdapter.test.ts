import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGENT_BI_PREVIEW_MAX_ROWS } from '../api';
import { type DetalladoGoldConfig } from './detalladoConfigSchema';
import {
    loadGeneralBucketRows,
    loadGeneralGoldDataset,
} from './generalGoldAdapter';

const SAMPLE_CONFIG: DetalladoGoldConfig = {
    sourceProjectUuid: '',
    exploreName: 'fact_worklogs',
    fields: {
        proyectoCode: 'dim_project_code',
        proyectoName: 'dim_project_name',
        semana: 'dim_period_week',
        disciplina: 'dim_discipline_name',
        cuadrilla: 'dim_crew_name',
        categoriaObrero: 'dim_worker_category',
        faseOrigen: 'dim_phase_origin_name',
        faseFinal: 'dim_phase_final_name',
        frente: 'dim_front_name',
        totalHoras: 'fact_worklogs_total_hours',
        cantidadHoras: 'fact_worklogs_hours_bucket',
        empleadosCount: 'fact_worklogs_workers_count',
        partesCount: 'fact_worklogs_reports_count',
        registrosCount: 'fact_worklogs_records_count',
    },
    thresholds: {
        revisarAlertPct: 3,
        refaseoToleranciaPct: 2,
        refaseoCriticoPct: 5,
        minHhCuadrilla: 150,
    },
    classification: {
        indirectosKeywords: '',
        campamentoKeywords: '',
        adicionalKeywords: '',
        standByKeywords: '',
        otrosKeywords: '',
    },
};

const mkExplore = () => {
    const f = SAMPLE_CONFIG.fields;
    const mk = (id: string) => ({ id, label: id, table: 't', type: 'string' });
    return {
        baseTable: 'fact_worklogs',
        name: 'fact_worklogs',
        label: 'fact_worklogs',
        dimensions: [
            f.proyectoCode,
            f.proyectoName,
            f.semana,
            f.disciplina,
            f.categoriaObrero,
            f.frente,
            f.cantidadHoras ?? '',
        ]
            .filter(Boolean)
            .map(mk),
        metrics: [
            f.totalHoras,
            f.partesCount,
            f.empleadosCount,
            f.registrosCount ?? '',
        ]
            .filter(Boolean)
            .map(mk),
    };
};

describe('generalGoldAdapter consistency (#17)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('uses AGENT_BI_PREVIEW_MAX_ROWS on project-weeks and filters non-worked <=0 hours in bucket query', async () => {
        const fetchMock = vi.fn().mockImplementation(
            async () =>
                new Response(
                    JSON.stringify({
                        status: 'ok',
                        results: {
                            columns: {},
                            dimensions: [],
                            metrics: [],
                            rows: [],
                        },
                    }),
                    { status: 200 },
                ),
        );
        vi.stubGlobal('fetch', fetchMock);

        await loadGeneralGoldDataset('proj-1', [mkExplore()], SAMPLE_CONFIG);

        const bodies = fetchMock.mock.calls.map(([, init]) =>
            JSON.parse(String((init as RequestInit).body)),
        );
        const projWeekCall = bodies.find((b) =>
            b.dimensions.includes(SAMPLE_CONFIG.fields.proyectoCode),
        );
        const bucketCall = bodies.find((b) =>
            b.dimensions.includes(SAMPLE_CONFIG.fields.cantidadHoras),
        );
        expect(projWeekCall.limit).toBe(AGENT_BI_PREVIEW_MAX_ROWS);
        expect(bucketCall.filters).toEqual([
            {
                fieldId: SAMPLE_CONFIG.fields.cantidadHoras,
                operator: 'greaterThan',
                values: [0],
            },
        ]);
    });

    it('scopes hour-bucket queries by selected project and week range', async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    status: 'ok',
                    results: {
                        columns: {},
                        dimensions: [],
                        metrics: [],
                        rows: [
                            {
                                [SAMPLE_CONFIG.fields.cantidadHoras ?? '']: 9,
                                [SAMPLE_CONFIG.fields.disciplina]: 'ENG',
                                [SAMPLE_CONFIG.fields.totalHoras]: 900,
                                [SAMPLE_CONFIG.fields.registrosCount ?? '']:
                                    100,
                            },
                        ],
                    },
                }),
                { status: 200 },
            ),
        );
        vi.stubGlobal('fetch', fetchMock);

        const rows = await loadGeneralBucketRows(
            'proj-1',
            mkExplore(),
            SAMPLE_CONFIG,
            {
                proyectoCode: 'PROJ-001',
                weekRange: [60, 67],
            },
        );
        expect(rows).toEqual([
            {
                bucket: '8 a 10 h',
                category: 'ENG',
                personasDia: 100,
                horas: 900,
            },
        ]);
        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(body.filters).toEqual([
            {
                fieldId: SAMPLE_CONFIG.fields.cantidadHoras,
                operator: 'greaterThan',
                values: [0],
            },
            {
                fieldId: SAMPLE_CONFIG.fields.proyectoCode,
                operator: 'equals',
                values: ['PROJ-001'],
            },
            {
                fieldId: SAMPLE_CONFIG.fields.semana,
                operator: 'inBetween',
                values: [60, 67],
            },
        ]);
    });
});
