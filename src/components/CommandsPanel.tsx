import {
  ArrowDown,
  BatteryLow,
  BedDouble,
  DoorOpen,
  Droplets,
  Fish,
  Gift,
  Music2,
  Package,
  PartyPopper,
  Shirt,
  Sparkles,
  Sprout,
  Sun,
  Utensils,
  Waves,
  Wheat,
  X,
} from 'lucide-react';
import { CHARACTER_ACTION_LIST } from '../game/animation/actionSprites';
import type { CharacterActionId } from '../game/types';
import type { FishingPhase } from '../game/world/fishing';

interface CommandsPanelProps {
  characterName: string;
  activeAction: CharacterActionId | null;
  isSwimming: boolean;
  canFish?: boolean;
  fishingPhase?: FishingPhase;
  onTriggerAction: (actionId: CharacterActionId) => void;
  onClearAction: () => void;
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

const MOVEMENT_SHORTCUTS = [
  { key: 'WASD / Setas', label: 'Mover' },
  { key: 'Shift', label: 'Correr' },
  { key: 'Espaço', label: 'Pular' },
  { key: 'C', label: 'Dança feliz' },
  { key: 'U', label: 'Rádio YouTube' },
  { key: 'B', label: 'Interagir' },
  { key: 'F', label: 'Flores / buquê' },
  { key: 'V', label: 'Assoviar' },
  { key: 'T', label: 'Chat / voz' },
  { key: 'R', label: 'Voltar ao início' },
  { key: 'H / K', label: 'Comandos' },
  { key: 'M', label: 'Som' },
  { key: 'Esc', label: 'Pausar' },
];

/**
 * Painel interativo de todos os comandos e sprites extras do personagem ativo.
 * Funciona tanto com teclado quanto por toque direto no celular.
 */
export function CommandsPanel({
  characterName,
  activeAction,
  isSwimming,
  canFish = false,
  fishingPhase = 'idle',
  onTriggerAction,
  onClearAction,
  onClose,
}: CommandsPanelProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Comandos de ${characterName}`}
      onClick={onClose}
      className="fixed inset-0 z-40 flex items-end justify-center bg-[#0F172A]/40 backdrop-blur-[2px] sm:items-center sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="mobile-dock-enter safe-area-bottom flex max-h-[86dvh] w-full max-w-[540px] flex-col overflow-hidden rounded-t-3xl border border-[#1E293B]/12 bg-[#F8FAFC] shadow-2xl sm:rounded-2xl sm:pb-0"
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-[#CBD5E1] sm:hidden"
        />

        {/* Cabeçalho do painel */}
        <div className="flex items-center justify-between border-b border-[#1E293B]/10 px-4 py-3 sm:px-5 sm:py-3.5">
          <div>
            <h2 className="font-display text-lg font-bold leading-tight text-[#1E293B]">
              Comandos — {characterName}
            </h2>
            <p className="text-xs text-[#64748B]">
              <span className="sm:hidden">Toque em qualquer ação para executar</span>
              <span className="hidden sm:inline">Toque em qualquer ação ou use a tecla de atalho</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar comandos"
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-[#475569] transition-colors hover:bg-[#1E293B]/10 hover:text-[#1E293B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E07A5F]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Conteúdo rolável */}
        <div className="thin-scrollbar min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-y-contain px-4 py-3.5 [-webkit-overflow-scrolling:touch] sm:px-5 sm:py-4">
          {/* Movimentação (exibida acima no desktop; no celular as ações ficam logo no topo para o polegar) */}
          <section className="mb-4 hidden sm:block">
            <h3 className="text-[11px] font-semibold tracking-wider text-[#64748B]">
              Movimentação e atalhos
            </h3>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {MOVEMENT_SHORTCUTS.map((item) => (
                <div
                  key={item.key}
                  className="flex flex-col rounded-xl bg-[#1E293B]/[0.04] px-2.5 py-1.5"
                >
                  <span className="font-mono-tabular text-[11px] font-semibold text-[#1E293B]">
                    {item.key}
                  </span>
                  <span className="text-[11px] text-[#475569]">{item.label}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Todas as ações e sprites */}
          <section>
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold tracking-wide text-[#64748B]">
                Ações e sprites ({CHARACTER_ACTION_LIST.length})
              </h3>
              {activeAction && !isSwimming && (
                <button
                  type="button"
                  onClick={() => {
                    onClearAction();
                    onClose();
                  }}
                  className="min-h-[34px] cursor-pointer rounded-lg bg-[#1E293B]/8 px-3 py-1 text-[11px] font-semibold text-[#1E293B] transition-colors hover:bg-[#1E293B]/15"
                >
                  Parar ação atual
                </button>
              )}
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {CHARACTER_ACTION_LIST.map((action) => {
                const Icon = ACTION_ICONS[action.id];
                const isActive = activeAction === action.id;
                const isAutoSwimOnly = action.id === 'swimming';
                const isDisabled = isAutoSwimOnly ? !isSwimming : isSwimming;
                return (
                  <button
                    key={action.id}
                    type="button"
                    disabled={isDisabled}
                    aria-pressed={isActive}
                    onClick={() => {
                      if (isDisabled) return;
                      onTriggerAction(action.id);
                      if (!action.cycleManual) {
                        onClose();
                      }
                    }}
                    className={`flex min-h-[60px] items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all duration-120 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F] ${
                      isActive
                        ? 'border-[#E07A5F] bg-[#E07A5F] text-white shadow-sm'
                        : isDisabled
                          ? 'cursor-not-allowed border-[#1E293B]/8 bg-[#1E293B]/[0.03] text-[#94A3B8]'
                          : 'cursor-pointer border-[#1E293B]/10 bg-white text-[#1E293B] hover:border-[#E07A5F]/50 hover:bg-[#FFF8F5] active:scale-[0.98]'
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        isActive
                          ? 'bg-white/22 text-white'
                          : isDisabled
                            ? 'bg-[#1E293B]/[0.04] text-[#94A3B8]'
                            : 'bg-[#1E293B]/[0.06] text-[#334155]'
                      }`}
                    >
                      <Icon className="h-[18px] w-[18px]" />
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-1">
                        <span className="truncate text-[13px] font-semibold leading-tight">
                          {action.label}
                        </span>
                        <span
                          className={`font-mono-tabular shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            isActive
                              ? 'bg-white/25 text-white'
                              : isDisabled
                                ? 'bg-[#1E293B]/[0.05] text-[#94A3B8]'
                                : 'bg-[#1E293B]/[0.07] text-[#475569]'
                          }`}
                        >
                          {action.keyLabel}
                        </span>
                      </span>
                      <span
                        className={`mt-0.5 block truncate text-[10px] leading-tight ${
                          isActive
                            ? 'text-white/90'
                            : isDisabled
                              ? 'text-[#94A3B8]'
                              : 'text-[#64748B]'
                        }`}
                      >
                        {isAutoSwimOnly
                          ? isSwimming
                            ? 'Nadando no mar'
                            : 'Só no mar fundo'
                          : action.id === 'fishing'
                            ? fishingPhase === 'bite'
                              ? 'Peixe fisgou! Aperte 3'
                              : fishingPhase === 'waiting' || fishingPhase === 'casting'
                                ? 'Pescando (3 recolhe)'
                                : canFish
                                  ? 'Pronto! Pressione 3'
                                  : 'Beira do mar ou cais'
                            : action.allowMove
                              ? 'Permite andar'
                              : action.cycleManual
                                ? 'Toque p/ alternar'
                                : action.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
