import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGENT_BI_PREVIEW_MAX_ROWS } from '../api';
import { type DetalladoGoldConfig } from './detalladoConfigSchema';
import {
    loadGeneralBucketRows,
    loadGeneralByPeriod,
    loadGeneralGoldDataset,
    loadGeneralProjectPeriods,
} from './generalGoldAdapter';
import {
    ONLY_WORKERS_FILTER_VALUE,
    resolveNonWorkerExcludeValues,
} from './goldQueryFilters';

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

describe('generalGoldAdapter consistency (#17, #19)', () => {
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
        const projWeekCall = bodies.find(
            (b) =>
                b.dimensions.includes(SAMPLE_CONFIG.fields.proyectoCode) &&
                b.dimensions.includes(SAMPLE_CONFIG.fields.proyectoName),
        );
        const bucketCall = bodies.find((b) =>
            b.dimensions.includes(SAMPLE_CONFIG.fields.cantidadHoras),
        );
        const over12Call = bodies.find(
            (b) =>
                Array.isArray(b.filters) &&
                b.filters.some(
                    (f: { operator: string; values?: number[] }) =>
                        f.operator === 'greaterThan' && f.values?.[0] === 12,
                ),
        );
        expect(projWeekCall.limit).toBe(AGENT_BI_PREVIEW_MAX_ROWS);
        expect(over12Call).toBeDefined();
        expect(bucketCall.filters).toEqual([
            {
                fieldId: SAMPLE_CONFIG.fields.cantidadHoras,
                operator: 'greaterThan',
                values: [0],
            },
        ]);
    });

    it('computes partesOk/partesRevisar from >12h daily shifts instead of weekly avg and labels null as Sin clasificar (#19)', async () => {
        const f = SAMPLE_CONFIG.fields;
        const fetchMock = vi.fn().mockImplementation(async (_u, init) => {
            const body = JSON.parse(String((init as RequestInit).body));
            const isOver12 =
                Array.isArray(body.filters) &&
                body.filters.some(
                    (flt: { operator: string; values?: number[] }) =>
                        flt.operator === 'greaterThan' &&
                        flt.values?.[0] === 12,
                );
            let rows: Array<Record<string, unknown>> = [];
            if (isOver12) {
                rows = [
                    {
                        [f.proyectoCode]: 'PROJ-001',
                        [f.semana]: 67,
                        [f.partesCount]: 4,
                    },
                ];
            } else if (body.dimensions.includes(f.proyectoName)) {
                rows = [
                    {
                        [f.proyectoCode]: 'PROJ-001',
                        [f.proyectoName]: 'Area Seca',
                        [f.semana]: 67,
                        [f.totalHoras]: 71118,
                        [f.partesCount]: 686,
                        [f.empleadosCount]: 2061,
                    },
                    {
                        [f.proyectoCode]: 'PROJ-001',
                        [f.proyectoName]: 'Area Seca',
                        [f.semana]: 61,
                        [f.totalHoras]: 101533,
                        [f.partesCount]: 950,
                        [f.empleadosCount]: 1692,
                    },
                ];
            } else if (body.dimensions.includes(f.disciplina)) {
                rows = [
                    {
                        [f.semana]: 67,
                        [f.disciplina]: 'GENERAL',
                        [f.totalHoras]: 1000,
                        [f.empleadosCount]: 20,
                    },
                    {
                        [f.semana]: 67,
                        [f.disciplina]: null,
                        [f.totalHoras]: 500,
                        [f.empleadosCount]: 10,
                    },
                ];
            }
            return new Response(
                JSON.stringify({
                    status: 'ok',
                    results: {
                        columns: {},
                        dimensions: body.dimensions,
                        metrics: body.metrics,
                        rows,
                    },
                }),
                { status: 200 },
            );
        });
        vi.stubGlobal('fetch', fetchMock);

        const ds = await loadGeneralGoldDataset(
            'proj-1',
            [mkExplore()],
            SAMPLE_CONFIG,
        );

        const s67 = ds.projectPeriods.find((p) => p.semanaNum === 67);
        const s61 = ds.projectPeriods.find((p) => p.semanaNum === 61);
        expect(s67).toMatchObject({
            partes: 686,
            partesOk: 682,
            partesRevisar: 4,
            status: 'Revisar',
        });
        expect(s61).toMatchObject({
            partes: 950,
            partesOk: 950,
            partesRevisar: 0,
            status: 'OK',
        });
        expect(ds.disciplines).toEqual(['GENERAL', 'Sin clasificar']);
        expect(
            ds.byPeriod.disciplina.some((d) => d.category === 'General'),
        ).toBe(false);
    });

    it('scopes hour-bucket and byPeriod queries by selected project and week range', async () => {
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
                                [SAMPLE_CONFIG.fields.disciplina]: null,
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
                category: 'Sin clasificar',
                personasDia: 100,
                horas: 900,
            },
        ]);

        await loadGeneralByPeriod('proj-1', mkExplore(), SAMPLE_CONFIG, {
            proyectoCode: 'PROJ-001',
        });
        const periodBody = JSON.parse(
            String(fetchMock.mock.calls[1]?.[1]?.body),
        );
        expect(periodBody.filters).toEqual([
            {
                fieldId: SAMPLE_CONFIG.fields.proyectoCode,
                operator: 'equals',
                values: ['PROJ-001'],
            },
        ]);
    });

    it('emits isNull for Sin clasificar and scopes projectPeriods by discipline (#20)', async () => {
        const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
            const body = JSON.parse(String(init?.body ?? '{}'));
            const f = SAMPLE_CONFIG.fields;
            const isOver12 = (body.filters ?? []).some(
                (rule: { fieldId: string; operator: string }) =>
                    rule.fieldId === f.cantidadHoras &&
                    rule.operator === 'greaterThan',
            );
            const rows = isOver12
                ? [
                      {
                          [f.proyectoCode]: 'P1',
                          [f.semana]: 67,
                          [f.partesCount]: 1,
                      },
                  ]
                : [
                      {
                          [f.proyectoCode]: 'P1',
                          [f.proyectoName]: 'Proj 1',
                          [f.semana]: 67,
                          [f.totalHoras]: 618,
                          [f.partesCount]: 10,
                          [f.empleadosCount]: 15,
                      },
                  ];
            return new Response(
                JSON.stringify({
                    status: 'ok',
                    results: {
                        columns: {},
                        dimensions: body.dimensions,
                        metrics: body.metrics,
                        rows,
                    },
                }),
                { status: 200 },
            );
        });
        vi.stubGlobal('fetch', fetchMock);

        const scoped = await loadGeneralProjectPeriods(
            'proj-1',
            mkExplore(),
            SAMPLE_CONFIG,
            { disciplina: 'Sin clasificar' },
        );
        expect(scoped).toHaveLength(1);
        expect(scoped[0]).toMatchObject({
            proyectoCode: 'P1',
            horas: 618,
            partes: 10,
            partesOk: 9,
            partesRevisar: 1,
        });

        const firstBody = JSON.parse(
            String(fetchMock.mock.calls[0]?.[1]?.body),
        );
        expect(firstBody.filters).toContainEqual({
            fieldId: SAMPLE_CONFIG.fields.disciplina,
            operator: 'isNull',
        });
    });

    it('extracts category/frente lists and filters General queries by workers-only, category, and frente (#22)', async () => {
        expect(
            resolveNonWorkerExcludeValues(
                ['OPERARIO', 'OFICIAL', 'NO ES OBRERO', 'Sin clasificar'],
                'no es obrero,otros,sin clasificar',
            ),
        ).toEqual(['NO ES OBRERO']);

        const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
            const body = JSON.parse(String(init?.body ?? '{}'));
            const f = SAMPLE_CONFIG.fields;
            const dims = body.dimensions as string[];
            let rows: Array<Record<string, unknown>> = [];
            if (dims.includes(f.categoriaObrero)) {
                rows = [
                    {
                        [f.semana]: 67,
                        [f.categoriaObrero]: 'OPERARIO',
                        [f.totalHoras]: 900,
                        [f.empleadosCount]: 15,
                    },
                    {
                        [f.semana]: 67,
                        [f.categoriaObrero]: 'NO ES OBRERO',
                        [f.totalHoras]: 50,
                        [f.empleadosCount]: 2,
                    },
                ];
            } else if (dims.includes(f.frente)) {
                rows = [
                    {
                        [f.semana]: 67,
                        [f.frente]: 'AREA-A',
                        [f.totalHoras]: 800,
                        [f.empleadosCount]: 14,
                    },
                    {
                        [f.semana]: 67,
                        [f.frente]: null,
                        [f.totalHoras]: 150,
                        [f.empleadosCount]: 3,
                    },
                ];
            }
            return new Response(
                JSON.stringify({
                    status: 'ok',
                    results: {
                        columns: {},
                        dimensions: dims,
                        metrics: body.metrics,
                        rows,
                    },
                }),
                { status: 200 },
            );
        });
        vi.stubGlobal('fetch', fetchMock);

        const ds = await loadGeneralGoldDataset(
            'proj-1',
            [mkExplore()],
            SAMPLE_CONFIG,
        );
        expect(ds.categories).toEqual(['NO ES OBRERO', 'OPERARIO']);
        expect(ds.frentes).toEqual(['AREA-A', 'Sin clasificar']);

        fetchMock.mockClear();
        await loadGeneralProjectPeriods('proj-1', mkExplore(), SAMPLE_CONFIG, {
            categoriaObrero: ONLY_WORKERS_FILTER_VALUE,
            categoriaObreroExclude: ['NO ES OBRERO'],
            frente: 'Sin clasificar',
        });
        const scopedBody = JSON.parse(
            String(fetchMock.mock.calls[0]?.[1]?.body),
        );
        expect(scopedBody.filters).toEqual([
            {
                fieldId: SAMPLE_CONFIG.fields.categoriaObrero,
                operator: 'notEquals',
                values: ['NO ES OBRERO'],
            },
            {
                fieldId: SAMPLE_CONFIG.fields.frente,
                operator: 'isNull',
            },
        ]);
    });
});
