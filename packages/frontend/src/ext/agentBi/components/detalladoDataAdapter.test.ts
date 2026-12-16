import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGENT_BI_PREVIEW_MAX_ROWS } from '../api';
import {
    DEFAULT_DETALLADO_GOLD_CONFIG,
    loadDetalladoConfig,
} from './detalladoConfigSchema';
import {
    classifyFlowType,
    classifyObreraCategory,
    loadDetalladoGoldDataset,
} from './detalladoDataAdapter';

describe('detalladoDataAdapter classification rules', () => {
    it('classifies HH obreras categories from configurable keywords', () => {
        const rules = DEFAULT_DETALLADO_GOLD_CONFIG.classification;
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
        const rules = DEFAULT_DETALLADO_GOLD_CONFIG.classification;
        expect(classifyFlowType('ACERO DE REFUERZO', rules)).toBe('Directo');
        expect(classifyFlowType('PERSONAL DE SOPORTE', rules)).toBe(
            'Indirecto/Otros',
        );
        expect(classifyFlowType('STAND BY EQUIPO', rules)).toBe('Stand by');
    });
});

describe('detalladoConfigSchema Gold v1.8 mapping', () => {
    it('maps phase fields to the published v1.8 explores', () => {
        expect(DEFAULT_DETALLADO_GOLD_CONFIG.fields.disciplina).toBe(
            'dim_especialidad_descripcion_disciplina',
        );
        expect(DEFAULT_DETALLADO_GOLD_CONFIG.fields.faseOrigen).toBe(
            'dim_sub_fase_origen_descripcion_fase',
        );
        expect(DEFAULT_DETALLADO_GOLD_CONFIG.fields.faseFinal).toBe(
            'dim_sub_fase_descripcion_fase',
        );
    });

    it('migrates retired dim_fase field IDs stored in localStorage', () => {
        const key = 'agentbi:detallado-config:test-v18';
        window.localStorage.setItem(
            key,
            JSON.stringify({
                fields: {
                    faseOrigen: 'dim_fase_origen_descripcion_fase',
                    faseFinal: 'dim_fase_descripcion_fase',
                },
            }),
        );
        const config = loadDetalladoConfig('test-v18');
        expect(config.fields.faseOrigen).toBe(
            'dim_sub_fase_origen_descripcion_fase',
        );
        expect(config.fields.faseFinal).toBe('dim_sub_fase_descripcion_fase');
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
        const cfg = DEFAULT_DETALLADO_GOLD_CONFIG;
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
                    baseTable: 'fct_tareo',
                    name: 'fct_tareo',
                    label: 'fct_tareo',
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
