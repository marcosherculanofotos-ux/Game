import { MARCOS_SPRITE_SCALE } from '../config';
import type { CharacterDefinition, CharacterId, SpriteFrameMeta } from '../types';
import { CLARA_ACTION_FRAMES, MARCOS_ACTION_FRAMES } from './actionSprites';
import { CLARA_TOPDOWN_FRAMES } from './claraSprites';
import { MARCOS_TOPDOWN_FRAMES } from './marcosSprites';

export const CHARACTER_LIST: CharacterDefinition[] = [
  {
    id: 'marcos',
    name: 'Marcos',
    spriteScale: MARCOS_SPRITE_SCALE,
    frames: MARCOS_TOPDOWN_FRAMES,
    actions: MARCOS_ACTION_FRAMES,
    fallbackBodyColor: '#2B3A4D',
  },
  {
    id: 'noy',
    name: 'Noy',
    spriteScale: 0.64,
    frames: CLARA_TOPDOWN_FRAMES,
    actions: CLARA_ACTION_FRAMES,
    fallbackBodyColor: '#9B4D6A',
  },
];

export const CHARACTER_MAP: Record<CharacterId, CharacterDefinition> = {
  marcos: CHARACTER_LIST[0],
  noy: CHARACTER_LIST[1],
};

export function getAllCharacterSpriteFrames(): SpriteFrameMeta[] {
  const unique = new Map<string, SpriteFrameMeta>();
  for (const character of CHARACTER_LIST) {
    for (const dirMap of Object.values(character.frames)) {
      for (const list of Object.values(dirMap)) {
        for (const frame of list) {
          if (!unique.has(frame.src)) {
            unique.set(frame.src, frame);
          }
        }
      }
    }
    for (const list of Object.values(character.actions)) {
      for (const frame of list) {
        if (!unique.has(frame.src)) {
          unique.set(frame.src, frame);
        }
      }
    }
  }
  return Array.from(unique.values());
}
