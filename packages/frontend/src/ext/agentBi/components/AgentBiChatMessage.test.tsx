import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgentBiChatMessage } from './AgentBiChatMessage';
import { AgentBiToolActivityCard } from './AgentBiToolActivityCard';

describe('AgentBiToolActivityCard', () => {
    it('renders tool call steps, durations, and thinking badge', () => {
        render(
            <MantineProvider env="test">
                <AgentBiToolActivityCard
                    isStreaming
                    thinking="Checking explore schema first."
                    toolSteps={[
                        {
                            durationMs: 42,
                            id: 'call-1',
                            ok: true,
                            tool: 'run_metric_query',
                        },
                    ]}
                />
            </MantineProvider>,
        );

        expect(screen.getByText('Thinking')).toBeVisible();
        expect(screen.getByText('run_metric_query')).toBeInTheDocument();
        expect(screen.getByText('42 ms')).toBeInTheDocument();
    });
});

describe('AgentBiChatMessage', () => {
    it('renders assistant markdown with feedback and retry actions', () => {
        const onFeedback = vi.fn();
        const onRetry = vi.fn();
        render(
            <MantineProvider env="test">
                <AgentBiChatMessage
                    messageUuid="11111111-1111-4111-8111-111111111111"
                    onFeedback={onFeedback}
                    onRetry={onRetry}
                    senderRole="assistant"
                    roleLabel="Asistente"
                    text="**Total:** 420"
                />
            </MantineProvider>,
        );

        expect(screen.getByText('Total:')).toBeVisible();
        fireEvent.click(
            screen.getByRole('button', { name: 'Marcar respuesta como útil' }),
        );
        expect(onFeedback).toHaveBeenCalledWith(
            '11111111-1111-4111-8111-111111111111',
            'up',
        );
        fireEvent.click(
            screen.getByRole('button', { name: 'Reintentar respuesta' }),
        );
        expect(onRetry).toHaveBeenCalledTimes(1);
    });
});
