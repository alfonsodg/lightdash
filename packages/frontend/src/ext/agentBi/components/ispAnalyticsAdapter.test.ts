import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadIspAnalyticsDataset } from './ispAnalyticsAdapter';

describe('ispAnalyticsAdapter Gold ClickHouse mapping', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('maps fct_tareo and dim_* explores from bi_gold into weeklyPoints and hierarchyRows', async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    status: 'ok',
                    results: {
                        columns: {},
                        dimensions: [
                            'dim_periodo_numero_semana',
                            'dim_sub_fase_descripcion_fase',
                            'dim_frente_descripcion_frente',
                            'dim_especialidad_descripcion_disciplina',
                            'dim_proyecto_descripcion_proyecto',
                        ],
                        metrics: [
                            'fct_tareo_total_horas',
                            'fct_tareo_empleados_count',
                        ],
                        rows: [
                            {
                                dim_periodo_numero_semana: 12,
                                dim_sub_fase_descripcion_fase:
                                    'Movimiento de Tierras',
                                dim_frente_descripcion_frente: 'Frente Norte',
                                dim_especialidad_descripcion_disciplina:
                                    'Civil',
                                dim_proyecto_descripcion_proyecto:
                                    'EPC PMTM - AREA SECA',
                                fct_tareo_total_horas: 1240,
                                fct_tareo_empleados_count: 35,
                            },
                            {
                                dim_periodo_numero_semana: 13,
                                dim_sub_fase_descripcion_fase:
                                    'Obras de Concreto',
                                dim_frente_descripcion_frente: 'Frente Sur',
                                dim_especialidad_descripcion_disciplina:
                                    'Estructuras',
                                dim_proyecto_descripcion_proyecto:
                                    'EPC PMTM - AREA HUMEDA',
                                fct_tareo_total_horas: 980,
                                fct_tareo_empleados_count: 28,
                            },
                        ],
                    },
                }),
                { status: 200 },
            ),
        );
        vi.stubGlobal('fetch', fetchMock);

        const dataset = await loadIspAnalyticsDataset('proj-gold', [
            {
                baseTable: 'fct_tareo',
                name: 'fct_tareo',
                label: 'fct_tareo',
                dimensions: [
                    {
                        id: 'dim_periodo_numero_semana',
                        label: 'Semana',
                        table: 'dim_periodo',
                        type: 'number',
                    },
                    {
                        id: 'dim_sub_fase_descripcion_fase',
                        label: 'Fase',
                        table: 'dim_sub_fase',
                        type: 'string',
                    },
                    {
                        id: 'dim_frente_descripcion_frente',
                        label: 'Frente',
                        table: 'dim_frente',
                        type: 'string',
                    },
                    {
                        id: 'dim_especialidad_descripcion_disciplina',
                        label: 'Disciplina',
                        table: 'dim_especialidad',
                        type: 'string',
                    },
                    {
                        id: 'dim_proyecto_descripcion_proyecto',
                        label: 'Proyecto',
                        table: 'dim_proyecto',
                        type: 'string',
                    },
                ],
                metrics: [
                    {
                        id: 'fct_tareo_total_horas',
                        label: 'Total Horas',
                        table: 'fct_tareo',
                        type: 'sum',
                    },
                    {
                        id: 'fct_tareo_empleados_count',
                        label: 'Empleados',
                        table: 'fct_tareo',
                        type: 'count_distinct',
                    },
                ],
            },
        ]);

        expect(dataset.weeklyPoints).toHaveLength(2);
        expect(dataset.weeklyPoints[0]).toMatchObject({
            week: 'S12',
            area: 'Movimiento de Tierras',
            frente: 'Frente Norte',
            disciplina: 'Civil',
            proyecto: 'EPC PMTM - AREA SECA',
            hhGastadas: 1240,
        });
        expect(dataset.proyectos).toEqual(
            expect.arrayContaining([
                'EPC PMTM - AREA SECA',
                'EPC PMTM - AREA HUMEDA',
            ]),
        );
        expect(dataset.hierarchyRows).toHaveLength(2);
    });
});
