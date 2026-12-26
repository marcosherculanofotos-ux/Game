import type { SpriteFrameMeta } from '../types';

const C = '/assets/aistudio/cat';

export const CAT_META = {
  /** Escala proporcional ao canto marcado da varanda e ao cachorrinho */
  scale: 0.27,
  /** Posição exata sobre as tábuas da varanda em px da casa (canto esquerdo entre o corrimão e a parede de pedra) */
  porchOffsetX: 273,
  porchOffsetY: 508,
  /** Tempo dormindo bem maior do que espreguiçando (24s a 34s de soneca por ciclo) */
  sleepDurationMin: 24,
  sleepDurationMax: 34,
} as const;

export type CatBehaviorState = 'sleeping' | 'waking' | 'stretching' | 'settling';

export interface CatFrameMeta {
  id: string;
  src: string;
  width: number;
  height: number;
  /** Centro horizontal relativo do corpo/patas (mantém o gatinho firme no mesmo lugar entre frames) */
  anchorXRatio: number;
}

export interface CatSequenceStep {
  frame: CatFrameMeta;
  duration: number;
}

export interface PorchCatState {
  x: number;
  y: number;
  behavior: CatBehaviorState;
  stateTimer: number;
  stepIndex: number;
  stepTimer: number;
  animTime: number;
}

const CAT_SLEEP_FRAMES: readonly CatFrameMeta[] = [
  { id: 'cat_sleep_01', src: `${C}/sleep_01.png`, width: 141, height: 88, anchorXRatio: 0.53 },
  { id: 'cat_sleep_02', src: `${C}/sleep_02.png`, width: 142, height: 115, anchorXRatio: 0.53 },
  { id: 'cat_sleep_03', src: `${C}/sleep_03.png`, width: 143, height: 113, anchorXRatio: 0.528 },
  { id: 'cat_sleep_04', src: `${C}/sleep_04.png`, width: 143, height: 122, anchorXRatio: 0.536 },
  { id: 'cat_sleep_05', src: `${C}/sleep_05.png`, width: 143, height: 112, anchorXRatio: 0.527 },
  { id: 'cat_sleep_06', src: `${C}/sleep_06.png`, width: 143, height: 109, anchorXRatio: 0.527 },
];

const CAT_WAKE_FRAMES: readonly CatFrameMeta[] = [
  { id: 'cat_wake_01', src: `${C}/wake_01.png`, width: 144, height: 93, anchorXRatio: 0.527 },
  { id: 'cat_wake_02', src: `${C}/wake_02.png`, width: 130, height: 112, anchorXRatio: 0.524 },
  { id: 'cat_wake_03', src: `${C}/wake_03.png`, width: 126, height: 130, anchorXRatio: 0.544 },
  { id: 'cat_wake_04', src: `${C}/wake_04.png`, width: 124, height: 128, anchorXRatio: 0.544 },
  { id: 'cat_wake_05', src: `${C}/wake_05.png`, width: 135, height: 128, anchorXRatio: 0.53 },
  { id: 'cat_wake_06', src: `${C}/wake_06.png`, width: 124, height: 130, anchorXRatio: 0.547 },
];

const CAT_STRETCH_FRAMES: readonly CatFrameMeta[] = [
  { id: 'cat_stretch_01', src: `${C}/stretch_01.png`, width: 135, height: 140, anchorXRatio: 0.479 },
  { id: 'cat_stretch_02', src: `${C}/stretch_02.png`, width: 149, height: 150, anchorXRatio: 0.487 },
  { id: 'cat_stretch_03', src: `${C}/stretch_03.png`, width: 146, height: 157, anchorXRatio: 0.481 },
  { id: 'cat_stretch_04', src: `${C}/stretch_04.png`, width: 168, height: 151, anchorXRatio: 0.472 },
  { id: 'cat_stretch_05', src: `${C}/stretch_05.png`, width: 140, height: 132, anchorXRatio: 0.568 },
  { id: 'cat_stretch_06', src: `${C}/stretch_06.png`, width: 113, height: 139, anchorXRatio: 0.579 },
];

/** Ciclo calmo de soneca (loop lento e aconchegante durante os 24s–34s) */
const SLEEP_SEQUENCE: readonly CatSequenceStep[] = [
  { frame: CAT_SLEEP_FRAMES[0], duration: 1.5 },
  { frame: CAT_SLEEP_FRAMES[1], duration: 0.9 },
  { frame: CAT_SLEEP_FRAMES[2], duration: 0.9 },
  { frame: CAT_SLEEP_FRAMES[3], duration: 1.25 },
  { frame: CAT_SLEEP_FRAMES[4], duration: 0.9 },
  { frame: CAT_SLEEP_FRAMES[5], duration: 0.85 },
];

/** Acordar breve com bocejo fofo */
const WAKE_SEQUENCE: readonly CatSequenceStep[] = [
  { frame: CAT_WAKE_FRAMES[0], duration: 0.65 },
  { frame: CAT_WAKE_FRAMES[1], duration: 0.7 },
  { frame: CAT_WAKE_FRAMES[2], duration: 0.85 },
  { frame: CAT_WAKE_FRAMES[3], duration: 0.6 },
  { frame: CAT_WAKE_FRAMES[4], duration: 0.55 },
  { frame: CAT_WAKE_FRAMES[5], duration: 0.55 },
];

/** Espreguiçada curta e gostosa (~3.45s no total) */
const STRETCH_SEQUENCE: readonly CatSequenceStep[] = [
  { frame: CAT_STRETCH_FRAMES[0], duration: 0.45 },
  { frame: CAT_STRETCH_FRAMES[1], duration: 0.6 },
  { frame: CAT_STRETCH_FRAMES[2], duration: 0.7 },
  { frame: CAT_STRETCH_FRAMES[3], duration: 0.55 },
  { frame: CAT_STRETCH_FRAMES[4], duration: 0.45 },
  { frame: CAT_STRETCH_FRAMES[5], duration: 0.7 },
];

/** Acomodar-se de volta para dormir */
const SETTLE_SEQUENCE: readonly CatSequenceStep[] = [
  { frame: CAT_WAKE_FRAMES[1], duration: 0.55 },
  { frame: CAT_WAKE_FRAMES[0], duration: 0.7 },
];

function getSequence(behavior: CatBehaviorState): readonly CatSequenceStep[] {
  switch (behavior) {
    case 'sleeping':
      return SLEEP_SEQUENCE;
    case 'waking':
      return WAKE_SEQUENCE;
    case 'stretching':
      return STRETCH_SEQUENCE;
    case 'settling':
      return SETTLE_SEQUENCE;
  }
}

function randomSleepDuration(): number {
  return (
    CAT_META.sleepDurationMin +
    Math.random() * (CAT_META.sleepDurationMax - CAT_META.sleepDurationMin)
  );
}

export function getPorchCatSpriteFrames(): SpriteFrameMeta[] {
  const all = [...CAT_SLEEP_FRAMES, ...CAT_WAKE_FRAMES, ...CAT_STRETCH_FRAMES];
  return all.map(({ id, src, width, height }) => ({ id, src, width, height }));
}

export function createInitialCatState(worldX: number, worldY: number): PorchCatState {
  return {
    x: worldX,
    y: worldY,
    behavior: 'sleeping',
    stateTimer: randomSleepDuration(),
    stepIndex: 0,
    stepTimer: SLEEP_SEQUENCE[0].duration,
    animTime: 0,
  };
}

export function updatePorchCat(cat: PorchCatState, dt: number): void {
  cat.animTime += dt;
  cat.stepTimer -= dt;

  if (cat.behavior === 'sleeping') {
    cat.stateTimer -= dt;
    if (cat.stepTimer <= 0) {
      cat.stepIndex = (cat.stepIndex + 1) % SLEEP_SEQUENCE.length;
      cat.stepTimer = SLEEP_SEQUENCE[cat.stepIndex].duration;
    }
    if (cat.stateTimer <= 0) {
      cat.behavior = 'waking';
      cat.stepIndex = 0;
      cat.stepTimer = WAKE_SEQUENCE[0].duration;
    }
    return;
  }

  const seq = getSequence(cat.behavior);
  if (cat.stepTimer <= 0) {
    if (cat.stepIndex + 1 < seq.length) {
      cat.stepIndex += 1;
      cat.stepTimer = seq[cat.stepIndex].duration;
    } else if (cat.behavior === 'waking') {
      cat.behavior = 'stretching';
      cat.stepIndex = 0;
      cat.stepTimer = STRETCH_SEQUENCE[0].duration;
    } else if (cat.behavior === 'stretching') {
      cat.behavior = 'settling';
      cat.stepIndex = 0;
      cat.stepTimer = SETTLE_SEQUENCE[0].duration;
    } else {
      cat.behavior = 'sleeping';
      cat.stateTimer = randomSleepDuration();
      cat.stepIndex = 0;
      cat.stepTimer = SLEEP_SEQUENCE[0].duration;
    }
  }
}

export function getPorchCatFrame(cat: PorchCatState): CatFrameMeta {
  const seq = getSequence(cat.behavior);
  const idx = Math.max(0, Math.min(seq.length - 1, cat.stepIndex));
  return seq[idx].frame;
}
