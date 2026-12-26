import { LayoutGrid, Maximize2, Minimize2, Smartphone } from 'lucide-react';

interface PauseModalProps {
  characterName: string;
  isFullscreen?: boolean;
  verticalMode?: boolean;
  extrasOpen?: boolean;
  onToggleFullscreen?: () => void;
  onToggleVerticalFullscreen?: () => void;
  onToggleExtras?: () => void;
  onResume: () => void;
  onReset: () => void;
  onReturnTitle: () => void;
}

/**
 * Painel minimalista de pausa com opções de tela cheia vertical, botões extras e troca de personagem.
 */
export function PauseModal({
  characterName,
  isFullscreen = false,
  verticalMode = false,
  extrasOpen = false,
  onToggleFullscreen,
  onToggleVerticalFullscreen,
  onToggleExtras,
  onResume,
  onReset,
  onReturnTitle,
}: PauseModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pausa"
      className="safe-area-bottom fixed inset-0 z-40 flex items-end justify-center bg-[#0F172A]/35 p-3 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div className="mobile-dock-enter w-full max-w-[340px] rounded-3xl border border-[#1E293B]/10 bg-[#F8FAFC] p-5 text-center shadow-xl sm:rounded-2xl sm:p-6">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#CBD5E1] sm:hidden"
        />
        <h2 className="font-display text-2xl font-bold text-[#1E293B]">Pausa</h2>
        <p className="mt-1 text-sm text-[#64748B]">Jogando com {characterName}</p>

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={onResume}
            className="motion-safe-transition min-h-[48px] w-full cursor-pointer rounded-xl bg-[#1E293B] px-5 py-2.5 text-sm font-semibold text-[#F8FAFC] transition-transform duration-100 hover:bg-[#334155] active:scale-97 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E07A5F]"
          >
            Continuar
          </button>

          {(onToggleVerticalFullscreen || onToggleFullscreen) && (
            <div className="grid grid-cols-2 gap-2">
              {onToggleVerticalFullscreen && (
                <button
                  type="button"
                  onClick={onToggleVerticalFullscreen}
                  className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors active:scale-97 ${
                    isFullscreen && verticalMode
                      ? 'border-[#2B3A4D] bg-[#2B3A4D] text-white'
                      : 'border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F1F5F9]'
                  }`}
                >
                  {isFullscreen && verticalMode ? (
                    <Minimize2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <Smartphone className="h-4 w-4 shrink-0" />
                  )}
                  <span className="truncate">
                    {isFullscreen && verticalMode ? 'Sair vertical' : 'Cheia vertical'}
                  </span>
                </button>
              )}

              {onToggleFullscreen && (
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors active:scale-97 ${
                    isFullscreen && !verticalMode
                      ? 'border-[#2B3A4D] bg-[#2B3A4D] text-white'
                      : 'border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F1F5F9]'
                  }`}
                >
                  {isFullscreen && !verticalMode ? (
                    <Minimize2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <Maximize2 className="h-4 w-4 shrink-0" />
                  )}
                  <span className="truncate">
                    {isFullscreen && !verticalMode ? 'Sair cheia' : 'Tela cheia'}
                  </span>
                </button>
              )}
            </div>
          )}

          {onToggleExtras && (
            <button
              type="button"
              onClick={onToggleExtras}
              className={`flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-5 py-2 text-sm font-semibold transition-colors active:scale-97 ${
                extrasOpen
                  ? 'border-[#E07A5F] bg-[#FFF8F5] text-[#9A3412]'
                  : 'border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F1F5F9]'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
              <span>{extrasOpen ? 'Ocultar botões extras' : 'Mostrar botões extras'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onReset}
            className="motion-safe-transition min-h-[44px] w-full cursor-pointer rounded-xl border border-[#CBD5E1] bg-white px-5 py-2.5 text-sm font-medium text-[#1E293B] transition-colors duration-100 hover:bg-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E07A5F]"
          >
            Reiniciar posição
          </button>

          <button
            type="button"
            onClick={onReturnTitle}
            className="min-h-[44px] w-full cursor-pointer rounded-xl px-5 py-2.5 text-sm font-medium text-[#64748B] transition-colors duration-100 hover:text-[#1E293B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E07A5F]"
          >
            Tela inicial (Marcos / Noy)
          </button>
        </div>
      </div>
    </div>
  );
}
