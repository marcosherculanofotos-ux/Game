import type { CharacterId } from '../types';
import type { FlowerType } from '../world/flowers';
import type {
  ConnectionStatus,
  DialogueMessage,
  FlowerTransferEvent,
  RadioSyncState,
  RemotePlayerState,
  RoomSnapshot,
} from './types';
import { PeerRoomTransport } from './PeerRoomTransport';

export interface MultiplayerCallbacks {
  onStatusChange?: (status: ConnectionStatus) => void;
  onError?: (message: string) => void;
  onRoomState?: (room: RoomSnapshot) => void;
  onSlotClaimed?: (characterId: CharacterId, room: RoomSnapshot) => void;
  onSlotRejected?: (characterId: CharacterId, reason: string, room: RoomSnapshot) => void;
  onRemotePlayerState?: (state: RemotePlayerState) => void;
  onRemotePlayerLeft?: (characterId: CharacterId) => void;
  onDialogueMessage?: (message: DialogueMessage) => void;
  onDialogueCleared?: () => void;
  onFlowerTransferred?: (transfer: FlowerTransferEvent) => void;
  onFlowerTransferRejected?: (id: string, reason: string) => void;
  onRadioState?: (state: RadioSyncState) => void;
}

export function sanitizeRoomId(raw: string | null | undefined): string {
  const cleaned = (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned || 'vila';
}

export function getInitialRoomId(): string {
  if (typeof window === 'undefined') return 'vila';
  const params = new URLSearchParams(window.location.search);
  return sanitizeRoomId(params.get('room'));
}

export function buildRoomShareUrl(roomId: string): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  url.searchParams.set('room', sanitizeRoomId(roomId));
  return url.toString();
}

type LocalStatePayload = Omit<RemotePlayerState, 'characterId' | 'updatedAt'>;

/**
 * Cliente multiplayer simples e unificado (WebRTC P2P via PeerJS).
 * Funciona de forma idêntica em qualquer hospedagem estática (Vercel, GitHub Pages,
 * AI Studio preview, celular e computador) — sem precisar de Firebase nem servidor backend.
 * Um jogador cria a sala pelo nome, copia o link (?room=...) e o outro entra na mesma cena.
 */
export class MultiplayerClient {
  private roomId = 'vila';
  private callbacks: MultiplayerCallbacks;
  private peer: PeerRoomTransport | null = null;

  constructor(callbacks: MultiplayerCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public getRoomId(): string {
    return this.roomId;
  }

  public isConnected(): boolean {
    return this.peer?.isConnected() ?? false;
  }

  public connect(roomId?: string): void {
    this.roomId = sanitizeRoomId(roomId ?? getInitialRoomId());
    this.peer?.disconnect();
    const transport = new PeerRoomTransport(this.callbacks);
    this.peer = transport;
    transport.connect(this.roomId);
  }

  public disconnect(): void {
    this.peer?.disconnect();
    this.peer = null;
    this.callbacks.onStatusChange?.('disconnected');
  }

  public claimSlot(
    characterId: CharacterId,
    initialState?: LocalStatePayload,
  ): void {
    this.peer?.sendAction({ type: 'slot:claim', characterId, initialState });
  }

  public releaseSlot(): void {
    this.peer?.sendAction({ type: 'slot:release' });
  }

  public sendPlayerState(state: LocalStatePayload): void {
    this.peer?.sendPlayerState(state);
  }

  public sendDialogue(id: string, characterId: CharacterId, text: string): void {
    this.peer?.sendAction({ type: 'dialogue:send', id, characterId, text });
  }

  public clearDialogue(): void {
    this.peer?.sendAction({ type: 'dialogue:clear' });
  }

  public sendFlowerTransfer(
    id: string,
    toCharacterId: CharacterId,
    flowerType: FlowerType,
  ): void {
    this.peer?.sendAction({ type: 'flower:transfer', id, toCharacterId, flowerType });
  }

  public sendRadioState(
    state: Omit<RadioSyncState, 'updatedAt' | 'updatedBy'>,
  ): void {
    this.peer?.sendAction({ type: 'radio:sync', state });
  }
}
