import { useRef, useState } from 'react';
import {
  ArrowDown,
  BatteryLow,
  BedDouble,
  ChevronLeft,
  ChevronRight,
  Dog,
  DoorOpen,
  Droplets,
  Fish,
  Gift,
  LayoutGrid,
  MessageCircle,
  Mic,
  Minimize2,
  Music2,
  Package,
  PartyPopper,
  Radio,
  RotateCcw,
  Rows3,
  Shirt,
  Smartphone,
  Sparkles,
  Sprout,
  Square,
  Sun,
  Utensils,
  Waves,
  Wheat,
  X,
} from 'lucide-react';
import { CHARACTER_ACTION_LIST } from '../game/animation/actionSprites';
import type { CharacterActionId } from '../game/types';
import type { FishingPhase } from '../game/world/fishing';

interface MobileExtraActionsProps {
  visible: boolean;
  activeAction: CharacterActionId | null;
  isSwimming: boolean;
  canFish: boolean;
  fishingPhase: FishingPhase;
  isFullscreen: boolean;
  verticalMode: boolean;
  dogState: string;
  onTriggerAction: (actionId: CharacterActionId) => void;
  onClearAction: () => void;
  onWhistle: () => void;
  onOpenCrate: () => void;
  onOpenRadio: () => void;
  radioPlaying?: boolean;
  onToggleDialogue: () => void;
  onStartVoiceChat: () => void;
  onReset: () => void;
  onToggleVerticalFullscreen: () => void;
  onClose: () => void;
}

const ACTION_ICONS: Record<CharacterActionId, typeof Fish> = {
  cheer: PartyPopper,
  squat: ArrowDown,
  fishing: Fish,
  swimming: Waves,
  carrying: Package,
  gift_giving: Gift,
  knocking_on_door: DoorOpen,
  eating: Utensils,
  changing_clothes: Shirt,
  waking_up: Sun,
  rest_sleeping: BedDouble,
  fainting: BatteryLow,
  idle_pose: Sparkles,
  watering: Droplets,
  harvesting: Wheat,
  planting: Sprout,
  dance: Music2,
};

const SHORT_LABELS: Record<CharacterActionId, string> = {
  cheer: 'Comemorar',
  squat: 'Agachar',
  fishing: 'Pescar',
  swimming: 'Nadar',
  carrying: 'Carregar',
  gift_giving: 'Presente',
  knocking_on_door: 'Bater',
  eating: 'Comer',
  changing_clothes: 'Trocar',
  waking_up: 'Acordar',
  rest_sleeping: 'Dormir',
  fainting: 'Desmaiar',
  idle_pose: 'Poses',
  watering: 'Regar',
  harvesting: 'Colher',
  planting: 'Plantar',
  dance: 'Dançar',
};

/**
 * Barra flutuante não-bloqueante de botões extras para o modo celular.
 * - Rolagem horizontal por toque real (sem touch-action: none nos botões).
 * - Botão "Ver todos" para expandir em grade com rolagem vertical e exibir todas as opções.
 * - Inclui atalho direto de Voz Google ("Falar") para ditar mensagens sem abrir o teclado.
 */
export function MobileExtraActions({
  visible,
  activeAction,
  isSwimming,
  canFish,
  fishingPhase,
  isFullscreen,
  verticalMode,
  dogState,
  onTriggerAction,
  onClearAction,
  onWhistle,
  onOpenCrate,
  onOpenRadio,
  radioPlaying = false,
  onToggleDialogue,
  onStartVoiceChat,
  onReset,
  onToggleVerticalFullscreen,
  onClose,
}: MobileExtraActionsProps) {
  const [expanded, setExpanded] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  if (!visible) return null;

  const isDogAway = dogState === 'sleeping' || dogState === 'returning';

  const scrollByAmount = (delta: number) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const buttonBaseClass = expanded
    ? 'flex min-h-[56px] w-full flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-1.5 text-center transition-all duration-120 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F] touch-pan-y'
    : 'flex min-h-[56px] min-w-[66px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-center transition-all duration-120 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F] touch-pan-x';

  const shortcutButtons = (
    <>
      <button
        type="button"
        onClick={onOpenRadio}
        className={`cursor-pointer active:scale-95 ${buttonBaseClass} ${
          radioPlaying
            ? 'border-[#d97706] bg-[#fef3c7] text-[#92400e]'
            : 'border-[#c8a878] bg-[#fff8ea] text-[#5a3014]'
        }`}
      >
        <Radio className={`h-[18px] w-[18px] shrink-0 ${radioPlaying ? 'animate-pulse' : ''}`} />
        <span className="text-[10px] leading-none font-bold whitespace-nowrap">Rádio</span>
      </button>

      <button
        type="button"
        onClick={onStartVoiceChat}
        className={`${buttonBaseClass} cursor-pointer border-[#E07A5F]/45 bg-[#FFF1EC] text-[#B43C1E] active:scale-95`}
      >
        <Mic className="h-[18px] w-[18px] shrink-0" />
        <span className="text-[10px] leading-none font-bold whitespace-nowrap">Falar</span>
      </button>

      <button
        type="button"
        onClick={onToggleDialogue}
        className={`${buttonBaseClass} cursor-pointer border-[#1E293B]/12 bg-white text-[#1E293B] active:scale-95`}
      >
        <MessageCircle className="h-[18px] w-[18px] shrink-0" />
        <span className="text-[10px] leading-none font-semibold">Falas</span>
      </button>

      <button
        type="button"
        onClick={onWhistle}
        className={`${buttonBaseClass} cursor-pointer active:scale-95 ${
          isDogAway
            ? 'border-[#E07A5F]/35 bg-[#FFF8F5] text-[#9A3412]'
            : 'border-[#1E293B]/12 bg-white text-[#1E293B]'
        }`}
      >
        <Dog className="h-[18px] w-[18px] shrink-0" />
        <span className="text-[10px] leading-none font-semibold">Assoviar</span>
      </button>

      <button
        type="button"
        onClick={onOpenCrate}
        className={`${buttonBaseClass} cursor-pointer border-[#1E293B]/12 bg-white text-[#1E293B] active:scale-95`}
      >
        <Package className="h-[18px] w-[18px] shrink-0" />
        <span className="text-[10px] leading-none font-semibold">Caixa</span>
      </button>

      <button
        type="button"
        onClick={onToggleVerticalFullscreen}
        className={`${buttonBaseClass} cursor-pointer active:scale-95 ${
          isFullscreen && verticalMode
            ? 'border-[#2B3A4D] bg-[#2B3A4D] text-white'
            : 'border-[#1E293B]/12 bg-white text-[#1E293B]'
        }`}
      >
        {isFullscreen && verticalMode ? (
          <Minimize2 className="h-[18px] w-[18px] shrink-0" />
        ) : (
          <Smartphone className="h-[18px] w-[18px] shrink-0" />
        )}
        <span className="text-[10px] leading-none font-semibold whitespace-nowrap">
          {isFullscreen && verticalMode ? 'Sair cheia' : 'Vertical'}
        </span>
      </button>

      <button
        type="button"
        onClick={onReset}
        className={`${buttonBaseClass} cursor-pointer border-[#1E293B]/12 bg-white text-[#1E293B] active:scale-95`}
      >
        <RotateCcw className="h-[18px] w-[18px] shrink-0" />
        <span className="text-[10px] leading-none font-semibold">Início</span>
      </button>
    </>
  );

  return (
    <div
      role="region"
      aria-label="Botões extras de ação"
      className="mobile-dock-enter pointer-events-none fixed inset-x-0 bottom-[132px] z-[25] flex justify-center px-2.5 sm:bottom-[154px] sm:px-4"
    >
      <div className="pointer-events-auto flex w-full max-w-[660px] flex-col gap-1.5 rounded-2xl border border-[#1E293B]/15 bg-[#F8FAFC]/94 p-2 shadow-lg backdrop-blur-md">
        {/* Linha superior compacta: título, parar ação ativa, setas/grade e fechar */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[11px] font-bold text-[#1E293B]">
              Ações extras
            </span>
            {activeAction && !isSwimming && (
              <button
                type="button"
                onClick={onClearAction}
                className="flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md bg-[#1E293B] px-2 text-[10px] font-semibold text-white active:scale-95"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>Parar</span>
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {!expanded && (
              <>
                <button
                  type="button"
                  onClick={() => scrollByAmount(-190)}
                  aria-label="Rolar extras para a esquerda"
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-[#1E293B]/10 bg-white/80 text-[#334155] active:scale-95"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollByAmount(190)}
                  aria-label="Rolar extras para a direita"
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-[#1E293B]/10 bg-white/80 text-[#334155] active:scale-95"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-pressed={expanded}
              className={`flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[10px] font-bold transition-colors active:scale-95 ${
                expanded
                  ? 'border-[#1E293B] bg-[#1E293B] text-white'
                  : 'border-[#1E293B]/12 bg-white/90 text-[#1E293B]'
              }`}
            >
              {expanded ? (
                <>
                  <Rows3 className="h-3.5 w-3.5" />
                  <span>Faixa</span>
                </>
              ) : (
                <>
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>Todos</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar botões extras"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[#475569] hover:bg-[#1E293B]/10 active:scale-95"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Faixa rolável horizontal (padrão) OU grade expandida com rolagem vertical */}
        {expanded ? (
          <div className="thin-scrollbar grid max-h-[38dvh] touch-pan-y grid-cols-4 gap-1.5 overflow-y-auto overscroll-y-contain pr-0.5 pb-1 [-webkit-overflow-scrolling:touch] sm:grid-cols-6">
            {CHARACTER_ACTION_LIST.map((action) => {
              const Icon = ACTION_ICONS[action.id];
              const isActive = activeAction === action.id;
              const isAutoSwimOnly = action.id === 'swimming';
              const isDisabled = isAutoSwimOnly ? !isSwimming : isSwimming;
              const isFishReady = action.id === 'fishing' && (canFish || fishingPhase === 'bite');

              return (
                <button
                  key={action.id}
                  type="button"
                  disabled={isDisabled}
                  aria-pressed={isActive}
                  onClick={() => {
                    if (isDisabled) return;
                    onTriggerAction(action.id);
                  }}
                  className={`${buttonBaseClass} ${
                    isActive
                      ? 'border-[#E07A5F] bg-[#E07A5F] text-white shadow-sm'
                      : isFishReady
                        ? 'cursor-pointer border-[#0284c7]/60 bg-[#e0f2fe] text-[#075985] active:scale-95'
                        : isDisabled
                          ? 'cursor-not-allowed border-[#1E293B]/8 bg-[#1E293B]/[0.04] text-[#94A3B8]'
                          : 'cursor-pointer border-[#1E293B]/12 bg-white text-[#1E293B] hover:border-[#E07A5F]/50 active:scale-95'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span className="max-w-full truncate text-[10px] leading-none font-semibold">
                    {SHORT_LABELS[action.id]}
                  </span>
                </button>
              );
            })}
            {shortcutButtons}
          </div>
        ) : (
          <div className="relative">
            <div
              ref={scrollRef}
              className="thin-scrollbar flex touch-pan-x items-stretch gap-1.5 overflow-x-auto overscroll-x-contain pb-1.5 [-webkit-overflow-scrolling:touch]"
            >
              {CHARACTER_ACTION_LIST.map((action) => {
                const Icon = ACTION_ICONS[action.id];
                const isActive = activeAction === action.id;
                const isAutoSwimOnly = action.id === 'swimming';
                const isDisabled = isAutoSwimOnly ? !isSwimming : isSwimming;
                const isFishReady = action.id === 'fishing' && (canFish || fishingPhase === 'bite');

                return (
                  <button
                    key={action.id}
                    type="button"
                    disabled={isDisabled}
                    aria-pressed={isActive}
                    onClick={() => {
                      if (isDisabled) return;
                      onTriggerAction(action.id);
                    }}
                    className={`${buttonBaseClass} ${
                      isActive
                        ? 'border-[#E07A5F] bg-[#E07A5F] text-white shadow-sm'
                        : isFishReady
                          ? 'cursor-pointer border-[#0284c7]/60 bg-[#e0f2fe] text-[#075985] active:scale-95'
                          : isDisabled
                            ? 'cursor-not-allowed border-[#1E293B]/8 bg-[#1E293B]/[0.04] text-[#94A3B8]'
                            : 'cursor-pointer border-[#1E293B]/12 bg-white text-[#1E293B] hover:border-[#E07A5F]/50 active:scale-95'
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" />
                    <span className="max-w-[60px] truncate text-[10px] leading-none font-semibold">
                      {SHORT_LABELS[action.id]}
                    </span>
                  </button>
                );
              })}

              <div aria-hidden="true" className="my-1 w-px shrink-0 bg-[#1E293B]/15" />

              {shortcutButtons}
            </div>
            {/* Fade sutil na borda direita indicando que há mais opções ao rolar */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-7 rounded-r-xl bg-gradient-to-l from-[#F8FAFC]/95 to-transparent"
            />
          </div>
        )}
      </div>
    </div>
  );
}
