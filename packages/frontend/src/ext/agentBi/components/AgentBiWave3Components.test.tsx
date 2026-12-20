import { MantineProvider } from '@mantine/core';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AgentBiEnterpriseSuiteModal } from './AgentBiEnterpriseSuiteModal';
import { AgentBiRichComposer } from './AgentBiRichComposer';
import { MitGlobalAiLauncher } from './MitGlobalAiLauncher';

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

    it('renders thread attachment chips and global MIT floating launcher on dashboards (#15, #16)', () => {
        render(
            <MantineProvider env="test">
                <MemoryRouter
                    initialEntries={[
                        '/projects/11111111-1111-4111-8111-111111111111/dashboards',
                    ]}
                >
                    <AgentBiRichComposer
                        attachments={[
                            {
                                attachmentUuid: 'att-1',
                                createdAt: '2026-12-20T00:00:00Z',
                                filename: 'export.csv',
                                mimeType: 'text/csv',
                                sizeBytes: 120,
                                threadUuid: 'thr-1',
                            },
                        ]}
                        draft=""
                        explores={[]}
                        inputAriaLabel="Prompt"
                        inputPlaceholder="Pregunta"
                        onAttachFile={vi.fn()}
                        onChangeDraft={vi.fn()}
                        onDeleteAttachment={vi.fn()}
                        onSend={vi.fn()}
                        onSendPrompt={vi.fn()}
                        onStop={vi.fn()}
                        personas={[]}
                        selectedPersonaUuid={null}
                        sendLabel="Enviar"
                        skills={[]}
                        streaming={false}
                        suggestions={[]}
                    />
                    <MitGlobalAiLauncher />
                </MemoryRouter>
            </MantineProvider>,
        );

        expect(screen.getByText('export.csv')).toBeInTheDocument();
        expect(screen.getByLabelText('Adjuntar archivo')).toBeInTheDocument();
        expect(screen.getByText('Asistente IA')).toBeInTheDocument();
    });
});
