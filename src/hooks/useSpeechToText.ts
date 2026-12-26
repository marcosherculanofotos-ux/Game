import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: ((this: SpeechRecognitionLike, ev: Event) => void) | null;
  onend: ((this: SpeechRecognitionLike, ev: Event) => void) | null;
  onresult: ((this: SpeechRecognitionLike, ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((this: SpeechRecognitionLike, ev: SpeechRecognitionErrorEventLike) => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface SpeechWindow extends Window {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
}

export type MicPermissionState = 'unknown' | 'prompt' | 'granted' | 'denied';

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as SpeechWindow;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function mapSpeechError(code: string): string | null {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Permissão do microfone negada. Libere no ícone de cadeado da barra do navegador e tente novamente.';
    case 'audio-capture':
      return 'Nenhum microfone encontrado neste aparelho.';
    case 'network':
      return 'Sem conexão para reconhecimento de voz.';
    case 'no-speech':
      return 'Não ouvi nenhuma fala. Tente novamente.';
    case 'aborted':
      return null;
    default:
      return 'Não foi possível reconhecer a voz agora.';
  }
}

function mapGetUserMediaError(err: unknown): { message: string; denied: boolean } {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return {
      message: 'Permissão do microfone bloqueada. Toque no ícone de cadeado/configurações do navegador para permitir.',
      denied: true,
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return { message: 'Nenhum microfone encontrado neste aparelho.', denied: false };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return { message: 'O microfone está sendo usado por outro aplicativo.', denied: false };
  }
  return { message: 'Não foi possível acessar o microfone agora.', denied: false };
}

export async function requestBrowserMicPermission(): Promise<{
  granted: boolean;
  denied: boolean;
  error: string | null;
}> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { granted: true, denied: false, error: null };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    // Libera as faixas imediatamente para o SpeechRecognition assumir o microfone sem conflito
    stream.getTracks().forEach((track) => track.stop());
    return { granted: true, denied: false, error: null };
  } catch (err) {
    const { message, denied } = mapGetUserMediaError(err);
    return { granted: false, denied, error: message };
  }
}

interface UseSpeechToTextOptions {
  lang?: string;
  onTranscript: (fullText: string) => void;
  onAudioFocusChange?: () => void;
}

/**
 * Ditado por voz usando a Web Speech API (reconhecimento de voz do Google em pt-BR).
 * Solicita a permissão do microfone diretamente pelo jogo via getUserMedia + metadata.json
 * e preenche o texto ao vivo no chat sem precisar abrir o teclado virtual.
 */
export function useSpeechToText({
  lang = 'pt-BR',
  onTranscript,
  onAudioFocusChange,
}: UseSpeechToTextOptions) {
  const [isSupported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [isListening, setIsListening] = useState(false);
  const [isRequestingPermission, setIsRequestingPermission] = useState(false);
  const [permissionState, setPermissionState] = useState<MicPermissionState>('unknown');
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseTextRef = useRef('');
  const finalChunkRef = useRef('');
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const onAudioFocusChangeRef = useRef(onAudioFocusChange);
  onAudioFocusChangeRef.current = onAudioFocusChange;

  // Observa o estado atual da permissão do microfone no navegador quando suportado
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    let active = true;
    let statusRef: PermissionStatus | null = null;

    const handleChange = () => {
      if (!active || !statusRef) return;
      setPermissionState(statusRef.state as MicPermissionState);
      if (statusRef.state === 'granted') {
        setError(null);
      }
    };

    navigator.permissions
      .query({ name: 'microphone' as PermissionName })
      .then((status) => {
        if (!active) return;
        statusRef = status;
        setPermissionState(status.state as MicPermissionState);
        status.addEventListener('change', handleChange);
      })
      .catch(() => {
        // Navegador não suporta consulta de permissão 'microphone'
      });

    return () => {
      active = false;
      statusRef?.removeEventListener('change', handleChange);
    };
  }, []);

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // Já encerrado
      }
    }
    setIsListening(false);
  }, []);

  const abort = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // Já encerrado
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  }, []);

  const requestMicPermission = useCallback(async (): Promise<boolean> => {
    setIsRequestingPermission(true);
    setError(null);
    try {
      const result = await requestBrowserMicPermission();
      if (result.granted) {
        setPermissionState('granted');
        window.setTimeout(() => onAudioFocusChangeRef.current?.(), 100);
        return true;
      }
      if (result.denied) {
        setPermissionState('denied');
      }
      if (result.error) {
        setError(result.error);
      }
      return false;
    } finally {
      setIsRequestingPermission(false);
    }
  }, []);

  const launchRecognition = useCallback(
    (initialText: string) => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setError('Reconhecimento de voz não disponível neste navegador.');
        return;
      }

      abort();
      setError(null);
      baseTextRef.current = initialText.trim();
      finalChunkRef.current = '';

      const recognition = new Ctor();
      recognition.lang = lang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
        setPermissionState('granted');
        window.setTimeout(() => onAudioFocusChangeRef.current?.(), 120);
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let interim = '';
        let newlyFinal = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const phrase = result?.[0]?.transcript ?? '';
          if (!phrase) continue;
          if (result.isFinal) {
            newlyFinal += phrase;
          } else {
            interim += phrase;
          }
        }
        if (newlyFinal) {
          finalChunkRef.current = `${finalChunkRef.current} ${newlyFinal}`
            .replace(/\s+/g, ' ')
            .trim();
        }
        const combined = [baseTextRef.current, finalChunkRef.current, interim.trim()]
          .filter(Boolean)
          .join(' ')
          .replace(/\s+/g, ' ')
          .slice(0, 240);
        onTranscriptRef.current(combined);
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setPermissionState('denied');
        }
        const message = mapSpeechError(event.error);
        if (message) {
          setError(message);
        }
      };

      recognition.onend = () => {
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }
        setIsListening(false);
        window.setTimeout(() => onAudioFocusChangeRef.current?.(), 120);
      };

      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch {
        recognitionRef.current = null;
        setIsListening(false);
        setError('Microfone liberado! Toque no botão de falar novamente.');
      }
    },
    [abort, lang],
  );

  const start = useCallback(
    async (initialText = '') => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setError('Reconhecimento de voz não disponível neste navegador.');
        return;
      }

      // Quando já está permitido, inicia síncrono dentro do toque do usuário
      if (permissionState === 'granted') {
        launchRecognition(initialText);
        return;
      }

      // Solicita a permissão do microfone diretamente pelo jogo antes de iniciar o ditado
      const allowed = await requestMicPermission();
      if (!allowed) return;
      launchRecognition(initialText);
    },
    [launchRecognition, permissionState, requestMicPermission],
  );

  const toggle = useCallback(
    (currentText = '') => {
      if (isListening) {
        stop();
      } else {
        void start(currentText);
      }
    },
    [isListening, start, stop],
  );

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => {
    return () => {
      abort();
    };
  }, [abort]);

  return {
    isSupported,
    isListening,
    isRequestingPermission,
    permissionState,
    error,
    requestMicPermission,
    start,
    stop,
    toggle,
    clearError,
  };
}
