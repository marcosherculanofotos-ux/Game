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

function createClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `mp_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `mp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

type LocalStatePayload = Omit<RemotePlayerState, 'characterId' | 'updatedAt'>;

/**
 * Cliente multiplayer em tempo real com transporte duplo:
 * - Primário: WebSocket (/ws)
 * - Fallback automático: HTTP Sync (/api/mp/sync + /api/mp/action)
 *
 * Ambos compartilham exatamente o mesmo estado autoritativo das salas no servidor,
 * garantindo que dois jogadores (PC ou celular, link dev ou link compartilhado)
 * consigam jogar, interagir, trocar flores e conversar sem ficar presos em "Reconectando...".
 */
export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private roomId = 'vila';
  private clientId = createClientId();
  private callbacks: MultiplayerCallbacks;
  private shouldReconnect = false;
  private transport: 'none' | 'ws' | 'http' = 'none';
  private httpConnected = false;
  private wsConnectTimer: number | null = null;
  private httpPollTimer: number | null = null;
  private httpSyncInFlight = false;
  private httpFailures = 0;
  private claimedCharacter: CharacterId | null = null;
  private lastSendAt = 0;
  private lastStateSignature = '';
  private pendingLocalState: LocalStatePayload | null = null;
  private hasInitialHttpSnapshot = false;
  private seenDialogueIds = new Set<string>();
  private seenTransferIds = new Set<string>();
  private lastDialogueEpoch = 0;
  private lastRemotePresent: CharacterId | null = null;
  private sessionSeq = 0;
  private pageHideBound = () => this.sendLeaveBeacon();

  constructor(callbacks: MultiplayerCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public getRoomId(): string {
    return this.roomId;
  }

  public isConnected(): boolean {
    if (this.transport === 'ws') {
      return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
    }
    if (this.transport === 'http') {
      return this.httpConnected;
    }
    return false;
  }

  public connect(roomId?: string): void {
    this.roomId =
      (roomId ?? getInitialRoomId()).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) ||
      'vila';
    this.sessionSeq += 1;
    this.shouldReconnect = true;
    this.resetSyncTracking();
    this.clearTimers();
    this.closeSocket();

    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.pageHideBound);
      window.addEventListener('pagehide', this.pageHideBound);
    }

    this.callbacks.onStatusChange?.('connecting');
    this.tryWebSocket(this.sessionSeq);
  }

  public disconnect(): void {
    const hadHttp = this.transport === 'http' && this.httpConnected;
    this.sessionSeq += 1;
    this.shouldReconnect = false;
    this.transport = 'none';
    this.httpConnected = false;
    this.claimedCharacter = null;
    this.pendingLocalState = null;
    this.clearTimers();
    this.closeSocket();

    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.pageHideBound);
    }

    if (hadHttp) {
      this.sendLeaveBeacon();
    }

    this.resetSyncTracking();
    this.callbacks.onStatusChange?.('disconnected');
  }

  public claimSlot(
    characterId: CharacterId,
    initialState?: LocalStatePayload,
  ): void {
    this.claimedCharacter = characterId;
    if (initialState) {
      this.pendingLocalState = initialState;
    }
    this.send({ type: 'slot:claim', characterId, initialState });
  }

  public releaseSlot(): void {
    this.claimedCharacter = null;
    this.lastStateSignature = '';
    this.pendingLocalState = null;
    this.send({ type: 'slot:release' });
  }

  public sendPlayerState(state: LocalStatePayload): void {
    if (!this.isConnected() || !this.claimedCharacter) return;
    this.pendingLocalState = state;

    if (this.transport === 'http') {
      // No modo HTTP o loop adaptativo (~140ms) envia sempre o estado mais recente
      return;
    }

    const now = performance.now();
    const signature = `${Math.round(state.x)}|${Math.round(state.y)}|${Math.round(state.z)}|${state.facing}|${state.animState}|${state.activeAction ?? ''}|${state.frameSrc}|${state.flipX ? 1 : 0}|${state.isSwimming ? 1 : 0}|${state.heldBouquet ?? ''}|${state.isSeated ? 1 : 0}`;
    if (signature === this.lastStateSignature && now - this.lastSendAt < 180) {
      return;
    }
    if (
      now - this.lastSendAt < 45 &&
      state.activeAction === null &&
      Math.abs(state.vx) + Math.abs(state.vy) > 0
    ) {
      return;
    }
    this.lastSendAt = now;
    this.lastStateSignature = signature;
    this.send({ type: 'player:state', state });
  }

  public sendDialogue(id: string, characterId: CharacterId, text: string): void {
    this.seenDialogueIds.add(id);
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

  private resetSyncTracking(): void {
    this.hasInitialHttpSnapshot = false;
    this.seenDialogueIds.clear();
    this.seenTransferIds.clear();
    this.lastDialogueEpoch = 0;
    this.lastRemotePresent = null;
    this.httpFailures = 0;
    this.httpSyncInFlight = false;
  }

  private tryWebSocket(seq: number): void {
    if (typeof window === 'undefined') return;
    if (!this.shouldReconnect || seq !== this.sessionSeq) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws?room=${encodeURIComponent(this.roomId)}&clientId=${encodeURIComponent(this.clientId)}`;

    let settled = false;
    const fallbackToHttp = () => {
      if (settled || seq !== this.sessionSeq || !this.shouldReconnect) return;
      settled = true;
      this.clearWsTimer();
      this.closeSocket();
      this.startHttpTransport(seq);
    };

    // Se o proxy/rede bloquear WebSocket, muda para HTTP em até 1.5s automaticamente
    this.wsConnectTimer = window.setTimeout(fallbackToHttp, 1500);

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      this.transport = 'ws';

      ws.onopen = () => {
        if (seq !== this.sessionSeq || !this.shouldReconnect) {
          ws.close();
          return;
        }
        settled = true;
        this.clearWsTimer();
        this.httpConnected = false;
        this.callbacks.onStatusChange?.('connected');
        if (this.claimedCharacter) {
          this.send({
            type: 'slot:claim',
            characterId: this.claimedCharacter,
            initialState: this.pendingLocalState ?? undefined,
          });
        }
      };

      ws.onmessage = (event) => {
        if (seq !== this.sessionSeq) return;
        let parsed: ServerToClientMessage;
        try {
          parsed = JSON.parse(String(event.data)) as ServerToClientMessage;
        } catch {
          return;
        }
        this.handleServerMessage(parsed);
      };

      ws.onclose = () => {
        if (seq !== this.sessionSeq) return;
        this.ws = null;
        if (!settled) {
          fallbackToHttp();
          return;
        }
        // Se WS abriu antes e caiu depois, troca suavemente para HTTP sync
        if (this.shouldReconnect) {
          this.startHttpTransport(seq);
        } else {
          this.callbacks.onStatusChange?.('disconnected');
        }
      };

      ws.onerror = () => {
        if (seq !== this.sessionSeq) return;
        if (!settled) {
          fallbackToHttp();
        }
      };
    } catch {
      fallbackToHttp();
    }
  }

  private startHttpTransport(seq: number): void {
    if (!this.shouldReconnect || seq !== this.sessionSeq) return;
    this.transport = 'http';
    this.clearHttpTimer();
    void this.runHttpSync(seq);
  }

  private scheduleNextHttpSync(seq: number): void {
    this.clearHttpTimer();
    if (!this.shouldReconnect || this.transport !== 'http' || seq !== this.sessionSeq) {
      return;
    }
    const hidden = typeof document !== 'undefined' && document.hidden;
    const delay =
      this.httpFailures > 0
        ? Math.min(2500, 450 * this.httpFailures)
        : hidden
          ? 650
          : this.claimedCharacter
            ? 140
            : 850;
    this.httpPollTimer = window.setTimeout(() => {
      void this.runHttpSync(seq);
    }, delay);
  }

  private async runHttpSync(seq: number): Promise<void> {
    if (!this.shouldReconnect || this.transport !== 'http' || seq !== this.sessionSeq) {
      return;
    }
    if (this.httpSyncInFlight) {
      this.scheduleNextHttpSync(seq);
      return;
    }

    this.httpSyncInFlight = true;
    try {
      const response = await fetch('/api/mp/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          roomId: this.roomId,
          clientId: this.clientId,
          state: this.claimedCharacter ? this.pendingLocalState : undefined,
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as { ok?: boolean; room?: RoomSnapshot };
      if (!this.shouldReconnect || this.transport !== 'http' || seq !== this.sessionSeq) {
        return;
      }

      this.httpFailures = 0;
      if (!this.httpConnected) {
        this.httpConnected = true;
        this.callbacks.onStatusChange?.('connected');
        // Se estava em partida antes da queda, recupera automaticamente o slot
        if (this.claimedCharacter && data.room && !data.room.assignedSlot) {
          void this.sendHttpAction({
            type: 'slot:claim',
            characterId: this.claimedCharacter,
            initialState: this.pendingLocalState ?? undefined,
          });
        }
      }

      if (data.room) {
        this.applyHttpRoomSnapshot(data.room);
      }
    } catch {
      if (!this.shouldReconnect || this.transport !== 'http' || seq !== this.sessionSeq) {
        return;
      }
      this.httpFailures += 1;
      if (this.httpFailures >= 3 && this.httpConnected) {
        this.httpConnected = false;
        this.callbacks.onStatusChange?.('connecting');
      }
    } finally {
      this.httpSyncInFlight = false;
      this.scheduleNextHttpSync(seq);
    }
  }

  private async sendHttpAction(action: ClientToServerMessage): Promise<void> {
    const seq = this.sessionSeq;
    try {
      const response = await fetch('/api/mp/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          roomId: this.roomId,
          clientId: this.clientId,
          action,
        }),
      });
      if (!response.ok) return;
      const data = (await response.json()) as {
        ok?: boolean;
        reply?: ServerToClientMessage | null;
        room?: RoomSnapshot;
      };
      if (!this.shouldReconnect || seq !== this.sessionSeq) return;

      if (!this.httpConnected) {
        this.httpConnected = true;
        this.callbacks.onStatusChange?.('connected');
      }
      if (data.reply) {
        this.handleServerMessage(data.reply);
      }
      if (data.room) {
        this.applyHttpRoomSnapshot(data.room);
      }
    } catch {
      // Próximo sync mantém o estado atualizado
    }
  }

  private applyHttpRoomSnapshot(room: RoomSnapshot): void {
    const epoch = typeof room.dialogueEpoch === 'number' ? room.dialogueEpoch : 0;
    const history = Array.isArray(room.dialogueHistory) ? room.dialogueHistory : [];
    const transfers = Array.isArray(room.recentTransfers) ? room.recentTransfers : [];

    if (!this.hasInitialHttpSnapshot) {
      this.hasInitialHttpSnapshot = true;
      this.lastDialogueEpoch = epoch;
      for (const m of history) {
        this.seenDialogueIds.add(m.id);
      }
      for (const t of transfers) {
        this.seenTransferIds.add(t.id);
      }
      this.callbacks.onRoomState?.(room);
      return;
    }

    if (epoch > this.lastDialogueEpoch) {
      this.lastDialogueEpoch = epoch;
      this.seenDialogueIds.clear();
      this.callbacks.onDialogueCleared?.();
    }

    // Novas mensagens recebidas disparam o balão animado antes do syncRoomSnapshot deduplicar
    for (const msg of history) {
      if (!this.seenDialogueIds.has(msg.id)) {
        this.seenDialogueIds.add(msg.id);
        this.callbacks.onDialogueMessage?.(msg);
      }
    }

    // Transferências de buquê recebidas em tempo real
    for (const tr of transfers) {
      if (!this.seenTransferIds.has(tr.id)) {
        this.seenTransferIds.add(tr.id);
        this.callbacks.onFlowerTransferred?.(tr);
      }
    }

    this.callbacks.onRoomState?.(room);

    // Atualiza jogador remoto se estivermos em partida
    const mySlot = this.claimedCharacter ?? room.assignedSlot;
    if (mySlot) {
      const other: CharacterId = mySlot === 'marcos' ? 'noy' : 'marcos';
      const otherState = room.players[other];
      if (otherState && room.slots[other]) {
        this.lastRemotePresent = other;
        this.callbacks.onRemotePlayerState?.(otherState);
      } else if (!room.slots[other] && this.lastRemotePresent === other) {
        this.lastRemotePresent = null;
        this.callbacks.onRemotePlayerLeft?.(other);
      }
    }
  }

  private handleServerMessage(msg: ServerToClientMessage): void {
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
        this.seenDialogueIds.add(msg.message.id);
        this.callbacks.onDialogueMessage?.(msg.message);
        break;
      case 'dialogue:cleared':
        this.seenDialogueIds.clear();
        this.callbacks.onDialogueCleared?.();
        break;
      case 'flower:transferred':
        this.seenTransferIds.add(msg.transfer.id);
        this.callbacks.onFlowerTransferred?.(msg.transfer);
        break;
      case 'flower:transfer_rejected':
        this.callbacks.onFlowerTransferRejected?.(msg.id, msg.reason);
        break;
    }
  }

  private send(msg: ClientToServerMessage): void {
    if (this.transport === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return;
    }
    if (this.transport === 'http') {
      void this.sendHttpAction(msg);
    }
  }

  private sendLeaveBeacon(): void {
    if (typeof navigator === 'undefined' || !navigator.sendBeacon) return;
    try {
      const payload = JSON.stringify({
        roomId: this.roomId,
        clientId: this.clientId,
      });
      navigator.sendBeacon('/api/mp/leave', new Blob([payload], { type: 'text/plain' }));
    } catch {
      // Sem ação
    }
  }

  private closeSocket(): void {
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
  }

  private clearWsTimer(): void {
    if (this.wsConnectTimer !== null) {
      window.clearTimeout(this.wsConnectTimer);
      this.wsConnectTimer = null;
    }
  }

  private clearHttpTimer(): void {
    if (this.httpPollTimer !== null) {
      window.clearTimeout(this.httpPollTimer);
      this.httpPollTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearWsTimer();
    this.clearHttpTimer();
  }
}
