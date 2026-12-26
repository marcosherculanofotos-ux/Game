import type { CharacterId } from '../types';
import type {
  ClientToServerMessage,
  RemotePlayerState,
  RoomSnapshot,
  ServerToClientMessage,
} from './types';
import { getOrCreateClientId, sanitizeRoomId, type MultiplayerCallbacks } from './MultiplayerClient';

type LocalStatePayload = Omit<RemotePlayerState, 'characterId' | 'updatedAt'>;

/**
 * Transporte multiplayer instantâneo via servidor local/Node (WebSocket `/ws` + fallback HTTP `/api/mp/*`).
 * Usado automaticamente quando o backend Express responde JSON válido em `/api/room-status`.
 */
export class ServerRoomTransport {
  private roomId = 'vila';
  private clientId = getOrCreateClientId();
  private callbacks: MultiplayerCallbacks;
  private ws: WebSocket | null = null;
  private mode: 'connecting' | 'ws' | 'http' = 'connecting';
  private connected = false;
  private destroyed = false;
  private sessionSeq = 0;
  private claimedCharacter: CharacterId | null = null;
  private pendingClaim: { characterId: CharacterId; initialState?: LocalStatePayload } | null = null;
  private pendingLocalState: LocalStatePayload | null = null;
  private pollTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private pollInFlight = false;
  private lastSendAt = 0;
  private lastStateSignature = '';
  private lastDialogueEpoch = 0;
  private lastRadioUpdatedAt = 0;
  private lastKnownRemote: CharacterId | null = null;
  private seenTransferIds = new Set<string>();
  private seenWorldEventIds = new Set<string>();
  private pageUnloadBound = () => {
    this.sendLeaveBeacon();
  };

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public connect(roomId: string): void {
    this.roomId = sanitizeRoomId(roomId);
    this.clientId = getOrCreateClientId();
    this.destroyed = false;
    this.sessionSeq += 1;
    this.clearTimers();
    this.closeWs();
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.pageUnloadBound);
      window.removeEventListener('beforeunload', this.pageUnloadBound);
      window.addEventListener('pagehide', this.pageUnloadBound);
      window.addEventListener('beforeunload', this.pageUnloadBound);
    }
    this.callbacks.onStatusChange?.('connecting');
    this.openWebSocket(this.sessionSeq);
  }

  public disconnect(): void {
    this.sendLeaveBeacon();
    this.destroyed = true;
    this.sessionSeq += 1;
    this.connected = false;
    this.claimedCharacter = null;
    this.pendingClaim = null;
    this.pendingLocalState = null;
    this.lastKnownRemote = null;
    this.lastDialogueEpoch = 0;
    this.lastRadioUpdatedAt = 0;
    this.seenTransferIds.clear();
    this.seenWorldEventIds.clear();
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.pageUnloadBound);
      window.removeEventListener('beforeunload', this.pageUnloadBound);
    }
    this.clearTimers();
    this.closeWs();
  }

  public sendAction(msg: ClientToServerMessage): void {
    if (msg.type === 'slot:claim') {
      this.claimedCharacter = msg.characterId;
      if (msg.initialState) {
        this.pendingLocalState = msg.initialState;
      }
      if (!this.connected) {
        this.pendingClaim = { characterId: msg.characterId, initialState: msg.initialState };
        return;
      }
      this.pendingClaim = null;
    } else if (msg.type === 'slot:release') {
      this.claimedCharacter = null;
      this.pendingClaim = null;
      this.pendingLocalState = null;
      this.lastStateSignature = '';
    }

    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(msg));
        return;
      } catch {
        // Fallback para HTTP abaixo
      }
    }

    void this.postHttpAction(msg);
  }

  public sendPlayerState(state: LocalStatePayload, immediate = false): void {
    if (!this.claimedCharacter) return;
    this.pendingLocalState = state;
    if (!this.connected) return;
    if (this.mode !== 'ws' || this.ws?.readyState !== WebSocket.OPEN) {
      if (immediate) {
        void this.syncHttp(this.sessionSeq);
      }
      return;
    }

    const now = performance.now();
    const signature = `${state.scene ?? 'village'}|${Math.round(state.x)}|${Math.round(state.y)}|${Math.round(state.z)}|${state.facing}|${state.animState}|${state.activeAction ?? ''}|${state.frameSrc}|${state.flipX ? 1 : 0}|${state.isSwimming ? 1 : 0}|${state.heldBouquet ?? ''}|${state.isSeated ? 1 : 0}`;
    if (!immediate && signature === this.lastStateSignature && now - this.lastSendAt < 450) {
      return;
    }
    if (
      !immediate &&
      now - this.lastSendAt < 45 &&
      state.activeAction === null &&
      Math.abs(state.vx) + Math.abs(state.vy) > 0
    ) {
      return;
    }
    this.lastSendAt = now;
    this.lastStateSignature = signature;

    try {
      this.ws.send(JSON.stringify({ type: 'player:state', state }));
    } catch {
      // Sem ação
    }
  }

  private openWebSocket(seq: number): void {
    if (this.destroyed || seq !== this.sessionSeq) return;
    if (typeof window === 'undefined' || !('WebSocket' in window)) {
      this.startHttpMode(seq);
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws?room=${encodeURIComponent(this.roomId)}&clientId=${encodeURIComponent(this.clientId)}`;

    let opened = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      this.startHttpMode(seq);
      return;
    }
    this.ws = ws;

    const openTimer = window.setTimeout(() => {
      if (this.destroyed || seq !== this.sessionSeq || opened) return;
      this.closeWs();
      this.startHttpMode(seq);
    }, 2500);

    ws.onopen = () => {
      window.clearTimeout(openTimer);
      if (this.destroyed || seq !== this.sessionSeq) {
        ws.close();
        return;
      }
      opened = true;
      this.mode = 'ws';
      this.connected = true;
      this.stopPolling();
      this.callbacks.onStatusChange?.('connected');
      this.flushClaim();
    };

    ws.onmessage = (event) => {
      if (this.destroyed || seq !== this.sessionSeq) return;
      try {
        const msg = JSON.parse(String(event.data)) as ServerToClientMessage;
        this.deliverServerMessage(msg);
      } catch {
        // Ignora pacote malformado
      }
    };

    ws.onclose = () => {
      window.clearTimeout(openTimer);
      if (this.destroyed || seq !== this.sessionSeq) return;
      this.ws = null;
      if (opened) {
        this.connected = false;
        this.callbacks.onStatusChange?.('connecting');
        this.startHttpMode(seq);
      } else {
        this.startHttpMode(seq);
      }
    };

    ws.onerror = () => {
      window.clearTimeout(openTimer);
      if (this.destroyed || seq !== this.sessionSeq) return;
      if (!opened) {
        this.closeWs();
        this.startHttpMode(seq);
      }
    };
  }

  private startHttpMode(seq: number): void {
    if (this.destroyed || seq !== this.sessionSeq) return;
    this.mode = 'http';
    this.stopPolling();
    void this.syncHttp(seq);
    this.pollTimer = window.setInterval(() => {
      void this.syncHttp(seq);
    }, 120);
  }

  private async syncHttp(seq: number): Promise<void> {
    if (this.destroyed || seq !== this.sessionSeq || this.pollInFlight) return;
    this.pollInFlight = true;
    try {
      const res = await fetch('/api/mp/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: this.roomId,
          clientId: this.clientId,
          state: this.claimedCharacter ? this.pendingLocalState : null,
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; room?: RoomSnapshot };
      if (this.destroyed || seq !== this.sessionSeq || !data.room) return;
      if (!this.connected) {
        this.connected = true;
        this.callbacks.onStatusChange?.('connected');
        this.flushClaim();
      }
      this.applyHttpRoomSnapshot(data.room);
    } catch {
      // Silencioso — próximo ciclo tenta novamente
    } finally {
      this.pollInFlight = false;
    }
  }

  private async postHttpAction(msg: ClientToServerMessage): Promise<void> {
    try {
      const res = await fetch('/api/mp/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: this.roomId,
          clientId: this.clientId,
          action: msg,
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        reply?: ServerToClientMessage | null;
        room?: RoomSnapshot;
      };
      if (this.destroyed) return;
      if (data.reply) {
        this.deliverServerMessage(data.reply);
      }
      if (data.room) {
        this.applyHttpRoomSnapshot(data.room);
      }
    } catch {
      // Próximo sync recupera o estado
    }
  }

  private applyHttpRoomSnapshot(room: RoomSnapshot): void {
    if (
      typeof room.dialogueEpoch === 'number' &&
      room.dialogueEpoch > this.lastDialogueEpoch
    ) {
      this.lastDialogueEpoch = room.dialogueEpoch;
      this.callbacks.onDialogueCleared?.();
    }

    if (room.radioState && room.radioState.updatedAt > this.lastRadioUpdatedAt) {
      this.lastRadioUpdatedAt = room.radioState.updatedAt;
      this.callbacks.onRadioState?.(room.radioState);
    }

    if (Array.isArray(room.recentTransfers)) {
      for (const transfer of room.recentTransfers) {
        if (!this.seenTransferIds.has(transfer.id)) {
          this.seenTransferIds.add(transfer.id);
          if (this.seenTransferIds.size > 300) {
            this.seenTransferIds.clear();
          }
          this.callbacks.onFlowerTransferred?.(transfer);
        }
      }
    }

    const myCharId = room.assignedSlot ?? this.claimedCharacter;
    if (Array.isArray(room.recentWorldEvents)) {
      for (const ev of room.recentWorldEvents) {
        if (this.seenWorldEventIds.has(ev.id)) continue;
        this.seenWorldEventIds.add(ev.id);
        if (this.seenWorldEventIds.size > 400) {
          this.seenWorldEventIds.clear();
        }
        if (myCharId && ev.byCharacterId === myCharId) continue;
        this.callbacks.onWorldEvent?.(ev);
      }
    }

    const myId = room.assignedSlot ?? this.claimedCharacter;
    if (myId) {
      const other: CharacterId = myId === 'marcos' ? 'noy' : 'marcos';
      const otherState = room.players[other];
      if (room.slots[other] && otherState) {
        this.lastKnownRemote = other;
        this.callbacks.onRemotePlayerState?.(otherState);
      } else if (!room.slots[other] && this.lastKnownRemote === other) {
        this.lastKnownRemote = null;
        this.callbacks.onRemotePlayerLeft?.(other);
      }
    }

    this.callbacks.onRoomState?.(room);
  }

  private flushClaim(): void {
    if (this.pendingClaim) {
      const claim = this.pendingClaim;
      this.pendingClaim = null;
      this.sendAction({
        type: 'slot:claim',
        characterId: claim.characterId,
        initialState: claim.initialState,
      });
    } else if (this.claimedCharacter) {
      this.sendAction({
        type: 'slot:claim',
        characterId: this.claimedCharacter,
        initialState: this.pendingLocalState ?? undefined,
      });
    }
  }

  private deliverServerMessage(msg: ServerToClientMessage): void {
    switch (msg.type) {
      case 'room:state':
        if (typeof msg.room.dialogueEpoch === 'number') {
          this.lastDialogueEpoch = msg.room.dialogueEpoch;
        }
        if (msg.room.radioState && msg.room.radioState.updatedAt > this.lastRadioUpdatedAt) {
          this.lastRadioUpdatedAt = msg.room.radioState.updatedAt;
        }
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
        this.lastKnownRemote = msg.state.characterId;
        this.callbacks.onRemotePlayerState?.(msg.state);
        break;
      case 'player:left':
        if (this.lastKnownRemote === msg.characterId) {
          this.lastKnownRemote = null;
        }
        this.callbacks.onRemotePlayerLeft?.(msg.characterId);
        break;
      case 'dialogue:message':
        this.callbacks.onDialogueMessage?.(msg.message);
        break;
      case 'dialogue:cleared':
        this.callbacks.onDialogueCleared?.();
        break;
      case 'flower:transferred':
        this.seenTransferIds.add(msg.transfer.id);
        this.callbacks.onFlowerTransferred?.(msg.transfer);
        break;
      case 'flower:transfer_rejected':
        this.callbacks.onFlowerTransferRejected?.(msg.id, msg.reason);
        break;
      case 'radio:state':
        if (msg.state.updatedAt > this.lastRadioUpdatedAt) {
          this.lastRadioUpdatedAt = msg.state.updatedAt;
        }
        this.callbacks.onRadioState?.(msg.state);
        break;
      case 'world:event':
        this.seenWorldEventIds.add(msg.event.id);
        this.callbacks.onWorldEvent?.(msg.event);
        break;
      case 'sync:digest':
        break;
    }
  }

  private sendLeaveBeacon(): void {
    if (typeof navigator === 'undefined' || !navigator.sendBeacon) return;
    try {
      const payload = JSON.stringify({ roomId: this.roomId, clientId: this.clientId });
      navigator.sendBeacon('/api/mp/leave', payload);
    } catch {
      // Sem ação
    }
  }

  private closeWs(): void {
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
      try {
        socket.close();
      } catch {
        // Sem ação
      }
    }
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private clearTimers(): void {
    this.stopPolling();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
