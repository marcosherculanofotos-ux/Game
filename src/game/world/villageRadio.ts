import type { SolidRect } from './worldMap';

/**
 * Rádio retrô da vila posicionado logo ao lado direito da mesa de café da manhã,
 * sob a sombra da grande árvore frondosa (com espaço livre para sentar e levantar da cadeira).
 */
export const VILLAGE_RADIO_META = {
  x: -1096,
  y: 234,
  drawWidth: 52,
  drawHeight: 56,
  interactRadius: 102,
  solidRect: {
    left: -1120,
    right: -1072,
    top: 216,
    bottom: 240,
  } satisfies SolidRect,
} as const;

export function isNearVillageRadio(playerX: number, playerY: number): boolean {
  const dx = playerX - VILLAGE_RADIO_META.x;
  const dy = playerY - (VILLAGE_RADIO_META.y + 4);
  return Math.hypot(dx, dy) <= VILLAGE_RADIO_META.interactRadius;
}

let cachedRadioIdle: HTMLCanvasElement | null = null;
let cachedRadioBeat: HTMLCanvasElement | null = null;

function paintRadioSprite(beatFrame: boolean): HTMLCanvasElement {
  // Sprite em pixel art nítida (26x28 -> desenhada em 52x56)
  const w = 26;
  const h = 28;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const px = (x: number, y: number, rw: number, rh: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, rw, rh);
  };

  // Banquinho de madeira rústico (base)
  px(4, 21, 18, 2, '#5c3419');
  px(5, 22, 16, 1, '#7c4a26');
  px(5, 23, 2, 5, '#472711');
  px(19, 23, 2, 5, '#472711');
  px(6, 23, 1, 4, '#6b3e1f');
  px(19, 23, 1, 4, '#6b3e1f');
  px(7, 25, 12, 1, '#472711');

  // Antena cromada (balança levemente na batida)
  if (beatFrame) {
    px(17, 1, 1, 2, '#cbd5e1');
    px(16, 3, 1, 2, '#94a3b8');
    px(15, 5, 1, 3, '#cbd5e1');
    px(17, 0, 2, 2, '#f59e0b');
  } else {
    px(18, 1, 1, 2, '#cbd5e1');
    px(17, 3, 1, 2, '#94a3b8');
    px(16, 5, 1, 3, '#cbd5e1');
    px(18, 0, 2, 2, '#fbbf24');
  }

  // Alça superior do rádio retrô
  px(7, 6, 12, 2, '#4b2a14');
  px(8, 5, 10, 1, '#8c5a32');
  px(7, 7, 2, 3, '#4b2a14');
  px(17, 7, 2, 3, '#4b2a14');

  // Gabinete de madeira quente com contorno escuro pixel art
  px(2, 9, 22, 12, '#3a1f0d');
  px(3, 10, 20, 10, '#8f4f24');
  px(3, 10, 20, 2, '#b86c35');
  px(3, 19, 20, 1, '#613314');

  // Painel frontal creme retrô
  px(4, 12, 18, 7, '#f5e6c8');
  px(4, 12, 18, 1, '#fff5e0');
  px(4, 18, 18, 1, '#d8c39e');

  // Grade do alto-falante esquerdo (expande na batida!)
  px(5, 13, 6, 5, '#3b2416');
  if (beatFrame) {
    px(5, 13, 6, 5, '#4c301e');
    px(6, 14, 4, 3, '#1f130b');
    px(7, 15, 2, 1, '#d97706');
  } else {
    px(6, 14, 4, 3, '#26170d');
    px(7, 14, 2, 1, '#573926');
    px(6, 16, 4, 1, '#4a2f1d');
  }

  // Visor de sintonia iluminado
  px(12, 13, 9, 3, beatFrame ? '#fef08a' : '#334155');
  px(13, 14, 7, 1, beatFrame ? '#f59e0b' : '#64748b');
  px(beatFrame ? 17 : 15, 13, 1, 3, '#ef4444');

  // Botões giratórios turquesa e dourado
  px(13, 17, 2, 2, '#0d9488');
  px(13, 17, 1, 1, '#2dd4bf');
  px(17, 17, 2, 2, '#0d9488');
  px(17, 17, 1, 1, '#2dd4bf');
  px(20, 17, 1, 1, beatFrame ? '#22c55e' : '#94a3b8');

  return canvas;
}

export function getVillageRadioSprite(beatFrame: boolean): HTMLCanvasElement {
  if (beatFrame) {
    if (!cachedRadioBeat) cachedRadioBeat = paintRadioSprite(true);
    return cachedRadioBeat;
  }
  if (!cachedRadioIdle) cachedRadioIdle = paintRadioSprite(false);
  return cachedRadioIdle;
}
