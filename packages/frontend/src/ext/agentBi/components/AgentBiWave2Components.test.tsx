import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgentBiGovernanceModal } from './AgentBiGovernanceModal';
import { AgentBiPersonasModal } from './AgentBiPersonasModal';
import { AgentBiRichComposer } from './AgentBiRichComposer';

describe('Wave 2 frontend components (#8, #9, #10)', () => {
    it('renders RichComposer suggestion chips, @ mention picker, and send trigger', () => {
        const onChangeDraft = vi.fn();
        const onSend = vi.fn();
        const onSendPrompt = vi.fn();
        render(
            <MantineProvider env="test">
                <AgentBiRichComposer
                    draft="Analyze @"
                    explores={['orders', 'customers']}
                    inputAriaLabel="Ask prompt"
                    inputPlaceholder="Type question"
                    onChangeDraft={onChangeDraft}
                    onSend={onSend}
                    onSendPrompt={onSendPrompt}
                    onStop={vi.fn()}
                    personas={[]}
                    selectedPersonaUuid={null}
                    sendLabel="Enviar"
                    skills={[]}
                    streaming={false}
                    suggestions={[
                        { label: 'Top orders', prompt: 'Show top orders' },
                    ]}
                />
            </MantineProvider>,
        );

        fireEvent.click(screen.getByText('Top orders'));
        expect(onSendPrompt).toHaveBeenCalledWith('Show top orders');

        fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
        expect(onSend).toHaveBeenCalledTimes(1);
    });

    it('renders Personas & Golden SQL modal when opened', () => {
        render(
            <MantineProvider env="test">
                <AgentBiPersonasModal
                    opened
                    projectUuid="11111111-1111-4111-8111-111111111111"
                    availableExplores={['orders']}
                    onClose={vi.fn()}
                />
            </MantineProvider>,
        );

        expect(
            screen.getByText('Agentes y Respuestas Verificadas'),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('tab', { name: /Golden SQL/i }),
        ).toBeInTheDocument();
    });

    it('renders Admin Governance modal when opened', () => {
        render(
            <MantineProvider env="test">
                <AgentBiGovernanceModal
                    opened
                    projectUuid="11111111-1111-4111-8111-111111111111"
                    onClose={vi.fn()}
                />
            </MantineProvider>,
        );

        expect(
            screen.getByText('Gobernanza y Auditoría IA'),
        ).toBeInTheDocument();
        expect(
            screen.getByText('Modelos, Capacidades y Uso'),
        ).toBeInTheDocument();
    });
});
