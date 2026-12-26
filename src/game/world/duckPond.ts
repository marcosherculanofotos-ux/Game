import type { SpriteFrameMeta } from '../types';

/** Caminhos diretos dos sprites enviados pelo usuário */
export const LAKE_SPRITE_SRC =
  '/assets/aistudio/f067d7a4-5d74-445b-8794-049c047442cc_6a6beec9.webp';
export const DUCK_SHEET_SRC =
  '/assets/aistudio/c49f5c06-f54c-45ae-8e17-b0449463988d_83dea21a.webp';

const LAKE_CROP_X = 70;
const LAKE_CROP_Y = 90;
const LAKE_CROP_W = 1012;
const LAKE_CROP_H = 690;
const LAKE_DRAW_W = 680;
const LAKE_SCALE = LAKE_DRAW_W / LAKE_CROP_W; // ~0.6719
const LAKE_DRAW_H = Math.round(LAKE_CROP_H * LAKE_SCALE); // ~464

/** Posição do lago exatamente na região aberta onde Marcos estava na captura */
const LAKE_CENTER_X = -790;
const LAKE_CENTER_Y = 895;
const LAKE_LEFT = LAKE_CENTER_X - LAKE_DRAW_W * 0.5; // -1130
const LAKE_TOP = LAKE_CENTER_Y - LAKE_DRAW_H * 0.5; // 663

/** Centro real da lâmina d'água azul convertido a partir do PNG original (578, 470) */
const WATER_CENTER_X = LAKE_LEFT + (578 - LAKE_CROP_X) * LAKE_SCALE; // ~-788.7
const WATER_CENTER_Y = LAKE_TOP + (470 - LAKE_CROP_Y) * LAKE_SCALE; // ~918.3

/**
 * 36 raios exatos (a cada 10°, 0..350°) medidos na lâmina d'água azul do WebP original.
 * Garante colisão fiel à margem real (pedras, barranco, taboas e sapo fora d'água).
 */
const WATER_RADII_PX: readonly number[] = [
  406, 430, 384, 316, 296, 292, 268, 260, 246, 232, 194, 228,
  230, 224, 224, 224, 310, 390, 424, 408, 324, 258, 318, 260,
  240, 258, 248, 236, 224, 234, 252, 286, 322, 336, 386, 316,
];

export const LAKE_META = {
  src: LAKE_SPRITE_SRC,
  width: 1152,
  height: 864,
  cropX: LAKE_CROP_X,
  cropY: LAKE_CROP_Y,
  cropW: LAKE_CROP_W,
  cropH: LAKE_CROP_H,
  drawWidth: LAKE_DRAW_W,
  drawHeight: LAKE_DRAW_H,
  scale: LAKE_SCALE,
  centerX: LAKE_CENTER_X,
  centerY: LAKE_CENTER_Y,
  left: LAKE_LEFT,
  top: LAKE_TOP,
  right: LAKE_LEFT + LAKE_DRAW_W,
  bottom: LAKE_TOP + LAKE_DRAW_H,
  waterCenterX: WATER_CENTER_X,
  waterCenterY: WATER_CENTER_Y,
  fishMargin: 72,
} as const;

/**
 * Pequeno cais de pesca na margem oeste do lago (estende-se da grama seca
 * diretamente sobre a água aberta, virado para a direita como o sprite de pesca).
 */
export const LAKE_PIER_META = {
  src: '/assets/aistudio/world/pier_wooden.png',
  left: -1136,
  top: 878,
  width: 158,
  height: 68,
  right: -1136 + 158,
  bottom: 878 + 68,
  /** Faixa seca e caminhável exatamente sobre as tábuas do cais */
  walkLeft: -1132,
  walkRight: -986,
  walkTop: 892,
  walkBottom: 928,
} as const;

export interface DuckCropFrame {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Recortes exatos da folha 1152×864 (6 colunas × 5 linhas):
 * - Linha 0: nadando para a direita
 * - Linha 1: nadando para a esquerda
 * - Linha 2: trio de patinhos (0..2 direita, 3..5 esquerda)
 * - Linhas 3 e 4: mergulhando/bebendo e batendo asas alegremente com respingos
 */
export const DUCK_FRAMES = {
  pairRight: { sx: 9, sy: 37, sw: 173, sh: 121 } as DuckCropFrame,
  pairLeft: { sx: 11, sy: 210, sw: 172, sh: 121 } as DuckCropFrame,
  mallardRight: [
    { sx: 387, sy: 40, sw: 168, sh: 119 },
    { sx: 579, sy: 40, sw: 168, sh: 119 },
  ] as readonly DuckCropFrame[],
  mallardLeft: [
    { sx: 405, sy: 213, sw: 168, sh: 120 },
    { sx: 597, sy: 213, sw: 167, sh: 119 },
  ] as readonly DuckCropFrame[],
  whiteRight: [
    { sx: 210, sy: 44, sw: 148, sh: 109 },
    { sx: 787, sy: 44, sw: 148, sh: 109 },
    { sx: 979, sy: 44, sw: 148, sh: 109 },
  ] as readonly DuckCropFrame[],
  whiteLeft: [
    { sx: 217, sy: 217, sw: 148, sh: 108 },
    { sx: 793, sy: 217, sw: 148, sh: 108 },
    { sx: 985, sy: 217, sw: 149, sh: 108 },
  ] as readonly DuckCropFrame[],
  ducklingsRight: [
    { sx: 8, sy: 402, sw: 168, sh: 73 },
    { sx: 200, sy: 402, sw: 168, sh: 73 },
    { sx: 382, sy: 402, sw: 178, sh: 73 },
  ] as readonly DuckCropFrame[],
  ducklingsLeft: [
    { sx: 592, sy: 402, sw: 168, sh: 73 },
    { sx: 784, sy: 402, sw: 168, sh: 73 },
    { sx: 976, sy: 402, sw: 168, sh: 73 },
  ] as readonly DuckCropFrame[],
  /** Movimentos extras: batendo asas/grasnando e mergulhando a cabeça na água */
  mallardFlapRight: [
    { sx: 397, sy: 536, sw: 171, sh: 142 },
    { sx: 395, sy: 708, sw: 173, sh: 141 },
  ] as readonly DuckCropFrame[],
  mallardFlapLeft: [
    { sx: 968, sy: 545, sw: 171, sh: 133 },
    { sx: 968, sy: 713, sw: 172, sh: 136 },
  ] as readonly DuckCropFrame[],
  whiteDipRight: [
    { sx: 206, sy: 554, sw: 160, sh: 112 },
    { sx: 206, sy: 727, sw: 160, sh: 112 },
  ] as readonly DuckCropFrame[],
  whiteDipLeft: [
    { sx: 786, sy: 555, sw: 159, sh: 112 },
    { sx: 786, sy: 727, sw: 159, sh: 112 },
  ] as readonly DuckCropFrame[],
  pairDipRight: [
    { sx: 11, sy: 543, sw: 171, sh: 135 },
    { sx: 11, sy: 715, sw: 172, sh: 134 },
  ] as readonly DuckCropFrame[],
  pairDipLeft: [
    { sx: 586, sy: 543, sw: 170, sh: 135 },
    { sx: 585, sy: 715, sw: 172, sh: 135 },
  ] as readonly DuckCropFrame[],
} as const;

export type DuckActorKind = 'mallard' | 'white' | 'ducklings' | 'pair_event';
export type DuckActorMode = 'swim' | 'flap' | 'dip';

export interface DuckRipple {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  startRx: number;
  endRx: number;
}

export interface DuckActor {
  id: string;
  kind: DuckActorKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  facingRight: boolean;
  mode: DuckActorMode;
  modeTimer: number;
  animTime: number;
  rippleTimer: number;
  speed: number;
  drawHeight: number;
  /** Limites seguros dentro da água aberta (evitam cais, taboas, sapo e vitórias-régias) */
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface DuckPondState {
  actors: DuckActor[];
  ripples: DuckRipple[];
  time: number;
}

/** Raio exato da água do lago (em pixels de mundo) interpolado a partir dos 36 pontos medidos */
export function getLakeWaterRadiusAtAngle(angleRad: number): number {
  const twoPi = Math.PI * 2;
  const norm = ((angleRad % twoPi) + twoPi) % twoPi;
  const fIdx = (norm / twoPi) * WATER_RADII_PX.length;
  const i0 = Math.floor(fIdx) % WATER_RADII_PX.length;
  const i1 = (i0 + 1) % WATER_RADII_PX.length;
  const t = fIdx - Math.floor(fIdx);
  return (WATER_RADII_PX[i0] * (1 - t) + WATER_RADII_PX[i1] * t) * LAKE_SCALE;
}

/** Distância normalizada do ponto até a borda exata da água (< 1 dentro d'água, > 1 em terra) */
export function getLakeNormalizedDist(x: number, y: number, extraPadding = 0): number {
  const dx = x - WATER_CENTER_X;
  const dy = y - WATER_CENTER_Y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) return 0;
  const waterR = getLakeWaterRadiusAtAngle(Math.atan2(dy, dx)) + extraPadding;
  if (waterR <= 1) return 2;
  return dist / waterR;
}

export function isPointInLakeWater(x: number, y: number, extraPadding = 0): boolean {
  return getLakeNormalizedDist(x, y, extraPadding) < 1;
}

export function isOnLakePier(x: number, y: number): boolean {
  return (
    x >= LAKE_PIER_META.walkLeft &&
    x <= LAKE_PIER_META.walkRight &&
    y >= LAKE_PIER_META.walkTop &&
    y <= LAKE_PIER_META.walkBottom
  );
}

/** Verdadeiro quando o jogador está no cais do lago ou bem junto da margem arenosa */
export function isPlayerNearLakeFishSpot(x: number, y: number): boolean {
  if (isOnLakePier(x, y)) {
    // Permite pescar da metade até a ponta e das laterais do cais sobre a água
    return x >= LAKE_PIER_META.walkLeft + 44;
  }
  if (isPointInLakeWater(x, y, -4)) {
    return false;
  }
  return isPointInLakeWater(x, y, LAKE_META.fishMargin);
}

/** Alvo ideal da boia dentro da água ao pescar no cais ou na margem do lago */
export function getLakeCastTarget(playerX: number, playerY: number): {
  bobberX: number;
  bobberY: number;
  facing: 'left' | 'right';
} {
  // Do cais oeste a vara vira sempre para a direita sobre a água mais funda
  if (isOnLakePier(playerX, playerY)) {
    return {
      bobberX: Math.min(WATER_CENTER_X + 40, playerX + 112),
      bobberY: Math.max(885, Math.min(940, playerY + 2)),
      facing: 'right',
    };
  }

  const toCenterX = WATER_CENTER_X - playerX;
  const toCenterY = WATER_CENTER_Y - playerY;
  const dist = Math.hypot(toCenterX, toCenterY) || 1;
  const dirX = toCenterX / dist;
  const dirY = toCenterY / dist;
  const castDist = Math.min(130, Math.max(86, dist * 0.45));

  let bobberX = playerX + dirX * castDist;
  let bobberY = playerY + dirY * castDist;
  if (getLakeNormalizedDist(bobberX, bobberY, -26) >= 1) {
    bobberX = WATER_CENTER_X + (bobberX - WATER_CENTER_X) * 0.55;
    bobberY = WATER_CENTER_Y + (bobberY - WATER_CENTER_Y) * 0.55;
  }

  return {
    bobberX,
    bobberY,
    facing: toCenterX < -12 ? 'left' : 'right',
  };
}

/** Remove qualquer vegetação procedural que cairia dentro da água ou embaixo do cais */
export function isPropBlockedByLake(x: number, y: number): boolean {
  if (isPointInLakeWater(x, y, 42)) return true;
  if (
    x >= LAKE_LEFT - 18 &&
    x <= LAKE_META.right + 18 &&
    y >= LAKE_TOP + 12 &&
    y <= LAKE_META.bottom + 14
  ) {
    return true;
  }
  if (
    x >= LAKE_PIER_META.left - 24 &&
    x <= LAKE_PIER_META.right + 16 &&
    y >= LAKE_PIER_META.top - 22 &&
    y <= LAKE_PIER_META.bottom + 22
  ) {
    return true;
  }
  return false;
}

export function getDuckPondSpriteFrames(): SpriteFrameMeta[] {
  return [
    { id: 'lake_main', src: LAKE_SPRITE_SRC, width: 1152, height: 864 },
    { id: 'duck_sheet', src: DUCK_SHEET_SRC, width: 1152, height: 864 },
  ];
}

function pickSafeWaterPoint(actor: DuckActor): { x: number; y: number } {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const tx = actor.minX + Math.random() * (actor.maxX - actor.minX);
    const ty = actor.minY + Math.random() * (actor.maxY - actor.minY);
    if (isPointInLakeWater(tx, ty, -36)) {
      return { x: tx, y: ty };
    }
  }
  return { x: WATER_CENTER_X + 20, y: WATER_CENTER_Y };
}

export function createInitialDuckPondState(): DuckPondState {
  // Região central segura da água aberta (longe do cais à esquerda, das taboas em cima e do sapo/vitórias-régias embaixo à direita)
  const actors: DuckActor[] = [
    {
      id: 'duck_mallard',
      kind: 'mallard',
      x: WATER_CENTER_X + 28,
      y: WATER_CENTER_Y - 26,
      vx: 0,
      vy: 0,
      targetX: WATER_CENTER_X + 120,
      targetY: WATER_CENTER_Y - 10,
      facingRight: true,
      mode: 'swim',
      modeTimer: 4.2,
      animTime: 0.3,
      rippleTimer: 0.4,
      speed: 24,
      drawHeight: 46,
      minX: WATER_CENTER_X - 105,
      maxX: WATER_CENTER_X + 150,
      minY: WATER_CENTER_Y - 68,
      maxY: WATER_CENTER_Y + 52,
    },
    {
      id: 'duck_white',
      kind: 'white',
      x: WATER_CENTER_X - 24,
      y: WATER_CENTER_Y - 12,
      vx: 0,
      vy: 0,
      targetX: WATER_CENTER_X + 75,
      targetY: WATER_CENTER_Y + 26,
      facingRight: true,
      mode: 'swim',
      modeTimer: 5.1,
      animTime: 1.1,
      rippleTimer: 0.6,
      speed: 22,
      drawHeight: 42,
      minX: WATER_CENTER_X - 108,
      maxX: WATER_CENTER_X + 146,
      minY: WATER_CENTER_Y - 62,
      maxY: WATER_CENTER_Y + 56,
    },
    {
      id: 'ducklings_trio',
      kind: 'ducklings',
      x: WATER_CENTER_X - 72,
      y: WATER_CENTER_Y + 34,
      vx: 0,
      vy: 0,
      targetX: WATER_CENTER_X + 35,
      targetY: WATER_CENTER_Y + 42,
      facingRight: true,
      mode: 'swim',
      modeTimer: 6.0,
      animTime: 0.6,
      rippleTimer: 0.5,
      speed: 20,
      drawHeight: 28,
      minX: WATER_CENTER_X - 110,
      maxX: WATER_CENTER_X + 86,
      minY: WATER_CENTER_Y - 22,
      maxY: WATER_CENTER_Y + 72,
    },
  ];

  return {
    actors,
    ripples: [],
    time: 0,
  };
}

export function updateDuckPond(state: DuckPondState, dt: number): void {
  state.time += dt;
  const white = state.actors.find((a) => a.kind === 'white');

  for (const actor of state.actors) {
    actor.animTime += dt;
    actor.modeTimer -= dt;
    actor.rippleTimer -= dt;

    if (actor.modeTimer <= 0) {
      if (actor.mode === 'swim') {
        if (actor.kind === 'mallard' && Math.random() < 0.45) {
          // Bate asas e grasna alegremente com respingos!
          actor.mode = 'flap';
          actor.modeTimer = 1.65 + Math.random() * 0.85;
          state.ripples.push({
            x: actor.x,
            y: actor.y + 4,
            age: 0,
            maxAge: 1.4,
            startRx: 14,
            endRx: 44,
          });
        } else if (actor.kind === 'white' && Math.random() < 0.48) {
          // Mergulha o bico na água procurando comidinha!
          actor.mode = 'dip';
          actor.modeTimer = 2.0 + Math.random() * 1.1;
          state.ripples.push({
            x: actor.x + (actor.facingRight ? 16 : -16),
            y: actor.y + 6,
            age: 0,
            maxAge: 1.3,
            startRx: 8,
            endRx: 28,
          });
        } else {
          const next = pickSafeWaterPoint(actor);
          actor.targetX = next.x;
          actor.targetY = next.y;
          actor.modeTimer = 3.8 + Math.random() * 2.8;
        }
      } else {
        actor.mode = 'swim';
        const next = pickSafeWaterPoint(actor);
        actor.targetX = next.x;
        actor.targetY = next.y;
        actor.modeTimer = 4.2 + Math.random() * 3.0;
      }
    }

    if (actor.mode === 'swim') {
      // O trio de patinhos tende a acompanhar carinhosamente perto da pata branca
      if (actor.kind === 'ducklings' && white) {
        const followX = white.x + (white.facingRight ? -52 : 52);
        const followY = white.y + 18;
        if (isPointInLakeWater(followX, followY, -34) && followX > actor.minX) {
          actor.targetX = followX;
          actor.targetY = followY;
        }
      }

      const dx = actor.targetX - actor.x;
      const dy = actor.targetY - actor.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 6) {
        const dirX = dx / dist;
        const dirY = dy / dist;
        const step = Math.min(dist, actor.speed * dt);
        const nextX = actor.x + dirX * step;
        const nextY = actor.y + dirY * step;
        if (
          nextX >= actor.minX &&
          nextX <= actor.maxX &&
          nextY >= actor.minY &&
          nextY <= actor.maxY &&
          isPointInLakeWater(nextX, nextY, -32)
        ) {
          actor.x = nextX;
          actor.y = nextY;
          actor.vx = dirX * actor.speed;
          actor.vy = dirY * actor.speed;
          if (Math.abs(dx) > 4) {
            actor.facingRight = dx > 0;
          }
        } else {
          const next = pickSafeWaterPoint(actor);
          actor.targetX = next.x;
          actor.targetY = next.y;
        }
      } else if (actor.kind !== 'ducklings') {
        const next = pickSafeWaterPoint(actor);
        actor.targetX = next.x;
        actor.targetY = next.y;
      }
    } else {
      actor.vx = 0;
      actor.vy = 0;
    }

    if (actor.rippleTimer <= 0) {
      actor.rippleTimer = actor.mode === 'flap' ? 0.34 : actor.kind === 'ducklings' ? 0.78 : 0.65;
      state.ripples.push({
        x: actor.x,
        y: actor.y + 5,
        age: 0,
        maxAge: actor.mode === 'flap' ? 1.05 : 1.45,
        startRx: actor.kind === 'ducklings' ? 14 : 16,
        endRx: actor.mode === 'flap' ? 46 : actor.kind === 'ducklings' ? 30 : 38,
      });
    }
  }

  for (let i = state.ripples.length - 1; i >= 0; i -= 1) {
    const r = state.ripples[i];
    r.age += dt;
    if (r.age >= r.maxAge) {
      state.ripples.splice(i, 1);
    }
  }
}

export function getDuckActorFrame(actor: DuckActor): DuckCropFrame {
  const right = actor.facingRight;

  if (actor.kind === 'mallard') {
    if (actor.mode === 'flap') {
      const frames = right ? DUCK_FRAMES.mallardFlapRight : DUCK_FRAMES.mallardFlapLeft;
      return frames[Math.floor(actor.animTime * 5) % frames.length];
    }
    const frames = right ? DUCK_FRAMES.mallardRight : DUCK_FRAMES.mallardLeft;
    return frames[Math.floor(actor.animTime * 3.8) % frames.length];
  }

  if (actor.kind === 'white') {
    if (actor.mode === 'dip') {
      const frames = right ? DUCK_FRAMES.whiteDipRight : DUCK_FRAMES.whiteDipLeft;
      return frames[Math.floor(actor.animTime * 3.2) % frames.length];
    }
    const frames = right ? DUCK_FRAMES.whiteRight : DUCK_FRAMES.whiteLeft;
    return frames[Math.floor(actor.animTime * 3.4) % frames.length];
  }

  // Trio de patinhos balançando suavemente na água
  const frames = right ? DUCK_FRAMES.ducklingsRight : DUCK_FRAMES.ducklingsLeft;
  return frames[Math.floor(actor.animTime * 4.5) % frames.length];
}
