import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MantineBaseProvider from '../../../providers/MantineBaseProvider';
import { AgentBiProgressView } from './AgentBiProgressView';

vi.mock('echarts-for-react', () => ({
    default: () => <div data-testid="mock-echarts" />,
}));

vi.mock('../hooks/useGoldProjectUuid', () => ({
    useGoldProjectUuid: () => ({
        explores: [
            {
                baseTable: 'fct_avance',
                dimensions: [
                    {
                        id: 'dim_periodo_numero_semana',
                        label: 'Semana',
                        table: 'dim_periodo',
                        type: 'number',
                    },
                ],
                label: 'Avance',
                metrics: [
                    {
                        id: 'fct_avance_total_horas_hombre_ganadas',
                        label: 'HH ganadas',
                        table: 'fct_avance',
                        type: 'sum',
                    },
                ],
                name: 'fct_avance',
            },
        ],
        goldProjectUuid: 'proj-gold',
        isLoading: false,
        preset: {
            id: 'gold-preset',
            label: 'Gold Preset',
            progress: {
                exploreName: 'fct_avance',
                fields: {
                    actividadAvance:
                        'dim_regla_credito_descripcion_actividad_avance',
                    area: 'dim_area_descripcion_area',
                    disciplina: 'dim_especialidad_descripcion_disciplina',
                    documento: 'fct_avance_codigo_documento_avance',
                    documentosCount: 'fct_avance_documentos_avance_count',
                    fase: 'dim_sub_fase_descripcion_fase',
                    faseCode: 'dim_sub_fase_codigo_fase',
                    frente: 'dim_frente_descripcion_frente',
                    hhGanadas: 'fct_avance_total_horas_hombre_ganadas',
                    lineasCount: 'fct_avance_lineas_avance_count',
                    metradoGanado: 'fct_avance_total_metrado_ganado',
                    partidaVenta: 'dim_partida_venta_descripcion_referencia',
                    porcentajePonderado:
                        'fct_avance_total_porcentaje_ponderado',
                    proyectoCode: 'dim_proyecto_proyecto_bk',
                    proyectoName: 'dim_proyecto_descripcion_proyecto',
                    semana: 'dim_periodo_numero_semana',
                    unidadMetrado: 'fct_avance_codigo_unidad_medida_metrado',
                },
                performanceNotice: {
                    message:
                        'PF y SPI oficiales requieren cargar tablas OT y Forecast.',
                    pendingTables: ['fct_metrado_ot', 'fct_programado'],
                    title: 'Rendimientos oficiales pendientes de ETL',
                },
                tabLabel: 'Avance',
                title: 'Avance de Obra · Producción Gold',
            },
        },
    }),
}));

vi.mock('./progressGoldAdapter', async (importOriginal) => {
    const actual = (await importOriginal()) as Record<string, unknown>;
    return {
        ...actual,
        loadProgressDataset: vi.fn(async () => ({
            areas: ['AREA SECA'],
            byFront: [
                {
                    area: 'AREA SECA',
                    documentosCount: 14,
                    frente: '1000 PRELIMINARES',
                    hhGanadas: 3200,
                    lineasCount: 55,
                },
            ],
            byUnitWeek: [
                {
                    disciplina: 'ESTRUCTURAS',
                    hhGanadas: 2000,
                    metradoGanado: 81.84,
                    unit: 'TON',
                    weekNum: 67,
                },
                {
                    disciplina: 'CIVIL',
                    hhGanadas: 1200,
                    metradoGanado: 63.14,
                    unit: 'M',
                    weekNum: 67,
                },
            ],
            disciplines: ['ESTRUCTURAS', 'CIVIL'],
            frentes: ['1000 PRELIMINARES'],
            hierarchyRows: [
                {
                    area: 'AREA SECA',
                    disciplina: 'ESTRUCTURAS',
                    documentosCount: 10,
                    faseCode: 'EST-01',
                    faseName: 'Montaje Estructuras',
                    frente: '1000 PRELIMINARES',
                    hhGanadas: 2000,
                    lineasCount: 35,
                    metradoGanado: 81.84,
                    partidaVenta: 'Suministro y Montaje',
                    porcentajePonderado: 12.4,
                    unit: 'TON',
                },
            ],
            projects: [{ code: 'P01', name: 'Proyecto Demo' }],
            totals: {
                documentosCount: 14,
                hhGanadas: 3200,
                lineasCount: 55,
                porcentajePonderado: 12.4,
            },
            unitSummaries: [
                { hhGanadas: 2000, metradoGanado: 81.84, unit: 'TON' },
                { hhGanadas: 1200, metradoGanado: 63.14, unit: 'M' },
            ],
            units: ['TON', 'M'],
            weeks: [66, 67],
        })),
    };
});

describe('AgentBiProgressView (#32)', () => {
    it('renders earned hours, unit-isolated physical KPIs, honest notice, and triggers AI explain', async () => {
        const onExplainSummary = vi.fn();
        render(
            <MantineBaseProvider env="test">
                <AgentBiProgressView
                    projectUuid="proj-gold"
                    onExplainSummary={onExplainSummary}
                />
            </MantineBaseProvider>,
        );

        expect(
            await screen.findByText('Avance de Obra · Producción Gold'),
        ).toBeInTheDocument();
        expect(
            screen.getByText(/81\.85\s*TON|81,84\s*TON|81\.84\s*TON/),
        ).toBeInTheDocument();
        expect(
            screen.getByText('Rendimientos oficiales pendientes de ETL'),
        ).toBeInTheDocument();
        expect(
            screen.getByText(/fct_metrado_ot, fct_programado/),
        ).toBeInTheDocument();

        fireEvent.click(
            screen.getByRole('button', { name: 'Explicar con IA' }),
        );
        expect(onExplainSummary).toHaveBeenCalledTimes(1);
    });
});
