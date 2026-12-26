import { DIALOGUE_VISUALS } from '../game/dialogue/dialogueConfig';
import type { DialogueMessage } from '../game/multiplayer/types';

interface DialogueBubblesProps {
  bubbles: DialogueMessage[];
}

/**
 * Balões animados que sobem suavemente sobre a tela sem bloquear controles ou cliques no jogo.
 * Estilos distintos entre Marcos (ardósia azulada) e Noy (rosa-vinho suave).
 */
export function DialogueBubbles({ bubbles }: DialogueBubblesProps) {
  if (bubbles.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[168px] z-20 flex flex-col items-center gap-2 px-3 sm:bottom-10 sm:items-start sm:px-5"
    >
      {bubbles.map((bubble) => {
        const visual = DIALOGUE_VISUALS[bubble.characterId];
        const isNoy = bubble.characterId === 'noy';

        return (
          <div
            key={bubble.id}
            className={`dialogue-bubble-rise flex max-w-[min(86vw,340px)] items-start gap-2.5 rounded-2xl border px-3 py-2 shadow-md ${
              visual.bubbleBg
            } ${visual.bubbleBorder} ${
              isNoy ? 'self-end sm:ml-6 sm:self-start' : 'self-start'
            }`}
          >
            <div
              className={`flex h-9 w-9 shrink-0 items-end justify-center overflow-hidden rounded-xl border ${visual.avatarBg}`}
            >
              <img
                src={visual.avatar}
                alt={visual.name}
                draggable={false}
                className="h-[34px] w-auto object-contain [image-rendering:pixelated]"
              />
            </div>

            <div className="min-w-0 flex-1 leading-snug">
              <div className="flex items-center gap-1.5">
                <span className={`text-[11px] font-bold ${visual.nameColor}`}>
                  {visual.name}
                </span>
              </div>
              <p className="mt-0.5 break-words text-[13px] font-medium text-[#1E293B]">
                {bubble.text}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
