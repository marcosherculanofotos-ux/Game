import type { CharacterId } from '../types';
import type {
  ClientToServerMessage,
  DialogueMessage,
  FlowerTransferEvent,
  RadioSyncState,
  RemotePlayerState,
  RoomSnapshot,
  SharedWorldState,
  WorldActionEvent,
  WorldActionPayload,
} from './types';
import { getOrCreateClientId, sanitizeRoomId, type MultiplayerCallbacks } from './MultiplayerClient';

const RELAY_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
] as const;

const TOPIC_PREFIX = 'calfarm3/v1/rooms';
const MAX_DIALOGUE_HISTORY = 200;
const MAX_RETAINED_DIALOGUE = 40;
const MAX_DIALOGUE_LENGTH = 240;
const PRESENCE_STALE_MS = 90_000;
const HEARTBEAT_MS = 18_000;
const PING_MS = 20_000;
const CONNECT_TIMEOUT_MS = 5500;
const DISCONNECT_GRACE_MS = 5000;
const STATUS_FLAP_GRACE_MS = 1800;
const VALID_CHARACTERS = new Set<CharacterId>(['marcos', 'noy']);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

type LocalStatePayload = Omit<RemotePlayerState, 'characterId' | 'updatedAt'>;

interface PresencePayload {
  clientId: string;
  online: true;
  slot: CharacterId | null;
  selecting?: CharacterId | null;
  claimedAt: number | null;
  ts: number;
}

interface RetainedChatPayload {
  epoch: number;
  messages: DialogueMessage[];
}

type RelayEventEnvelope =
  | { type: 'dialogue:message'; message: DialogueMessage; fromClientId: string }
  | { type: 'dialogue:cleared'; epoch: number; fromClientId: string }
  | { type: 'flower:transfer'; transfer: FlowerTransferEvent; fromClientId: string }
  | { type: 'world:event'; event: WorldActionEvent; fromClientId: string }
  | { type: 'slot:claimed_fast'; clientId: string; characterId: CharacterId; claimedAt: number }
  | { type: 'slot:released_fast'; clientId: string; characterId: CharacterId }
  | { type: 'slot:selecting'; clientId: string; characterId: CharacterId | null }
  | { type: 'sync:request'; fromClientId: string }
  | {
      type: 'sync:bundle';
      toClientId: string;
      fromClientId: string;
      playerState?: RemotePlayerState | null;
      radioState?: RadioSyncState | null;
      worldState?: SharedWorldState | null;
      dialogueHistory?: DialogueMessage[];
      dialogueEpoch?: number;
    };

// ===================== MQTT 3.1.1 Minimal Binary Codec =====================

function encodeRemainingLength(length: number): number[] {
  const bytes: number[] = [];
  let x = length;
  do {
    let encoded = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encoded |= 0x80;
    bytes.push(encoded);
  } while (x > 0);
  return bytes;
}

function encodeUtf8Field(str: string): Uint8Array {
  const data = textEncoder.encode(str);
  const out = new Uint8Array(2 + data.length);
  out[0] = (data.length >> 8) & 0xff;
  out[1] = data.length & 0xff;
  out.set(data, 2);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function buildMqttPacket(fixedHeader: number, variableParts: Uint8Array[]): Uint8Array {
  let bodyLen = 0;
  for (const p of variableParts) bodyLen += p.length;
  const remLen = Uint8Array.from(encodeRemainingLength(bodyLen));
  const out = new Uint8Array(1 + remLen.length + bodyLen);
  out[0] = fixedHeader;
  out.set(remLen, 1);
  let offset = 1 + remLen.length;
  for (const p of variableParts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function buildConnectPacket(mqttClientId: string, willTopic: string): Uint8Array {
  // Flags: CleanSession (0x02) | WillFlag (0x04) | WillRetain (0x20) = 0x26
  const varHeader = new Uint8Array([
    0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, // "MQTT"
    0x04, // Protocol level 4 (MQTT 3.1.1)
    0x26, // Connect flags
    0x00, 0x2d, // Keep alive = 45s
  ]);
  const clientField = encodeUtf8Field(mqttClientId);
  const willTopicField = encodeUtf8Field(willTopic);
  const willMsgField = encodeUtf8Field(''); // Empty retained payload deletes presence on drop!
  return buildMqttPacket(0x10, [varHeader, clientField, willTopicField, willMsgField]);
}

function buildSubscribePacket(packetId: number, topics: string[]): Uint8Array {
  const idHeader = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const parts: Uint8Array[] = [idHeader];
  for (const t of topics) {
    parts.push(encodeUtf8Field(t));
    parts.push(new Uint8Array([0x00])); // QoS 0
  }
  return buildMqttPacket(0x82, parts);
}

function buildPublishPacket(topic: string, payload: string, retain: boolean): Uint8Array {
  const fixedHeader = retain ? 0x31 : 0x30; // QoS 0
  const topicField = encodeUtf8Field(topic);
  const payloadBytes = textEncoder.encode(payload);
  return buildMqttPacket(fixedHeader, [topicField, payloadBytes]);
}

const PINGREQ_PACKET = new Uint8Array([0xc0, 0x00]);
const DISCONNECT_PACKET = new Uint8Array([0xe0, 0x00]);

interface DecodedPacket {
  type: number;
  body: Uint8Array;
}

function tryDecodePacket(buf: Uint8Array): { packet: DecodedPacket; bytesRead: number } | null {
  if (buf.length < 2) return null;
  const type = (buf[0] >> 4) & 0x0f;
  let multiplier = 1;
  let value = 0;
  let idx = 1;
  let encodedByte = 0;
  do {
    if (idx >= buf.length) return null;
    encodedByte = buf[idx++];
    value += (encodedByte & 0x7f) * multiplier;
    if (multiplier > 128 * 128 * 128) {
      throw new Error('Malformed MQTT remaining length');
    }
    multiplier *= 128;
  } while ((encodedByte & 0x80) !== 0);

  const totalLen = idx + value;
  if (buf.length < totalLen) return null;
  return {
    packet: { type, body: buf.subarray(idx, totalLen) },
    bytesRead: totalLen,
  };
}

function parsePublishBody(body: Uint8Array): { topic: string; payload: string } | null {
  if (body.length < 2) return null;
  const topicLen = (body[0] << 8) | body[1];
  const payloadStart = 2 + topicLen;
  if (payloadStart > body.length) return null;
  const topic = textDecoder.decode(body.subarray(2, payloadStart));
  const payload = textDecoder.decode(body.subarray(payloadStart));
  return { topic, payload };
}

function buildShortMqttClientId(clientId: string): string {
  const safe = clientId.replace(/[^a-zA-Z0-9]/g, '').slice(-10);
  const rand = Math.random().toString(36).slice(2, 8);
  return `cf3_${safe}_${rand}`.slice(0, 23);
}

// ===================== RelayRoomTransport =====================

/**
 * Transporte multiplayer via MQTT 3.1.1 sobre WebSocket TLS (porta 443/WSS).
 * Funciona em hospedagens estáticas como Vercel (https://calfarm3.vercel.app/)
 * e redes móveis 4G/5G sem precisar de backend próprio, Firebase, TURN ou PeerJS IDs.
 *
 * Garantias:
 * - Zero trava "ID-TAKEN" ao recarregar a página ou trocar de rede.
 * - Presença com Last Will automático (fechou a aba ou caiu a internet -> slot é liberado sozinho).
 * - Failover automático entre EMQX Cloud e HiveMQ Cloud (ambos WSS público).
 * - Chat, buquês, música do rádio, horta, flores, cachorro, balanço, cadeiras e animações em tempo real.
 */
export class RelayRoomTransport {
  private roomId = 'vila';
  private clientId = getOrCreateClientId();
  private callbacks: MultiplayerCallbacks;
  private ws: WebSocket | null = null;
  private brokerIndex = 0;
  private rxBuffer: Uint8Array = new Uint8Array(0);
  private packetIdSeq = 1;
  private connected = false;
  private destroyed = false;
  private sessionSeq = 0;
  private connectTimer: number | null = null;
  private readyTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private statusGraceTimer: number | null = null;
  private remoteLeaveTimers: Record<CharacterId, number | null> = { marcos: null, noy: null };
  private lastReportedStatus: 'disconnected' | 'connecting' | 'connected' = 'disconnected';
  private hasReceivedInitialState = false;

  // Estado da sala mantido em sincronia por mensagens retidas + eventos ao vivo
  private presences = new Map<string, PresencePayload>();
  private players: Record<CharacterId, RemotePlayerState | null> = { marcos: null, noy: null };
  private dialogueHistory: DialogueMessage[] = [];
  private dialogueEpoch = 0;
  private radioState: RadioSyncState | null = null;
  private worldState: SharedWorldState | null = null;
  private seenDialogueIds = new Set<string>();
  private seenTransferIds = new Set<string>();
  private seenWorldEventIds = new Set<string>();

  // Estado local deste jogador
  private claimedCharacter: CharacterId | null = null;
  private selectingCharacter: CharacterId | null = null;
  private claimedAt: number | null = null;
  private pendingClaim: { characterId: CharacterId; initialState?: LocalStatePayload } | null = null;
  private pendingLocalState: LocalStatePayload | null = null;
  private pendingOutgoing: ClientToServerMessage[] = [];
  private lastSendAt = 0;
  private lastStateSignature = '';

  private pageUnloadBound = () => {
    if (this.claimedCharacter) {
      this.publishEvent({
        type: 'slot:released_fast',
        clientId: this.clientId,
        characterId: this.claimedCharacter,
      });
    } else if (this.selectingCharacter) {
      this.publishEvent({
        type: 'slot:selecting',
        clientId: this.clientId,
        characterId: null,
      });
    }
    this.publishOwnPresence(null, true);
    this.closeSocketCleanly(true);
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
    this.brokerIndex = 0;
    this.resetRoomMemory();
    this.clearTimers();
    this.closeSocketCleanly(false);

    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.pageUnloadBound);
      window.removeEventListener('beforeunload', this.pageUnloadBound);
      window.addEventListener('pagehide', this.pageUnloadBound);
      window.addEventListener('beforeunload', this.pageUnloadBound);
    }

    this.reportStatus('connecting', true);
    this.openBroker(this.sessionSeq);
  }

  public disconnect(): void {
    if (this.claimedCharacter) {
      this.publishEvent({
        type: 'slot:released_fast',
        clientId: this.clientId,
        characterId: this.claimedCharacter,
      });
    } else if (this.selectingCharacter) {
      this.publishEvent({
        type: 'slot:selecting',
        clientId: this.clientId,
        characterId: null,
      });
    }
    this.publishOwnPresence(null, true);
    this.destroyed = true;
    this.sessionSeq += 1;
    this.connected = false;
    this.claimedCharacter = null;
    this.selectingCharacter = null;
    this.claimedAt = null;
    this.pendingClaim = null;
    this.pendingLocalState = null;
    this.pendingOutgoing = [];
    this.lastReportedStatus = 'disconnected';

    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.pageUnloadBound);
      window.removeEventListener('beforeunload', this.pageUnloadBound);
    }

    this.clearTimers();
    this.closeSocketCleanly(true);
    this.resetRoomMemory();
  }

  public sendAction(msg: ClientToServerMessage): void {
    if (msg.type === 'slot:claim') {
      const target = msg.characterId;
      if (!VALID_CHARACTERS.has(target)) return;
      if (msg.initialState) {
        this.pendingLocalState = msg.initialState;
      }
      if (!this.connected || !this.hasReceivedInitialState) {
        this.pendingClaim = { characterId: target, initialState: msg.initialState };
        return;
      }
      this.pendingClaim = null;
      this.executeSlotClaim(target, msg.initialState);
      return;
    }

    if (msg.type === 'slot:selecting') {
      this.selectingCharacter = msg.characterId;
      if (this.connected && !this.claimedCharacter) {
        this.publishOwnPresence(null, false);
        this.publishEvent({
          type: 'slot:selecting',
          clientId: this.clientId,
          characterId: msg.characterId,
        });
      }
      return;
    }

    if (msg.type === 'slot:release') {
      const prev = this.claimedCharacter;
      this.claimedCharacter = null;
      this.selectingCharacter = null;
      this.claimedAt = null;
      this.pendingClaim = null;
      this.pendingLocalState = null;
      this.lastStateSignature = '';
      if (prev) {
        this.publishEvent({
          type: 'slot:released_fast',
          clientId: this.clientId,
          characterId: prev,
        });
      }
      this.publishOwnPresence(null, false);
      this.emitRoomSnapshot();
      return;
    }

    if (!this.connected) {
      if (
        msg.type === 'dialogue:send' ||
        msg.type === 'dialogue:clear' ||
        msg.type === 'flower:transfer' ||
        msg.type === 'radio:sync' ||
        msg.type === 'world:action'
      ) {
        if (msg.type === 'radio:sync') {
          this.pendingOutgoing = this.pendingOutgoing.filter((q) => q.type !== 'radio:sync');
        }
        this.pendingOutgoing.push(msg);
        if (this.pendingOutgoing.length > 40) {
          this.pendingOutgoing.shift();
        }
      }
      return;
    }

    this.dispatchConnectedAction(msg);
  }

  public sendPlayerState(state: LocalStatePayload, immediate = false): void {
    if (!this.claimedCharacter) return;
    this.pendingLocalState = state;
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    const now = performance.now();
    const signature = `${state.scene ?? 'village'}|${Math.round(state.x)}|${Math.round(state.y)}|${Math.round(state.z)}|${state.facing}|${state.animState}|${state.activeAction ?? ''}|${state.frameSrc}|${state.flipX ? 1 : 0}|${state.isSwimming ? 1 : 0}|${state.heldBouquet ?? ''}|${state.isSeated ? 1 : 0}`;
    if (!immediate && signature === this.lastStateSignature && now - this.lastSendAt < 550) {
      return;
    }
    if (
      !immediate &&
      now - this.lastSendAt < 75 &&
      state.activeAction === null &&
      Math.abs(state.vx) + Math.abs(state.vy) > 0
    ) {
      return;
    }
    this.lastSendAt = now;
    this.lastStateSignature = signature;

    const fullState: RemotePlayerState = {
      ...state,
      characterId: this.claimedCharacter,
      updatedAt: Date.now(),
    };
    this.players[this.claimedCharacter] = fullState;
    this.publish(`${this.topicBase()}/state/${this.claimedCharacter}`, JSON.stringify(fullState), false);
  }

  // ===================== Internal Topics & Helpers =====================

  private topicBase(): string {
    return `${TOPIC_PREFIX}/${this.roomId}`;
  }

  private resetRoomMemory(): void {
    this.presences.clear();
    this.players = { marcos: null, noy: null };
    this.dialogueHistory = [];
    this.dialogueEpoch = 0;
    this.radioState = null;
    this.worldState = null;
    this.seenDialogueIds.clear();
    this.seenTransferIds.clear();
    this.seenWorldEventIds.clear();
    this.hasReceivedInitialState = false;
    this.rxBuffer = new Uint8Array(0);
    for (const c of ['marcos', 'noy'] as CharacterId[]) {
      if (this.remoteLeaveTimers[c] !== null) {
        window.clearTimeout(this.remoteLeaveTimers[c]!);
        this.remoteLeaveTimers[c] = null;
      }
    }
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

  private computeSlotOwners(): Record<CharacterId, PresencePayload | null> {
    const now = Date.now();
    const owners: Record<CharacterId, PresencePayload | null> = { marcos: null, noy: null };

    for (const [id, p] of [...this.presences.entries()]) {
      if (id !== this.clientId && now - p.ts > PRESENCE_STALE_MS) {
        this.presences.delete(id);
        continue;
      }
      if (!p.slot || !VALID_CHARACTERS.has(p.slot)) continue;
      const existing = owners[p.slot];
      if (!existing) {
        owners[p.slot] = p;
      } else {
        // Desempate determinístico: quem reivindicou primeiro vence; empate -> menor clientId
        const pAt = p.claimedAt ?? p.ts;
        const eAt = existing.claimedAt ?? existing.ts;
        if (pAt < eAt || (pAt === eAt && p.clientId < existing.clientId)) {
          owners[p.slot] = p;
        }
      }
    }
    return owners;
  }

  private buildSnapshot(): RoomSnapshot {
    const owners = this.computeSlotOwners();
    const selectingSlots: Record<CharacterId, boolean> = { marcos: false, noy: false };
    const now = Date.now();
    for (const [id, p] of this.presences.entries()) {
      if (id === this.clientId) continue;
      if (now - p.ts > PRESENCE_STALE_MS) continue;
      if (!p.slot && p.selecting && VALID_CHARACTERS.has(p.selecting) && !owners[p.selecting]) {
        selectingSlots[p.selecting] = true;
      }
    }
    return {
      roomId: this.roomId,
      slots: {
        marcos: owners.marcos !== null,
        noy: owners.noy !== null,
      },
      selectingSlots,
      players: {
        marcos: owners.marcos ? this.players.marcos : null,
        noy: owners.noy ? this.players.noy : null,
      },
      dialogueHistory: this.dialogueHistory,
      dialogueEpoch: this.dialogueEpoch,
      assignedSlot: this.claimedCharacter,
      radioState: this.radioState,
      worldState: this.worldState,
    };
  }

  private emitRoomSnapshot(): void {
    this.callbacks.onRoomState?.(this.buildSnapshot());
  }

  // ===================== WebSocket & MQTT Lifecycle =====================

  private openBroker(seq: number): void {
    if (this.destroyed || seq !== this.sessionSeq) return;
    const brokerUrl = RELAY_BROKERS[this.brokerIndex % RELAY_BROKERS.length];

    let ws: WebSocket;
    try {
      ws = new WebSocket(brokerUrl, 'mqtt');
      ws.binaryType = 'arraybuffer';
    } catch {
      this.tryNextBroker(seq, 700);
      return;
    }

    this.ws = ws;
    this.rxBuffer = new Uint8Array(0);
    this.clearConnectTimer();
    this.connectTimer = window.setTimeout(() => {
      if (this.destroyed || seq !== this.sessionSeq || this.ws !== ws) return;
      if (!this.connected) {
        this.closeSocketCleanly(false);
        this.tryNextBroker(seq, 350);
      }
    }, CONNECT_TIMEOUT_MS);

    ws.onopen = () => {
      if (this.destroyed || seq !== this.sessionSeq || this.ws !== ws) return;
      const mqttId = buildShortMqttClientId(this.clientId);
      const willTopic = `${this.topicBase()}/presence/${this.clientId}`;
      try {
        ws.send(buildConnectPacket(mqttId, willTopic).slice());
      } catch {
        this.closeSocketCleanly(false);
        this.tryNextBroker(seq, 500);
      }
    };

    ws.onmessage = (event) => {
      if (this.destroyed || seq !== this.sessionSeq || this.ws !== ws) return;
      if (!(event.data instanceof ArrayBuffer)) return;
      const chunk = new Uint8Array(event.data);
      this.rxBuffer = this.rxBuffer.length === 0 ? chunk : concatBytes([this.rxBuffer, chunk]);
      this.drainIncomingPackets(seq);
    };

    ws.onerror = () => {
      if (this.destroyed || seq !== this.sessionSeq || this.ws !== ws) return;
      if (!this.connected) {
        this.clearConnectTimer();
        this.closeSocketCleanly(false);
        this.tryNextBroker(seq, 450);
      }
    };

    ws.onclose = () => {
      if (this.destroyed || seq !== this.sessionSeq || this.ws !== ws) return;
      this.clearConnectTimer();
      this.clearReadyTimer();
      this.ws = null;
      const wasConnected = this.connected;
      this.connected = false;
      this.hasReceivedInitialState = false;
      if (wasConnected) {
        this.reportStatus('connecting');
      }
      this.scheduleReconnect(seq, wasConnected ? 900 : 600);
    };
  }

  private tryNextBroker(seq: number, delayMs: number): void {
    this.brokerIndex = (this.brokerIndex + 1) % RELAY_BROKERS.length;
    this.scheduleReconnect(seq, delayMs);
  }

  private scheduleReconnect(seq: number, delayMs: number): void {
    if (this.destroyed || seq !== this.sessionSeq) return;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
    }
    this.reconnectTimer = window.setTimeout(() => {
      if (this.destroyed || seq !== this.sessionSeq) return;
      this.openBroker(seq);
    }, delayMs);
  }

  private drainIncomingPackets(seq: number): void {
    while (this.rxBuffer.length > 0 && !this.destroyed && seq === this.sessionSeq) {
      let decoded: { packet: DecodedPacket; bytesRead: number } | null;
      try {
        decoded = tryDecodePacket(this.rxBuffer);
      } catch {
        this.closeSocketCleanly(false);
        this.tryNextBroker(seq, 700);
        return;
      }
      if (!decoded) break;
      this.rxBuffer = this.rxBuffer.subarray(decoded.bytesRead);
      this.handleMqttPacket(seq, decoded.packet);
    }
  }

  private handleMqttPacket(seq: number, packet: DecodedPacket): void {
    // CONNACK
    if (packet.type === 2) {
      const returnCode = packet.body[1] ?? 0xff;
      if (returnCode !== 0) {
        this.closeSocketCleanly(false);
        this.tryNextBroker(seq, 600);
        return;
      }
      const base = this.topicBase();
      const pid = this.packetIdSeq++ & 0xffff || 1;
      const topics = [
        `${base}/presence/+`,
        `${base}/state/+`,
        `${base}/evt`,
        `${base}/radio`,
        `${base}/world`,
        `${base}/chat`,
      ];
      this.rawSend(buildSubscribePacket(pid, topics));
      this.startKeepAliveTimers(seq);
      return;
    }

    // SUBACK
    if (packet.type === 9) {
      this.clearConnectTimer();
      this.connected = true;
      this.reportStatus('connected');

      // Janela ultrarrápida (100ms) para pacotes retidos terminarem de chegar
      // antes de decidir conflito ao entrar; a tela já atualiza imediatamente via presence.
      this.clearReadyTimer();
      this.readyTimer = window.setTimeout(() => {
        this.readyTimer = null;
        if (this.destroyed || seq !== this.sessionSeq || !this.connected) return;
        this.hasReceivedInitialState = true;
        this.publishOwnPresence(this.claimedCharacter, false);
        if (!this.claimedCharacter && this.selectingCharacter) {
          this.publishEvent({
            type: 'slot:selecting',
            clientId: this.clientId,
            characterId: this.selectingCharacter,
          });
        }
        this.publishEvent({ type: 'sync:request', fromClientId: this.clientId });
        this.emitRoomSnapshot();

        if (this.pendingClaim) {
          const claim = this.pendingClaim;
          this.pendingClaim = null;
          this.executeSlotClaim(claim.characterId, claim.initialState);
        } else if (this.claimedCharacter) {
          this.publishOwnPresence(this.claimedCharacter, false);
          if (this.pendingLocalState) {
            this.sendPlayerState(this.pendingLocalState, true);
          }
        }

        this.flushPendingOutgoing();
      }, 100);
      return;
    }

    // PUBLISH
    if (packet.type === 3) {
      const parsed = parsePublishBody(packet.body);
      if (!parsed) return;
      this.handleTopicMessage(parsed.topic, parsed.payload);
      return;
    }

    // PINGRESP (13) — ignorado com segurança
  }

  private handleTopicMessage(topic: string, payload: string): void {
    const base = this.topicBase();

    if (topic.startsWith(`${base}/presence/`)) {
      const peerClientId = topic.slice(`${base}/presence/`.length);
      if (!peerClientId) return;
      this.handlePresenceMessage(peerClientId, payload);
      return;
    }

    if (topic.startsWith(`${base}/state/`)) {
      const charId = topic.slice(`${base}/state/`.length) as CharacterId;
      if (!VALID_CHARACTERS.has(charId) || !payload) return;
      if (charId === this.claimedCharacter) return;
      try {
        const state = JSON.parse(payload) as RemotePlayerState;
        if (!state || state.characterId !== charId) return;
        this.cancelRemoteLeave(charId);
        this.players[charId] = state;
        this.callbacks.onRemotePlayerState?.(state);
      } catch {
        // Ignora pacote corrompido
      }
      return;
    }

    if (topic === `${base}/evt`) {
      if (!payload) return;
      try {
        const env = JSON.parse(payload) as RelayEventEnvelope;
        if (env && typeof env === 'object') {
          this.handleRelayEvent(env);
        }
      } catch {
        // Ignora pacote corrompido
      }
      return;
    }

    if (topic === `${base}/radio`) {
      if (!payload) return;
      try {
        const state = JSON.parse(payload) as RadioSyncState;
        if (!state || typeof state.updatedAt !== 'number') return;
        if (!this.radioState || state.updatedAt >= this.radioState.updatedAt) {
          this.radioState = state;
          if (state.updatedBy !== this.claimedCharacter) {
            this.callbacks.onRadioState?.(state);
          } else if (!this.hasReceivedInitialState) {
            this.callbacks.onRadioState?.(state);
          }
        }
      } catch {
        // Ignora pacote corrompido
      }
      return;
    }

    if (topic === `${base}/world`) {
      if (!payload) return;
      try {
        const wsState = JSON.parse(payload) as SharedWorldState;
        if (!wsState || typeof wsState.updatedAt !== 'number') return;
        if (!this.worldState || wsState.updatedAt > this.worldState.updatedAt) {
          this.worldState = wsState;
          this.emitRoomSnapshot();
        }
      } catch {
        // Ignora pacote corrompido
      }
      return;
    }

    if (topic === `${base}/chat`) {
      if (!payload) return;
      try {
        const retained = JSON.parse(payload) as RetainedChatPayload;
        if (!retained || !Array.isArray(retained.messages)) return;
        if (retained.epoch > this.dialogueEpoch) {
          this.dialogueEpoch = retained.epoch;
          this.dialogueHistory = [];
          this.seenDialogueIds.clear();
          this.callbacks.onDialogueCleared?.();
        }
        let added = false;
        for (const msg of retained.messages) {
          if (!msg || !msg.id || this.seenDialogueIds.has(msg.id)) continue;
          this.seenDialogueIds.add(msg.id);
          this.dialogueHistory.push(msg);
          added = true;
        }
        if (added) {
          this.dialogueHistory.sort((a, b) => a.timestamp - b.timestamp);
          if (this.dialogueHistory.length > MAX_DIALOGUE_HISTORY) {
            this.dialogueHistory = this.dialogueHistory.slice(-MAX_DIALOGUE_HISTORY);
          }
          if (this.hasReceivedInitialState) {
            this.emitRoomSnapshot();
          }
        }
      } catch {
        // Ignora pacote corrompido
      }
    }
  }

  private handlePresenceMessage(peerClientId: string, payload: string): void {
    const prevOwners = this.computeSlotOwners();

    if (!payload) {
      this.presences.delete(peerClientId);
    } else {
      try {
        const data = JSON.parse(payload) as PresencePayload;
        if (!data || !data.online) {
          this.presences.delete(peerClientId);
        } else {
          this.presences.set(peerClientId, { ...data, clientId: peerClientId });
        }
      } catch {
        return;
      }
    }

    const nextOwners = this.computeSlotOwners();

    // Verifica se perdemos disputa simultânea de slot
    if (this.claimedCharacter) {
      const winner = nextOwners[this.claimedCharacter];
      if (winner && winner.clientId !== this.clientId) {
        const lost = this.claimedCharacter;
        this.claimedCharacter = null;
        this.claimedAt = null;
        this.publishOwnPresence(null, false);
        this.callbacks.onSlotRejected?.(
          lost,
          `${lost === 'marcos' ? 'Marcos' : 'Noy'} já está sendo controlado por outro jogador.`,
          this.buildSnapshot(),
        );
        return;
      }
    }

    // Tolerância de 5s antes de remover o outro jogador em micro-quedas
    for (const charId of ['marcos', 'noy'] as CharacterId[]) {
      if (charId === this.claimedCharacter) continue;
      if (nextOwners[charId]) {
        this.cancelRemoteLeave(charId);
      } else if (prevOwners[charId] && !nextOwners[charId]) {
        this.scheduleRemoteLeave(charId);
      }
    }

    // Atualiza a UI imediatamente (sem esperar readyTimer) para o outro jogador nunca atrasar
    this.emitRoomSnapshot();
  }

  private handleRelayEvent(env: RelayEventEnvelope): void {
    switch (env.type) {
      case 'dialogue:message': {
        const msg = env.message;
        if (!msg || !msg.id) return;
        if (!this.seenDialogueIds.has(msg.id)) {
          this.seenDialogueIds.add(msg.id);
          this.dialogueHistory.push(msg);
          if (this.dialogueHistory.length > MAX_DIALOGUE_HISTORY) {
            this.dialogueHistory.shift();
          }
        }
        this.callbacks.onDialogueMessage?.(msg);
        break;
      }
      case 'dialogue:cleared': {
        this.dialogueEpoch = Math.max(this.dialogueEpoch + 1, env.epoch ?? 0);
        this.dialogueHistory = [];
        this.seenDialogueIds.clear();
        this.callbacks.onDialogueCleared?.();
        break;
      }
      case 'flower:transfer': {
        const transfer = env.transfer;
        if (!transfer || !transfer.id || this.seenTransferIds.has(transfer.id)) return;
        if (this.seenTransferIds.size > 400) this.seenTransferIds.clear();
        this.seenTransferIds.add(transfer.id);
        this.callbacks.onFlowerTransferred?.(transfer);
        break;
      }
      case 'slot:claimed_fast': {
        if (env.clientId === this.clientId || !VALID_CHARACTERS.has(env.characterId)) return;
        const prev = this.presences.get(env.clientId);
        this.presences.set(env.clientId, {
          clientId: env.clientId,
          online: true,
          slot: env.characterId,
          selecting: null,
          claimedAt: env.claimedAt,
          ts: Date.now(),
        });
        this.cancelRemoteLeave(env.characterId);
        // Se perdemos uma disputa simultânea de slot, rejeita imediatamente
        if (this.claimedCharacter === env.characterId) {
          const myAt = this.claimedAt ?? Date.now();
          if (
            env.claimedAt < myAt ||
            (env.claimedAt === myAt && env.clientId < this.clientId)
          ) {
            const lost = this.claimedCharacter;
            this.claimedCharacter = null;
            this.claimedAt = null;
            this.publishOwnPresence(null, false);
            this.callbacks.onSlotRejected?.(
              lost,
              `${lost === 'marcos' ? 'Marcos' : 'Noy'} já está sendo controlado por outro jogador.`,
              this.buildSnapshot(),
            );
            return;
          }
        }
        if (!prev || prev.slot !== env.characterId) {
          this.emitRoomSnapshot();
        }
        break;
      }
      case 'slot:released_fast': {
        if (env.clientId === this.clientId) return;
        const existing = this.presences.get(env.clientId);
        if (existing) {
          existing.slot = null;
          existing.selecting = null;
          existing.claimedAt = null;
          existing.ts = Date.now();
        }
        if (env.characterId !== this.claimedCharacter) {
          this.cancelRemoteLeave(env.characterId);
          this.players[env.characterId] = null;
          this.callbacks.onRemotePlayerLeft?.(env.characterId);
        }
        this.emitRoomSnapshot();
        break;
      }
      case 'slot:selecting': {
        if (env.clientId === this.clientId) return;
        const existing = this.presences.get(env.clientId);
        this.presences.set(env.clientId, {
          clientId: env.clientId,
          online: true,
          slot: existing?.slot ?? null,
          selecting: env.characterId,
          claimedAt: existing?.claimedAt ?? null,
          ts: Date.now(),
        });
        this.emitRoomSnapshot();
        break;
      }
      case 'world:event': {
        const event = env.event;
        if (!event || !event.id || this.seenWorldEventIds.has(event.id)) return;
        if (this.seenWorldEventIds.size > 400) this.seenWorldEventIds.clear();
        this.seenWorldEventIds.add(event.id);
        if (env.fromClientId === this.clientId) return;
        this.callbacks.onWorldEvent?.(event);
        break;
      }
      case 'sync:request': {
        if (env.fromClientId === this.clientId) return;
        if (!this.claimedCharacter) return;
        this.publishEvent({
          type: 'sync:bundle',
          toClientId: env.fromClientId,
          fromClientId: this.clientId,
          playerState: this.players[this.claimedCharacter],
          radioState: this.radioState,
          worldState: this.worldState,
          dialogueHistory: this.dialogueHistory.slice(-MAX_RETAINED_DIALOGUE),
          dialogueEpoch: this.dialogueEpoch,
        });
        break;
      }
      case 'sync:bundle': {
        if (env.fromClientId === this.clientId) return;
        if (env.toClientId !== this.clientId) return;
        if (
          env.playerState &&
          env.playerState.characterId !== this.claimedCharacter &&
          VALID_CHARACTERS.has(env.playerState.characterId)
        ) {
          this.cancelRemoteLeave(env.playerState.characterId);
          this.players[env.playerState.characterId] = env.playerState;
          this.callbacks.onRemotePlayerState?.(env.playerState);
        }
        if (env.radioState && (!this.radioState || env.radioState.updatedAt > this.radioState.updatedAt)) {
          this.radioState = env.radioState;
          this.callbacks.onRadioState?.(env.radioState);
        }
        if (env.worldState && (!this.worldState || env.worldState.updatedAt > this.worldState.updatedAt)) {
          this.worldState = env.worldState;
        }
        if (Array.isArray(env.dialogueHistory) && env.dialogueHistory.length > 0) {
          let added = false;
          for (const msg of env.dialogueHistory) {
            if (!msg || !msg.id || this.seenDialogueIds.has(msg.id)) continue;
            this.seenDialogueIds.add(msg.id);
            this.dialogueHistory.push(msg);
            added = true;
          }
          if (added) {
            this.dialogueHistory.sort((a, b) => a.timestamp - b.timestamp);
            if (this.dialogueHistory.length > MAX_DIALOGUE_HISTORY) {
              this.dialogueHistory = this.dialogueHistory.slice(-MAX_DIALOGUE_HISTORY);
            }
          }
        }
        this.emitRoomSnapshot();
        break;
      }
    }
  }

  // ===================== Actions =====================

  private executeSlotClaim(characterId: CharacterId, initialState?: LocalStatePayload): void {
    const owners = this.computeSlotOwners();
    const existingOwner = owners[characterId];
    if (existingOwner && existingOwner.clientId !== this.clientId) {
      this.callbacks.onSlotRejected?.(
        characterId,
        `${characterId === 'marcos' ? 'Marcos' : 'Noy'} já está sendo controlado por outro jogador.`,
        this.buildSnapshot(),
      );
      return;
    }

    this.claimedCharacter = characterId;
    this.selectingCharacter = null;
    this.claimedAt = Date.now();
    // Publica evento instantâneo ao vivo + presença retida para o outro player ver na hora
    this.publishEvent({
      type: 'slot:claimed_fast',
      clientId: this.clientId,
      characterId,
      claimedAt: this.claimedAt,
    });
    this.publishOwnPresence(characterId, false);

    const init = initialState ?? this.pendingLocalState;
    const fullState: RemotePlayerState = {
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
      updatedAt: Date.now(),
    };
    this.players[characterId] = fullState;
    this.publish(`${this.topicBase()}/state/${characterId}`, JSON.stringify(fullState), false);
    this.callbacks.onSlotClaimed?.(characterId, this.buildSnapshot());
  }

  private dispatchConnectedAction(msg: ClientToServerMessage): void {
    if (msg.type === 'room:request_state') {
      this.publishEvent({ type: 'sync:request', fromClientId: this.clientId });
      this.emitRoomSnapshot();
      return;
    }

    if (msg.type === 'dialogue:send') {
      const charId = this.claimedCharacter ?? msg.characterId;
      if (!VALID_CHARACTERS.has(charId)) return;
      const text = msg.text.replace(/\s+/g, ' ').trim().slice(0, MAX_DIALOGUE_LENGTH);
      if (!text) return;
      const message: DialogueMessage = {
        id: msg.id,
        characterId: charId,
        text,
        timestamp: Date.now(),
      };
      if (!this.seenDialogueIds.has(message.id)) {
        this.seenDialogueIds.add(message.id);
        this.dialogueHistory.push(message);
        if (this.dialogueHistory.length > MAX_DIALOGUE_HISTORY) {
          this.dialogueHistory.shift();
        }
      }
      this.publishEvent({ type: 'dialogue:message', message, fromClientId: this.clientId });
      this.publishRetainedChat();
      return;
    }

    if (msg.type === 'dialogue:clear') {
      this.dialogueEpoch += 1;
      this.dialogueHistory = [];
      this.seenDialogueIds.clear();
      this.publishEvent({
        type: 'dialogue:cleared',
        epoch: this.dialogueEpoch,
        fromClientId: this.clientId,
      });
      this.publishRetainedChat();
      return;
    }

    if (msg.type === 'flower:transfer') {
      const fromId = this.claimedCharacter;
      if (!fromId) {
        this.callbacks.onFlowerTransferRejected?.(
          msg.id,
          'Você precisa entrar na sala para transferir flores.',
        );
        return;
      }
      const targetId: CharacterId =
        msg.toCharacterId && VALID_CHARACTERS.has(msg.toCharacterId)
          ? msg.toCharacterId
          : fromId === 'marcos'
            ? 'noy'
            : 'marcos';
      const owners = this.computeSlotOwners();
      if (targetId === fromId || !owners[targetId]) {
        this.callbacks.onFlowerTransferRejected?.(
          msg.id,
          `${targetId === 'marcos' ? 'Marcos' : 'Noy'} não está online na sala.`,
        );
        return;
      }
      const transfer: FlowerTransferEvent = {
        id: msg.id,
        fromCharacterId: fromId,
        toCharacterId: targetId,
        flowerType: msg.flowerType,
        timestamp: Date.now(),
      };
      this.seenTransferIds.add(transfer.id);
      this.publishEvent({ type: 'flower:transfer', transfer, fromClientId: this.clientId });
      this.callbacks.onFlowerTransferred?.(transfer);
      return;
    }

    if (msg.type === 'radio:sync') {
      const updatedBy: CharacterId = this.claimedCharacter ?? 'marcos';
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
      this.radioState = state;
      this.publish(`${this.topicBase()}/radio`, JSON.stringify(state), true);
      return;
    }

    if (msg.type === 'world:action') {
      const byCharacterId: CharacterId = this.claimedCharacter ?? 'marcos';
      this.applyWorldActionLocally(byCharacterId, msg.action);
      const event: WorldActionEvent = {
        id: msg.id,
        byCharacterId,
        timestamp: Date.now(),
        action: msg.action,
      };
      this.seenWorldEventIds.add(event.id);
      this.publishEvent({ type: 'world:event', event, fromClientId: this.clientId });
      if (msg.action.kind !== 'player:action' && this.worldState) {
        this.publish(`${this.topicBase()}/world`, JSON.stringify(this.worldState), true);
      }
    }
  }

  private ensureWorldState(): SharedWorldState {
    if (!this.worldState) {
      this.worldState = {
        plots: [],
        placedFlowers: { breakfast_table: null, picnic_blanket: null },
        bushCooldowns: {},
        dogTargetCharacterId: null,
        swingOccupiedBy: null,
        chairsOccupiedBy: { left: null, right: null },
        updatedAt: Date.now(),
      };
    }
    return this.worldState;
  }

  private applyWorldActionLocally(byCharacterId: CharacterId, act: WorldActionPayload): void {
    if (act.kind === 'player:action') return;
    const ws = this.ensureWorldState();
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
        ws.swingOccupiedBy = act.occupied
          ? byCharacterId
          : ws.swingOccupiedBy === byCharacterId
            ? null
            : ws.swingOccupiedBy;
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

  private flushPendingOutgoing(): void {
    if (this.pendingOutgoing.length === 0) return;
    const queued = [...this.pendingOutgoing];
    this.pendingOutgoing = [];
    for (const msg of queued) {
      this.dispatchConnectedAction(msg);
    }
  }

  // ===================== Publish & Timers =====================

  private publishOwnPresence(slot: CharacterId | null, clear: boolean): void {
    const topic = `${this.topicBase()}/presence/${this.clientId}`;
    if (clear) {
      this.presences.delete(this.clientId);
      this.publish(topic, '', true);
      return;
    }
    const payload: PresencePayload = {
      clientId: this.clientId,
      online: true,
      slot,
      selecting: slot ? null : this.selectingCharacter,
      claimedAt: slot ? (this.claimedAt ?? Date.now()) : null,
      ts: Date.now(),
    };
    this.presences.set(this.clientId, payload);
    this.publish(topic, JSON.stringify(payload), true);
  }

  private publishRetainedChat(): void {
    const payload: RetainedChatPayload = {
      epoch: this.dialogueEpoch,
      messages: this.dialogueHistory.slice(-MAX_RETAINED_DIALOGUE),
    };
    this.publish(`${this.topicBase()}/chat`, JSON.stringify(payload), true);
  }

  private publishEvent(env: RelayEventEnvelope): void {
    this.publish(`${this.topicBase()}/evt`, JSON.stringify(env), false);
  }

  private publish(topic: string, payload: string, retain: boolean): void {
    this.rawSend(buildPublishPacket(topic, payload, retain));
  }

  private rawSend(packet: Uint8Array): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(packet.slice());
    } catch {
      // Próximo heartbeat ou reconexão recupera
    }
  }

  private startKeepAliveTimers(seq: number): void {
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    if (this.heartbeatTimer !== null) window.clearInterval(this.heartbeatTimer);

    this.pingTimer = window.setInterval(() => {
      if (this.destroyed || seq !== this.sessionSeq) return;
      this.rawSend(PINGREQ_PACKET);
    }, PING_MS);

    this.heartbeatTimer = window.setInterval(() => {
      if (this.destroyed || seq !== this.sessionSeq || !this.connected) return;
      this.publishOwnPresence(this.claimedCharacter, false);
    }, HEARTBEAT_MS);
  }

  private cancelRemoteLeave(charId: CharacterId): void {
    const t = this.remoteLeaveTimers[charId];
    if (t !== null) {
      window.clearTimeout(t);
      this.remoteLeaveTimers[charId] = null;
    }
  }

  private scheduleRemoteLeave(charId: CharacterId): void {
    if (this.remoteLeaveTimers[charId] !== null) return;
    this.remoteLeaveTimers[charId] = window.setTimeout(() => {
      this.remoteLeaveTimers[charId] = null;
      const owners = this.computeSlotOwners();
      if (!owners[charId]) {
        this.players[charId] = null;
        this.callbacks.onRemotePlayerLeft?.(charId);
        this.emitRoomSnapshot();
      }
    }, DISCONNECT_GRACE_MS);
  }

  private closeSocketCleanly(sendDisconnectPacket: boolean): void {
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    if (sendDisconnectPacket && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(DISCONNECT_PACKET);
      } catch {
        // Sem ação
      }
    }
    try {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      ws.close();
    } catch {
      // Sem ação
    }
  }

  private clearConnectTimer(): void {
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  private clearReadyTimer(): void {
    if (this.readyTimer !== null) {
      window.clearTimeout(this.readyTimer);
      this.readyTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearConnectTimer();
    this.clearReadyTimer();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.statusGraceTimer !== null) {
      window.clearTimeout(this.statusGraceTimer);
      this.statusGraceTimer = null;
    }
    for (const c of ['marcos', 'noy'] as CharacterId[]) {
      this.cancelRemoteLeave(c);
    }
  }
}
