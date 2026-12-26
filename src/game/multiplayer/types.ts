import type { CharacterActionId, CharacterId, FacingDirection, MarcosAnimState, WorldSceneId } from '../types';
import type { FlowerSpotId, FlowerType } from '../world/flowers';
import type { VeggieType } from '../world/garden';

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
  scene?: WorldSceneId;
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

export type WorldActionPayload =
  | { kind: 'garden:plant'; plotId: number; crop: VeggieType }
  | { kind: 'garden:water'; plotId: number; crop?: VeggieType; stage?: 0 | 1 | 2 | 3 }
  | { kind: 'garden:harvest'; plotId: number }
  | { kind: 'garden:remove'; plotId: number }
  | { kind: 'flower:pick_bush'; bushId: string; flowerType: FlowerType }
  | { kind: 'flower:spot'; spotId: FlowerSpotId; placedFlower: FlowerType | null }
  | { kind: 'dog:whistle' }
  | { kind: 'dog:send_home' }
  | { kind: 'swing:state'; occupied: boolean }
  | { kind: 'chair:state'; side: 'left' | 'right' | null }
  | { kind: 'player:action'; action: CharacterActionId | null };

export interface WorldActionEvent {
  id: string;
  byCharacterId: CharacterId;
  timestamp: number;
  action: WorldActionPayload;
}

export interface SharedGardenPlotState {
  id: number;
  crop: VeggieType | null;
  stage: 0 | 1 | 2 | 3;
  watered: boolean;
  growthProgress: number;
}

export interface SharedWorldState {
  plots: SharedGardenPlotState[];
  placedFlowers: Record<FlowerSpotId, FlowerType | null>;
  bushCooldowns: Record<string, number>;
  dogTargetCharacterId: CharacterId | null;
  swingOccupiedBy: CharacterId | null;
  chairsOccupiedBy: { left: CharacterId | null; right: CharacterId | null };
  updatedAt: number;
}

export interface RoomSnapshot {
  roomId: string;
  slots: Record<CharacterId, boolean>;
  selectingSlots?: Record<CharacterId, boolean>;
  players: Record<CharacterId, RemotePlayerState | null>;
  dialogueHistory: DialogueMessage[];
  assignedSlot: CharacterId | null;
  dialogueEpoch?: number;
  recentTransfers?: FlowerTransferEvent[];
  recentWorldEvents?: WorldActionEvent[];
  radioState?: RadioSyncState | null;
  worldState?: SharedWorldState | null;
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
  | { type: 'slot:selecting'; characterId: CharacterId | null }
  | { type: 'slot:release' }
  | { type: 'player:state'; state: Omit<RemotePlayerState, 'characterId' | 'updatedAt'> }
  | { type: 'dialogue:send'; id: string; characterId: CharacterId; text: string }
  | { type: 'dialogue:clear' }
  | { type: 'flower:transfer'; id: string; toCharacterId: CharacterId; flowerType: FlowerType }
  | { type: 'radio:sync'; state: Omit<RadioSyncState, 'updatedAt' | 'updatedBy'> }
  | { type: 'world:action'; id: string; action: WorldActionPayload }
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
  | { type: 'world:event'; event: WorldActionEvent }
  | { type: 'sync:digest'; dialogueCount: number; lastDialogueId: string | null; dialogueEpoch: number; radioUpdatedAt: number; worldUpdatedAt: number; lastWorldEventId?: string | null; slots: Record<CharacterId, boolean> };
