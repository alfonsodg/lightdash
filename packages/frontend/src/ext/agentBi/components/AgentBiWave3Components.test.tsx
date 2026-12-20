import { MantineProvider } from '@mantine/core';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgentBiEnterpriseSuiteModal } from './AgentBiEnterpriseSuiteModal';

vi.mock('../apiWave3', () => ({
    addEvalPrompt: vi.fn(),
    createEvalSuite: vi.fn(),
    createKnowledgeDoc: vi.fn(),
    createMemory: vi.fn(),
    createScheduledSummary: vi.fn(),
    deleteKnowledgeDoc: vi.fn(),
    deleteMemory: vi.fn(),
    fetchEvalDetails: vi.fn().mockResolvedValue({ prompts: [], runs: [] }),
    fetchEvals: vi.fn().mockResolvedValue([
        {
            createdAt: '2026-12-20T00:00:00Z',
            createdBy: 'u1',
            description: 'Checks Gold HH metrics',
            evalUuid: 'eval-1',
            organizationUuid: 'org-1',
            projectUuid: 'proj-1',
            title: 'Gold KPI Regression Suite',
            updatedAt: '2026-12-20T00:00:00Z',
        },
    ]),
    fetchExternalMcps: vi.fn().mockResolvedValue([]),
    fetchKnowledgeDocs: vi.fn().mockResolvedValue([]),
    fetchMemories: vi.fn().mockResolvedValue([]),
    fetchResearchRuns: vi.fn().mockResolvedValue([]),
    fetchScheduledSummaries: vi.fn().mockResolvedValue([]),
    probeExternalMcp: vi.fn(),
    runDeepResearch: vi.fn(),
    runEvalSuite: vi.fn(),
    triggerScheduledSummary: vi.fn(),
    upsertExternalMcp: vi.fn(),
}));

describe('AgentBiEnterpriseSuiteModal (#11 Wave 3 UI)', () => {
    it('renders all 5 enterprise parity tabs and loads eval suites', async () => {
        render(
            <MantineProvider env="test">
                <AgentBiEnterpriseSuiteModal
                    opened
                    onClose={vi.fn()}
                    projectUuid="proj-1"
                />
            </MantineProvider>,
        );

        await waitFor(() => {
            expect(
                screen.getByText('Gold KPI Regression Suite'),
            ).toBeInTheDocument();
        });
        expect(screen.getByText('Evals & Judge')).toBeInTheDocument();
        expect(screen.getByText('Memoria y Docs')).toBeInTheDocument();
        expect(screen.getByText('Deep Research')).toBeInTheDocument();
        expect(screen.getByText('Resúmenes')).toBeInTheDocument();
        expect(screen.getByText('MCP Externo')).toBeInTheDocument();
    });
});
