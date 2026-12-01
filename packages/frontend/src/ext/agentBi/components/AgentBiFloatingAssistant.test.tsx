import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgentBiFloatingAssistant } from './AgentBiFloatingAssistant';

describe('AgentBiFloatingAssistant', () => {
    it('opens floating bottom-right panel and sends quick and custom questions about active view context', () => {
        const onSendMessage = vi.fn();
        render(
            <MantineProvider>
                <AgentBiFloatingAssistant
                    contextLabel="Vista General · Inicio"
                    explaining={false}
                    messages={[
                        {
                            id: 'm1',
                            role: 'assistant',
                            text: 'El PF acumulado es 0.96.',
                        },
                    ]}
                    onSendMessage={onSendMessage}
                />
            </MantineProvider>,
        );

        fireEvent.click(screen.getByRole('button', { name: /asistente ia/i }));
        expect(screen.getByText('Vista General · Inicio')).toBeInTheDocument();
        expect(
            screen.getByText('El PF acumulado es 0.96.'),
        ).toBeInTheDocument();

        fireEvent.click(
            screen.getByRole('button', { name: /explica lo que se muestra/i }),
        );
        expect(onSendMessage).toHaveBeenCalledTimes(1);

        const input = screen.getByPlaceholderText(
            /pregunta sobre métricas, tablas/i,
        );
        fireEvent.change(input, {
            target: { value: '¿Qué frente tiene peor PF?' },
        });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onSendMessage).toHaveBeenCalledWith(
            '¿Qué frente tiene peor PF?',
        );
    });
});
