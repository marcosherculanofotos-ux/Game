import Peer, { type DataConnection } from 'peerjs';
import type { CharacterId } from '../types';
import type { FlowerType } from '../world/flowers';
import type {
  ClientToServerMessage,
  DialogueMessage,
  FlowerTransferEvent,
  RadioSyncState,
  RemotePlayerState,
  RoomSnapshot,
  ServerToClientMessage,
  SharedWorldState,
  WorldActionEvent,
  WorldActionPayload,
} from './types';
import { getOrCreateClientId, sanitizeRoomId, type MultiplayerCallbacks } from './MultiplayerClient';

const PEER_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.services.mozilla.com:3478' },
];

const MAX_DIALOGUE_HISTORY = 200;
const MAX_DIALOGUE_LENGTH = 240;
const WORLD_EVENT_TTL_MS = 30_000;
const MAX_RECENT_WORLD_EVENTS = 40;
const DISCONNECT_GRACE_MS = 5000;
const STATUS_FLAP_GRACE_MS = 1800;
const GUEST_CONNECT_TIMEOUT_MS = 7500;
const MAX_GUEST_CONN_RETRIES = 2;
const VALID_CHARACTERS = new Set<CharacterId>(['marcos', 'noy']);

type LocalStatePayload = Omit<RemotePlayerState, 'characterId' | 'updatedAt'>;

type WireEnvelope =
  | ClientToServerMessage
  | { type: 'ping' }
  | { type: 'pong' };

interface HostPeerSlot {
  key: string;
  clientId: string;
  conn: DataConnection | null; // null = o próprio Host local
  characterId: CharacterId | null;
  createdAt: number;
  lastSeenAt: number;
  leaveTimer: number | null;
}

function buildHostPeerId(roomId: string, slotSuffix: string): string {
  return `nmv-v2-room-${sanitizeRoomId(roomId)}${slotSuffix}`;
}

/**
 * Transporte multiplayer P2P via WebRTC (PeerJS).
 * Funciona em hospedagens estáticas como Vercel (https://noymarcos.vercel.app/)
 * sem precisar de servidor backend nem Firebase.
 *
 * Correções anti-flicker, anti-loop e entrega garantida:
 * - Identidade estável por aba (`clientId`) para reconexões não derrubarem o slot nem piscarem.
 * - Tolerância de 4,5s antes de remover o outro jogador em oscilações rápidas.
 * - Timeout de abertura tanto no Host quanto no Guest + fallback automático para sala `-2` se o ID anterior ficou preso no servidor PeerJS.
 * - Fila de saída com confirmação (`dialogue:message` ecoado) + digest periódico para chat e rádio nunca se perderem.
 */
export class PeerRoomTransport {
  private roomId = 'vila';
  private clientId = getOrCreateClientId();
  private callbacks: MultiplayerCallbacks;
  private peer: Peer | null = null;
  private guestConn: DataConnection | null = null;
  private isHost = false;
  private connected = false;
  private destroyed = false;
  private sessionSeq = 0;
  private guestConnRetries = 0;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private connectTimeoutTimer: number | null = null;
  private guestLeaveTimer: number | null = null;
  private statusGraceTimer: number | null = null;
  private lastReportedStatus: 'disconnected' | 'connecting' | 'connected' = 'disconnected';
  private claimedCharacter: CharacterId | null = null;
  private pendingClaim: { characterId: CharacterId; initialState?: LocalStatePayload } | null = null;
  private pendingLocalState: LocalStatePayload | null = null;
  private pendingOutgoing: ClientToServerMessage[] = [];
  private lastSendAt = 0;
  private lastStateSignature = '';
  private lastSeenDialogueCount = 0;
  private lastSeenDialogueId: string | null = null;
  private lastSeenDialogueEpoch = 0;
  private lastSeenRadioAt = 0;
  private lastSeenWorldAt = 0;
  private lastSeenWorldEventId: string | null = null;
  private pageUnloadBound = () => {
    this.teardownPeer();
  };

  // Estado autoritativo da sala quando este navegador é o Host
  private hostPeers = new Map<string, HostPeerSlot>();
  private hostSlotOwners: Record<CharacterId, string | null> = { marcos: null, noy: null };
  private hostPlayers: Record<CharacterId, RemotePlayerState | null> = { marcos: null, noy: null };
  private hostDialogue: DialogueMessage[] = [];
  private hostDialogueEpoch = 0;
  private hostRecentWorldEvents: WorldActionEvent[] = [];
  private hostSeenDialogue = new Set<string>();
  private hostSeenTransfers = new Set<string>();
  private hostSeenWorldEvents = new Set<string>();
  private hostRadioState: RadioSyncState | null = null;
  private hostWorldState: SharedWorldState | null = null;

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
    this.guestConnRetries = 0;
    this.clearTimers();
    this.teardownPeer();
    this.resetHostState();
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.pageUnloadBound);
      window.removeEventListener('beforeunload', this.pageUnloadBound);
      window.addEventListener('pagehide', this.pageUnloadBound);
      window.addEventListener('beforeunload', this.pageUnloadBound);
    }
    this.reportStatus('connecting', true);
    this.attemptHost(this.sessionSeq);
  }

  public disconnect(): void {
    this.destroyed = true;
    this.sessionSeq += 1;
    this.connected = false;
    this.claimedCharacter = null;
    this.pendingClaim = null;
    this.pendingLocalState = null;
    this.pendingOutgoing = [];
    this.lastSeenDialogueCount = 0;
    this.lastSeenDialogueId = null;
    this.lastSeenDialogueEpoch = 0;
    this.lastSeenRadioAt = 0;
    this.lastSeenWorldAt = 0;
    this.lastSeenWorldEventId = null;
    this.lastReportedStatus = 'disconnected';
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.pageUnloadBound);
      window.removeEventListener('beforeunload', this.pageUnloadBound);
    }
    this.clearTimers();
    this.teardownPeer();
    this.resetHostState();
  }

  private reportStatus(status: 'disconnected' | 'connecting' | 'connected', immediate = false): void {
    if (this.statusGraceTimer !== null) {
      window.clearTimeout(this.statusGraceTimer);
      this.statusGraceTimer = null;
    }
    if (status === 'connected' || immediate) {
      if (this.lastReportedStatus !== status) {
        this.lastReportedStatus = status;
        this.callbacks.onStatusChange?.(status);
      }
      return;
    }
    if (this.lastReportedStatus === 'connected' && status === 'connecting') {
      this.statusGraceTimer = window.setTimeout(() => {
        this.statusGraceTimer = null;
        if (!this.destroyed && !this.connected && this.lastReportedStatus !== 'connecting') {
          this.lastReportedStatus = 'connecting';
          this.callbacks.onStatusChange?.('connecting');
        }
      }, STATUS_FLAP_GRACE_MS);
      return;
    }
    if (this.lastReportedStatus !== status) {
      this.lastReportedStatus = status;
      this.callbacks.onStatusChange?.(status);
    }
  }

  public sendAction(msg: ClientToServerMessage): void {
    if (msg.type === 'slot:claim') {
      this.claimedCharacter = msg.characterId;
      if (msg.initialState) {
        this.pendingLocalState = msg.initialState;
      }
      const enriched: ClientToServerMessage = { ...msg, clientId: this.clientId };
      if (!this.connected) {
        this.pendingClaim = { characterId: msg.characterId, initialState: msg.initialState };
        return;
      }
      this.pendingClaim = null;
      this.dispatchAction(enriched);
      return;
    }

    if (msg.type === 'slot:release') {
      this.claimedCharacter = null;
      this.pendingClaim = null;
      this.pendingLocalState = null;
      this.lastStateSignature = '';
    }

    this.dispatchAction(msg);
  }

  private dispatchAction(msg: ClientToServerMessage): void {
    if (this.isHost) {
      this.handleHostMessage('__host__', msg);
      return;
    }

    const isReliableAction =
      msg.type === 'dialogue:send' ||
      msg.type === 'dialogue:clear' ||
      msg.type === 'flower:transfer' ||
      msg.type === 'radio:sync' ||
      msg.type === 'world:action';

    // Mantém na fila até receber ACK (ou deduplica se for radio/clear)
    if (isReliableAction) {
      if (msg.type === 'radio:sync') {
        this.pendingOutgoing = this.pendingOutgoing.filter((q) => q.type !== 'radio:sync');
      } else if (msg.type === 'dialogue:clear') {
        this.pendingOutgoing = this.pendingOutgoing.filter(
          (q) => q.type !== 'dialogue:send' && q.type !== 'dialogue:clear',
        );
      }
      if (
        msg.type !== 'dialogue:send' ||
        !this.pendingOutgoing.some((q) => q.type === 'dialogue:send' && q.id === msg.id)
      ) {
        this.pendingOutgoing.push(msg);
        if (this.pendingOutgoing.length > 40) {
          this.pendingOutgoing.shift();
        }
      }
    }

    if (this.guestConn && this.guestConn.open) {
      try {
        this.guestConn.send(msg);
        if (
          msg.type === 'radio:sync' ||
          msg.type === 'flower:transfer' ||
          msg.type === 'world:action'
        ) {
          this.pendingOutgoing = this.pendingOutgoing.filter((q) => q !== msg);
        }
      } catch {
        // Permanece na fila para reenvio automático ao reconectar
      }
    }
  }

  public sendPlayerState(state: LocalStatePayload, immediate = false): void {
    if (!this.claimedCharacter) return;
    this.pendingLocalState = state;
    if (!this.connected) return;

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

    const msg: ClientToServerMessage = { type: 'player:state', state };
    if (this.isHost) {
      this.handleHostMessage('__host__', msg);
    } else if (this.guestConn && this.guestConn.open) {
      try {
        this.guestConn.send(msg);
      } catch {
        // Próximo frame reenvia
      }
    }
  }

  private resetHostState(): void {
    for (const slot of this.hostPeers.values()) {
      if (slot.leaveTimer !== null) {
        window.clearTimeout(slot.leaveTimer);
      }
    }
    this.isHost = false;
    this.hostPeers.clear();
    this.hostSlotOwners = { marcos: null, noy: null };
    this.hostPlayers = { marcos: null, noy: null };
    this.hostDialogue = [];
    this.hostDialogueEpoch = 0;
    this.hostRecentWorldEvents = [];
    this.hostSeenDialogue.clear();
    this.hostSeenTransfers.clear();
    this.hostSeenWorldEvents.clear();
    this.hostRadioState = null;
    this.hostWorldState = null;
  }

  private createPeer(id?: string): Peer {
    const config: RTCConfiguration = {
      iceServers: PEER_ICE_SERVERS,
      iceCandidatePoolSize: 3,
      iceTransportPolicy: 'all',
    };
    if (id) {
      return new Peer(id, { config, debug: 0 });
    }
    return new Peer({ config, debug: 0 });
  }

  private getCurrentHostPeerId(): string {
    return buildHostPeerId(this.roomId, '');
  }

  /**
   * Tenta registrar o ID determinístico da sala para virar Host.
   * Se já estiver em uso ('unavailable-id'), entra automaticamente como Guest.
   */
  private attemptHost(seq: number): void {
    if (this.destroyed || seq !== this.sessionSeq) return;
    const hostId = this.getCurrentHostPeerId();

    let peer: Peer;
    try {
      peer = this.createPeer(hostId);
    } catch {
      this.callbacks.onError?.('Seu navegador bloqueou a conexão multiplayer P2P.');
      return;
    }
    this.peer = peer;

    let switchedToGuest = false;
    this.clearConnectTimeout();
    this.connectTimeoutTimer = window.setTimeout(() => {
      if (this.destroyed || seq !== this.sessionSeq || this.connected || switchedToGuest) return;
      this.teardownPeer();
      this.scheduleRetry(seq, 900);
    }, 8000);

    peer.on('open', () => {
      this.clearConnectTimeout();
      if (this.destroyed || seq !== this.sessionSeq) {
        this.safeDestroyPeer(peer);
        return;
      }
      this.guestConnRetries = 0;
      this.isHost = true;
      this.connected = true;
      const now = Date.now();
      this.hostPeers.set('__host__', {
        key: '__host__',
        clientId: this.clientId,
        conn: null,
        characterId: null,
        createdAt: now,
        lastSeenAt: now,
        leaveTimer: null,
      });
      this.reportStatus('connected');
      this.callbacks.onRoomState?.(this.buildHostSnapshot('__host__'));
      this.startHeartbeat(seq);

      if (this.pendingClaim) {
        const claim = this.pendingClaim;
        this.pendingClaim = null;
        this.handleHostMessage('__host__', {
          type: 'slot:claim',
          characterId: claim.characterId,
          clientId: this.clientId,
          initialState: claim.initialState,
        });
      } else if (this.claimedCharacter) {
        this.handleHostMessage('__host__', {
          type: 'slot:claim',
          characterId: this.claimedCharacter,
          clientId: this.clientId,
          initialState: this.pendingLocalState ?? undefined,
        });
      }
    });

    peer.on('connection', (conn) => {
      if (this.destroyed || seq !== this.sessionSeq) {
        conn.close();
        return;
      }
      this.attachGuestConnectionToHost(seq, conn);
    });

    peer.on('error', (err) => {
      this.clearConnectTimeout();
      if (this.destroyed || seq !== this.sessionSeq || switchedToGuest) return;
      if (err.type === 'unavailable-id') {
        switchedToGuest = true;
        this.teardownPeer();
        this.connectAsGuest(seq);
        return;
      }
      if (!this.connected) {
        this.scheduleRetry(seq, 1000);
      }
    });

    peer.on('disconnected', () => {
      if (this.destroyed || seq !== this.sessionSeq) return;
      try {
        peer.reconnect();
      } catch {
        this.scheduleRetry(seq, 1200);
      }
    });
  }

  private attachGuestConnectionToHost(seq: number, conn: DataConnection): void {
    const key = conn.peer || `guest_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const existing = this.hostPeers.get(key);
    if (existing) {
      if (existing.leaveTimer !== null) {
        window.clearTimeout(existing.leaveTimer);
        existing.leaveTimer = null;
      }
      if (existing.conn && existing.conn !== conn) {
        try {
          existing.conn.close();
        } catch {
          // Sem ação
        }
      }
    }

    const now = Date.now();
    const slot: HostPeerSlot = {
      key,
      clientId: existing?.clientId ?? key,
      conn,
      characterId: existing?.characterId ?? null,
      createdAt: now,
      lastSeenAt: now,
      leaveTimer: null,
    };
    this.hostPeers.set(key, slot);

    conn.on('open', () => {
      if (this.destroyed || seq !== this.sessionSeq) {
        conn.close();
        return;
      }
      if (slot.leaveTimer !== null) {
        window.clearTimeout(slot.leaveTimer);
        slot.leaveTimer = null;
      }
      slot.lastSeenAt = Date.now();
      this.sendToPeer(key, {
        type: 'room:state',
        room: this.buildHostSnapshot(key),
      });
    });

    conn.on('data', (raw) => {
      if (this.destroyed || seq !== this.sessionSeq) return;
      if (!raw || typeof raw !== 'object') return;
      const msg = raw as WireEnvelope;
      // Recupera caso um blip tenha temporariamente removido a referência
      let activeSlot = this.hostPeers.get(key);
      if (!activeSlot) {
        activeSlot = slot;
        this.hostPeers.set(key, slot);
      }
      if (activeSlot.leaveTimer !== null) {
        window.clearTimeout(activeSlot.leaveTimer);
        activeSlot.leaveTimer = null;
      }
      activeSlot.lastSeenAt = Date.now();
      if (msg.type === 'ping') {
        try {
          if (conn.open) conn.send({ type: 'pong' });
        } catch {
          // Sem ação
        }
        return;
      }
      if (msg.type === 'pong') return;
      this.handleHostMessage(key, msg);
    });

    const handleLeave = () => {
      if (this.destroyed || seq !== this.sessionSeq) return;
      const current = this.hostPeers.get(key);
      if (!current || current.conn !== conn) return;
      // Tolerância para reconexão curta sem piscar o personagem
      if (current.leaveTimer !== null) return;
      current.leaveTimer = window.setTimeout(() => {
        if (this.destroyed || seq !== this.sessionSeq) return;
        const stillThere = this.hostPeers.get(key);
        if (!stillThere || stillThere.conn !== conn) return;
        stillThere.leaveTimer = null;
        this.releaseHostSlot(key);
        this.hostPeers.delete(key);
        this.broadcastHostRoomState();
      }, DISCONNECT_GRACE_MS);
    };

    conn.on('close', handleLeave);
    conn.on('error', handleLeave);
  }

  private connectAsGuest(seq: number): void {
    if (this.destroyed || seq !== this.sessionSeq) return;
    const hostId = this.getCurrentHostPeerId();

    let peer: Peer;
    try {
      peer = this.createPeer();
    } catch {
      this.scheduleRetry(seq, 1200);
      return;
    }
    this.peer = peer;
    this.guestConnRetries = 0;

    this.clearConnectTimeout();
    this.connectTimeoutTimer = window.setTimeout(() => {
      if (this.destroyed || seq !== this.sessionSeq || this.connected) return;
      this.teardownPeer();
      this.scheduleRetry(seq, 900);
    }, GUEST_CONNECT_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.destroyed || seq !== this.sessionSeq) {
        this.safeDestroyPeer(peer);
        return;
      }
      this.openGuestDataConnection(seq, peer, hostId);
    });

    peer.on('disconnected', () => {
      if (this.destroyed || seq !== this.sessionSeq) return;
      // Mantém DataConnection ativa enquanto reconecta silenciosamente à sinalização
      try {
        peer.reconnect();
      } catch {
        if (!this.connected) {
          this.scheduleRetry(seq, 1200);
        }
      }
    });

    peer.on('error', (err) => {
      this.clearConnectTimeout();
      if (this.destroyed || seq !== this.sessionSeq) return;
      if (err.type === 'peer-unavailable') {
        // O Host saiu de verdade — volta a tentar assumir como Host da mesma sala!
        this.teardownPeer();
        this.scheduleRetry(seq, 450);
        return;
      }
      if (!this.connected) {
        this.retryGuestOnSamePeer(seq, peer, hostId);
      }
    });
  }

  private openGuestDataConnection(seq: number, peer: Peer, hostId: string): void {
    if (this.destroyed || seq !== this.sessionSeq || this.peer !== peer) return;
    if (this.guestConn) {
      try {
        this.guestConn.close();
      } catch {
        // Sem ação
      }
      this.guestConn = null;
    }

    const conn = peer.connect(hostId, { reliable: true, serialization: 'json' });
    this.guestConn = conn;

    this.clearConnectTimeout();
    this.connectTimeoutTimer = window.setTimeout(() => {
      if (this.destroyed || seq !== this.sessionSeq || this.guestConn !== conn) return;
      if (!conn.open) {
        this.retryGuestOnSamePeer(seq, peer, hostId);
      }
    }, GUEST_CONNECT_TIMEOUT_MS);

    conn.on('open', () => {
      this.clearConnectTimeout();
      if (this.destroyed || seq !== this.sessionSeq || this.guestConn !== conn) {
        conn.close();
        return;
      }
      if (this.guestLeaveTimer !== null) {
        window.clearTimeout(this.guestLeaveTimer);
        this.guestLeaveTimer = null;
      }
      this.guestConnRetries = 0;
      this.isHost = false;
      this.connected = true;
      this.reportStatus('connected');
      this.startHeartbeat(seq);

      if (this.pendingClaim) {
        const claim = this.pendingClaim;
        this.pendingClaim = null;
        conn.send({
          type: 'slot:claim',
          characterId: claim.characterId,
          clientId: this.clientId,
          initialState: claim.initialState,
        });
      } else if (this.claimedCharacter) {
        conn.send({
          type: 'slot:claim',
          characterId: this.claimedCharacter,
          clientId: this.clientId,
          initialState: this.pendingLocalState ?? undefined,
        });
      }

      // Reenvia mensagens e ações que ficaram na fila durante a reconexão
      this.flushPendingOutgoing(conn);
    });

    conn.on('data', (raw) => {
      if (this.destroyed || seq !== this.sessionSeq || this.guestConn !== conn) return;
      if (!raw || typeof raw !== 'object') return;
      const msg = raw as ServerToClientMessage | { type: 'pong' } | { type: 'ping' };
      if (msg.type === 'ping') {
        try {
          if (conn.open) conn.send({ type: 'pong' });
        } catch {
          // Sem ação
        }
        return;
      }
      if (msg.type === 'pong') return;
      this.deliverServerMessage(msg);
    });

    conn.on('close', () => {
      this.clearConnectTimeout();
      if (this.destroyed || seq !== this.sessionSeq || this.guestConn !== conn) return;
      const wasConnected = this.connected;
      this.connected = false;
      this.guestConn = null;
      if (wasConnected) {
        // Tolerância de 1.8s antes de mostrar 'Conectando...' evita alternância na tela
        this.reportStatus('connecting');
        if (this.guestLeaveTimer !== null) {
          window.clearTimeout(this.guestLeaveTimer);
        }
        this.guestLeaveTimer = window.setTimeout(() => {
          this.guestLeaveTimer = null;
          if (!this.connected && this.claimedCharacter) {
            const other: CharacterId = this.claimedCharacter === 'marcos' ? 'noy' : 'marcos';
            this.callbacks.onRemotePlayerLeft?.(other);
          }
        }, DISCONNECT_GRACE_MS);
      }
      this.retryGuestOnSamePeer(seq, peer, hostId);
    });

    conn.on('error', () => {
      this.clearConnectTimeout();
      if (this.destroyed || seq !== this.sessionSeq || this.guestConn !== conn) return;
      if (!this.connected) {
        this.retryGuestOnSamePeer(seq, peer, hostId);
      }
    });
  }

  private retryGuestOnSamePeer(seq: number, peer: Peer, hostId: string): void {
    if (this.destroyed || seq !== this.sessionSeq) return;
    if (this.peer === peer && !peer.destroyed && !peer.disconnected && this.guestConnRetries < MAX_GUEST_CONN_RETRIES) {
      this.guestConnRetries += 1;
      this.clearConnectTimeout();
      this.connectTimeoutTimer = window.setTimeout(() => {
        if (this.destroyed || seq !== this.sessionSeq || this.connected) return;
        this.openGuestDataConnection(seq, peer, hostId);
      }, 900);
      return;
    }
    this.guestConnRetries = 0;
    if (!this.connected) {
      this.callbacks.onError?.(
        `A sala "${this.roomId}" está ocupada ou sem resposta. Tente usar outro código de sala (ex: ${this.roomId}2).`,
      );
    }
    this.teardownPeer();
    this.scheduleRetry(seq, 1200);
  }

  private flushPendingOutgoing(conn: DataConnection): void {
    if (this.pendingOutgoing.length === 0) return;
    const snapshot = [...this.pendingOutgoing];
    for (const queued of snapshot) {
      try {
        conn.send(queued);
        if (queued.type !== 'dialogue:send') {
          this.pendingOutgoing = this.pendingOutgoing.filter((q) => q !== queued);
        }
      } catch {
        break;
      }
    }
  }

  private pruneHostWorldEvents(): void {
    const cutoff = Date.now() - WORLD_EVENT_TTL_MS;
    if (this.hostRecentWorldEvents.length > 0 && this.hostRecentWorldEvents[0].timestamp < cutoff) {
      this.hostRecentWorldEvents = this.hostRecentWorldEvents.filter((e) => e.timestamp >= cutoff);
    }
  }

  private buildHostSnapshot(forKey: string): RoomSnapshot {
    this.pruneHostWorldEvents();
    const slot = this.hostPeers.get(forKey);
    return {
      roomId: this.roomId,
      slots: {
        marcos: this.hostSlotOwners.marcos !== null,
        noy: this.hostSlotOwners.noy !== null,
      },
      players: {
        marcos: this.hostPlayers.marcos,
        noy: this.hostPlayers.noy,
      },
      dialogueHistory: this.hostDialogue,
      dialogueEpoch: this.hostDialogueEpoch,
      recentWorldEvents: this.hostRecentWorldEvents,
      assignedSlot: slot?.characterId ?? null,
      radioState: this.hostRadioState,
      worldState: this.hostWorldState,
    };
  }

  private ensureHostWorldState(): SharedWorldState {
    if (!this.hostWorldState) {
      this.hostWorldState = {
        plots: [],
        placedFlowers: { breakfast_table: null, picnic_blanket: null },
        bushCooldowns: {},
        dogTargetCharacterId: null,
        swingOccupiedBy: null,
        chairsOccupiedBy: { left: null, right: null },
        updatedAt: Date.now(),
      };
    }
    return this.hostWorldState;
  }

  private applyWorldActionToHostState(byCharacterId: CharacterId, act: WorldActionPayload): void {
    if (act.kind === 'player:action') return;
    const ws = this.ensureHostWorldState();
    ws.updatedAt = Date.now();
    switch (act.kind) {
      case 'garden:plant': {
        const idx = ws.plots.findIndex((p) => p.id === act.plotId);
        const next = { id: act.plotId, crop: act.crop, stage: 0 as const, watered: false, growthProgress: 0 };
        if (idx >= 0) ws.plots[idx] = next;
        else ws.plots.push(next);
        break;
      }
      case 'garden:water': {
        let plot = ws.plots.find((p) => p.id === act.plotId);
        if (!plot && act.crop) {
          plot = { id: act.plotId, crop: act.crop, stage: act.stage ?? 0, watered: true, growthProgress: 0 };
          ws.plots.push(plot);
        } else if (plot) {
          plot.watered = true;
          if (!plot.crop && act.crop) plot.crop = act.crop;
          if (typeof act.stage === 'number' && act.stage > plot.stage) plot.stage = act.stage;
        }
        break;
      }
      case 'garden:harvest':
      case 'garden:remove': {
        const idx = ws.plots.findIndex((p) => p.id === act.plotId);
        const empty = { id: act.plotId, crop: null, stage: 0 as const, watered: false, growthProgress: 0 };
        if (idx >= 0) ws.plots[idx] = empty;
        else ws.plots.push(empty);
        break;
      }
      case 'flower:pick_bush': {
        ws.bushCooldowns[act.bushId] = 18;
        break;
      }
      case 'flower:spot': {
        ws.placedFlowers[act.spotId] = act.placedFlower;
        break;
      }
      case 'dog:whistle': {
        ws.dogTargetCharacterId = byCharacterId;
        break;
      }
      case 'dog:send_home': {
        ws.dogTargetCharacterId = null;
        break;
      }
      case 'swing:state': {
        ws.swingOccupiedBy = act.occupied ? byCharacterId : ws.swingOccupiedBy === byCharacterId ? null : ws.swingOccupiedBy;
        break;
      }
      case 'chair:state': {
        if (ws.chairsOccupiedBy.left === byCharacterId) ws.chairsOccupiedBy.left = null;
        if (ws.chairsOccupiedBy.right === byCharacterId) ws.chairsOccupiedBy.right = null;
        if (act.side) ws.chairsOccupiedBy[act.side] = byCharacterId;
        break;
      }
    }
  }

  private releaseHostSlot(key: string): void {
    const peerSlot = this.hostPeers.get(key);
    const charId = peerSlot?.characterId;
    if (!charId) return;
    if (this.hostSlotOwners[charId] === key) {
      this.hostSlotOwners[charId] = null;
      this.hostPlayers[charId] = null;
      this.broadcastFromHost({ type: 'player:left', characterId: charId }, key);
    }
    if (peerSlot) {
      peerSlot.characterId = null;
    }
  }

  private handleHostMessage(senderKey: string, msg: ClientToServerMessage): void {
    const peerSlot = this.hostPeers.get(senderKey);
    if (!peerSlot) return;
    peerSlot.lastSeenAt = Date.now();

    if (msg.type === 'room:request_state') {
      this.sendToPeer(senderKey, {
        type: 'room:state',
        room: this.buildHostSnapshot(senderKey),
      });
      return;
    }

    if (msg.type === 'slot:claim') {
      const characterId = msg.characterId;
      if (!VALID_CHARACTERS.has(characterId)) return;
      const incomingClientId = msg.clientId?.trim() || senderKey;
      peerSlot.clientId = incomingClientId;

      const currentOwnerKey = this.hostSlotOwners[characterId];
      if (currentOwnerKey && currentOwnerKey !== senderKey) {
        const ownerSlot = this.hostPeers.get(currentOwnerKey);
        const samePlayerReconnecting =
          ownerSlot && ownerSlot.clientId === incomingClientId;

        if (samePlayerReconnecting) {
          // Mesma aba reconectando com novo ID PeerJS — migra o slot sem piscar nem rejeitar!
          if (ownerSlot.leaveTimer !== null) {
            window.clearTimeout(ownerSlot.leaveTimer);
            ownerSlot.leaveTimer = null;
          }
          if (ownerSlot.conn && ownerSlot.conn !== peerSlot.conn) {
            try {
              ownerSlot.conn.close();
            } catch {
              // Sem ação
            }
          }
          this.hostPeers.delete(currentOwnerKey);
        } else {
          this.sendToPeer(senderKey, {
            type: 'slot:rejected',
            characterId,
            reason: `${characterId === 'marcos' ? 'Marcos' : 'Noy'} já está sendo controlado por outro jogador.`,
            room: this.buildHostSnapshot(senderKey),
          });
          return;
        }
      }

      if (peerSlot.characterId && peerSlot.characterId !== characterId) {
        this.releaseHostSlot(senderKey);
      }
      peerSlot.characterId = characterId;
      this.hostSlotOwners[characterId] = senderKey;
      const init = msg.initialState;
      this.hostPlayers[characterId] = {
        characterId,
        x: init?.x ?? -292,
        y: init?.y ?? 120,
        z: init?.z ?? 0,
        vx: init?.vx ?? 0,
        vy: init?.vy ?? 0,
        facing: init?.facing ?? 'down',
        animState: init?.animState ?? 'idle',
        activeAction: init?.activeAction ?? null,
        frameSrc:
          init?.frameSrc ??
          (characterId === 'noy'
            ? '/assets/aistudio/clara/idle_down.png'
            : '/assets/aistudio/idle_poses_01_04f2f7eb.png'),
        flipX: Boolean(init?.flipX),
        scale: init?.scale ?? 0.64,
        waterDepth: init?.waterDepth ?? 0,
        isSwimming: Boolean(init?.isSwimming),
        heldBouquet: init?.heldBouquet ?? null,
        isSeated: Boolean(init?.isSeated),
        scene: init?.scene ?? 'village',
        updatedAt: Date.now(),
      };
      this.sendToPeer(senderKey, {
        type: 'slot:claimed',
        characterId,
        room: this.buildHostSnapshot(senderKey),
      });
      this.broadcastFromHost(
        { type: 'player:state', state: this.hostPlayers[characterId]! },
        senderKey,
      );
      this.broadcastHostRoomState(senderKey);
      return;
    }

    if (msg.type === 'slot:release') {
      this.releaseHostSlot(senderKey);
      this.broadcastHostRoomState();
      return;
    }

    if (msg.type === 'player:state') {
      if (!peerSlot.characterId) return;
      const charId = peerSlot.characterId;
      const next: RemotePlayerState = {
        ...msg.state,
        characterId: charId,
        updatedAt: Date.now(),
      };
      this.hostPlayers[charId] = next;
      this.broadcastFromHost({ type: 'player:state', state: next }, senderKey);
      return;
    }

    if (msg.type === 'dialogue:send') {
      const characterId: CharacterId = peerSlot.characterId ?? msg.characterId;
      if (!VALID_CHARACTERS.has(characterId)) return;
      const existingMsg = this.hostDialogue.find((m) => m.id === msg.id);
      if (existingMsg) {
        // Re-ecoa como ACK caso o remetente ainda não tenha confirmado
        this.sendToPeer(senderKey, { type: 'dialogue:message', message: existingMsg });
        return;
      }
      const text = msg.text.replace(/\s+/g, ' ').trim().slice(0, MAX_DIALOGUE_LENGTH);
      if (!text) return;
      const message: DialogueMessage = {
        id: msg.id,
        characterId,
        text,
        timestamp: Date.now(),
      };
      this.hostSeenDialogue.add(msg.id);
      this.hostDialogue.push(message);
      if (this.hostDialogue.length > MAX_DIALOGUE_HISTORY) {
        this.hostDialogue.shift();
      }
      // Envia para TODOS (incluindo remetente como confirmação de entrega!)
      this.broadcastFromHost({ type: 'dialogue:message', message });
      return;
    }

    if (msg.type === 'dialogue:clear') {
      this.hostDialogue = [];
      this.hostDialogueEpoch += 1;
      this.hostSeenDialogue.clear();
      this.broadcastFromHost({ type: 'dialogue:cleared' });
      return;
    }

    if (msg.type === 'flower:transfer') {
      const fromId = peerSlot.characterId;
      if (!fromId) {
        this.sendToPeer(senderKey, {
          type: 'flower:transfer_rejected',
          id: msg.id,
          reason: 'Você precisa entrar na sala para transferir flores.',
        });
        return;
      }
      if (this.hostSeenTransfers.has(msg.id)) return;
      const targetId: CharacterId =
        msg.toCharacterId && VALID_CHARACTERS.has(msg.toCharacterId)
          ? msg.toCharacterId
          : fromId === 'marcos'
            ? 'noy'
            : 'marcos';
      const flowerType: FlowerType = msg.flowerType;
      if (targetId === fromId || !this.hostSlotOwners[targetId]) {
        this.sendToPeer(senderKey, {
          type: 'flower:transfer_rejected',
          id: msg.id,
          reason: `${targetId === 'marcos' ? 'Marcos' : 'Noy'} não está online na sala.`,
        });
        return;
      }
      this.hostSeenTransfers.add(msg.id);
      const transfer: FlowerTransferEvent = {
        id: msg.id,
        fromCharacterId: fromId,
        toCharacterId: targetId,
        flowerType,
        timestamp: Date.now(),
      };
      this.broadcastFromHost({ type: 'flower:transferred', transfer });
      return;
    }

    if (msg.type === 'radio:sync') {
      const updatedBy: CharacterId =
        peerSlot.characterId ?? this.claimedCharacter ?? 'marcos';
      const state: RadioSyncState = {
        activeSlot: msg.state.activeSlot,
        videoId: msg.state.videoId,
        url: msg.state.url,
        isPlaying: Boolean(msg.state.isPlaying),
        slots: msg.state.slots.slice(0, 3).map((s, idx) => ({
          id: s.id ?? idx,
          url: String(s.url ?? '').slice(0, 500),
          label: String(s.label ?? `Música ${idx + 1}`).slice(0, 40),
        })),
        updatedAt: Date.now(),
        updatedBy,
      };
      this.hostRadioState = state;
      this.broadcastFromHost({ type: 'radio:state', state }, senderKey);
      return;
    }

    if (msg.type === 'world:action') {
      if (this.hostSeenWorldEvents.has(msg.id)) return;
      if (this.hostSeenWorldEvents.size > 400) {
        this.hostSeenWorldEvents.clear();
      }
      this.hostSeenWorldEvents.add(msg.id);
      const byCharacterId: CharacterId =
        peerSlot.characterId ?? this.claimedCharacter ?? 'marcos';
      this.applyWorldActionToHostState(byCharacterId, msg.action);
      const event: WorldActionEvent = {
        id: msg.id,
        byCharacterId,
        timestamp: Date.now(),
        action: msg.action,
      };
      this.pruneHostWorldEvents();
      this.hostRecentWorldEvents.push(event);
      if (this.hostRecentWorldEvents.length > MAX_RECENT_WORLD_EVENTS) {
        this.hostRecentWorldEvents.shift();
      }
      this.broadcastFromHost({ type: 'world:event', event }, senderKey);
    }
  }

  private sendToPeer(key: string, msg: ServerToClientMessage): void {
    if (key === '__host__') {
      this.deliverServerMessage(msg);
      return;
    }
    const slot = this.hostPeers.get(key);
    if (slot?.conn && slot.conn.open) {
      try {
        slot.conn.send(msg);
      } catch {
        // Sem ação
      }
    }
  }

  private broadcastFromHost(msg: ServerToClientMessage, exceptKey?: string): void {
    for (const key of this.hostPeers.keys()) {
      if (key === exceptKey) continue;
      this.sendToPeer(key, msg);
    }
  }

  private broadcastHostRoomState(exceptKey?: string): void {
    for (const key of this.hostPeers.keys()) {
      if (key === exceptKey) continue;
      this.sendToPeer(key, {
        type: 'room:state',
        room: this.buildHostSnapshot(key),
      });
    }
  }

  private noteRoomSnapshot(room: RoomSnapshot): void {
    const history = room.dialogueHistory ?? [];
    this.lastSeenDialogueCount = history.length;
    this.lastSeenDialogueId = history.length > 0 ? history[history.length - 1].id : null;
    if (typeof room.dialogueEpoch === 'number') {
      this.lastSeenDialogueEpoch = room.dialogueEpoch;
    }
    if (room.radioState && room.radioState.updatedAt > this.lastSeenRadioAt) {
      this.lastSeenRadioAt = room.radioState.updatedAt;
    }
    if (room.worldState && room.worldState.updatedAt > this.lastSeenWorldAt) {
      this.lastSeenWorldAt = room.worldState.updatedAt;
    }
    if (Array.isArray(room.recentWorldEvents) && room.recentWorldEvents.length > 0) {
      const latest = room.recentWorldEvents[room.recentWorldEvents.length - 1];
      this.lastSeenWorldEventId = latest.id;
      const myChar = room.assignedSlot ?? this.claimedCharacter;
      for (const ev of room.recentWorldEvents) {
        if (myChar && ev.byCharacterId === myChar) continue;
        if (ev.timestamp > this.lastSeenWorldAt) {
          this.lastSeenWorldAt = ev.timestamp;
        }
        this.callbacks.onWorldEvent?.(ev);
      }
    }
    // Remove da fila mensagens que já estão confirmadas no histórico da sala
    if (this.pendingOutgoing.length > 0 && history.length > 0) {
      const confirmedIds = new Set(history.map((m) => m.id));
      this.pendingOutgoing = this.pendingOutgoing.filter(
        (q) => q.type !== 'dialogue:send' || !confirmedIds.has(q.id),
      );
    }
  }

  private deliverServerMessage(msg: ServerToClientMessage): void {
    switch (msg.type) {
      case 'room:state':
        this.noteRoomSnapshot(msg.room);
        this.callbacks.onRoomState?.(msg.room);
        break;
      case 'slot:claimed':
        this.claimedCharacter = msg.characterId;
        this.noteRoomSnapshot(msg.room);
        this.callbacks.onSlotClaimed?.(msg.characterId, msg.room);
        break;
      case 'slot:rejected':
        if (this.claimedCharacter === msg.characterId) {
          this.claimedCharacter = null;
        }
        this.noteRoomSnapshot(msg.room);
        this.callbacks.onSlotRejected?.(msg.characterId, msg.reason, msg.room);
        break;
      case 'player:state':
        if (this.guestLeaveTimer !== null) {
          window.clearTimeout(this.guestLeaveTimer);
          this.guestLeaveTimer = null;
        }
        this.callbacks.onRemotePlayerState?.(msg.state);
        break;
      case 'player:left':
        this.callbacks.onRemotePlayerLeft?.(msg.characterId);
        break;
      case 'dialogue:message':
        this.pendingOutgoing = this.pendingOutgoing.filter(
          (q) => q.type !== 'dialogue:send' || q.id !== msg.message.id,
        );
        this.lastSeenDialogueId = msg.message.id;
        this.lastSeenDialogueCount += 1;
        this.callbacks.onDialogueMessage?.(msg.message);
        break;
      case 'dialogue:cleared':
        this.lastSeenDialogueCount = 0;
        this.lastSeenDialogueId = null;
        this.lastSeenDialogueEpoch += 1;
        this.callbacks.onDialogueCleared?.();
        break;
      case 'flower:transferred':
        this.callbacks.onFlowerTransferred?.(msg.transfer);
        break;
      case 'flower:transfer_rejected':
        this.callbacks.onFlowerTransferRejected?.(msg.id, msg.reason);
        break;
      case 'radio:state':
        if (msg.state.updatedAt > this.lastSeenRadioAt) {
          this.lastSeenRadioAt = msg.state.updatedAt;
        }
        this.callbacks.onRadioState?.(msg.state);
        break;
      case 'world:event':
        this.lastSeenWorldEventId = msg.event.id;
        if (msg.event.timestamp > this.lastSeenWorldAt) {
          this.lastSeenWorldAt = msg.event.timestamp;
        }
        this.callbacks.onWorldEvent?.(msg.event);
        break;
      case 'sync:digest': {
        const outOfSync =
          msg.dialogueEpoch !== this.lastSeenDialogueEpoch ||
          msg.lastDialogueId !== this.lastSeenDialogueId ||
          msg.dialogueCount !== this.lastSeenDialogueCount ||
          msg.radioUpdatedAt > this.lastSeenRadioAt ||
          msg.worldUpdatedAt > this.lastSeenWorldAt ||
          (msg.lastWorldEventId && msg.lastWorldEventId !== this.lastSeenWorldEventId);
        if (outOfSync && this.guestConn?.open) {
          try {
            this.guestConn.send({ type: 'room:request_state' });
          } catch {
            // Sem ação
          }
        }
        if (!this.isHost && this.guestConn?.open && this.pendingOutgoing.length > 0) {
          this.flushPendingOutgoing(this.guestConn);
        }
        break;
      }
    }
  }

  private startHeartbeat(seq: number): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
    }
    this.heartbeatTimer = window.setInterval(() => {
      if (this.destroyed || seq !== this.sessionSeq) return;
      if (this.isHost) {
        const now = Date.now();
        let changed = false;
        this.pruneHostWorldEvents();
        const digest: ServerToClientMessage = {
          type: 'sync:digest',
          dialogueCount: this.hostDialogue.length,
          lastDialogueId:
            this.hostDialogue.length > 0
              ? this.hostDialogue[this.hostDialogue.length - 1].id
              : null,
          dialogueEpoch: this.hostDialogueEpoch,
          radioUpdatedAt: this.hostRadioState?.updatedAt ?? 0,
          worldUpdatedAt: this.hostWorldState?.updatedAt ?? 0,
          lastWorldEventId:
            this.hostRecentWorldEvents.length > 0
              ? this.hostRecentWorldEvents[this.hostRecentWorldEvents.length - 1].id
              : null,
          slots: {
            marcos: this.hostSlotOwners.marcos !== null,
            noy: this.hostSlotOwners.noy !== null,
          },
        };
        for (const [key, slot] of [...this.hostPeers.entries()]) {
          if (key === '__host__') continue;
          if (slot.conn?.open) {
            try {
              slot.conn.send({ type: 'ping' });
              slot.conn.send(digest);
            } catch {
              // Caiu
            }
          }
          const age = now - slot.createdAt;
          if ((!slot.conn?.open && age >= 12_000) || now - slot.lastSeenAt > 35_000) {
            if (slot.leaveTimer !== null) {
              window.clearTimeout(slot.leaveTimer);
            }
            this.releaseHostSlot(key);
            this.hostPeers.delete(key);
            changed = true;
          }
        }
        if (changed) {
          this.broadcastHostRoomState();
        }
      } else if (this.guestConn?.open) {
        try {
          this.guestConn.send({ type: 'ping' });
          this.flushPendingOutgoing(this.guestConn);
        } catch {
          // Sem ação
        }
      }
    }, 2800);
  }

  private scheduleRetry(seq: number, delayMs: number): void {
    if (this.destroyed || seq !== this.sessionSeq) return;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
    }
    this.reconnectTimer = window.setTimeout(() => {
      if (this.destroyed || seq !== this.sessionSeq) return;
      this.teardownPeer();
      this.resetHostState();
      this.attemptHost(seq);
    }, delayMs);
  }

  private safeDestroyPeer(p: Peer): void {
    try {
      p.disconnect();
    } catch {
      // Sem ação
    }
    try {
      p.destroy();
    } catch {
      // Sem ação
    }
  }

  private teardownPeer(): void {
    this.clearConnectTimeout();
    if (this.guestConn) {
      try {
        this.guestConn.close();
      } catch {
        // Sem ação
      }
      this.guestConn = null;
    }
    if (this.peer) {
      const p = this.peer;
      this.peer = null;
      this.safeDestroyPeer(p);
    }
  }

  private clearConnectTimeout(): void {
    if (this.connectTimeoutTimer !== null) {
      window.clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearConnectTimeout();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.guestLeaveTimer !== null) {
      window.clearTimeout(this.guestLeaveTimer);
      this.guestLeaveTimer = null;
    }
    if (this.statusGraceTimer !== null) {
      window.clearTimeout(this.statusGraceTimer);
      this.statusGraceTimer = null;
    }
  }
}
