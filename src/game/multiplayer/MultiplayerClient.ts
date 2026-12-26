import type { CharacterId } from '../types';
import type { FlowerType } from '../world/flowers';
import type {
  ClientToServerMessage,
  ConnectionStatus,
  DialogueMessage,
  FlowerTransferEvent,
  RemotePlayerState,
  RoomSnapshot,
  ServerToClientMessage,
} from './types';

export interface MultiplayerCallbacks {
  onStatusChange?: (status: ConnectionStatus) => void;
  onRoomState?: (room: RoomSnapshot) => void;
  onSlotClaimed?: (characterId: CharacterId, room: RoomSnapshot) => void;
  onSlotRejected?: (characterId: CharacterId, reason: string, room: RoomSnapshot) => void;
  onRemotePlayerState?: (state: RemotePlayerState) => void;
  onRemotePlayerLeft?: (characterId: CharacterId) => void;
  onDialogueMessage?: (message: DialogueMessage) => void;
  onDialogueCleared?: () => void;
  onFlowerTransferred?: (transfer: FlowerTransferEvent) => void;
  onFlowerTransferRejected?: (id: string, reason: string) => void;
}

export function getInitialRoomId(): string {
  if (typeof window === 'undefined') return 'vila';
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room') ?? 'vila';
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
  return cleaned || 'vila';
}

export function buildRoomShareUrl(roomId: string): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  url.searchParams.set('room', roomId);
  return url.toString();
}

/**
 * Cliente WebSocket real para multiplayer (2 jogadores: Marcos e Noy) e diálogo sincronizado.
 * Suporta reconexão automática, validação server-side de slots e proteção contra duplicatas.
 */
export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private roomId = 'vila';
  private callbacks: MultiplayerCallbacks;
  private shouldReconnect = false;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private claimedCharacter: CharacterId | null = null;
  private lastSendAt = 0;
  private lastStateSignature = '';

  constructor(callbacks: MultiplayerCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public getRoomId(): string {
    return this.roomId;
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public connect(roomId?: string): void {
    this.roomId = (roomId ?? getInitialRoomId()).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'vila';
    this.shouldReconnect = true;
    this.clearReconnectTimer();
    this.openSocket();
  }

  public disconnect(): void {
    this.shouldReconnect = false;
    this.claimedCharacter = null;
    this.clearReconnectTimer();
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.onclose = null;
      sock.onerror = null;
      sock.onmessage = null;
      sock.onopen = null;
      if (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING) {
        sock.close();
      }
    }
    this.callbacks.onStatusChange?.('disconnected');
  }

  public claimSlot(
    characterId: CharacterId,
    initialState?: Omit<RemotePlayerState, 'characterId' | 'updatedAt'>,
  ): void {
    this.claimedCharacter = characterId;
    this.send({ type: 'slot:claim', characterId, initialState });
  }

  public releaseSlot(): void {
    this.claimedCharacter = null;
    this.lastStateSignature = '';
    this.send({ type: 'slot:release' });
  }

  public sendPlayerState(
    state: Omit<RemotePlayerState, 'characterId' | 'updatedAt'>,
  ): void {
    if (!this.isConnected() || !this.claimedCharacter) return;
    const now = performance.now();
    const signature = `${Math.round(state.x)}|${Math.round(state.y)}|${Math.round(state.z)}|${state.facing}|${state.animState}|${state.activeAction ?? ''}|${state.frameSrc}|${state.flipX ? 1 : 0}|${state.isSwimming ? 1 : 0}|${state.heldBouquet ?? ''}|${state.isSeated ? 1 : 0}`;
    // Throttle suave (~20Hz) ou envio imediato quando a pose/ação muda
    if (signature === this.lastStateSignature && now - this.lastSendAt < 180) {
      return;
    }
    if (now - this.lastSendAt < 45 && state.activeAction === null && Math.abs(state.vx) + Math.abs(state.vy) > 0) {
      return;
    }
    this.lastSendAt = now;
    this.lastStateSignature = signature;
    this.send({ type: 'player:state', state });
  }

  public sendDialogue(id: string, characterId: CharacterId, text: string): void {
    this.send({ type: 'dialogue:send', id, characterId, text });
  }

  public clearDialogue(): void {
    this.send({ type: 'dialogue:clear' });
  }

  public sendFlowerTransfer(
    id: string,
    toCharacterId: CharacterId,
    flowerType: FlowerType,
  ): void {
    this.send({ type: 'flower:transfer', id, toCharacterId, flowerType });
  }

  private openSocket(): void {
    if (typeof window === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws?room=${encodeURIComponent(this.roomId)}`;
    this.callbacks.onStatusChange?.('connecting');

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempt = 0;
        this.callbacks.onStatusChange?.('connected');
        // Se estava em uma partida antes de cair a conexão, tenta recuperar o mesmo personagem
        if (this.claimedCharacter) {
          this.send({ type: 'slot:claim', characterId: this.claimedCharacter });
        }
      };

      ws.onmessage = (event) => {
        let parsed: ServerToClientMessage;
        try {
          parsed = JSON.parse(String(event.data)) as ServerToClientMessage;
        } catch {
          return;
        }
        this.handleMessage(parsed);
      };

      ws.onclose = () => {
        this.ws = null;
        this.callbacks.onStatusChange?.('disconnected');
        if (this.shouldReconnect) {
          this.scheduleReconnect();
        }
      };

      ws.onerror = () => {
        // onclose cuidará da reconexão
      };
    } catch {
      this.callbacks.onStatusChange?.('disconnected');
      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    }
  }

  private handleMessage(msg: ServerToClientMessage): void {
    switch (msg.type) {
      case 'room:state':
        this.callbacks.onRoomState?.(msg.room);
        break;
      case 'slot:claimed':
        this.claimedCharacter = msg.characterId;
        this.callbacks.onSlotClaimed?.(msg.characterId, msg.room);
        break;
      case 'slot:rejected':
        if (this.claimedCharacter === msg.characterId) {
          this.claimedCharacter = null;
        }
        this.callbacks.onSlotRejected?.(msg.characterId, msg.reason, msg.room);
        break;
      case 'player:state':
        this.callbacks.onRemotePlayerState?.(msg.state);
        break;
      case 'player:left':
        this.callbacks.onRemotePlayerLeft?.(msg.characterId);
        break;
      case 'dialogue:message':
        this.callbacks.onDialogueMessage?.(msg.message);
        break;
      case 'dialogue:cleared':
        this.callbacks.onDialogueCleared?.();
        break;
      case 'flower:transferred':
        this.callbacks.onFlowerTransferred?.(msg.transfer);
        break;
      case 'flower:transfer_rejected':
        this.callbacks.onFlowerTransferRejected?.(msg.id, msg.reason);
        break;
    }
  }

  private send(msg: ClientToServerMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    const delay = Math.min(6000, 1000 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      if (this.shouldReconnect) {
        this.openSocket();
      }
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
