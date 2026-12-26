import { ArrowUp, Dog, LayoutGrid, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

interface TouchControlsProps {
  visible: boolean;
  extrasOpen?: boolean;
  dogAway?: boolean;
  onMoveVectorChange: (x: number, y: number) => void;
  onSprintChange: (active: boolean) => void;
  onJumpChange: (active: boolean) => void;
  onToggleExtras?: () => void;
  onWhistle?: () => void;
  onFirstInteract?: () => void;
}

const MAX_STICK_RADIUS = 38;

/**
 * Display touch responsivo para celular (vertical e horizontal):
 * - Joystick virtual analógico 360° apenas para caminhar (correr é somente pelo botão Correr).
 * - Botões independentes multi-touch de Correr, Pular, Assoviar e acesso rápido aos Extras.
 */
export function TouchControls({
  visible,
  extrasOpen = false,
  dogAway = false,
  onMoveVectorChange,
  onSprintChange,
  onJumpChange,
  onToggleExtras,
  onWhistle,
  onFirstInteract,
}: TouchControlsProps) {
  const [stickOffset, setStickOffset] = useState({ x: 0, y: 0 });
  const [stickActive, setStickActive] = useState(false);
  const [sprintPressed, setSprintPressed] = useState(false);
  const [jumpPressed, setJumpPressed] = useState(false);

  const stickBaseRef = useRef<HTMLDivElement | null>(null);
  const stickPointerIdRef = useRef<number | null>(null);
  const sprintPointersRef = useRef<Set<number>>(new Set());
  const jumpPointersRef = useRef<Set<number>>(new Set());

  const resetStick = useCallback(() => {
    stickPointerIdRef.current = null;
    setStickActive(false);
    setStickOffset({ x: 0, y: 0 });
    onMoveVectorChange(0, 0);
  }, [onMoveVectorChange]);

  const clearAll = useCallback(() => {
    resetStick();
    sprintPointersRef.current.clear();
    jumpPointersRef.current.clear();
    setSprintPressed(false);
    setJumpPressed(false);
    onSprintChange(false);
    onJumpChange(false);
  }, [resetStick, onSprintChange, onJumpChange]);

  useEffect(() => {
    if (!visible) {
      clearAll();
    }
  }, [visible, clearAll]);

  useEffect(() => {
    const onBlur = () => clearAll();
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
      clearAll();
    };
  }, [clearAll]);

  const updateStickFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const el = stickBaseRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const centerX = rect.left + rect.width * 0.5;
      const centerY = rect.top + rect.height * 0.5;

      const dx = clientX - centerX;
      const dy = clientY - centerY;
      const dist = Math.hypot(dx, dy);
      const clampedDist = Math.min(dist, MAX_STICK_RADIUS);

      const angle = Math.atan2(dy, dx);
      const ox = dist > 0.001 ? Math.cos(angle) * clampedDist : 0;
      const oy = dist > 0.001 ? Math.sin(angle) * clampedDist : 0;

      setStickOffset({ x: ox, y: oy });
      onMoveVectorChange(ox / MAX_STICK_RADIUS, oy / MAX_STICK_RADIUS);
    },
    [onMoveVectorChange],
  );

  const handleStickPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!visible) return;
    e.preventDefault();
    e.stopPropagation();
    onFirstInteract?.();
    if (stickPointerIdRef.current !== null) return;
    stickPointerIdRef.current = e.pointerId;
    setStickActive(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Alguns navegadores móveis podem recusar captura sintética
    }
    updateStickFromClient(e.clientX, e.clientY);
  };

  const handleStickPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updateStickFromClient(e.clientX, e.clientY);
  };

  const handleStickPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Sem ação
    }
    resetStick();
  };

  const handleSprintPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!visible) return;
    e.preventDefault();
    e.stopPropagation();
    onFirstInteract?.();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Sem ação
    }
    const wasEmpty = sprintPointersRef.current.size === 0;
    sprintPointersRef.current.add(e.pointerId);
    if (wasEmpty) {
      setSprintPressed(true);
      onSprintChange(true);
    }
  };

  const handleSprintPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!sprintPointersRef.current.has(e.pointerId)) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Sem ação
    }
    sprintPointersRef.current.delete(e.pointerId);
    if (sprintPointersRef.current.size === 0) {
      setSprintPressed(false);
      onSprintChange(false);
    }
  };

  const handleJumpPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!visible) return;
    e.preventDefault();
    e.stopPropagation();
    onFirstInteract?.();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Sem ação
    }
    const wasEmpty = jumpPointersRef.current.size === 0;
    jumpPointersRef.current.add(e.pointerId);
    if (wasEmpty) {
      setJumpPressed(true);
      onJumpChange(true);
    }
  };

  const handleJumpPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!jumpPointersRef.current.has(e.pointerId)) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Sem ação
    }
    jumpPointersRef.current.delete(e.pointerId);
    if (jumpPointersRef.current.size === 0) {
      setJumpPressed(false);
      onJumpChange(false);
    }
  };

  if (!visible) return null;

  return (
    <div
      className="safe-area-controls pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between"
      aria-label="Controles touch na tela"
    >
      {/* Joystick virtual analógico 360° */}
      <div
        ref={stickBaseRef}
        role="application"
        aria-label="Joystick analógico de movimento"
        onPointerDown={handleStickPointerDown}
        onPointerMove={handleStickPointerMove}
        onPointerUp={handleStickPointerEnd}
        onPointerCancel={handleStickPointerEnd}
        onLostPointerCapture={handleStickPointerEnd}
        onContextMenu={(e) => e.preventDefault()}
        className={`touch-control-surface pointer-events-auto relative flex h-[108px] w-[108px] items-center justify-center rounded-full border backdrop-blur-[2px] transition-colors duration-100 sm:h-[132px] sm:w-[132px] ${
          stickActive
            ? 'border-[#F8FAFC]/85 bg-[#1E293B]/42'
            : 'border-[#F8FAFC]/50 bg-[#1E293B]/28'
        }`}
      >
        {/* Cruz discreta de orientação 4 direções */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-3.5 flex items-center justify-center opacity-30"
        >
          <div className="absolute h-full w-px bg-[#F8FAFC]" />
          <div className="absolute h-px w-full bg-[#F8FAFC]" />
        </div>

        {/* Botão/alavanca do joystick */}
        <div
          aria-hidden="true"
          style={{
            transform: `translate3d(${stickOffset.x}px, ${stickOffset.y}px, 0)`,
          }}
          className={`pointer-events-none h-12 w-12 rounded-full border transition-colors duration-75 sm:h-14 sm:w-14 ${
            stickActive
              ? 'border-[#F8FAFC] bg-[#F8FAFC]/90 shadow-md'
              : 'border-[#F8FAFC]/70 bg-[#F8FAFC]/56'
          }`}
        />
      </div>

      {/* Grupo ergonômico direito: atalhos rápidos (Assoviar + Extras) acima de Correr + Pular */}
      <div className="pointer-events-auto flex flex-col items-end gap-2">
        {(onWhistle || onToggleExtras) && (
          <div className="flex items-center gap-2">
            {onWhistle && (
              <button
                type="button"
                aria-label="Assoviar para o cachorrinho"
                onClick={(e) => {
                  e.stopPropagation();
                  onFirstInteract?.();
                  onWhistle();
                }}
                className={`touch-control-surface motion-safe-transition flex h-11 min-w-[44px] cursor-pointer items-center justify-center gap-1 rounded-full border px-3 text-[11px] font-semibold backdrop-blur-[2px] transition-all duration-120 active:scale-95 ${
                  dogAway
                    ? 'border-[#FDBA74]/80 bg-[#9A3412]/72 text-[#FFF7ED]'
                    : 'border-[#F8FAFC]/45 bg-[#1E293B]/38 text-[#F8FAFC]'
                }`}
              >
                <Dog className="h-4 w-4 shrink-0" />
                <span className="hidden min-[380px]:inline">Cão</span>
              </button>
            )}

            {onToggleExtras && (
              <button
                type="button"
                aria-label={extrasOpen ? 'Fechar botões extras' : 'Abrir botões extras'}
                aria-pressed={extrasOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  onFirstInteract?.();
                  onToggleExtras();
                }}
                className={`touch-control-surface motion-safe-transition flex h-11 min-w-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-full border px-3.5 text-[11px] font-bold backdrop-blur-[2px] transition-all duration-120 active:scale-95 ${
                  extrasOpen
                    ? 'border-[#F8FAFC] bg-[#E07A5F] text-white shadow-md'
                    : 'border-[#F8FAFC]/50 bg-[#1E293B]/45 text-[#F8FAFC]'
                }`}
              >
                <LayoutGrid className="h-4 w-4 shrink-0" />
                <span>Extras</span>
              </button>
            )}
          </div>
        )}

        <div className="flex items-end gap-2.5 sm:gap-3">
          <button
            type="button"
            aria-label="Correr"
            aria-pressed={sprintPressed}
            onPointerDown={handleSprintPointerDown}
            onPointerUp={handleSprintPointerEnd}
            onPointerCancel={handleSprintPointerEnd}
            onLostPointerCapture={handleSprintPointerEnd}
            onContextMenu={(e) => e.preventDefault()}
            className={`touch-control-surface motion-safe-transition flex h-[54px] w-[54px] flex-col items-center justify-center rounded-full border backdrop-blur-[2px] transition-transform duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E07A5F] sm:h-[68px] sm:w-[68px] ${
              sprintPressed
                ? 'scale-92 border-[#F8FAFC]/95 bg-[#334155]/92 text-white'
                : 'border-[#F8FAFC]/45 bg-[#1E293B]/32 text-[#F8FAFC]/95'
            }`}
          >
            <Zap className="h-[18px] w-[18px] stroke-[2.2] sm:h-5 sm:w-5" />
            <span className="mt-0.5 text-[10px] leading-none font-semibold">Correr</span>
          </button>

          <button
            type="button"
            aria-label="Pular"
            aria-pressed={jumpPressed}
            onPointerDown={handleJumpPointerDown}
            onPointerUp={handleJumpPointerEnd}
            onPointerCancel={handleJumpPointerEnd}
            onLostPointerCapture={handleJumpPointerEnd}
            onContextMenu={(e) => e.preventDefault()}
            className={`touch-control-surface motion-safe-transition flex h-[68px] w-[68px] flex-col items-center justify-center rounded-full border backdrop-blur-[2px] transition-transform duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E07A5F] sm:h-[82px] sm:w-[82px] ${
              jumpPressed
                ? 'scale-92 border-[#F8FAFC]/95 bg-[#E07A5F]/94 text-white'
                : 'border-[#F8FAFC]/48 bg-[#1E293B]/36 text-[#F8FAFC]/95'
            }`}
          >
            <ArrowUp className="h-6 w-6 stroke-[2.4] sm:h-7 sm:w-7" />
            <span className="mt-0.5 text-[10px] leading-none font-semibold sm:text-[11px]">
              Pular
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
