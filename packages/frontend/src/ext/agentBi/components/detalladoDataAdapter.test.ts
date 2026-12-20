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
    loadDetalladoGoldDataset,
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
});

describe('detalladoConfigSchema preset hydration', () => {
    it('defaults to empty generic mapping when no external preset is provided', () => {
        expect(DEFAULT_DETALLADO_GOLD_CONFIG.exploreName).toBe('');
        expect(DEFAULT_DETALLADO_GOLD_CONFIG.fields.disciplina).toBe('');
    });

    it('hydrates from external preset defaults and overlays localStorage edits', () => {
        const key = 'agentbi:detallado-config:test-preset';
        window.localStorage.setItem(
            key,
            JSON.stringify({
                fields: {
                    faseFinal: 'custom_phase_final',
                },
            }),
        );
        const config = loadDetalladoConfig('test-preset', SAMPLE_PRESET_CONFIG);
        expect(config.exploreName).toBe('fact_worklogs');
        expect(config.fields.faseOrigen).toBe('dim_phase_origin_name');
        expect(config.fields.faseFinal).toBe('custom_phase_final');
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
});
