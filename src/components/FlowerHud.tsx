import { Backpack, Flower2, Gift, Hand } from 'lucide-react';
import { useMemo } from 'react';
import {
  FLOWER_CATALOG,
  type FlowerSnapshot,
  type FlowerSpotId,
  type FlowerType,
} from '../game/world/flowers';
import { getFlowerSprites } from '../game/world/flowerSprites';

interface FlowerHudProps {
  flowers: FlowerSnapshot;
  hideBottomPrompt?: boolean;
  extrasOpen?: boolean;
  recipientName?: string;
  canTransfer?: boolean;
  nearRemotePlayer?: boolean;
  isMultiplayer?: boolean;
  onPickBush: () => void;
  onInteractSpot: (spotId: FlowerSpotId) => void;
  onStowHeld: () => void;
  onTransferBouquet?: (flowerType?: FlowerType) => void;
}

export function FlowerHud({
  flowers,
  hideBottomPrompt = false,
  extrasOpen = false,
  recipientName = 'outro jogador',
  canTransfer = false,
  nearRemotePlayer = false,
  isMultiplayer = false,
  onPickBush,
  onInteractSpot,
  onStowHeld,
  onTransferBouquet,
}: FlowerHudProps) {
  const pinkIcon = useMemo(() => getFlowerSprites('pinkFlower').bouquetDataUrl, []);
  const whiteIcon = useMemo(() => getFlowerSprites('whiteFlower').bouquetDataUrl, []);
  const iconFor = (type: FlowerType) => (type === 'pinkFlower' ? pinkIcon : whiteIcon);

  const held = flowers.heldBouquet;
  const heldMeta = held ? FLOWER_CATALOG[held] : null;
  const nearBush = flowers.nearBush;
  const nearSpot = flowers.nearSpot;

  const firstBagFlower: FlowerType | null =
    flowers.bag.pinkFlower > 0
      ? 'pinkFlower'
      : flowers.bag.whiteFlower > 0
        ? 'whiteFlower'
        : null;
  const transferableType: FlowerType | null = held ?? firstBagFlower;

  const showTransferPrompt =
    !hideBottomPrompt && canTransfer && nearRemotePlayer && transferableType !== null;
  const showSpotPrompt =
    !hideBottomPrompt &&
    !showTransferPrompt &&
    nearSpot &&
    (held !== null || nearSpot.placedFlower !== null);
  const showBushPrompt =
    !hideBottomPrompt && !showTransferPrompt && !showSpotPrompt && nearBush !== null;

  return (
    <>
      {/* Chip discreto no canto superior esquerdo quando está segurando um buquê */}
      {held && heldMeta && (
        <div className="safe-area-hud pointer-events-none fixed left-0 top-[3.75rem] z-20 flex sm:top-[4.75rem]">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border-2 border-[#78350f]/45 bg-[#fff8ea]/94 px-2.5 py-1.5 text-[#3a1f0d] shadow-md backdrop-blur-md">
            <img
              src={iconFor(held)}
              alt={heldMeta.label}
              className="h-8 w-8 shrink-0 object-contain [image-rendering:pixelated]"
            />
            <div className="leading-tight">
              <div className="text-[11px] font-extrabold text-[#451a03]">{heldMeta.label}</div>
              <div className="text-[10px] font-medium text-[#78350f]/85">Na mão</div>
            </div>
            <div className="ml-0.5 flex items-center gap-1">
              {onTransferBouquet && (
                <button
                  type="button"
                  disabled={!canTransfer}
                  onClick={() => onTransferBouquet(held)}
                  title={
                    canTransfer
                      ? `Entregar ${heldMeta.label} para ${recipientName}`
                      : isMultiplayer
                        ? `Aguardando ${recipientName} entrar na sala`
                        : 'Entre no Multiplayer para entregar flores'
                  }
                  className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold transition-colors ${
                    canTransfer
                      ? 'cursor-pointer border-[#be185d]/35 bg-[#fce7f3] text-[#9d174d] hover:bg-[#fbcfe8] active:scale-95'
                      : 'cursor-not-allowed border-[#94a3b8]/35 bg-[#e2e8f0]/75 text-[#64748b]'
                  }`}
                >
                  <Gift className="h-3 w-3" />
                  <span>{canTransfer ? `Entregar (${recipientName})` : 'Entregar'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onStowHeld}
                title="Guardar buquê na mochila"
                className="flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-[#b45309]/35 bg-[#fef3c7] px-2 text-[10px] font-bold text-[#92400e] transition-colors hover:bg-[#fde68a] active:scale-95"
              >
                <Backpack className="h-3 w-3" />
                <span>Guardar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chip rápido se tiver buquê apenas na mochila durante o multiplayer */}
      {!held && firstBagFlower && canTransfer && onTransferBouquet && (
        <div className="safe-area-hud pointer-events-none fixed left-0 top-[3.75rem] z-20 flex sm:top-[4.75rem]">
          <button
            type="button"
            onClick={() => onTransferBouquet(firstBagFlower)}
            className="pointer-events-auto flex cursor-pointer items-center gap-2 rounded-2xl border-2 border-[#be185d]/35 bg-[#fdf2f8]/95 px-2.5 py-1.5 text-[#831843] shadow-md backdrop-blur-md transition-colors hover:bg-white active:scale-95"
          >
            <img
              src={iconFor(firstBagFlower)}
              alt={FLOWER_CATALOG[firstBagFlower].label}
              className="h-7 w-7 shrink-0 object-contain [image-rendering:pixelated]"
            />
            <span className="flex items-center gap-1 text-[11px] font-bold">
              <Gift className="h-3.5 w-3.5 text-[#be185d]" />
              <span>Entregar p/ {recipientName} ({flowers.bagTotal})</span>
            </span>
          </button>
        </div>
      )}

      {/* Ação contextual perto do outro jogador com buquê */}
      {showTransferPrompt && transferableType && onTransferBouquet && (
        <div
          className={`pointer-events-none fixed inset-x-0 z-20 flex justify-center px-3 ${
            extrasOpen ? 'bottom-[242px] sm:bottom-[260px]' : 'bottom-[138px] sm:bottom-8'
          }`}
        >
          <button
            type="button"
            onClick={() => onTransferBouquet(transferableType)}
            className="pointer-events-auto flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-2xl border-2 border-[#be185d]/55 bg-[#fdf2f8]/96 px-4 py-2 text-sm font-bold text-[#831843] shadow-lg backdrop-blur-md transition-transform hover:bg-white active:scale-95"
          >
            <span className="font-mono-tabular hidden rounded-md bg-[#db2777] px-1.5 py-0.5 text-xs font-bold text-white sm:inline">
              F
            </span>
            <img
              src={iconFor(transferableType)}
              alt={FLOWER_CATALOG[transferableType].label}
              className="h-7 w-7 object-contain [image-rendering:pixelated]"
            />
            <span className="flex items-center gap-1.5">
              <Gift className="h-4 w-4 text-[#be185d]" />
              <span>
                Entregar {FLOWER_CATALOG[transferableType].shortLabel} para {recipientName}
              </span>
            </span>
          </button>
        </div>
      )}

      {/* Ação contextual perto da mesa de café ou toalha de piquenique */}
      {showSpotPrompt && nearSpot && (
        <div
          className={`pointer-events-none fixed inset-x-0 z-20 flex justify-center px-3 ${
            extrasOpen ? 'bottom-[242px] sm:bottom-[260px]' : 'bottom-[138px] sm:bottom-8'
          }`}
        >
          <button
            type="button"
            onClick={() => onInteractSpot(nearSpot.id)}
            className="pointer-events-auto flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-2xl border-2 border-[#92400e]/45 bg-[#fff8ea]/95 px-4 py-2 text-sm font-bold text-[#3a1f0d] shadow-lg backdrop-blur-md transition-transform hover:bg-white active:scale-95"
          >
            <span className="font-mono-tabular hidden rounded-md bg-[#b45309] px-1.5 py-0.5 text-xs font-bold text-white sm:inline">
              F
            </span>
            <img
              src={iconFor(held ?? nearSpot.placedFlower!)}
              alt="Buquê"
              className="h-7 w-7 object-contain [image-rendering:pixelated]"
            />
            <span className="flex items-center gap-1.5">
              {held && !nearSpot.placedFlower ? (
                <>
                  <Flower2 className="h-4 w-4 text-[#be185d]" />
                  <span>{nearSpot.actionPlaceLabel}</span>
                </>
              ) : held && nearSpot.placedFlower ? (
                <>
                  <Flower2 className="h-4 w-4 text-[#be185d]" />
                  <span>Trocar buquê ({nearSpot.id === 'breakfast_table' ? 'mesa' : 'toalha'})</span>
                </>
              ) : (
                <>
                  <Hand className="h-4 w-4 text-[#92400e]" />
                  <span>
                    Pegar {FLOWER_CATALOG[nearSpot.placedFlower!].shortLabel}
                  </span>
                </>
              )}
            </span>
          </button>
        </div>
      )}

      {/* Ação contextual perto de um arbusto de flores */}
      {showBushPrompt && nearBush && (
        <div
          className={`pointer-events-none fixed inset-x-0 z-20 flex justify-center px-3 ${
            extrasOpen ? 'bottom-[242px] sm:bottom-[260px]' : 'bottom-[138px] sm:bottom-8'
          }`}
        >
          {nearBush.ready ? (
            <button
              type="button"
              onClick={onPickBush}
              className={`pointer-events-auto flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-2xl border-2 px-4 py-2 text-sm font-bold shadow-lg backdrop-blur-md transition-transform active:scale-95 ${
                nearBush.type === 'pinkFlower'
                  ? 'border-[#be185d]/45 bg-[#fdf2f8]/95 text-[#831843] hover:bg-white'
                  : 'border-[#ca8a04]/45 bg-[#fefce8]/95 text-[#713f12] hover:bg-white'
              }`}
            >
              <span
                className={`font-mono-tabular hidden rounded-md px-1.5 py-0.5 text-xs font-bold text-white sm:inline ${
                  nearBush.type === 'pinkFlower' ? 'bg-[#db2777]' : 'bg-[#ca8a04]'
                }`}
              >
                F
              </span>
              <img
                src={iconFor(nearBush.type)}
                alt={FLOWER_CATALOG[nearBush.type].label}
                className="h-7 w-7 object-contain [image-rendering:pixelated]"
              />
              <span>Colher {FLOWER_CATALOG[nearBush.type].label}</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 rounded-2xl border border-[#1E293B]/15 bg-[#1E293B]/80 px-3.5 py-2 text-xs font-semibold text-[#fef3c7] shadow-md backdrop-blur-md">
              <Flower2 className="h-4 w-4 text-[#fde68a]" />
              <span>Florescendo novamente em {nearBush.cooldownSec}s</span>
            </div>
          )}
        </div>
      )}
    </>
  );
}
