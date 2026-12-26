import type { SpriteFrameMeta, WorldSceneId } from '../types';
import { HOUSE_MARCOS_META } from './worldAssets';

export const HOUSE_DOWNSTAIRS_IMG_SRC = '/src/assets/images/house_downstairs_interior_1798304439610.jpg';
export const HOUSE_UPSTAIRS_IMG_SRC = '/src/assets/images/house_upstairs_interior_1798304440749.jpg';
export const COUPLE_PORTRAIT_IMG_SRC = '/src/assets/images/couple_frame_portrait_1798304441609.jpg';

export const HOUSE_ROOM_WIDTH = 1280;
export const HOUSE_ROOM_HEIGHT = 720;

export type HousePromptId =
  | 'enter_house'
  | 'exit_house'
  | 'stairs_up'
  | 'stairs_down'
  | 'view_portrait';

export interface NormalizedRect {
  u1: number;
  v1: number;
  u2: number;
  v2: number;
}

export interface WorldRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function roomUVToWorld(u: number, v: number): { x: number; y: number } {
  return {
    x: (u - 0.5) * HOUSE_ROOM_WIDTH,
    y: (v - 0.5) * HOUSE_ROOM_HEIGHT,
  };
}

function normRectToWorld(r: NormalizedRect): WorldRect {
  const tl = roomUVToWorld(r.u1, r.v1);
  const br = roomUVToWorld(r.u2, r.v2);
  return { x1: tl.x, y1: tl.y, x2: br.x, y2: br.y };
}

/** Calcula os limites da porta da casa de Marcos no mapa da vila */
export function getExteriorHouseDoorInfo(): {
  centerX: number;
  centerY: number;
  trigger: WorldRect;
  returnSpawn: { x: number; y: number };
} {
  const drawW = HOUSE_MARCOS_META.width * HOUSE_MARCOS_META.scale;
  const drawH = HOUSE_MARCOS_META.height * HOUSE_MARCOS_META.scale;
  const houseLeft = HOUSE_MARCOS_META.worldX - drawW * 0.5;
  const houseTop = HOUSE_MARCOS_META.worldBaseY - drawH;
  const centerX = houseLeft + 322 * HOUSE_MARCOS_META.scale;
  const centerY = houseTop + 506 * HOUSE_MARCOS_META.scale;
  return {
    centerX,
    centerY,
    trigger: {
      x1: centerX - 78,
      y1: centerY - 38,
      x2: centerX + 78,
      y2: centerY + 95,
    },
    returnSpawn: {
      x: centerX,
      y: centerY + 42,
    },
  };
}

export const HOUSE_PORTRAIT_PLACEMENT = (() => {
  const center = roomUVToWorld(0.460, 0.185);
  return {
    x: center.x,
    y: center.y,
    size: 56,
  };
})();

export const HOUSE_DOWNSTAIRS_TV_SCREEN = normRectToWorld({
  u1: 0.237,
  v1: 0.307,
  u2: 0.302,
  v2: 0.367,
});

export const HOUSE_DOWNSTAIRS_EXIT_RECT = normRectToWorld({
  u1: 0.44,
  v1: 0.78,
  u2: 0.56,
  v2: 0.92,
});

export const HOUSE_DOWNSTAIRS_STAIRS_UP_RECT = normRectToWorld({
  u1: 0.435,
  v1: 0.45,
  u2: 0.525,
  v2: 0.585,
});

export const HOUSE_DOWNSTAIRS_PORTRAIT_TRIGGER = normRectToWorld({
  u1: 0.34,
  v1: 0.45,
  u2: 0.51,
  v2: 0.61,
});

export const HOUSE_UPSTAIRS_STAIRS_DOWN_RECT = normRectToWorld({
  u1: 0.375,
  v1: 0.53,
  u2: 0.585,
  v2: 0.79,
});

/**
 * Polígono exato da parede frontal + viga inclinada da porta do banheiro (andar superior),
 * usado para oclusão 2.5D: quando o personagem cruza a porta, ele passa ATRÁS da moldura/parede!
 */
export const HOUSE_UPSTAIRS_BATH_WALL_POLY: Array<{ u: number; v: number }> = [
  { u: 0.600, v: 0.105 },
  { u: 0.618, v: 0.105 },
  { u: 0.676, v: 0.360 },
  { u: 0.706, v: 0.515 },
  { u: 0.713, v: 0.560 },
  { u: 0.713, v: 0.834 },
  { u: 0.674, v: 0.834 },
  { u: 0.666, v: 0.785 },
  { u: 0.666, v: 0.515 },
  { u: 0.648, v: 0.440 },
  { u: 0.625, v: 0.360 },
  { u: 0.600, v: 0.250 },
];

export const HOUSE_SPAWN_DOWNSTAIRS_FROM_VILLAGE = roomUVToWorld(0.50, 0.79);
export const HOUSE_SPAWN_DOWNSTAIRS_FROM_UPSTAIRS = roomUVToWorld(0.478, 0.59);
export const HOUSE_SPAWN_UPSTAIRS_FROM_DOWNSTAIRS = roomUVToWorld(0.36, 0.63);

/**
 * Colisões do térreo medidas pela base real onde os pés tocam o chão,
 * deixando corredores livres e naturais em volta de todos os móveis.
 */
const DOWNSTAIRS_SOLIDS: WorldRect[] = [
  // Planta canto superior esquerdo (base do vaso)
  { u1: 0.158, v1: 0.405, u2: 0.192, v2: 0.442 },
  // Rack da TV (pés)
  { u1: 0.228, v1: 0.415, u2: 0.308, v2: 0.452 },
  // Estante de livros
  { u1: 0.340, v1: 0.405, u2: 0.402, v2: 0.442 },
  // Corpo direito e corrimão da escada (deixa degraus esquerdos abertos!)
  { u1: 0.526, v1: 0.445, u2: 0.620, v2: 0.568 },
  // Sofá lateral esquerdo
  { u1: 0.115, v1: 0.515, u2: 0.184, v2: 0.665 },
  // Base do abajur de pé
  { u1: 0.143, v1: 0.785, u2: 0.167, v2: 0.822 },
  // Planta inferior esquerda (base do vaso)
  { u1: 0.095, v1: 0.785, u2: 0.123, v2: 0.825 },
  // Mesa de centro (somente base no tapete)
  { u1: 0.232, v1: 0.595, u2: 0.302, v2: 0.648 },
  // Sofá frontal
  { u1: 0.188, v1: 0.735, u2: 0.330, v2: 0.820 },
  // Mesinha lateral com planta
  { u1: 0.352, v1: 0.785, u2: 0.394, v2: 0.825 },
  // Geladeira creme
  { u1: 0.633, v1: 0.420, u2: 0.688, v2: 0.455 },
  // Bancada + pia
  { u1: 0.698, v1: 0.420, u2: 0.812, v2: 0.455 },
  // Fogão à lenha
  { u1: 0.822, v1: 0.420, u2: 0.888, v2: 0.455 },
  // Mesa de jantar com cadeiras (corredores amplos por todos os lados)
  { u1: 0.675, v1: 0.595, u2: 0.885, v2: 0.775 },
].map(normRectToWorld);

/**
 * Colisões do 2º andar medidas pela base real onde os pés tocam o chão.
 * A divisória entre quarto e banheiro é validada por segmento inclinado exato abaixo,
 * liberando apenas a abertura real da porta (v: 0.596..0.718).
 */
const UPSTAIRS_SOLIDS: WorldRect[] = [
  // Planta superior esquerda (vaso)
  { u1: 0.098, v1: 0.425, u2: 0.132, v2: 0.462 },
  // Criado-mudo esquerdo
  { u1: 0.142, v1: 0.425, u2: 0.175, v2: 0.452 },
  // Cama de casal (base da cama no tapete)
  { u1: 0.188, v1: 0.425, u2: 0.308, v2: 0.578 },
  // Criado-mudo direito
  { u1: 0.320, v1: 0.425, u2: 0.354, v2: 0.452 },
  // Guarda-roupa
  { u1: 0.372, v1: 0.420, u2: 0.438, v2: 0.452 },
  // Baú sob janela
  { u1: 0.452, v1: 0.420, u2: 0.518, v2: 0.452 },
  // Estante
  { u1: 0.530, v1: 0.420, u2: 0.580, v2: 0.452 },
  // Poltrona (somente assento/base)
  { u1: 0.550, v1: 0.448, u2: 0.606, v2: 0.512 },
  // Pilha de livros ao lado da poltrona
  { u1: 0.585, v1: 0.532, u2: 0.618, v2: 0.574 },
  // Cômoda lateral esquerda
  { u1: 0.088, v1: 0.525, u2: 0.125, v2: 0.658 },
  // Plantas inferiores esquerdas (vasos)
  { u1: 0.088, v1: 0.745, u2: 0.186, v2: 0.822 },
  // Baú inferior esquerdo
  { u1: 0.218, v1: 0.770, u2: 0.295, v2: 0.825 },
  // Balaustrada central da escada (justa à cerca de madeira)
  { u1: 0.402, v1: 0.568, u2: 0.566, v2: 0.758 },
  // Banheira de madeira (com patinho)
  { u1: 0.690, v1: 0.430, u2: 0.758, v2: 0.575 },
  // Pia / bancada do banheiro
  { u1: 0.764, v1: 0.425, u2: 0.835, v2: 0.460 },
  // Cesto de roupas
  { u1: 0.846, v1: 0.425, u2: 0.888, v2: 0.462 },
  // Toalheiro
  { u1: 0.864, v1: 0.575, u2: 0.896, v2: 0.678 },
  // Vaso sanitário
  { u1: 0.858, v1: 0.735, u2: 0.908, v2: 0.822 },
  // Cesto pequeno ao lado do vaso
  { u1: 0.785, v1: 0.782, u2: 0.835, v2: 0.822 },
  // Planta verde do banheiro (vaso)
  { u1: 0.722, v1: 0.770, u2: 0.762, v2: 0.824 },
].map(normRectToWorld);

function pointInRect(x: number, y: number, r: WorldRect): boolean {
  return x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2;
}

function rectsOverlap(
  x: number,
  y: number,
  rx: number,
  ry: number,
  r: WorldRect,
): boolean {
  return x + rx > r.x1 && x - rx < r.x2 && y + ry > r.y1 && y - ry < r.y2;
}

export function isNearHouseFrontDoor(x: number, y: number): boolean {
  return pointInRect(x, y, getExteriorHouseDoorInfo().trigger);
}

export function isNearHouseExitDoor(x: number, y: number): boolean {
  return pointInRect(x, y, HOUSE_DOWNSTAIRS_EXIT_RECT);
}

export function isNearStairsUp(x: number, y: number): boolean {
  return pointInRect(x, y, HOUSE_DOWNSTAIRS_STAIRS_UP_RECT);
}

export function isNearStairsDown(x: number, y: number): boolean {
  return pointInRect(x, y, HOUSE_UPSTAIRS_STAIRS_DOWN_RECT);
}

export function isNearCouplePortrait(x: number, y: number): boolean {
  return pointInRect(x, y, HOUSE_DOWNSTAIRS_PORTRAIT_TRIGGER);
}

export function getActiveHousePrompt(
  scene: WorldSceneId,
  x: number,
  y: number,
): HousePromptId | null {
  if (scene === 'village') {
    return isNearHouseFrontDoor(x, y) ? 'enter_house' : null;
  }
  if (scene === 'house_downstairs') {
    if (isNearHouseExitDoor(x, y)) return 'exit_house';
    if (isNearStairsUp(x, y)) return 'stairs_up';
    if (isNearCouplePortrait(x, y)) return 'view_portrait';
    return null;
  }
  if (scene === 'house_upstairs') {
    return isNearStairsDown(x, y) ? 'stairs_down' : null;
  }
  return null;
}

/**
 * Indica se a parede frontal do banheiro deve ser desenhada sobre o personagem
 * para efeito real de atravessar por dentro da porta (e não por cima da parede).
 */
export function isPlayerBehindBathroomWall(x: number, y: number): boolean {
  const u = x / HOUSE_ROOM_WIDTH + 0.5;
  const v = y / HOUSE_ROOM_HEIGHT + 0.5;
  return u >= 0.61 && u <= 0.74 && v >= 0.43 && v <= 0.83;
}

export function isHouseInteriorBlocked(
  scene: 'house_downstairs' | 'house_upstairs',
  x: number,
  y: number,
  rx: number,
  ry: number,
): boolean {
  // Raio mais justo dentro da casa evita esbarrar em ar invisível entre móveis e portas
  const irx = Math.min(rx, 11);
  const iry = Math.min(ry, 7);

  const u = x / HOUSE_ROOM_WIDTH + 0.5;
  const v = y / HOUSE_ROOM_HEIGHT + 0.5;

  // Permite descer suavemente até o tapete WELCOME no térreo
  const onWelcomeMat = scene === 'house_downstairs' && u >= 0.455 && u <= 0.545 && v <= 0.895;
  const maxV = onWelcomeMat ? 0.895 : scene === 'house_downstairs' ? 0.835 : 0.828;
  const minV = 0.445;

  if (v < minV || v > maxV) return true;

  // Paredes laterais em perspectiva suave
  const depthT = Math.max(0, Math.min(1, (v - 0.445) / 0.39));
  const minU = scene === 'house_downstairs' ? 0.140 - depthT * 0.068 : 0.118 - depthT * 0.046;
  const maxU = scene === 'house_downstairs' ? 0.858 + depthT * 0.070 : 0.855 + depthT * 0.070;
  if (u < minU || u > maxU) return true;

  // Divisória diagonal entre quarto e banheiro com abertura real apenas na porta (v: 0.596..0.718)
  if (scene === 'house_upstairs') {
    const ru = irx / HOUSE_ROOM_WIDTH;
    // Parede superior + batente distante da porta
    if (v <= 0.596) {
      const t = Math.max(0, (v - 0.43) / (0.596 - 0.43));
      const wallLeft = 0.602 + t * 0.026;
      const wallRight = 0.630 + t * 0.022;
      if (u + ru > wallLeft && u - ru < wallRight) {
        return true;
      }
    }
    // Parede frontal sólida abaixo da porta
    if (v >= 0.718) {
      if (u + ru > 0.664 && u - ru < 0.714) {
        return true;
      }
    }
  }

  const solids = scene === 'house_downstairs' ? DOWNSTAIRS_SOLIDS : UPSTAIRS_SOLIDS;
  for (const r of solids) {
    if (rectsOverlap(x, y, irx, iry, r)) {
      return true;
    }
  }
  return false;
}

export function getHouseInteriorSpriteFrames(): SpriteFrameMeta[] {
  return [
    { id: 'house_downstairs_interior', src: HOUSE_DOWNSTAIRS_IMG_SRC, width: 1280, height: 720 },
    { id: 'house_upstairs_interior', src: HOUSE_UPSTAIRS_IMG_SRC, width: 1280, height: 720 },
    { id: 'couple_frame_portrait', src: COUPLE_PORTRAIT_IMG_SRC, width: 512, height: 512 },
  ];
}

export const HOUSE_DOWNSTAIRS_STEAM_POINTS = [
  roomUVToWorld(0.842, 0.315),
  roomUVToWorld(0.878, 0.325),
];

export const HOUSE_UPSTAIRS_STEAM_POINTS = [
  roomUVToWorld(0.715, 0.435),
  roomUVToWorld(0.728, 0.465),
];

export const HOUSE_UPSTAIRS_LAMP_POINTS = [
  roomUVToWorld(0.157, 0.352),
  roomUVToWorld(0.338, 0.352),
];
