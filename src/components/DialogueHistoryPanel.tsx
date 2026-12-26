import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Mic, MicOff, Send, Trash2, X } from 'lucide-react';
import { DIALOGUE_VISUALS, formatDialogueTime } from '../game/dialogue/dialogueConfig';
import type { DialogueMessage } from '../game/multiplayer/types';
import type { CharacterId } from '../game/types';
import { useSpeechToText } from '../hooks/useSpeechToText';

interface DialogueHistoryPanelProps {
  activeCharacterId: CharacterId;
  history: DialogueMessage[];
  autoStartVoice?: boolean;
  onVoiceAutoStarted?: () => void;
  onAudioKeepAlive?: () => void;
  onSendMessage: (characterId: CharacterId, text: string) => void;
  onMessageSentViaEnter?: () => void;
  onClearHistory: () => void;
  onClose: () => void;
}

/**
 * Painel de chat leve, limpo e levemente translúcido:
 * - Cada personagem fala exclusivamente por si mesmo (Marcos -> Marcos, Noy -> Noy).
 * - Ditado por voz do Google (pt-BR) silencioso pelo app e sem abrir o teclado virtual.
 * - Clique em Enviar: silencioso e sem interromper a música do jogo.
 * - Enviar com Enter: som leve e suave.
 */
export function DialogueHistoryPanel({
  activeCharacterId,
  history,
  autoStartVoice = false,
  onVoiceAutoStarted,
  onAudioKeepAlive,
  onSendMessage,
  onMessageSentViaEnter,
  onClearHistory,
  onClose,
}: DialogueHistoryPanelProps) {
  const [text, setText] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textRef = useRef(text);
  textRef.current = text;

  const activeVisual = DIALOGUE_VISUALS[activeCharacterId];

  const voice = useSpeechToText({
    lang: 'pt-BR',
    onTranscript: (transcript) => {
      setText(transcript);
    },
    onAudioFocusChange: onAudioKeepAlive,
  });
  const {
    start: startVoice,
    stop: stopVoice,
    clearError: clearVoiceError,
    isListening: isVoiceListening,
  } = voice;

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [history.length]);

  useEffect(() => {
    if (!autoStartVoice) return;
    onVoiceAutoStarted?.();
    inputRef.current?.blur();
    void startVoice(textRef.current);
  }, [autoStartVoice, onVoiceAutoStarted, startVoice]);

  const sendCurrentMessage = useCallback(
    (viaEnter: boolean) => {
      const trimmed = textRef.current.trim();
      if (!trimmed) return;
      if (isVoiceListening) {
        stopVoice();
      }
      clearVoiceError();
      // Sempre envia exclusivamente com o personagem ativo (Marcos ou Noy)
      onSendMessage(activeCharacterId, trimmed);
      if (viaEnter) {
        onMessageSentViaEnter?.();
      }
      setText('');
      inputRef.current?.blur();
    },
    [
      activeCharacterId,
      clearVoiceError,
      isVoiceListening,
      onMessageSentViaEnter,
      onSendMessage,
      stopVoice,
    ],
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendCurrentMessage(false);
  };

  // Permite enviar com Enter mesmo sem o campo estar focado durante o ditado por voz
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.shiftKey) return;
      if (e.target === inputRef.current) return;
      if (!textRef.current.trim()) return;
      e.preventDefault();
      e.stopPropagation();
      sendCurrentMessage(true);
    };
    window.addEventListener('keydown', onGlobalKeyDown, true);
    return () => window.removeEventListener('keydown', onGlobalKeyDown, true);
  }, [sendCurrentMessage]);

  const handleMicClick = () => {
    inputRef.current?.blur();
    clearVoiceError();
    voice.toggle(text);
  };

  return (
    <aside
      role="dialog"
      aria-label={`Conversas de ${activeVisual.name}`}
      className="mobile-dock-enter pointer-events-auto fixed top-[4rem] right-2.5 left-2.5 z-30 flex max-h-[min(64dvh,460px)] flex-col overflow-hidden rounded-2xl border border-[#1E293B]/15 bg-[#F8FAFC]/78 shadow-xl backdrop-blur-md sm:top-[4.5rem] sm:right-4 sm:left-auto sm:w-[350px]"
    >
      {/* Cabeçalho limpo mostrando somente o personagem ativo */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#1E293B]/10 bg-[#F8FAFC]/45 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${activeVisual.badgeBg}`}
          >
            {activeVisual.name}
          </span>
          <h2 className="font-display truncate text-sm font-bold text-[#0F172A]">
            Chat
          </h2>
          {history.length > 0 && (
            <span className="font-mono-tabular rounded-md bg-[#1E293B]/8 px-1.5 py-0.5 text-[10px] font-bold text-[#334155]">
              {history.length}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              title="Limpar conversas"
              aria-label="Limpar conversas"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#64748B] transition-colors hover:bg-rose-50 hover:text-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (isVoiceListening) {
                stopVoice();
              }
              onClose();
            }}
            aria-label="Fechar chat"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[#475569] transition-colors hover:bg-[#1E293B]/10 hover:text-[#0F172A] sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Histórico rolável */}
      <div
        ref={scrollRef}
        className="thin-scrollbar min-h-0 flex-1 touch-pan-y space-y-2 overflow-y-auto overscroll-y-contain px-3 py-2.5 [-webkit-overflow-scrolling:touch]"
      >
        {history.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <MessageCircle className="h-6 w-6 text-[#94A3B8]" />
            <p className="mt-1.5 text-xs font-medium text-[#475569]">
              Fale no microfone ou digite abaixo.
            </p>
          </div>
        ) : (
          history.map((msg) => {
            const visual = DIALOGUE_VISUALS[msg.characterId];
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2 rounded-xl border px-2.5 py-2 ${visual.bubbleBg} ${visual.bubbleBorder}`}
              >
                <div
                  className={`flex h-7 w-7 shrink-0 items-end justify-center overflow-hidden rounded-lg border ${visual.avatarBg}`}
                >
                  <img
                    src={visual.avatar}
                    alt={visual.name}
                    draggable={false}
                    className="h-[26px] w-auto object-contain [image-rendering:pixelated]"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[11px] font-bold ${visual.nameColor}`}>
                      {visual.name}
                    </span>
                    <span className="font-mono-tabular text-[10px] text-[#64748B]">
                      {formatDialogueTime(msg.timestamp)}
                    </span>
                  </div>
                  <p className="mt-0.5 break-words text-[12.5px] leading-snug text-[#1E293B]">
                    {msg.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Área de envio compacta e limpa */}
      <form
        onSubmit={handleSubmit}
        className="flex shrink-0 flex-col gap-1.5 border-t border-[#1E293B]/10 bg-white/62 px-3 py-2.5"
      >
        {voice.isRequestingPermission && (
          <div className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50/90 px-2.5 py-1 text-[11px] font-semibold text-sky-900">
            <span className="h-2 w-2 animate-pulse rounded-full bg-sky-600" />
            <span>Liberando microfone…</span>
          </div>
        )}

        {voice.isListening && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50/90 px-2.5 py-1 text-[11px] font-semibold text-rose-800">
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-600" />
              <span>Ouvindo… toque em Enviar/Enter</span>
            </div>
            {text && (
              <button
                type="button"
                onClick={() => {
                  setText('');
                  void startVoice('');
                }}
                className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100"
              >
                Limpar
              </button>
            )}
          </div>
        )}

        {voice.error && !voice.isListening && !voice.isRequestingPermission && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/90 px-2.5 py-1 text-[11px] font-medium text-amber-900">
            <span className="min-w-0 flex-1">{voice.error}</span>
            <button
              type="button"
              onClick={() => {
                inputRef.current?.blur();
                void startVoice(text);
              }}
              className="shrink-0 cursor-pointer rounded-md bg-amber-900 px-2 py-0.5 text-[10px] font-bold text-white active:scale-95"
            >
              Permitir
            </button>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          {voice.isSupported && (
            <button
              type="button"
              disabled={voice.isRequestingPermission}
              onClick={handleMicClick}
              aria-label={voice.isListening ? 'Parar ditado por voz' : 'Falar no microfone'}
              aria-pressed={voice.isListening}
              title={voice.isListening ? 'Parar de ouvir' : 'Falar sem abrir teclado'}
              className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-all active:scale-95 disabled:opacity-60 sm:h-9 sm:w-9 ${
                voice.isListening
                  ? 'animate-pulse border-rose-600 bg-rose-600 text-white shadow-md shadow-rose-500/25'
                  : 'border-[#E07A5F]/40 bg-[#FFF1EC]/90 text-[#B43C1E] hover:bg-[#FFE3D9]'
              }`}
            >
              {voice.isListening ? (
                <MicOff className="h-5 w-5 sm:h-4 sm:w-4" />
              ) : (
                <Mic className="h-5 w-5 sm:h-4 sm:w-4" />
              )}
            </button>
          )}

          <input
            ref={inputRef}
            type="text"
            value={text}
            maxLength={240}
            inputMode={voice.isListening ? 'none' : 'text'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendCurrentMessage(true);
              }
            }}
            placeholder={
              voice.isListening
                ? 'Ouvindo sua fala…'
                : `Mensagem de ${activeVisual.name}...`
            }
            className={`min-w-0 flex-1 rounded-xl border px-3 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none sm:py-2 sm:text-xs ${
              voice.isListening
                ? 'border-rose-400 bg-rose-50/55 focus:border-rose-500'
                : 'border-[#CBD5E1] bg-white/82 focus:border-[#E07A5F]'
            }`}
          />

          <button
            type="submit"
            disabled={!text.trim()}
            aria-label="Enviar mensagem"
            title="Enviar mensagem"
            className="flex h-11 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-xl bg-[#1E293B] px-3 text-xs font-bold text-white transition-colors hover:bg-[#334155] disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:px-2.5"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </aside>
  );
}
