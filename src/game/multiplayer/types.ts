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

export interface RadioSyncSlot {
  id: number;
  url: string;
  label: string;
}

export interface RadioSyncState {
  activeSlot: number | null;
  videoId: string | null;
  url: string;
  isPlaying: boolean;
  slots: RadioSyncSlot[];
  updatedAt: number;
  updatedBy: CharacterId;
}

export interface RoomSnapshot {
  roomId: string;
  slots: Record<CharacterId, boolean>;
  players: Record<CharacterId, RemotePlayerState | null>;
  dialogueHistory: DialogueMessage[];
  assignedSlot: CharacterId | null;
  dialogueEpoch?: number;
  recentTransfers?: FlowerTransferEvent[];
  radioState?: RadioSyncState | null;
}

export interface FlowerTransferEvent {
  id: string;
  fromCharacterId: CharacterId;
  toCharacterId: CharacterId;
  flowerType: FlowerType;
  timestamp: number;
}

export type ClientToServerMessage =
  | { type: 'slot:claim'; characterId: CharacterId; clientId?: string; initialState?: Omit<RemotePlayerState, 'characterId' | 'updatedAt'> }
  | { type: 'slot:release' }
  | { type: 'player:state'; state: Omit<RemotePlayerState, 'characterId' | 'updatedAt'> }
  | { type: 'dialogue:send'; id: string; characterId: CharacterId; text: string }
  | { type: 'dialogue:clear' }
  | { type: 'flower:transfer'; id: string; toCharacterId: CharacterId; flowerType: FlowerType }
  | { type: 'radio:sync'; state: Omit<RadioSyncState, 'updatedAt' | 'updatedBy'> }
  | { type: 'room:request_state' };

export type ServerToClientMessage =
  | { type: 'room:state'; room: RoomSnapshot }
  | { type: 'slot:claimed'; characterId: CharacterId; room: RoomSnapshot }
  | { type: 'slot:rejected'; characterId: CharacterId; reason: string; room: RoomSnapshot }
  | { type: 'player:state'; state: RemotePlayerState }
  | { type: 'player:left'; characterId: CharacterId }
  | { type: 'dialogue:message'; message: DialogueMessage }
  | { type: 'dialogue:cleared' }
  | { type: 'flower:transferred'; transfer: FlowerTransferEvent }
  | { type: 'flower:transfer_rejected'; id: string; reason: string }
  | { type: 'radio:state'; state: RadioSyncState }
  | { type: 'sync:digest'; dialogueCount: number; lastDialogueId: string | null; dialogueEpoch: number; radioUpdatedAt: number; slots: Record<CharacterId, boolean> };
