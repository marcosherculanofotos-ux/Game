import type { CharacterActionId, CharacterId, FacingDirection, MarcosAnimState } from '../types';
import type { FlowerType } from '../world/flowers';

export type PlaySessionMode = 'solo' | 'multiplayer';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export interface RemotePlayerState {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  facing: FacingDirection;
  animState: MarcosAnimState;
  activeAction: CharacterActionId | null;
  frameSrc: string;
  flipX: boolean;
  scale: number;
  waterDepth: number;
  isSwimming: boolean;
  heldBouquet: FlowerType | null;
  isSeated: boolean;
  updatedAt: number;
}

export interface DialogueMessage {
  id: string;
  characterId: CharacterId;
  text: string;
  timestamp: number;
}

export interface RoomSnapshot {
  roomId: string;
  slots: Record<CharacterId, boolean>;
  players: Record<CharacterId, RemotePlayerState | null>;
  dialogueHistory: DialogueMessage[];
  assignedSlot: CharacterId | null;
  dialogueEpoch?: number;
  recentTransfers?: FlowerTransferEvent[];
}

export interface FlowerTransferEvent {
  id: string;
  fromCharacterId: CharacterId;
  toCharacterId: CharacterId;
  flowerType: FlowerType;
  timestamp: number;
}

export type ClientToServerMessage =
  | { type: 'slot:claim'; characterId: CharacterId; initialState?: Omit<RemotePlayerState, 'characterId' | 'updatedAt'> }
  | { type: 'slot:release' }
  | { type: 'player:state'; state: Omit<RemotePlayerState, 'characterId' | 'updatedAt'> }
  | { type: 'dialogue:send'; id: string; characterId: CharacterId; text: string }
  | { type: 'dialogue:clear' }
  | { type: 'flower:transfer'; id: string; toCharacterId: CharacterId; flowerType: FlowerType };

export type ServerToClientMessage =
  | { type: 'room:state'; room: RoomSnapshot }
  | { type: 'slot:claimed'; characterId: CharacterId; room: RoomSnapshot }
  | { type: 'slot:rejected'; characterId: CharacterId; reason: string; room: RoomSnapshot }
  | { type: 'player:state'; state: RemotePlayerState }
  | { type: 'player:left'; characterId: CharacterId }
  | { type: 'dialogue:message'; message: DialogueMessage }
  | { type: 'dialogue:cleared' }
  | { type: 'flower:transferred'; transfer: FlowerTransferEvent }
  | { type: 'flower:transfer_rejected'; id: string; reason: string };
