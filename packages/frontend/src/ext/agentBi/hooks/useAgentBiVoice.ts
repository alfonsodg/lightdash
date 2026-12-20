import { useCallback, useEffect, useRef, useState } from 'react';
import { synthesizeAgentBiSpeech } from '../api';

export type SttMode = 'off' | 'single' | 'continuous';

const SILENCE_SUBMIT_MS = 1000;

type SpeechRecognitionAlternativeLike = {
    transcript: string;
};

type SpeechRecognitionResultLike = {
    isFinal: boolean;
    [index: number]: SpeechRecognitionAlternativeLike;
};

type SpeechRecognitionEventLike = {
    resultIndex: number;
    results: ArrayLike<SpeechRecognitionResultLike>;
};

type SpeechRecognitionErrorEventLike = {
    error: string;
};

export type SpeechRecognitionLike = {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    onresult: ((event: SpeechRecognitionEventLike) => void) | null;
    onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
    onend: (() => void) | null;
    start: () => void;
    stop: () => void;
    abort: () => void;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
    if (typeof window === 'undefined') return null;
    const win = window as unknown as {
        SpeechRecognition?: SpeechRecognitionConstructor;
        webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/**
 * Manages Chrome Web Speech STT (single-turn 1s-silence auto-submit and
 * continuous multi-turn mode) and backend CPU TTS audio playback.
 */
export function useAgentBiVoice(options: {
    projectUuid?: string;
    onTranscript: (text: string) => void;
    onAutoSubmit: (text: string) => void;
}) {
    const { projectUuid, onTranscript, onAutoSubmit } = options;

    const [sttMode, setSttMode] = useState<SttMode>('off');
    const [sttError, setSttError] = useState<string | null>(null);
    const [autoSpeak, setAutoSpeak] = useState(false);
    const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(
        null,
    );
    const [ttsLoadingId, setTtsLoadingId] = useState<string | null>(null);
    const [ttsError, setTtsError] = useState<string | null>(null);

    const sttModeRef = useRef<SttMode>('off');
    const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
    const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const bufferRef = useRef('');
    const submittedInSessionRef = useRef(false);

    const onTranscriptRef = useRef(onTranscript);
    onTranscriptRef.current = onTranscript;
    const onAutoSubmitRef = useRef(onAutoSubmit);
    onAutoSubmitRef.current = onAutoSubmit;

    const audioRef = useRef<HTMLAudioElement | null>(null);
    const audioUrlRef = useRef<string | null>(null);
    const ttsAbortRef = useRef<AbortController | null>(null);

    const sttSupported = getSpeechRecognitionCtor() !== null;

    const clearSilenceTimer = useCallback(() => {
        if (silenceTimerRef.current !== null) {
            clearTimeout(silenceTimerRef.current);
            silenceTimerRef.current = null;
        }
    }, []);

    const stopStt = useCallback(() => {
        clearSilenceTimer();
        sttModeRef.current = 'off';
        setSttMode('off');
        const rec = recognitionRef.current;
        recognitionRef.current = null;
        if (rec) {
            rec.onresult = null;
            rec.onerror = null;
            rec.onend = null;
            try {
                rec.stop();
            } catch {
                // Ignore if already stopped
            }
        }
    }, [clearSilenceTimer]);

    const flushTranscript = useCallback(
        (modeAfterFlush: SttMode) => {
            clearSilenceTimer();
            const text = bufferRef.current.trim();
            bufferRef.current = '';
            if (!text) return;

            submittedInSessionRef.current = true;
            onTranscriptRef.current('');
            onAutoSubmitRef.current(text);

            if (modeAfterFlush === 'off') {
                stopStt();
            }
        },
        [clearSilenceTimer, stopStt],
    );

    const startRecognitionInstance = useCallback(
        (mode: Exclude<SttMode, 'off'>) => {
            const Ctor = getSpeechRecognitionCtor();
            if (!Ctor) {
                setSttError(
                    'Tu navegador no soporta reconocimiento de voz (usa Chrome).',
                );
                return;
            }

            const rec = new Ctor();
            rec.continuous = mode === 'continuous';
            rec.interimResults = true;
            rec.lang = 'es-PE';
            bufferRef.current = '';
            submittedInSessionRef.current = false;

            rec.onresult = (event) => {
                let fullText = '';
                for (let i = 0; i < event.results.length; i += 1) {
                    fullText += event.results[i]?.[0]?.transcript ?? '';
                }
                const normalized = fullText.trimStart();
                bufferRef.current = normalized;
                onTranscriptRef.current(normalized);

                clearSilenceTimer();
                if (normalized.trim().length > 0) {
                    silenceTimerRef.current = setTimeout(() => {
                        if (sttModeRef.current === 'single') {
                            flushTranscript('off');
                        } else if (sttModeRef.current === 'continuous') {
                            flushTranscript('continuous');
                            // Restart recognition so indices reset cleanly for next turn
                            try {
                                rec.stop();
                            } catch {
                                // Ignore
                            }
                        }
                    }, SILENCE_SUBMIT_MS);
                }
            };

            rec.onerror = (event) => {
                if (
                    event.error === 'not-allowed' ||
                    event.error === 'service-not-allowed'
                ) {
                    setSttError(
                        'Permiso de micrófono denegado o requiere HTTPS.',
                    );
                    stopStt();
                    return;
                }
                if (event.error !== 'no-speech' && event.error !== 'aborted') {
                    setSttError(`Error de micrófono: ${event.error}`);
                }
            };

            rec.onend = () => {
                if (sttModeRef.current === 'continuous') {
                    // Keep permanent listening alive across turns/silences
                    if (recognitionRef.current === rec) {
                        startRecognitionInstance('continuous');
                    }
                    return;
                }
                if (
                    sttModeRef.current === 'single' &&
                    bufferRef.current.trim().length > 0 &&
                    !submittedInSessionRef.current &&
                    silenceTimerRef.current === null
                ) {
                    flushTranscript('off');
                    return;
                }
                if (
                    sttModeRef.current === 'single' &&
                    !silenceTimerRef.current
                ) {
                    sttModeRef.current = 'off';
                    setSttMode('off');
                    recognitionRef.current = null;
                }
            };

            recognitionRef.current = rec;
            try {
                rec.start();
            } catch {
                setSttError('No se pudo iniciar el micrófono.');
                stopStt();
            }
        },
        [clearSilenceTimer, flushTranscript, stopStt],
    );

    const toggleSttMode = useCallback(
        (targetMode: Exclude<SttMode, 'off'>) => {
            setSttError(null);
            if (sttModeRef.current === targetMode) {
                stopStt();
                return;
            }
            stopStt();
            sttModeRef.current = targetMode;
            setSttMode(targetMode);
            startRecognitionInstance(targetMode);
        },
        [startRecognitionInstance, stopStt],
    );

    const stopSpeaking = useCallback(() => {
        ttsAbortRef.current?.abort();
        ttsAbortRef.current = null;
        if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.onended = null;
            audioRef.current.onerror = null;
            audioRef.current = null;
        }
        if (audioUrlRef.current) {
            URL.revokeObjectURL(audioUrlRef.current);
            audioUrlRef.current = null;
        }
        setSpeakingMessageId(null);
        setTtsLoadingId(null);
    }, []);

    const speakMessage = useCallback(
        async (messageId: string, text: string) => {
            if (speakingMessageId === messageId || ttsLoadingId === messageId) {
                stopSpeaking();
                return;
            }
            stopSpeaking();
            setTtsError(null);

            if (!projectUuid) {
                setTtsError('Proyecto no disponible para síntesis de voz.');
                return;
            }

            const controller = new AbortController();
            ttsAbortRef.current = controller;
            setTtsLoadingId(messageId);

            try {
                const blob = await synthesizeAgentBiSpeech(
                    projectUuid,
                    text,
                    controller.signal,
                );
                if (controller.signal.aborted) return;

                const url = URL.createObjectURL(blob);
                audioUrlRef.current = url;
                const audio = new Audio(url);
                audioRef.current = audio;

                audio.onended = () => {
                    stopSpeaking();
                };
                audio.onerror = () => {
                    setTtsError('Error al reproducir el audio.');
                    stopSpeaking();
                };

                setTtsLoadingId(null);
                setSpeakingMessageId(messageId);
                await audio.play();
            } catch (err) {
                if ((err as { name?: string })?.name === 'AbortError') return;
                setTtsError('No se pudo sintetizar el audio TTS.');
                stopSpeaking();
            }
        },
        [projectUuid, speakingMessageId, stopSpeaking, ttsLoadingId],
    );

    useEffect(() => {
        return () => {
            stopStt();
            stopSpeaking();
        };
    }, [stopSpeaking, stopStt]);

    return {
        autoSpeak,
        setAutoSpeak,
        speakingMessageId,
        speakMessage,
        stopSpeaking,
        sttError,
        sttMode,
        sttSupported,
        toggleSttMode,
        ttsError,
        ttsLoadingId,
    };
}
