import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Music2,
  Pause,
  Play,
  Radio,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { RadioSyncState } from '../game/multiplayer/types';
import {
  loadSavedRadioSlots,
  loadSavedRadioVolume,
  parseYouTubeVideoId,
  saveRadioSlots,
  saveRadioVolume,
  type RadioTrackSlot,
} from '../utils/youtube';

interface YTPlayerInstance {
  loadVideoById: (arg: string | { videoId: string; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  unMute?: () => void;
  setVolume: (vol: number) => void;
  getIframe?: () => HTMLIFrameElement;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number }) => void;
        onError?: (event: { data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
}

interface YTWindow extends Window {
  YT?: YTNamespace;
  onYouTubeIframeAPIReady?: () => void;
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  const w = window as YTWindow;
  if (w.YT?.Player) {
    return Promise.resolve(w.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const prevCallback = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      if (w.YT?.Player) {
        resolve(w.YT);
      } else {
        ytApiPromise = null;
        reject(new Error('YouTube API failed to load'));
      }
    };

    const existing = document.querySelector('script[data-yt-iframe-api="true"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.dataset.ytIframeApi = 'true';
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Erro ao carregar player do YouTube'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

function applyIframePermissions(player: YTPlayerInstance | null): void {
  try {
    const iframe = player?.getIframe?.();
    if (!iframe) return;
    iframe.setAttribute(
      'allow',
      'autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen',
    );
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = '0';
  } catch {
    // Sem ação
  }
}

function mapYtError(code: number): string {
  switch (code) {
    case 2:
      return 'Link inválido do YouTube.';
    case 5:
      return 'Não foi possível reproduzir este vídeo no navegador.';
    case 100:
      return 'Vídeo não encontrado ou privado.';
    case 101:
    case 150:
      return 'O canal bloqueou reprodução fora do YouTube. Tente outro link.';
    case 153:
      return 'Configuração do player bloqueada para este vídeo. Tente outro link.';
    default:
      return 'Falha ao tocar esta música. Tente outro link.';
  }
}

interface RadioModalProps {
  isOpen: boolean;
  remoteRadioState?: RadioSyncState | null;
  onLocalRadioSync?: (state: Omit<RadioSyncState, 'updatedAt' | 'updatedBy'>) => void;
  onOpen: () => void;
  onClose: () => void;
  onPlayingChange: (playing: boolean) => void;
}

/**
 * Rádio retrô da vila com até 3 links do YouTube salvos localmente.
 * Mostra o clipe quando aberto, mantém o iframe vivo ao minimizar para continuar
 * tocando enquanto o jogador anda/dança, pausa a música do jogo, avança
 * automaticamente ao terminar e sincroniza com o outro jogador no multiplayer.
 */
export function RadioModal({
  isOpen,
  remoteRadioState = null,
  onLocalRadioSync,
  onOpen,
  onClose,
  onPlayingChange,
}: RadioModalProps) {
  const [hasOpened, setHasOpened] = useState(isOpen);
  const [slots, setSlots] = useState<RadioTrackSlot[]>(() => loadSavedRadioSlots());
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [volume, setVolume] = useState<number>(() => loadSavedRadioVolume());
  const [error, setError] = useState<string | null>(null);
  const [pickedByLabel, setPickedByLabel] = useState<string | null>(null);

  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const playerReadyRef = useRef(false);
  const creatingPlayerRef = useRef(false);
  const loadedVideoIdRef = useRef<string | null>(null);
  const pendingVideoIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const lastRemoteRadioAtRef = useRef<number>(0);
  const applyingRemoteRef = useRef<boolean>(false);

  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const activeSlotRef = useRef(activeSlot);
  activeSlotRef.current = activeSlot;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const onPlayingChangeRef = useRef(onPlayingChange);
  onPlayingChangeRef.current = onPlayingChange;
  const onLocalRadioSyncRef = useRef(onLocalRadioSync);
  onLocalRadioSyncRef.current = onLocalRadioSync;

  const emitRadioSync = useCallback(
    (nextActiveSlot: number | null, nextSlots: RadioTrackSlot[], nextIsPlaying: boolean) => {
      if (applyingRemoteRef.current) return;
      const slot = nextActiveSlot !== null ? nextSlots[nextActiveSlot] : null;
      const url = slot?.url ?? '';
      const videoId = slot ? parseYouTubeVideoId(url) : null;
      onLocalRadioSyncRef.current?.({
        activeSlot: nextActiveSlot,
        videoId,
        url,
        isPlaying: nextIsPlaying,
        slots: nextSlots.map((s, idx) => ({
          id: s.id ?? idx,
          url: s.url,
          label: s.label || `Música ${idx + 1}`,
        })),
      });
    },
    [],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      onPlayingChangeRef.current(false);
      try {
        playerRef.current?.destroy();
      } catch {
        // Sem ação
      }
      playerRef.current = null;
      playerReadyRef.current = false;
      creatingPlayerRef.current = false;
      loadedVideoIdRef.current = null;
      pendingVideoIdRef.current = null;
    };
  }, []);

  // Marca como aberto na primeira vez e pré-carrega a API do YouTube
  useEffect(() => {
    if (!isOpen) return;
    setHasOpened(true);
    loadYouTubeIframeApi().catch(() => {
      // Tratado quando o usuário tentar tocar
    });
  }, [isOpen]);

  // Salva os 3 links automaticamente
  useEffect(() => {
    saveRadioSlots(slots);
  }, [slots]);

  // Sincroniza volume com o player ativo
  useEffect(() => {
    saveRadioVolume(volume);
    if (!playerRef.current || !playerReadyRef.current) return;
    try {
      if (volume > 0) {
        playerRef.current.unMute?.();
      }
      playerRef.current.setVolume(volume);
    } catch {
      // Player ainda inicializando
    }
  }, [volume]);

  const playVideoOnReadyPlayer = useCallback((videoId: string) => {
    const player = playerRef.current;
    if (!player || !playerReadyRef.current) return;
    try {
      if (loadedVideoIdRef.current !== videoId) {
        loadedVideoIdRef.current = videoId;
        player.loadVideoById({ videoId, startSeconds: 0 });
      }
      if (volumeRef.current > 0) {
        player.unMute?.();
      }
      player.setVolume(volumeRef.current);
      player.playVideo();
    } catch {
      pendingVideoIdRef.current = videoId;
    }
  }, []);

  const advanceToNextTrack = useCallback((fromEndedEvent = false) => {
    // Evita salto duplo se o outro jogador já avançou automaticamente logo antes
    if (fromEndedEvent && Date.now() - lastRemoteRadioAtRef.current < 2500) {
      return;
    }
    const current = activeSlotRef.current;
    const list = slotsRef.current;
    for (let step = 1; step <= 3; step += 1) {
      const candidateIdx = current === null ? step - 1 : (current + step) % 3;
      const vid = parseYouTubeVideoId(list[candidateIdx].url);
      if (vid) {
        activeSlotRef.current = candidateIdx;
        setActiveSlot(candidateIdx);
        setPickedByLabel(null);
        setError(null);
        setIsBuffering(true);
        onPlayingChangeRef.current(true);
        emitRadioSync(candidateIdx, list, true);

        if (playerRef.current && playerReadyRef.current) {
          try {
            loadedVideoIdRef.current = vid;
            playerRef.current.loadVideoById({ videoId: vid, startSeconds: 0 });
            if (volumeRef.current > 0) {
              playerRef.current.unMute?.();
            }
            playerRef.current.setVolume(volumeRef.current);
            playerRef.current.playVideo();
          } catch {
            pendingVideoIdRef.current = vid;
          }
        } else {
          pendingVideoIdRef.current = vid;
        }
        return;
      }
    }
    setIsPlaying(false);
    setIsBuffering(false);
    onPlayingChangeRef.current(false);
    emitRadioSync(null, list, false);
  }, [emitRadioSync]);

  const advanceToNextTrackRef = useRef(advanceToNextTrack);
  advanceToNextTrackRef.current = advanceToNextTrack;

  const ensurePlayerAndPlay = useCallback(
    (videoId: string) => {
      // Se já existe e está pronto, carrega/toca imediatamente
      if (playerRef.current && playerReadyRef.current) {
        playVideoOnReadyPlayer(videoId);
        return;
      }

      // Sempre guarda o último vídeo pedido caso o usuário troque enquanto carrega
      pendingVideoIdRef.current = videoId;

      if (creatingPlayerRef.current || playerRef.current) {
        return;
      }
      creatingPlayerRef.current = true;

      loadYouTubeIframeApi()
        .then((YT) => {
          if (!mountedRef.current || playerRef.current) {
            creatingPlayerRef.current = false;
            return;
          }
          const container = playerContainerRef.current;
          if (!container) {
            creatingPlayerRef.current = false;
            return;
          }

          // Cria um div exclusivo para o YT.Player substituir sem conflitar com o React
          container.innerHTML = '';
          const mountNode = document.createElement('div');
          mountNode.style.width = '100%';
          mountNode.style.height = '100%';
          container.appendChild(mountNode);

          const initialVideoId = pendingVideoIdRef.current ?? videoId;
          loadedVideoIdRef.current = initialVideoId;

          const playerVars: Record<string, string | number> = {
            autoplay: 1,
            controls: 1,
            playsinline: 1,
            rel: 0,
            fs: 1,
            enablejsapi: 1,
          };
          if (window.location.origin.startsWith('http')) {
            playerVars.origin = window.location.origin;
          }

          const player = new YT.Player(mountNode, {
            width: '100%',
            height: '100%',
            videoId: initialVideoId,
            playerVars,
            events: {
              onReady: (event) => {
                if (!mountedRef.current) return;
                const readyPlayer = event.target ?? player;
                playerRef.current = readyPlayer;
                playerReadyRef.current = true;
                creatingPlayerRef.current = false;
                applyIframePermissions(readyPlayer);

                try {
                  if (volumeRef.current > 0) {
                    readyPlayer.unMute?.();
                  }
                  readyPlayer.setVolume(volumeRef.current);

                  const pending = pendingVideoIdRef.current;
                  pendingVideoIdRef.current = null;
                  if (pending && pending !== loadedVideoIdRef.current) {
                    loadedVideoIdRef.current = pending;
                    readyPlayer.loadVideoById({ videoId: pending, startSeconds: 0 });
                  }
                  readyPlayer.playVideo();
                } catch {
                  // Caso o navegador exija interação direta no clipe
                }
              },
              onStateChange: (event) => {
                if (!mountedRef.current) return;
                // YT PlayerState: -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
                if (event.data === 1) {
                  setIsPlaying(true);
                  setIsBuffering(false);
                  setError(null);
                  onPlayingChangeRef.current(true);
                } else if (event.data === 3) {
                  setIsBuffering(true);
                } else if (event.data === 2) {
                  setIsPlaying(false);
                  setIsBuffering(false);
                  onPlayingChangeRef.current(false);
                } else if (event.data === 0) {
                  advanceToNextTrackRef.current(true);
                }
              },
              onError: (event) => {
                if (!mountedRef.current) return;
                setIsPlaying(false);
                setIsBuffering(false);
                setError(mapYtError(event.data));
                onPlayingChangeRef.current(false);
              },
            },
          });

          playerRef.current = player;
          applyIframePermissions(player);
        })
        .catch(() => {
          creatingPlayerRef.current = false;
          if (!mountedRef.current) return;
          setIsBuffering(false);
          setIsPlaying(false);
          setError('Não foi possível conectar ao player do YouTube agora.');
          onPlayingChangeRef.current(false);
        });
    },
    [playVideoOnReadyPlayer],
  );

  // Fecha com Esc
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Aplica o estado do rádio enviado pelo outro jogador sem gerar loop de eco
  useEffect(() => {
    if (!remoteRadioState) return;
    if (remoteRadioState.updatedAt <= lastRemoteRadioAtRef.current) return;
    lastRemoteRadioAtRef.current = remoteRadioState.updatedAt;
    applyingRemoteRef.current = true;

    const currentSlots = slotsRef.current;
    const nextSlots: RadioTrackSlot[] =
      Array.isArray(remoteRadioState.slots) && remoteRadioState.slots.length > 0
        ? [0, 1, 2].map((idx) => {
            const incoming = remoteRadioState.slots[idx];
            return {
              id: incoming?.id ?? currentSlots[idx]?.id ?? idx,
              url: incoming?.url ?? '',
              label: incoming?.label ?? currentSlots[idx]?.label ?? `Música ${idx + 1}`,
            };
          })
        : currentSlots;

    const slotsChanged = nextSlots.some((s, idx) => s.url !== currentSlots[idx]?.url);
    if (slotsChanged) {
      slotsRef.current = nextSlots;
      setSlots(nextSlots);
    }

    const chooserName = remoteRadioState.updatedBy === 'noy' ? 'Noy' : 'Marcos';
    if (remoteRadioState.activeSlot !== null && remoteRadioState.videoId) {
      setHasOpened(true);
      setError(null);
      setPickedByLabel(chooserName);
      activeSlotRef.current = remoteRadioState.activeSlot;
      setActiveSlot(remoteRadioState.activeSlot);

      if (remoteRadioState.isPlaying) {
        setIsBuffering(true);
        onPlayingChangeRef.current(true);
        ensurePlayerAndPlay(remoteRadioState.videoId);
      } else {
        try {
          if (loadedVideoIdRef.current === remoteRadioState.videoId) {
            playerRef.current?.pauseVideo();
          }
        } catch {
          // Sem ação
        }
        setIsPlaying(false);
        setIsBuffering(false);
        onPlayingChangeRef.current(false);
      }
    } else if (remoteRadioState.activeSlot === null) {
      try {
        playerRef.current?.stopVideo();
      } catch {
        // Sem ação
      }
      setPickedByLabel(null);
      setIsPlaying(false);
      setIsBuffering(false);
      activeSlotRef.current = null;
      setActiveSlot(null);
      pendingVideoIdRef.current = null;
      onPlayingChangeRef.current(false);
    }

    window.setTimeout(() => {
      applyingRemoteRef.current = false;
    }, 0);
  }, [remoteRadioState, ensurePlayerAndPlay]);

  const handleSlotChange = (index: number, url: string) => {
    setError(null);
    const prevUrl = slotsRef.current[index]?.url ?? '';
    const prevVid = parseYouTubeVideoId(prevUrl);
    const nextVid = parseYouTubeVideoId(url);
    const nextSlots = slotsRef.current.map((slot, i) => (i === index ? { ...slot, url } : slot));
    slotsRef.current = nextSlots;
    setSlots(nextSlots);

    // Sincroniza quando um link válido é colado/alterado ou apagado (evita spam por tecla)
    if (nextVid !== prevVid && (nextVid !== null || (prevVid !== null && url.trim() === ''))) {
      emitRadioSync(activeSlotRef.current, nextSlots, isPlayingRef.current);
    }
  };

  const handlePlaySlot = (index: number) => {
    const raw = slots[index].url;
    const videoId = parseYouTubeVideoId(raw);
    if (!videoId) {
      setError(`Cole um link válido do YouTube no espaço ${index + 1}.`);
      return;
    }

    setError(null);
    if (
      activeSlot === index &&
      loadedVideoIdRef.current === videoId &&
      isPlaying
    ) {
      try {
        playerRef.current?.pauseVideo();
      } catch {
        // Sem ação
      }
      setIsPlaying(false);
      onPlayingChange(false);
      emitRadioSync(index, slotsRef.current, false);
      return;
    }

    setHasOpened(true);
    setPickedByLabel(null);
    activeSlotRef.current = index;
    setActiveSlot(index);
    setIsBuffering(true);
    // Pausa imediatamente a música do jogo enquanto carrega/toca o YouTube
    onPlayingChange(true);
    ensurePlayerAndPlay(videoId);
    emitRadioSync(index, slotsRef.current, true);
  };

  const handleStop = () => {
    try {
      playerRef.current?.stopVideo();
    } catch {
      // Sem ação
    }
    setPickedByLabel(null);
    setIsPlaying(false);
    setIsBuffering(false);
    activeSlotRef.current = null;
    setActiveSlot(null);
    pendingVideoIdRef.current = null;
    onPlayingChange(false);
    emitRadioSync(null, slotsRef.current, false);
  };

  const handleTogglePlayPause = () => {
    if (activeSlot === null) {
      const firstValid = slots.findIndex((s) => Boolean(parseYouTubeVideoId(s.url)));
      if (firstValid >= 0) {
        handlePlaySlot(firstValid);
      } else {
        onOpen();
      }
      return;
    }
    handlePlaySlot(activeSlot);
  };

  const hasValidTrack = slots.some((s) => Boolean(parseYouTubeVideoId(s.url)));

  if (!hasOpened && !isOpen) {
    return null;
  }

  return (
    <>
      {/* Overlay só quando o modal está aberto */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-40 bg-[#1c0f06]/50 backdrop-blur-[2px]"
          aria-hidden="true"
        />
      )}

      {/* Mini chip flutuante discreto quando o rádio está ativo com o modal fechado */}
      {!isOpen && activeSlot !== null && (
        <div className="pointer-events-auto fixed top-[3.75rem] left-2.5 z-20 flex items-center gap-1 rounded-2xl border border-[#78350f]/35 bg-[#2d180b]/88 px-2 py-1 text-[#fef3c7] shadow-lg backdrop-blur-md sm:top-[4.75rem] sm:left-4">
          <button
            type="button"
            onClick={onOpen}
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-1.5 text-[11px] font-bold text-[#fde68a] hover:bg-white/10"
            title="Abrir Rádio"
          >
            <Radio className={`h-3.5 w-3.5 ${isPlaying ? 'animate-pulse text-[#fde047]' : ''}`} />
            <span>
              Música {activeSlot + 1}
              {pickedByLabel ? ` · ${pickedByLabel}` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={handleTogglePlayPause}
            aria-label={isPlaying ? 'Pausar rádio' : 'Tocar rádio'}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => advanceToNextTrack(false)}
            aria-label="Próxima música"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleStop}
            aria-label="Desligar rádio"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-[#fca5a5] hover:bg-white/10"
          >
            <Square className="h-3 w-3 fill-current" />
          </button>
        </div>
      )}

      {/* Contêiner persistente do rádio (nunca desmonta o iframe do YouTube enquanto toca!) */}
      <div
        role={isOpen ? 'dialog' : undefined}
        aria-modal={isOpen ? 'true' : undefined}
        aria-label={isOpen ? 'Rádio da Vila' : undefined}
        className={
          isOpen
            ? 'mobile-dock-enter safe-area-bottom fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90dvh] w-full max-w-[460px] flex-col overflow-hidden rounded-t-3xl border-[2.5px] border-[#6b3a17] bg-[#f7ebd2]/96 text-[#3a1f0d] shadow-2xl backdrop-blur-md sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:pb-0'
            : 'pointer-events-none fixed right-2 bottom-2 z-0 h-[2px] w-[2px] overflow-hidden opacity-[0.01]'
        }
      >
        {isOpen && (
          <>
            <div
              aria-hidden="true"
              className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-[#6b3a17]/30 sm:hidden"
            />
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#6b3a17]/20 bg-gradient-to-r from-[#5a3014] via-[#75401d] to-[#5a3014] px-4 py-3 text-[#fef3c7]">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#fbbf24]/45 bg-[#3b1d09]/70">
                  <Radio className={`h-5 w-5 text-[#fde047] ${isPlaying ? 'animate-pulse' : ''}`} />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold leading-tight">
                    Rádio da Vila
                  </h2>
                  <p className="text-[11px] text-[#fde68a]/85">
                    {pickedByLabel
                      ? `Música escolhida por ${pickedByLabel}`
                      : 'Até 3 links do YouTube com troca automática'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Minimizar rádio"
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-[#fef3c7]/20 bg-[#3b1d09]/60 text-[#fef3c7] hover:bg-[#3b1d09] sm:h-9 sm:w-9"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </>
        )}

        <div
          className={
            isOpen
              ? 'thin-scrollbar min-h-0 flex-1 touch-pan-y space-y-3 overflow-y-auto overscroll-y-contain p-4'
              : 'h-full w-full'
          }
        >
          {/* Clipe visível do YouTube quando o rádio está aberto (mantido vivo ao minimizar) */}
          <div
            className={
              isOpen
                ? 'relative aspect-video w-full overflow-hidden rounded-2xl border border-[#6b3a17]/30 bg-[#1c0f06] shadow-inner'
                : 'h-full w-full'
            }
          >
            <div ref={playerContainerRef} className="h-full w-full" />
            {isOpen && activeSlot === null && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#231208]/95 px-4 text-center text-[#fde68a]">
                <Music2 className="h-8 w-8 opacity-75" />
                <p className="mt-1.5 text-xs font-semibold">
                  Cole um link do YouTube abaixo e toque em Play
                </p>
                <p className="mt-0.5 text-[11px] text-[#fef3c7]/65">
                  Aceita o link de compartilhar abaixo do vídeo (youtu.be ou youtube.com)
                </p>
              </div>
            )}
          </div>

          {isOpen && (
            <>
              {error && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                  {error}
                </div>
              )}

              {/* Até 3 espaços para links do YouTube */}
              <div className="space-y-2">
                {slots.map((slot, index) => {
                  const validId = parseYouTubeVideoId(slot.url);
                  const isCurrent = activeSlot === index;
                  const isThisPlaying = isCurrent && isPlaying;
                  const hasText = slot.url.trim().length > 0;

                  return (
                    <div
                      key={slot.id}
                      className={`flex items-center gap-2 rounded-2xl border p-2 transition-colors ${
                        isCurrent
                          ? 'border-[#d97706] bg-[#fef3c7]/80'
                          : 'border-[#c8a878] bg-[#fff8ea]'
                      }`}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#6b3a17]/12 text-xs font-extrabold text-[#5a3014]">
                        {index + 1}
                      </span>

                      <div className="relative flex min-w-0 flex-1 items-center">
                        <input
                          type="text"
                          inputMode="url"
                          autoComplete="off"
                          spellCheck={false}
                          value={slot.url}
                          onChange={(e) => handleSlotChange(index, e.target.value)}
                          placeholder={`Cole o link do YouTube ${index + 1}...`}
                          className={`min-w-0 flex-1 rounded-xl border bg-white py-2 pr-8 pl-2.5 text-sm text-[#3a1f0d] placeholder:text-[#9c7b56] focus:outline-none sm:text-xs ${
                            hasText && !validId
                              ? 'border-rose-400 focus:border-rose-500'
                              : validId
                                ? 'border-emerald-500/70 focus:border-emerald-600'
                                : 'border-[#d6b98d] focus:border-[#d97706]'
                          }`}
                        />
                        {validId && (
                          <span
                            className="pointer-events-none absolute right-2 text-emerald-600"
                            title="Link reconhecido"
                          >
                            <Check className="h-4 w-4" />
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!validId}
                        onClick={() => handlePlaySlot(index)}
                        aria-label={isThisPlaying ? `Pausar música ${index + 1}` : `Tocar música ${index + 1}`}
                        className={`flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl font-bold transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9 ${
                          isThisPlaying
                            ? 'bg-[#d97706] text-white hover:bg-[#b45309]'
                            : 'bg-[#16a34a] text-white hover:bg-[#15803d]'
                        }`}
                      >
                        {isThisPlaying ? (
                          <Pause className="h-4 w-4" />
                        ) : (
                          <Play className="h-4 w-4 translate-x-[1px]" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Controles de reprodução + volume */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#c8a878]/80 bg-[#edd9b2]/80 px-3 py-2.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!hasValidTrack}
                    onClick={handleTogglePlayPause}
                    className="flex h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-[#5a3014] px-3 text-xs font-bold text-[#fef3c7] active:scale-95 disabled:opacity-40 sm:h-9"
                  >
                    {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    <span>
                      {isBuffering ? 'Carregando…' : isPlaying ? 'Pausar' : 'Tocar'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!hasValidTrack}
                    onClick={() => advanceToNextTrack(false)}
                    aria-label="Próxima música"
                    className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-[#6b3a17]/25 bg-white/80 text-[#5a3014] active:scale-95 disabled:opacity-40 sm:h-9 sm:w-9"
                  >
                    <SkipForward className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    disabled={activeSlot === null}
                    onClick={handleStop}
                    aria-label="Parar rádio"
                    className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-[#6b3a17]/25 bg-white/80 text-[#991b1b] active:scale-95 disabled:opacity-40 sm:h-9 sm:w-9"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setVolume((v) => (v > 0 ? 0 : 65))}
                    aria-label={volume === 0 ? 'Aumentar volume do rádio' : 'Silenciar rádio'}
                    className="cursor-pointer text-[#5a3014]"
                  >
                    {volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    aria-label="Volume do rádio"
                    className="h-2 w-20 cursor-pointer accent-[#b45309]"
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
