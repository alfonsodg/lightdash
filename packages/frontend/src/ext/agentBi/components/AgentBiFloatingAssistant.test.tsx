import { MantineProvider } from '@mantine/core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentBiFloatingAssistant } from './AgentBiFloatingAssistant';

type MockSpeechInstance = {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    onresult: ((event: unknown) => void) | null;
    onerror: ((event: unknown) => void) | null;
    onend: (() => void) | null;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    abort: ReturnType<typeof vi.fn>;
};

describe('AgentBiFloatingAssistant', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    });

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

    it('supports 1-turn STT populating input and auto-submitting after 1s of silence, plus continuous STT mode', () => {
        vi.useFakeTimers();
        const instances: MockSpeechInstance[] = [];

        class MockSpeechRecognition {
            continuous = false;
            interimResults = false;
            lang = '';
            onresult: ((event: unknown) => void) | null = null;
            onerror: ((event: unknown) => void) | null = null;
            onend: (() => void) | null = null;
            start = vi.fn();
            stop = vi.fn(() => {
                this.onend?.();
            });
            abort = vi.fn();
            constructor() {
                instances.push(this);
            }
        }

        (
            window as unknown as { SpeechRecognition: unknown }
        ).SpeechRecognition = MockSpeechRecognition;

        const onSendMessage = vi.fn();
        render(
            <MantineProvider>
                <AgentBiFloatingAssistant
                    contextLabel="Vista General · Inicio"
                    explaining={false}
                    messages={[]}
                    onSendMessage={onSendMessage}
                    projectUuid="proj-1"
                />
            </MantineProvider>,
        );

        fireEvent.click(screen.getByRole('button', { name: /asistente ia/i }));

        // 1-turn STT
        fireEvent.click(
            screen.getByRole('button', { name: /micrófono 1 turno/i }),
        );
        expect(instances).toHaveLength(1);
        expect(instances[0].continuous).toBe(false);

        act(() => {
            instances[0].onresult?.({
                resultIndex: 0,
                results: {
                    0: { isFinal: true, 0: { transcript: 'Resumen del PF' } },
                    length: 1,
                },
            });
        });

        const input = screen.getByPlaceholderText(
            /pregunta sobre métricas, tablas/i,
        ) as HTMLInputElement;
        expect(input.value).toBe('Resumen del PF');
        expect(onSendMessage).not.toHaveBeenCalled();

        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(onSendMessage).toHaveBeenCalledWith('Resumen del PF');
        expect(input.value).toBe('');

        // Continuous STT
        fireEvent.click(
            screen.getByRole('button', { name: /micrófono permanente/i }),
        );
        expect(instances).toHaveLength(2);
        expect(instances[1].continuous).toBe(true);

        act(() => {
            instances[1].onresult?.({
                resultIndex: 0,
                results: {
                    0: { isFinal: true, 0: { transcript: 'Primera pregunta' } },
                    length: 1,
                },
            });
        });
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(onSendMessage).toHaveBeenCalledWith('Primera pregunta');
        // Continuous mode restarts a new recognition instance on end
        expect(instances).toHaveLength(3);
        expect(instances[2].continuous).toBe(true);
    });

    it('synthesizes and plays TTS audio when clicking Escuchar respuesta', async () => {
        const playMock = vi.fn().mockResolvedValue(undefined);
        const pauseMock = vi.fn();
        class MockAudio {
            onended: (() => void) | null = null;
            onerror: (() => void) | null = null;
            play = playMock;
            pause = pauseMock;
        }
        vi.stubGlobal('Audio', MockAudio);
        vi.stubGlobal('URL', {
            ...URL,
            createObjectURL: vi.fn(() => 'blob:mock-tts'),
            revokeObjectURL: vi.fn(),
        });
        const fetchMock = vi.fn().mockResolvedValue(
            new Response(new Uint8Array([82, 73, 70, 70]), {
                status: 200,
                headers: { 'Content-Type': 'audio/wav' },
            }),
        );
        vi.stubGlobal('fetch', fetchMock);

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
                    onSendMessage={vi.fn()}
                    projectUuid="proj-1"
                />
            </MantineProvider>,
        );

        fireEvent.click(screen.getByRole('button', { name: /asistente ia/i }));
        await act(async () => {
            fireEvent.click(
                screen.getByRole('button', { name: /escuchar respuesta/i }),
            );
        });

        expect(fetchMock).toHaveBeenCalledWith(
            '/api/ext/v1/projects/proj-1/tts',
            expect.objectContaining({ method: 'POST' }),
        );
        expect(playMock).toHaveBeenCalledTimes(1);
    });
});
