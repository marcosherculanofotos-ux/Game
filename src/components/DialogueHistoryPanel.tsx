import { useEffect, useRef, useState } from 'react';
import { MessageCircle, RefreshCw, Send, Trash2, X } from 'lucide-react';
import { DIALOGUE_VISUALS, formatDialogueTime } from '../game/dialogue/dialogueConfig';
import type { DialogueMessage } from '../game/multiplayer/types';
import type { CharacterId } from '../game/types';

interface DialogueHistoryPanelProps {
  activeCharacterId: CharacterId;
  history: DialogueMessage[];
  onSendMessage: (characterId: CharacterId, text: string) => void;
  onSendTestLine: (characterId: CharacterId) => void;
  onAlternateTestLine: () => void;
  onClearHistory: () => void;
  onClose: () => void;
}

/**
 * Painel retrátil com histórico completo de conversas (scroll automático),
 * envio de novas falas e botões rápidos para testar falas alternadas entre Marcos e Noy.
 */
export function DialogueHistoryPanel({
  activeCharacterId,
  history,
  onSendMessage,
  onSendTestLine,
  onAlternateTestLine,
  onClearHistory,
  onClose,
}: DialogueHistoryPanelProps) {
  const [text, setText] = useState('');
  const [speaker, setSpeaker] = useState<CharacterId>(activeCharacterId);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSpeaker(activeCharacterId);
  }, [activeCharacterId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [history.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSendMessage(speaker, trimmed);
    setText('');
  };

  return (
    <aside
      role="dialog"
      aria-label="Histórico de conversas"
      className="pointer-events-auto fixed top-[4.5rem] right-3 z-30 flex max-h-[min(74dvh,520px)] w-[calc(100vw-1.5rem)] max-w-[360px] flex-col overflow-hidden rounded-2xl border border-[#1E293B]/14 bg-[#F8FAFC]/96 shadow-xl sm:right-4"
    >
      {/* Cabeçalho */}
      <div className="flex items-center justify-between border-b border-[#1E293B]/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-4 w-4 text-[#1E293B]" />
          <h2 className="font-display text-base font-bold text-[#0F172A]">
            Conversas
          </h2>
          <span className="font-mono-tabular rounded-md bg-[#1E293B]/8 px-1.5 py-0.5 text-[10px] font-bold text-[#334155]">
            {history.length}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              title="Limpar histórico"
              aria-label="Limpar histórico"
              className="flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-[#64748B] transition-colors hover:bg-rose-50 hover:text-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Limpar</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar conversas"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#475569] transition-colors hover:bg-[#1E293B]/10 hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Lista rolável do histórico */}
      <div
        ref={scrollRef}
        className="flex-1 space-y-2 overflow-y-auto px-3.5 py-3"
      >
        {history.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <MessageCircle className="h-7 w-7 text-[#94A3B8]" />
            <p className="mt-2 text-xs font-medium text-[#64748B]">
              Nenhuma fala ainda.
            </p>
            <p className="mt-0.5 text-[11px] text-[#94A3B8]">
              Envie uma mensagem ou use os botões de teste abaixo.
            </p>
          </div>
        ) : (
          history.map((msg) => {
            const visual = DIALOGUE_VISUALS[msg.characterId];
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 rounded-xl border px-2.5 py-2 ${visual.bubbleBg} ${visual.bubbleBorder}`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-end justify-center overflow-hidden rounded-lg border ${visual.avatarBg}`}
                >
                  <img
                    src={visual.avatar}
                    alt={visual.name}
                    draggable={false}
                    className="h-[30px] w-auto object-contain [image-rendering:pixelated]"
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

      {/* Botões simples de teste para alternar falas entre Marcos e Noy */}
      <div className="border-t border-[#1E293B]/8 bg-[#F1F5F9]/80 px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onAlternateTestLine}
            className="flex cursor-pointer items-center gap-1 rounded-lg bg-[#1E293B] px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#334155] active:scale-96"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Alternar fala</span>
          </button>
          <button
            type="button"
            onClick={() => onSendTestLine('marcos')}
            className="cursor-pointer rounded-lg border border-[#2B3A4D]/25 bg-[#E8EFF6] px-2.5 py-1.5 text-[11px] font-semibold text-[#1E3A5F] transition-colors hover:bg-[#DCE7F2] active:scale-96"
          >
            Fala Marcos
          </button>
          <button
            type="button"
            onClick={() => onSendTestLine('noy')}
            className="cursor-pointer rounded-lg border border-[#9B4D6A]/25 bg-[#F9E6EE] px-2.5 py-1.5 text-[11px] font-semibold text-[#831843] transition-colors hover:bg-[#F3D5E1] active:scale-96"
          >
            Fala Noy
          </button>
        </div>
      </div>

      {/* Formulário para digitar uma nova fala */}
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-2 border-t border-[#1E293B]/10 bg-white px-3.5 py-2.5"
      >
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-semibold text-[#64748B]">Falar como:</span>
          {(['marcos', 'noy'] as const).map((id) => {
            const visual = DIALOGUE_VISUALS[id];
            const selected = speaker === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={selected}
                onClick={() => setSpeaker(id)}
                className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-bold transition-colors ${
                  selected
                    ? visual.badgeBg
                    : 'bg-[#1E293B]/6 text-[#475569] hover:bg-[#1E293B]/12'
                }`}
              >
                {visual.name}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            ref={inputRef}
            type="text"
            value={text}
            maxLength={240}
            onChange={(e) => setText(e.target.value)}
            placeholder={`Escreva como ${DIALOGUE_VISUALS[speaker].name}...`}
            className="min-w-0 flex-1 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#E07A5F] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!text.trim()}
            aria-label="Enviar fala"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-[#1E293B] text-white transition-colors hover:bg-[#334155] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </aside>
  );
}
