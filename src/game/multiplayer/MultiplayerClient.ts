import type { CharacterId } from '../types';
import type { FlowerType } from '../world/flowers';
import type {
  ClientToServerMessage,
  ConnectionStatus,
  DialogueMessage,
  FlowerTransferEvent,
  RadioSyncState,
  RemotePlayerState,
  RoomSnapshot,
  WorldActionEvent,
  WorldActionPayload,
} from './types';
import { RelayRoomTransport } from './RelayRoomTransport';
import { ServerRoomTransport } from './ServerRoomTransport';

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
  onWorldEvent?: (event: WorldActionEvent) => void;
}

const CLIENT_ID_STORAGE_KEY = 'nmv_mp_client_id';

export function getOrCreateClientId(): string {
  if (typeof window === 'undefined') {
    return `cli_${Math.random().toString(36).slice(2, 10)}`;
  }
  try {
    const existing = window.sessionStorage.getItem(CLIENT_ID_STORAGE_KEY);
    if (existing && existing.length >= 6) return existing;
    const created = `cli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    window.sessionStorage.setItem(CLIENT_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return `cli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }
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

interface ActiveTransport {
  isConnected(): boolean;
  connect(roomId: string): void;
  disconnect(): void;
  sendAction(msg: ClientToServerMessage): void;
  sendPlayerState(state: LocalStatePayload, immediate?: boolean): void;
}

let cachedBackendAvailability: boolean | null = null;

async function detectRoomBackend(roomId: string): Promise<boolean> {
  if (cachedBackendAvailability !== null) return cachedBackendAvailability;
  if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 1100);
  try {
    const res = await fetch(`/api/room-status?room=${encodeURIComponent(roomId)}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      if (res.status === 404 || res.status === 405) {
        cachedBackendAvailability = false;
      }
      return false;
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      cachedBackendAvailability = false;
      return false;
    }
    const data = (await res.json()) as { roomId?: unknown };
    const available = typeof data?.roomId === 'string';
    cachedBackendAvailability = available;
    return available;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/**
 * Cliente multiplayer híbrido e automático:
 * - Em ambientes com servidor Express (`/api/room-status` retornando JSON, ex: preview/Node),
 *   usa WebSocket (`/ws`) com fallback HTTP (`/api/mp/sync`) — conexão imediata e sem falhas de NAT.
 * - Em hospedagens estáticas sem servidor (ex: Vercel `https://calfarm3.vercel.app/`),
 *   usa RelayRoomTransport via WebSocket TLS (MQTT 3.1.1 com EMQX/HiveMQ e Last Will automático) —
 *   zero erros de NAT/4G, zero trava de sala ocupada e sincronia em tempo real.
 */
export class MultiplayerClient {
  private roomId = 'vila';
  private callbacks: MultiplayerCallbacks;
  private transport: ActiveTransport | null = null;
  private connectSeq = 0;
  private destroyed = false;
  private pendingActions: ClientToServerMessage[] = [];
  private pendingClaim: { characterId: CharacterId; initialState?: LocalStatePayload } | null = null;

  constructor(callbacks: MultiplayerCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public getRoomId(): string {
    return this.roomId;
  }

  public isConnected(): boolean {
    return this.transport?.isConnected() ?? false;
  }

  public connect(roomId?: string): void {
    this.roomId = sanitizeRoomId(roomId ?? getInitialRoomId());
    this.destroyed = false;
    this.connectSeq += 1;
    const seq = this.connectSeq;
    this.transport?.disconnect();
    this.transport = null;
    this.callbacks.onStatusChange?.('connecting');

    void detectRoomBackend(this.roomId).then((hasBackend) => {
      if (this.destroyed || seq !== this.connectSeq) return;
      const transport: ActiveTransport = hasBackend
        ? new ServerRoomTransport(this.callbacks)
        : new RelayRoomTransport(this.callbacks);
      this.transport = transport;
      transport.connect(this.roomId);

      if (this.pendingClaim) {
        const claim = this.pendingClaim;
        this.pendingClaim = null;
        transport.sendAction({
          type: 'slot:claim',
          characterId: claim.characterId,
          initialState: claim.initialState,
        });
      }
      if (this.pendingActions.length > 0) {
        const queued = [...this.pendingActions];
        this.pendingActions = [];
        for (const msg of queued) {
          transport.sendAction(msg);
        }
      }
    });
  }

  public disconnect(): void {
    this.destroyed = true;
    this.connectSeq += 1;
    this.pendingClaim = null;
    this.pendingActions = [];
    this.transport?.disconnect();
    this.transport = null;
    this.callbacks.onStatusChange?.('disconnected');
  }

  public claimSlot(
    characterId: CharacterId,
    initialState?: LocalStatePayload,
  ): void {
    if (!this.transport) {
      this.pendingClaim = { characterId, initialState };
      return;
    }
    this.transport.sendAction({ type: 'slot:claim', characterId, initialState });
  }

  public releaseSlot(): void {
    this.pendingClaim = null;
    this.transport?.sendAction({ type: 'slot:release' });
  }

  public sendSelectingSlot(characterId: CharacterId | null): void {
    this.sendOrQueue({ type: 'slot:selecting', characterId });
  }

  public sendPlayerState(state: LocalStatePayload, immediate = false): void {
    this.transport?.sendPlayerState(state, immediate);
  }

  public sendDialogue(id: string, characterId: CharacterId, text: string): void {
    this.sendOrQueue({ type: 'dialogue:send', id, characterId, text });
  }

  public clearDialogue(): void {
    this.sendOrQueue({ type: 'dialogue:clear' });
  }

  public sendFlowerTransfer(
    id: string,
    toCharacterId: CharacterId,
    flowerType: FlowerType,
  ): void {
    this.sendOrQueue({ type: 'flower:transfer', id, toCharacterId, flowerType });
  }

  public sendRadioState(
    state: Omit<RadioSyncState, 'updatedAt' | 'updatedBy'>,
  ): void {
    this.sendOrQueue({ type: 'radio:sync', state });
  }

  public sendWorldAction(action: WorldActionPayload): void {
    const id = `wld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    this.sendOrQueue({ type: 'world:action', id, action });
  }

  private sendOrQueue(msg: ClientToServerMessage): void {
    if (this.transport) {
      this.transport.sendAction(msg);
      return;
    }
    if (msg.type === 'radio:sync') {
      this.pendingActions = this.pendingActions.filter((q) => q.type !== 'radio:sync');
    }
    this.pendingActions.push(msg);
    if (this.pendingActions.length > 30) {
      this.pendingActions.shift();
    }
  }
}
