import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGENT_BI_PREVIEW_MAX_ROWS } from '../api';
import {
    DEFAULT_DETALLADO_GOLD_CONFIG,
    loadDetalladoConfig,
    type DetalladoGoldConfig,
} from './detalladoConfigSchema';
import {
    classifyFlowType,
    classifyObreraCategory,
    loadDetalladoBlock1Summary,
    loadDetalladoBlock1Weekly,
    loadDetalladoGoldDataset,
    loadDetalladoScopedAnalytics,
} from './detalladoDataAdapter';

const SAMPLE_PRESET_CONFIG: DetalladoGoldConfig = {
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
        indirectosKeywords: 'indirect,soporte,supervis,jefe',
        campamentoKeywords: 'campamento,alojamiento,comedor',
        adicionalKeywords: 'adicional,retrabajo',
        standByKeywords: 'stand by,standby,parada',
        otrosKeywords: 'otros,sin clasificar',
        standByCodes: 'SB01,SB02',
        adicionalCodePrefix: 'AD_,EXT-',
    },
};

describe('detalladoDataAdapter classification rules', () => {
    it('classifies HH obreras categories from configurable keywords', () => {
        const rules = SAMPLE_PRESET_CONFIG.classification;
        expect(classifyObreraCategory('OPERARIO', 'ENCOFRADOS', rules)).toBe(
            'directos',
        );
        expect(
            classifyObreraCategory('JEFE DE GRUPO', 'SUPERVISION', rules),
        ).toBe('indirectos');
        expect(
            classifyObreraCategory('OPERARIO', 'STAND BY POR LLUVIA', rules),
        ).toBe('standBy');
        expect(
            classifyObreraCategory('PEON', 'CAMPAMENTOS & OFICINAS', rules),
        ).toBe('campamento');
    });

    it('classifies Refaseo flow buckets consistently', () => {
        const rules = SAMPLE_PRESET_CONFIG.classification;
        expect(classifyFlowType('ACERO DE REFUERZO', rules)).toBe('Directo');
        expect(classifyFlowType('PERSONAL DE SOPORTE', rules)).toBe(
            'Indirecto/Otros',
        );
        expect(classifyFlowType('STAND BY EQUIPO', rules)).toBe('Stand by');
    });

    it('classifies HH obreras categories using field-driven rules with keyword fallbacks (#25)', () => {
        const rules = SAMPLE_PRESET_CONFIG.classification;
        // 1. standByCodes exact match (case-insensitive)
        expect(
            classifyObreraCategory('OPERARIO', 'ENCOFRADOS', rules, {
                faseCode: 'sb01',
                directoIndirecto: 'Directo',
            }),
        ).toBe('standBy');

        // 2. adicionalCodePrefix prefix match (case-insensitive)
        expect(
            classifyObreraCategory('OPERARIO', 'MOVIMIENTO TIERRAS', rules, {
                faseCode: 'ext-104',
                directoIndirecto: 'Directo',
            }),
        ).toBe('adicional');

        // 3. campamentoKeywords beats directoIndirecto
        expect(
            classifyObreraCategory('PEON', 'CAMPAMENTOS & OFICINAS', rules, {
                faseCode: '9999',
                directoIndirecto: 'Indirecto',
            }),
        ).toBe('campamento');

        // 4. directoIndirecto normalized overrides ambiguous keyword heuristics
        expect(
            classifyObreraCategory('OPERARIO', 'SOPORTE TECNICO', rules, {
                faseCode: '1010',
                directoIndirecto: 'Directo',
            }),
        ).toBe('directos');
        expect(
            classifyObreraCategory('OPERARIO', 'ENCOFRADOS', rules, {
                faseCode: '1020',
                directoIndirecto: ' Indirecto ',
            }),
        ).toBe('indirectos');

        // 5. Ignores 'no informado' / 'sin clasificar' / '' and falls back to keywords
        expect(
            classifyObreraCategory('JEFE DE GRUPO', 'SUPERVISION', rules, {
                faseCode: '1030',
                directoIndirecto: 'No informado',
            }),
        ).toBe('indirectos');
        expect(
            classifyObreraCategory('OPERARIO', 'RETRABAJO', rules, {
                faseCode: '1031',
                directoIndirecto: 'Sin clasificar',
            }),
        ).toBe('adicional');
        expect(
            classifyObreraCategory('OPERARIO', 'ENCOFRADOS', rules, {
                faseCode: '',
                directoIndirecto: '',
            }),
        ).toBe('directos');
    });

    it('classifies Refaseo flow buckets using field-driven rules (#25)', () => {
        const rules = SAMPLE_PRESET_CONFIG.classification;
        expect(
            classifyFlowType('ENCOFRADOS', rules, {
                faseCode: 'SB02',
                directoIndirecto: 'Directo',
            }),
        ).toBe('Stand by');
        expect(
            classifyFlowType('PERSONAL DE SOPORTE', rules, {
                faseCode: '1001',
                directoIndirecto: 'Directo',
            }),
        ).toBe('Directo');
        expect(
            classifyFlowType('ACERO DE REFUERZO', rules, {
                faseCode: '1002',
                directoIndirecto: 'Indirecto',
            }),
        ).toBe('Indirecto/Otros');
        expect(
            classifyFlowType('PERSONAL DE SOPORTE', rules, {
                faseCode: '1003',
                directoIndirecto: 'No informado',
            }),
        ).toBe('Indirecto/Otros');
    });
});

describe('detalladoConfigSchema preset hydration', () => {
    it('defaults to empty generic mapping when no external preset is provided', () => {
        expect(DEFAULT_DETALLADO_GOLD_CONFIG.exploreName).toBe('');
        expect(DEFAULT_DETALLADO_GOLD_CONFIG.fields.disciplina).toBe('');
        expect(DEFAULT_DETALLADO_GOLD_CONFIG.fields.faseCode).toBe('');
        expect(DEFAULT_DETALLADO_GOLD_CONFIG.fields.directoIndirecto).toBe('');
        expect(DEFAULT_DETALLADO_GOLD_CONFIG.classification.standByCodes).toBe(
            '',
        );
        expect(
            DEFAULT_DETALLADO_GOLD_CONFIG.classification.adicionalCodePrefix,
        ).toBe('');
    });

    it('hydrates from external preset defaults and overlays localStorage edits', () => {
        const key = 'agentbi:detallado-config:test-preset';
        window.localStorage.setItem(
            key,
            JSON.stringify({
                fields: {
                    faseFinal: 'custom_phase_final',
                    faseCode: 'custom_phase_code',
                },
                classification: {
                    standByCodes: 'SB99',
                },
            }),
        );
        const config = loadDetalladoConfig('test-preset', SAMPLE_PRESET_CONFIG);
        expect(config.exploreName).toBe('fact_worklogs');
        expect(config.fields.faseOrigen).toBe('dim_phase_origin_name');
        expect(config.fields.faseFinal).toBe('custom_phase_final');
        expect(config.fields.faseCode).toBe('custom_phase_code');
        expect(config.classification.standByCodes).toBe('SB99');
        expect(config.classification.adicionalCodePrefix).toBe('AD_,EXT-');
        window.localStorage.removeItem(key);
    });
});

describe('detalladoDataAdapter query bounds', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('requests the full live picture for crews, obreras and refaseo', async () => {
        const fetchMock = vi.fn().mockResolvedValue(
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
        const cfg = SAMPLE_PRESET_CONFIG;
        const field = (id: string) => ({
            id,
            label: id,
            table: 't',
            type: 'string',
        });
        const dimensions = [
            cfg.fields.proyectoCode,
            cfg.fields.proyectoName,
            cfg.fields.semana,
            cfg.fields.disciplina,
            cfg.fields.cuadrilla,
            cfg.fields.categoriaObrero,
            cfg.fields.faseOrigen,
            cfg.fields.faseFinal,
        ].map(field);
        const metrics = [
            cfg.fields.totalHoras,
            cfg.fields.empleadosCount,
            cfg.fields.partesCount,
        ].map(field);
        await loadDetalladoGoldDataset(
            'proj-198',
            [
                {
                    baseTable: 'fact_worklogs',
                    name: 'fact_worklogs',
                    label: 'fact_worklogs',
                    dimensions,
                    metrics,
                },
            ],
            cfg,
        );
        const bodies = fetchMock.mock.calls.map(([, init]) =>
            JSON.parse(String((init as RequestInit).body)),
        );
        const refaseo = bodies.find((b) =>
            b.dimensions.includes(cfg.fields.faseOrigen),
        );
        const obreras = bodies.find(
            (b) =>
                b.dimensions.includes(cfg.fields.categoriaObrero) &&
                b.dimensions.includes(cfg.fields.faseFinal) &&
                !b.dimensions.includes(cfg.fields.faseOrigen),
        );
        expect(refaseo.limit).toBe(AGENT_BI_PREVIEW_MAX_ROWS);
        expect(obreras.limit).toBe(AGENT_BI_PREVIEW_MAX_ROWS);
        expect(
            bodies
                .filter((b) => b.dimensions.includes(cfg.fields.cuadrilla))
                .every((b) => b.limit === AGENT_BI_PREVIEW_MAX_ROWS),
        ).toBe(true);
    });

    it('queries warehouse COUNT(DISTINCT) summary KPIs for Block 1 without summing crew counts (#17)', async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    status: 'ok',
                    results: {
                        columns: {},
                        dimensions: [],
                        metrics: [
                            SAMPLE_PRESET_CONFIG.fields.totalHoras,
                            SAMPLE_PRESET_CONFIG.fields.empleadosCount,
                            SAMPLE_PRESET_CONFIG.fields.partesCount,
                        ],
                        rows: [
                            {
                                [SAMPLE_PRESET_CONFIG.fields.totalHoras]:
                                    3379462,
                                [SAMPLE_PRESET_CONFIG.fields.empleadosCount]:
                                    3652,
                                [SAMPLE_PRESET_CONFIG.fields.partesCount]:
                                    31938,
                            },
                        ],
                    },
                }),
                { status: 200 },
            ),
        );
        vi.stubGlobal('fetch', fetchMock);
        const cfg = SAMPLE_PRESET_CONFIG;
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
            dimensions: [
                cfg.fields.proyectoCode,
                cfg.fields.semana,
                cfg.fields.disciplina,
                cfg.fields.cuadrilla,
            ].map(field),
            metrics: [
                cfg.fields.totalHoras,
                cfg.fields.empleadosCount,
                cfg.fields.partesCount,
            ].map(field),
        };

        const summary = await loadDetalladoBlock1Summary(
            'proj-198',
            explore,
            cfg,
            {
                proyectoCode: 'PROJ-001',
                disciplina: 'ENG',
                weekRange: [60, 67],
                cuadrillas: ['CREW-A', 'CREW-B'],
            },
        );

        expect(summary).toEqual({
            horas: 3379462,
            empleados: 3652,
            partes: 31938,
        });
        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(body.dimensions).toEqual([]);
        expect(body.limit).toBe(1);
        expect(body.filters).toEqual([
            {
                fieldId: cfg.fields.proyectoCode,
                operator: 'equals',
                values: ['PROJ-001'],
            },
            {
                fieldId: cfg.fields.semana,
                operator: 'inBetween',
                values: [60, 67],
            },
            {
                fieldId: cfg.fields.disciplina,
                operator: 'equals',
                values: ['ENG'],
            },
            {
                fieldId: cfg.fields.cuadrilla,
                operator: 'equals',
                values: ['CREW-A', 'CREW-B'],
            },
        ]);
    });

    it('loads weekly Block 1 bar chart scoped by Block 1 filters including Sin clasificar (#20)', async () => {
        const cfg = SAMPLE_PRESET_CONFIG;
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
            dimensions: [
                cfg.fields.proyectoCode,
                cfg.fields.semana,
                cfg.fields.disciplina,
                cfg.fields.cuadrilla,
                cfg.fields.cantidadHoras ?? '',
            ].map(field),
            metrics: [cfg.fields.totalHoras, cfg.fields.partesCount].map(field),
        };

        const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
            const body = JSON.parse(String(init?.body ?? '{}'));
            const isOver12 = (body.filters ?? []).some(
                (rule: { fieldId: string; operator: string }) =>
                    rule.fieldId === cfg.fields.cantidadHoras &&
                    rule.operator === 'greaterThan',
            );
            const rows = isOver12
                ? [{ [cfg.fields.semana]: 61, [cfg.fields.partesCount]: 2 }]
                : [
                      {
                          [cfg.fields.semana]: 61,
                          [cfg.fields.totalHoras]: 420,
                          [cfg.fields.partesCount]: 20,
                      },
                      {
                          [cfg.fields.semana]: 60,
                          [cfg.fields.totalHoras]: 310,
                          [cfg.fields.partesCount]: 15,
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

        const weekly = await loadDetalladoBlock1Weekly('proj-1', explore, cfg, {
            proyectoCode: 'PROJ-001',
            weekRange: [60, 61],
            disciplina: 'Sin clasificar',
            cuadrillas: ['CREW-A'],
        });

        expect(weekly).toEqual([
            { semanaNum: 60, label: 'S60', horas: 310, status: 'OK' },
            { semanaNum: 61, label: 'S61', horas: 420, status: 'Revisar' },
        ]);
        const firstBody = JSON.parse(
            String(fetchMock.mock.calls[0]?.[1]?.body),
        );
        expect(firstBody.filters).toContainEqual({
            fieldId: cfg.fields.disciplina,
            operator: 'isNull',
        });
    });

    it('loads scoped analytics across Blocks 1, 2, and 3 matching discipline and worker category (#22)', async () => {
        const cfg = SAMPLE_PRESET_CONFIG;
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
            dimensions: [
                cfg.fields.proyectoCode,
                cfg.fields.semana,
                cfg.fields.disciplina,
                cfg.fields.cuadrilla,
                cfg.fields.categoriaObrero,
                cfg.fields.faseOrigen,
                cfg.fields.faseFinal,
            ].map(field),
            metrics: [
                cfg.fields.totalHoras,
                cfg.fields.empleadosCount,
                cfg.fields.partesCount,
            ].map(field),
        };

        const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
            const body = JSON.parse(String(init?.body ?? '{}'));
            const dims = body.dimensions as string[];
            let rows: Array<Record<string, unknown>> = [];
            if (
                dims.includes(cfg.fields.cuadrilla) &&
                dims.includes(cfg.fields.faseFinal)
            ) {
                rows = [
                    {
                        [cfg.fields.proyectoCode]: 'PROJ-001',
                        [cfg.fields.semana]: 60,
                        [cfg.fields.cuadrilla]: 'CREW-A',
                        [cfg.fields.faseOrigen]: 'DIRECT EXCAV',
                        [cfg.fields.faseFinal]: 'DIRECT EXCAV',
                        [cfg.fields.totalHoras]: 120,
                    },
                ];
            } else if (dims.includes(cfg.fields.cuadrilla)) {
                rows = [
                    {
                        [cfg.fields.proyectoCode]: 'PROJ-001',
                        [cfg.fields.disciplina]: 'ENG',
                        [cfg.fields.cuadrilla]: 'CREW-A',
                        [cfg.fields.totalHoras]: 120,
                        [cfg.fields.empleadosCount]: 4,
                        [cfg.fields.partesCount]: 10,
                    },
                ];
            } else if (dims.includes(cfg.fields.categoriaObrero)) {
                rows = [
                    {
                        [cfg.fields.proyectoCode]: 'PROJ-001',
                        [cfg.fields.semana]: 60,
                        [cfg.fields.categoriaObrero]: 'WORKER',
                        [cfg.fields.faseFinal]: 'DIRECT EXCAV',
                        [cfg.fields.totalHoras]: 120,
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

        const scoped = await loadDetalladoScopedAnalytics(
            'proj-1',
            explore,
            cfg,
            {
                disciplina: 'ENG',
                categoriaObreroExclude: ['NON_WORKER'],
            },
        );
        expect(scoped.crews).toHaveLength(1);
        expect(scoped.obrerasByWeek).toHaveLength(1);
        expect(scoped.transitions).toHaveLength(1);

        fetchMock.mock.calls.forEach(([, init]) => {
            const body = JSON.parse(String(init?.body ?? '{}'));
            expect(body.filters).toEqual([
                {
                    fieldId: cfg.fields.disciplina,
                    operator: 'equals',
                    values: ['ENG'],
                },
                {
                    fieldId: cfg.fields.categoriaObrero,
                    operator: 'notEquals',
                    values: ['NON_WORKER'],
                },
            ]);
        });
    });

    it('includes validated faseCode and directoIndirecto dims in Block 2 and Block 3 queries for field-driven classification (#25)', async () => {
        const cfg: DetalladoGoldConfig = {
            ...SAMPLE_PRESET_CONFIG,
            fields: {
                ...SAMPLE_PRESET_CONFIG.fields,
                faseCode: 'dim_phase_code',
                directoIndirecto: 'dim_direct_indirect',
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
            dimensions: [
                cfg.fields.proyectoCode,
                cfg.fields.semana,
                cfg.fields.disciplina,
                cfg.fields.cuadrilla,
                cfg.fields.categoriaObrero,
                cfg.fields.faseOrigen,
                cfg.fields.faseFinal,
                'dim_phase_code',
                'dim_direct_indirect',
            ].map(field),
            metrics: [
                cfg.fields.totalHoras,
                cfg.fields.empleadosCount,
                cfg.fields.partesCount,
            ].map(field),
        };

        const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
            const body = JSON.parse(String(init?.body ?? '{}'));
            const dims = body.dimensions as string[];
            let rows: Array<Record<string, unknown>> = [];
            if (
                dims.includes(cfg.fields.cuadrilla) &&
                dims.includes(cfg.fields.faseFinal)
            ) {
                rows = [
                    {
                        [cfg.fields.proyectoCode]: 'PROJ-001',
                        [cfg.fields.semana]: 60,
                        [cfg.fields.cuadrilla]: 'CREW-A',
                        [cfg.fields.faseOrigen]: 'ACERO DE REFUERZO',
                        [cfg.fields.faseFinal]: 'OBRA GENERICA',
                        dim_phase_code: '1000',
                        dim_direct_indirect: 'Indirecto',
                        [cfg.fields.totalHoras]: 40,
                    },
                    {
                        [cfg.fields.proyectoCode]: 'PROJ-001',
                        [cfg.fields.semana]: 60,
                        [cfg.fields.cuadrilla]: 'CREW-B',
                        [cfg.fields.faseOrigen]: 'SOPORTE GENERAL',
                        [cfg.fields.faseFinal]: 'PARADA DE PLANTA',
                        dim_phase_code: 'SB01',
                        dim_direct_indirect: 'Directo',
                        [cfg.fields.totalHoras]: 25,
                    },
                ];
            } else if (dims.includes(cfg.fields.cuadrilla)) {
                rows = [
                    {
                        [cfg.fields.proyectoCode]: 'PROJ-001',
                        [cfg.fields.disciplina]: 'ENG',
                        [cfg.fields.cuadrilla]: 'CREW-A',
                        [cfg.fields.totalHoras]: 65,
                        [cfg.fields.empleadosCount]: 3,
                        [cfg.fields.partesCount]: 5,
                    },
                ];
            } else if (dims.includes(cfg.fields.categoriaObrero)) {
                rows = [
                    {
                        [cfg.fields.proyectoCode]: 'PROJ-001',
                        [cfg.fields.semana]: 60,
                        [cfg.fields.categoriaObrero]: 'OPERARIO',
                        [cfg.fields.faseFinal]: 'OBRA GENERICA',
                        dim_phase_code: 'AD_01',
                        dim_direct_indirect: 'Directo',
                        [cfg.fields.totalHoras]: 50,
                    },
                    {
                        [cfg.fields.proyectoCode]: 'PROJ-001',
                        [cfg.fields.semana]: 60,
                        [cfg.fields.categoriaObrero]: 'OPERARIO',
                        [cfg.fields.faseFinal]: 'ENCOFRADOS',
                        dim_phase_code: '2000',
                        dim_direct_indirect: 'Indirecto',
                        [cfg.fields.totalHoras]: 30,
                    },
                    {
                        [cfg.fields.proyectoCode]: 'PROJ-001',
                        [cfg.fields.semana]: 60,
                        [cfg.fields.categoriaObrero]: 'OPERARIO',
                        [cfg.fields.faseFinal]: 'ENCOFRADOS',
                        dim_phase_code: 'SB02',
                        dim_direct_indirect: 'Directo',
                        [cfg.fields.totalHoras]: 15,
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

        const scoped = await loadDetalladoScopedAnalytics(
            'proj-1',
            explore,
            cfg,
        );

        const bodies = fetchMock.mock.calls.map(([, init]) =>
            JSON.parse(String(init?.body ?? '{}')),
        );
        const obreraReq = bodies.find(
            (b) =>
                b.dimensions.includes(cfg.fields.categoriaObrero) &&
                b.dimensions.includes(cfg.fields.faseFinal),
        );
        const refaseoReq = bodies.find(
            (b) =>
                b.dimensions.includes(cfg.fields.cuadrilla) &&
                b.dimensions.includes(cfg.fields.faseFinal),
        );
        expect(obreraReq.dimensions).toContain('dim_phase_code');
        expect(obreraReq.dimensions).toContain('dim_direct_indirect');
        expect(refaseoReq.dimensions).toContain('dim_phase_code');
        expect(refaseoReq.dimensions).toContain('dim_direct_indirect');

        expect(scoped.obrerasByWeek).toEqual([
            {
                proyectoCode: 'PROJ-001',
                semanaNum: 60,
                semanaLabel: 'S60',
                tot: 95,
                directos: 0,
                indirectos: 30,
                campamento: 0,
                adicional: 50,
                standBy: 15,
                otros: 0,
            },
        ]);
        expect(scoped.transitions).toEqual([
            {
                proyectoCode: 'PROJ-001',
                semanaNum: 60,
                cuadrilla: 'CREW-A',
                faseOrigen: 'ACERO DE REFUERZO',
                faseFinal: 'OBRA GENERICA',
                tipoOrigen: 'Directo',
                tipoFinal: 'Indirecto/Otros',
                horas: 40,
                refaseado: true,
            },
            {
                proyectoCode: 'PROJ-001',
                semanaNum: 60,
                cuadrilla: 'CREW-B',
                faseOrigen: 'SOPORTE GENERAL',
                faseFinal: 'PARADA DE PLANTA',
                tipoOrigen: 'Indirecto/Otros',
                tipoFinal: 'Stand by',
                horas: 25,
                refaseado: true,
            },
        ]);
    });

    it('omits unvalidated faseCode/directoIndirecto dimensions when absent from explore.dimensions (#25)', async () => {
        const cfg: DetalladoGoldConfig = {
            ...SAMPLE_PRESET_CONFIG,
            fields: {
                ...SAMPLE_PRESET_CONFIG.fields,
                faseCode: 'missing_phase_code',
                directoIndirecto: 'missing_dir_ind',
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
            dimensions: [
                cfg.fields.proyectoCode,
                cfg.fields.semana,
                cfg.fields.disciplina,
                cfg.fields.cuadrilla,
                cfg.fields.categoriaObrero,
                cfg.fields.faseOrigen,
                cfg.fields.faseFinal,
            ].map(field),
            metrics: [
                cfg.fields.totalHoras,
                cfg.fields.empleadosCount,
                cfg.fields.partesCount,
            ].map(field),
        };
        const fetchMock = vi.fn().mockResolvedValue(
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

        await loadDetalladoScopedAnalytics('proj-1', explore, cfg);
        const bodies = fetchMock.mock.calls.map(([, init]) =>
            JSON.parse(String(init?.body ?? '{}')),
        );
        for (const body of bodies) {
            expect(body.dimensions).not.toContain('missing_phase_code');
            expect(body.dimensions).not.toContain('missing_dir_ind');
        }
    });
});
