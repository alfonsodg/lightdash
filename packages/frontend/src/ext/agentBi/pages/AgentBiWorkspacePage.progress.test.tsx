import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import MantineBaseProvider from '../../../providers/MantineBaseProvider';
import { AgentBiLocaleProvider } from '../i18n/AgentBiLocaleContext';
import AgentBiWorkspacePage from './AgentBiWorkspacePage';

const { PROGRESS_PRESET } = vi.hoisted(() => ({
    PROGRESS_PRESET: {
        id: 'ops-gold',
        label: 'Ops Gold',
        progress: {
            exploreName: 'fact_progress',
            fields: {
                area: 'dim_area',
                disciplina: 'dim_disc',
                documentosCount: 'fact_docs',
                fase: 'dim_fase',
                frente: 'dim_frente',
                hhGanadas: 'fact_hh',
                lineasCount: 'fact_lines',
                metradoGanado: 'fact_qty',
                porcentajePonderado: 'fact_pct',
                proyectoCode: 'dim_proj_code',
                proyectoName: 'dim_proj_name',
                semana: 'dim_week',
                unidadMetrado: 'fact_unit',
            },
            tabLabel: 'Avance',
            title: 'Avance de Producción',
        },
    },
}));

vi.mock('../hooks/useAgentBiThreads', () => ({
    useAgentBiThreads: () => ({
        create: vi.fn(),
        data: [{ threadUuid: 'thread-1', title: 'Thread' }],
        error: null,
        isLoading: false,
    }),
}));

vi.mock('../hooks/useAgentBiMessages', () => ({
    useAgentBiMessages: () => ({ data: [] }),
}));

vi.mock('../components/ProjectSkillsModal', () => ({
    default: () => null,
}));

vi.mock('../hooks/useProjectExplores', () => ({
    useProjectExplores: () => ({
        data: [],
        error: null,
        isLoading: false,
        refetch: vi.fn(),
    }),
}));

vi.mock('../components/AgentBiProgressView', () => ({
    AgentBiProgressView: () => (
        <div data-testid="agent-bi-progress-view-stub">Progress Mock</div>
    ),
}));

vi.mock('../hooks/useGoldProjectUuid', () => ({
    useGoldProjectUuid: () => ({
        explores: [
            {
                baseTable: 'fact_progress',
                dimensions: [],
                label: 'Progress',
                metrics: [],
                name: 'fact_progress',
            },
        ],
        goldProjectUuid: 'proj-gold',
        hasGold: true,
        isLoading: false,
        preset: PROGRESS_PRESET,
    }),
}));

describe('AgentBiWorkspacePage progress tab (#32)', () => {
    it('renders the configured Progress tab and opens AgentBiProgressView', () => {
        render(
            <MantineBaseProvider env="test">
                <MemoryRouter>
                    <AgentBiLocaleProvider>
                        <AgentBiWorkspacePage />
                    </AgentBiLocaleProvider>
                </MemoryRouter>
            </MantineBaseProvider>,
        );

        const tab = screen.getByText('Avance');
        expect(tab).toBeInTheDocument();
        fireEvent.click(tab);
        expect(
            screen.getByTestId('agent-bi-progress-view-stub'),
        ).toBeInTheDocument();
    });
});
