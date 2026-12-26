import { Check, Copy, Mic, MicOff, Minimize2, Smartphone, User, Users } from 'lucide-react';
import { CHARACTER_LIST, CHARACTER_MAP } from '../game/animation/characters';
import type { ConnectionStatus, PlaySessionMode } from '../game/multiplayer/types';
import type { CharacterId } from '../game/types';
import type { MicPermissionState } from '../hooks/useSpeechToText';

interface TitleOverlayProps {
  activeCharacterId: CharacterId;
  playMode: PlaySessionMode;
  roomId: string;
  connectionStatus: ConnectionStatus;
  occupiedSlots: Record<CharacterId, boolean>;
  selectingSlots?: Record<CharacterId, boolean>;
  slotError: string | null;
  copiedInvite: boolean;
  isJoining?: boolean;
  isFullscreen?: boolean;
  verticalMode?: boolean;
  micPermissionState?: MicPermissionState;
  micRequesting?: boolean;
  micSupported?: boolean;
  onSelectCharacter: (id: CharacterId) => void;
  onPlayModeChange: (mode: PlaySessionMode) => void;
  onRoomIdChange: (id: string) => void;
  onCopyInviteLink: () => void;
  onToggleVerticalFullscreen?: () => void;
  onRequestMicPermission?: () => void;
  onStart: () => void;
}

const CHARACTER_PORTRAITS: Record<
  CharacterId,
  {
    src: string;
    subtitle: string;
    ringClass: string;
    badgeClass: string;
    buttonClass: string;
  }
> = {
  marcos: {
    src: '/assets/aistudio/idle_poses_01_04f2f7eb.png',
    subtitle: 'Explorador da vila',
    ringClass: 'border-[#2B3A4D] bg-[#EEF3F8] ring-2 ring-[#2B3A4D]/25',
    badgeClass: 'bg-[#2B3A4D] text-white',
    buttonClass: 'bg-[#2B3A4D] hover:bg-[#3A4D66]',
  },
  noy: {
    src: '/assets/aistudio/clara/idle_down.png',
    subtitle: 'Exploradora da vila',
    ringClass: 'border-[#9B4D6A] bg-[#FCF0F4] ring-2 ring-[#9B4D6A]/25',
    badgeClass: 'bg-[#9B4D6A] text-white',
    buttonClass: 'bg-[#9B4D6A] hover:bg-[#B15C7C]',
  },
};

/**
 * Tela inicial para escolher distintamente entre Marcos ou Noy, no modo Solo ou Multiplayer (2 jogadores).
 */
export function TitleOverlay({
  activeCharacterId,
  playMode,
  roomId,
  connectionStatus,
  occupiedSlots,
  selectingSlots = { marcos: false, noy: false },
  slotError,
  copiedInvite,
  isJoining = false,
  isFullscreen = false,
  verticalMode = false,
  micPermissionState = 'unknown',
  micRequesting = false,
  micSupported = false,
  onSelectCharacter,
  onPlayModeChange,
  onRoomIdChange,
  onCopyInviteLink,
  onToggleVerticalFullscreen,
  onRequestMicPermission,
  onStart,
}: TitleOverlayProps) {
  const activeCharacter = CHARACTER_MAP[activeCharacterId];
  const activePortrait = CHARACTER_PORTRAITS[activeCharacterId];
  const isMultiplayer = playMode === 'multiplayer';
  const bothOccupied = isMultiplayer && occupiedSlots.marcos && occupiedSlots.noy;
  const activeSlotOccupied = isMultiplayer && occupiedSlots[activeCharacterId];
  const isStartDisabled =
    isMultiplayer && (bothOccupied || activeSlotOccupied || isJoining);

  const connectionLabel =
    connectionStatus === 'connected'
      ? 'Sala conectada'
      : connectionStatus === 'connecting'
        ? 'Conectando...'
        : 'Pronta para entrar';

  return (
    <div className="safe-area-hud safe-area-bottom pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-center sm:justify-start sm:pt-[6vh]">
      <div className="no-scrollbar pointer-events-auto flex max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-[404px] flex-col items-center overflow-y-auto rounded-3xl border border-[#1E293B]/12 bg-[#F8FAFC]/92 px-5 py-4 text-center shadow-xl backdrop-blur-md sm:px-6 sm:py-5">
        <svg
          width="260"
          height="58"
          viewBox="0 0 280 72"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label={activeCharacter.name}
          className="h-auto w-[190px] sm:w-[224px]"
        >
          <text
            x="140"
            y="45"
            textAnchor="middle"
            fontFamily="Bricolage Grotesque, system-ui, sans-serif"
            fontWeight="700"
            fontSize="48"
            letterSpacing="-1.5"
            fill={activeCharacter.fallbackBodyColor}
          >
            {activeCharacter.name}
          </text>
          <line
            x1="88"
            y1="58"
            x2="192"
            y2="58"
            stroke={activeCharacter.fallbackBodyColor}
            strokeWidth="3"
            strokeLinecap="round"
            strokeOpacity="0.65"
          />
        </svg>

        <p className="mt-0.5 text-xs font-medium text-[#475569] sm:text-sm">
          Escolha com quem jogar · Mesmos comandos para ambos
        </p>

        {/* Seletor Solo vs Multiplayer */}
        <div
          role="group"
          aria-label="Modo de jogo"
          className="pointer-events-auto mt-3.5 grid w-full grid-cols-2 gap-1.5 rounded-xl border border-[#CBD5E1]/70 bg-[#E2E8F0]/55 p-1"
        >
          <button
            type="button"
            aria-pressed={!isMultiplayer}
            onClick={() => onPlayModeChange('solo')}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-all ${
              !isMultiplayer
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <User className="h-3.5 w-3.5" />
            <span>Solo</span>
          </button>
          <button
            type="button"
            aria-pressed={isMultiplayer}
            onClick={() => onPlayModeChange('multiplayer')}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-all ${
              isMultiplayer
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Multiplayer</span>
          </button>
        </div>

        {/* Configuração da sala no modo Multiplayer */}
        {isMultiplayer && (
          <div className="pointer-events-auto mt-2.5 flex w-full flex-col gap-1.5 rounded-xl border border-[#CBD5E1]/80 bg-white/85 p-2.5 text-left">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="room-id-input"
                className="text-[10px] font-bold tracking-wide text-[#475569] uppercase"
              >
                Código da sala
              </label>
              <span
                className={`text-[10px] font-semibold ${
                  connectionStatus === 'connected'
                    ? 'text-emerald-700'
                    : connectionStatus === 'connecting'
                      ? 'text-amber-700'
                      : 'text-rose-700'
                }`}
              >
                {connectionLabel}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                id="room-id-input"
                type="text"
                value={roomId}
                maxLength={24}
                onChange={(e) => onRoomIdChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !isStartDisabled) {
                    e.preventDefault();
                    onStart();
                  }
                }}
                placeholder="vila"
                className="min-w-0 flex-1 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-2 font-mono text-sm font-semibold text-[#0F172A] focus:border-[#E07A5F] focus:outline-none sm:py-1.5 sm:text-xs"
              />
              <button
                type="button"
                onClick={onCopyInviteLink}
                title="Copiar link de convite"
                className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[#1E293B] px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#334155]"
              >
                {copiedInvite ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Link</span>
                  </>
                )}
              </button>
            </div>
            <p className="text-[10px] text-[#64748B]">
              Crie um nome de sala, copie o link e envie para a outra pessoa entrar com o personagem livre.
            </p>
          </div>
        )}

        {/* Cards Marcos e Noy */}
        <div
          role="group"
          aria-label="Escolher personagem"
          className="pointer-events-auto mt-3.5 grid w-full grid-cols-2 gap-3"
        >
          {CHARACTER_LIST.map((character) => {
            const isOccupied = isMultiplayer && occupiedSlots[character.id];
            const isOtherSelecting =
              isMultiplayer && !isOccupied && Boolean(selectingSlots[character.id]);
            const isSelected = character.id === activeCharacterId && !isOccupied;
            const visual = CHARACTER_PORTRAITS[character.id];
            return (
              <button
                key={character.id}
                type="button"
                disabled={isOccupied}
                aria-pressed={isSelected}
                onClick={() => onSelectCharacter(character.id)}
                className={`motion-safe-transition relative flex flex-col items-center rounded-2xl border-2 px-3 py-3 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E07A5F] ${
                  isOccupied
                    ? 'cursor-not-allowed border-[#CBD5E1]/70 bg-[#E2E8F0]/55 text-[#64748B] opacity-75'
                    : isSelected
                      ? `cursor-pointer ${visual.ringClass}`
                      : 'cursor-pointer border-[#CBD5E1]/80 bg-white/75 text-[#334155] hover:border-[#94A3B8] hover:bg-white'
                }`}
              >
                {isMultiplayer && (
                  <span
                    className={`absolute top-2 right-2 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      isOccupied
                        ? 'bg-[#64748B] text-white'
                        : isOtherSelecting
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {isOccupied ? 'Em uso' : isOtherSelecting ? 'Escolhendo' : 'Livre'}
                  </span>
                )}
                <div className="flex h-[74px] w-full items-end justify-center overflow-hidden">
                  <img
                    src={visual.src}
                    alt={character.name}
                    draggable={false}
                    className={`h-[70px] w-auto object-contain transition-transform duration-150 [image-rendering:pixelated] ${
                      isSelected ? 'scale-105' : isOccupied ? 'grayscale opacity-65' : 'opacity-80'
                    }`}
                  />
                </div>
                <span className="mt-2 flex items-center gap-1.5 text-sm font-bold text-[#0F172A]">
                  {character.name}
                  {isSelected && (
                    <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${visual.badgeClass}`}>
                      Ativo
                    </span>
                  )}
                </span>
                <span className="mt-0.5 text-[10px] font-medium text-[#64748B]">
                  {isOccupied
                    ? 'Outro jogador'
                    : isOtherSelecting
                      ? 'Outro vendo...'
                      : visual.subtitle}
                </span>
              </button>
            );
          })}
        </div>

        {slotError && isMultiplayer && (
          <p className="mt-2.5 w-full rounded-lg bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700">
            {slotError}
          </p>
        )}

        <button
          type="button"
          disabled={isStartDisabled}
          onClick={onStart}
          className={`motion-safe-transition pointer-events-auto mt-3.5 min-h-[48px] w-full rounded-xl px-6 py-2.5 text-base font-semibold text-[#F8FAFC] shadow-sm transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E07A5F] ${
            isStartDisabled
              ? 'cursor-not-allowed bg-[#94A3B8]'
              : `cursor-pointer active:scale-97 ${activePortrait.buttonClass}`
          }`}
        >
          {bothOccupied
            ? 'Sala cheia (2/2)'
            : isJoining
              ? 'Entrando na sala...'
              : `Jogar com ${activeCharacter.name}`}
        </button>

        {onToggleVerticalFullscreen && (
          <button
            type="button"
            onClick={onToggleVerticalFullscreen}
            className={`mt-2 flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors active:scale-98 ${
              isFullscreen && verticalMode
                ? 'border-[#2B3A4D] bg-[#2B3A4D] text-white'
                : 'border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F1F5F9]'
            }`}
          >
            {isFullscreen && verticalMode ? (
              <>
                <Minimize2 className="h-4 w-4" />
                <span>Sair da tela inteira vertical</span>
              </>
            ) : (
              <>
                <Smartphone className="h-4 w-4" />
                <span>Tela inteira vertical (celular)</span>
              </>
            )}
          </button>
        )}

        {onRequestMicPermission && micSupported && micPermissionState !== 'granted' && (
          <button
            type="button"
            disabled={micRequesting}
            onClick={onRequestMicPermission}
            className={`mt-2 flex min-h-[38px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-1.5 text-xs font-semibold transition-colors active:scale-98 disabled:opacity-60 ${
              micPermissionState === 'denied'
                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                : 'border-[#E07A5F]/40 bg-[#FFF5F2] text-[#9A3412] hover:bg-[#FFE8E0]'
            }`}
          >
            {micPermissionState === 'denied' ? (
              <>
                <MicOff className="h-3.5 w-3.5" />
                <span>Microfone bloqueado — liberar no cadeado</span>
              </>
            ) : (
              <>
                <Mic className="h-3.5 w-3.5" />
                <span>
                  {micRequesting ? 'Pedindo permissão...' : 'Permitir microfone (chat de voz)'}
                </span>
              </>
            )}
          </button>
        )}

        <p className="mt-2.5 hidden text-[11px] text-[#475569] sm:block">
          WASD / Setas mover · Espaço pular · T conversas · H comandos
        </p>
        <p className="mt-2.5 text-[11px] text-[#475569] sm:hidden">
          Use o joystick para andar e toque em Extras para ações rápidas
        </p>
      </div>
    </div>
  );
}
