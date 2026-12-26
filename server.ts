import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';

type CharacterId = 'marcos' | 'noy';

interface RemotePlayerState {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  facing: string;
  animState: string;
  activeAction: string | null;
  frameSrc: string;
  flipX: boolean;
  scale: number;
  waterDepth: number;
  isSwimming: boolean;
  heldBouquet: string | null;
  isSeated: boolean;
  scene: 'village' | 'house_downstairs' | 'house_upstairs';
  updatedAt: number;
}

interface DialogueMessage {
  id: string;
  characterId: CharacterId;
  text: string;
  timestamp: number;
}

interface FlowerTransferEvent {
  id: string;
  fromCharacterId: CharacterId;
  toCharacterId: CharacterId;
  flowerType: 'pinkFlower' | 'whiteFlower';
  timestamp: number;
}

interface RadioSyncSlot {
  id: number;
  url: string;
  label: string;
}

interface RadioSyncState {
  activeSlot: number | null;
  videoId: string | null;
  url: string;
  isPlaying: boolean;
  slots: RadioSyncSlot[];
  updatedAt: number;
  updatedBy: CharacterId;
}

interface ClientConn {
  id: string;
  transport: 'ws' | 'http';
  ws: WebSocket | null;
  roomId: string;
  characterId: CharacterId | null;
  selectingCharacterId?: CharacterId | null;
  alive: boolean;
  lastSeenAt: number;
  disconnectTimer: NodeJS.Timeout | null;
}

interface SharedGardenPlotState {
  id: number;
  crop: 'carrot' | 'tomato' | 'lettuce' | 'strawberry' | null;
  stage: 0 | 1 | 2 | 3;
  watered: boolean;
  growthProgress: number;
}

interface SharedWorldState {
  plots: SharedGardenPlotState[];
  placedFlowers: { breakfast_table: 'pinkFlower' | 'whiteFlower' | null; picnic_blanket: 'pinkFlower' | 'whiteFlower' | null };
  bushCooldowns: Record<string, number>;
  dogTargetCharacterId: CharacterId | null;
  swingOccupiedBy: CharacterId | null;
  chairsOccupiedBy: { left: CharacterId | null; right: CharacterId | null };
  updatedAt: number;
}

interface WorldActionEventRecord {
  id: string;
  byCharacterId: CharacterId;
  timestamp: number;
  action: Record<string, unknown>;
}

interface RoomState {
  roomId: string;
  clients: Map<string, ClientConn>;
  slotOwners: Record<CharacterId, ClientConn | null>;
  players: Record<CharacterId, RemotePlayerState | null>;
  dialogueHistory: DialogueMessage[];
  dialogueEpoch: number;
  recentTransfers: FlowerTransferEvent[];
  recentWorldEvents: WorldActionEventRecord[];
  seenDialogueIds: Set<string>;
  seenTransferIds: Set<string>;
  seenWorldEventIds: Set<string>;
  radioState: RadioSyncState | null;
  worldState: SharedWorldState | null;
}

const PORT = 3000;
const HOST = '0.0.0.0';
const MAX_DIALOGUE_HISTORY = 200;
const MAX_DIALOGUE_LENGTH = 240;
const TRANSFER_TTL_MS = 60_000;
const WORLD_EVENT_TTL_MS = 30_000;
const MAX_RECENT_WORLD_EVENTS = 40;
const HTTP_CLIENT_TIMEOUT_MS = 12_000;
const WS_CLIENT_TIMEOUT_MS = 30_000;
const WORLD_HALF_W = 2450;
const WORLD_HALF_H = 1650;

const VALID_CHARACTERS = new Set<CharacterId>(['marcos', 'noy']);
const VALID_FACING = new Set([
  'down',
  'up',
  'left',
  'right',
  'down_right',
  'down_left',
  'up_right',
  'up_left',
]);
const VALID_ANIM = new Set(['idle', 'walk', 'run', 'jump', 'land']);

const rooms = new Map<string, RoomState>();

function sanitizeRoomId(raw: string | null | undefined): string {
  if (!raw) return 'vila';
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
  return cleaned || 'vila';
}

function sanitizeClientId(raw: unknown): string {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (cleaned.length >= 4) return cleaned;
  }
  return `cli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function getOrCreateRoom(roomId: string): RoomState {
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      roomId,
      clients: new Map<string, ClientConn>(),
      slotOwners: { marcos: null, noy: null },
      players: { marcos: null, noy: null },
      dialogueHistory: [],
      dialogueEpoch: 0,
      recentTransfers: [],
      recentWorldEvents: [],
      seenDialogueIds: new Set<string>(),
      seenTransferIds: new Set<string>(),
      seenWorldEventIds: new Set<string>(),
      radioState: null,
      worldState: null,
    };
  rooms.set(roomId, room);
  }
  return room;
}

function pruneRecentTransfers(room: RoomState): void {
  const cutoff = Date.now() - TRANSFER_TTL_MS;
  if (room.recentTransfers.length > 0 && room.recentTransfers[0].timestamp < cutoff) {
    room.recentTransfers = room.recentTransfers.filter((t) => t.timestamp >= cutoff);
  }
}

function pruneRecentWorldEvents(room: RoomState): void {
  const cutoff = Date.now() - WORLD_EVENT_TTL_MS;
  if (room.recentWorldEvents.length > 0 && room.recentWorldEvents[0].timestamp < cutoff) {
    room.recentWorldEvents = room.recentWorldEvents.filter((e) => e.timestamp >= cutoff);
  }
}

function buildRoomSnapshot(room: RoomState, assignedSlot: CharacterId | null) {
  pruneRecentTransfers(room);
  pruneRecentWorldEvents(room);
  const selectingSlots: Record<CharacterId, boolean> = { marcos: false, noy: false };
  for (const client of room.clients.values()) {
    if (
      !client.characterId &&
      client.selectingCharacterId &&
      !room.slotOwners[client.selectingCharacterId]
    ) {
      selectingSlots[client.selectingCharacterId] = true;
    }
  }
  return {
    roomId: room.roomId,
    slots: {
      marcos: room.slotOwners.marcos !== null,
      noy: room.slotOwners.noy !== null,
    },
    selectingSlots,
    players: {
      marcos: room.players.marcos,
      noy: room.players.noy,
    },
    dialogueHistory: room.dialogueHistory,
    dialogueEpoch: room.dialogueEpoch,
    recentTransfers: room.recentTransfers,
    recentWorldEvents: room.recentWorldEvents,
    assignedSlot,
    radioState: room.radioState,
    worldState: room.worldState,
  };
}

function sendJson(ws: WebSocket | null, payload: unknown): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoomWs(room: RoomState, payload: unknown, except?: ClientConn): void {
  const serialized = JSON.stringify(payload);
  for (const conn of room.clients.values()) {
    if (conn === except) continue;
    if (conn.ws && conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(serialized);
    }
  }
}

function broadcastRoomStateWs(room: RoomState): void {
  for (const conn of room.clients.values()) {
    if (conn.ws && conn.ws.readyState === WebSocket.OPEN) {
      sendJson(conn.ws, {
        type: 'room:state',
        room: buildRoomSnapshot(room, conn.characterId),
      });
    }
  }
}

function clampNum(v: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizePlayerState(
  characterId: CharacterId,
  raw: Record<string, unknown>,
): RemotePlayerState {
  const rawFacing = typeof raw.facing === 'string' && VALID_FACING.has(raw.facing) ? raw.facing : 'down';
  const rawAnim = typeof raw.animState === 'string' && VALID_ANIM.has(raw.animState) ? raw.animState : 'idle';
  const frameSrc =
    typeof raw.frameSrc === 'string' && raw.frameSrc.startsWith('/assets/') && raw.frameSrc.length <= 180
      ? raw.frameSrc
      : characterId === 'noy'
        ? '/assets/aistudio/clara/idle_down.png'
        : '/assets/aistudio/idle_poses_01_04f2f7eb.png';
  const activeAction =
    typeof raw.activeAction === 'string' && /^[a-z_]{1,32}$/.test(raw.activeAction)
      ? raw.activeAction
      : null;
  const heldBouquet =
    raw.heldBouquet === 'pinkFlower' || raw.heldBouquet === 'whiteFlower'
      ? raw.heldBouquet
      : null;

  return {
    characterId,
    x: clampNum(raw.x, -WORLD_HALF_W, WORLD_HALF_W, -292),
    y: clampNum(raw.y, -WORLD_HALF_H, WORLD_HALF_H, 120),
    z: clampNum(raw.z, 0, 260, 0),
    vx: clampNum(raw.vx, -900, 900, 0),
    vy: clampNum(raw.vy, -900, 900, 0),
    facing: rawFacing,
    animState: rawAnim,
    activeAction,
    frameSrc,
    flipX: Boolean(raw.flipX),
    scale: clampNum(raw.scale, 0.2, 2.0, 0.64),
    waterDepth: clampNum(raw.waterDepth, 0, 1, 0),
    isSwimming: Boolean(raw.isSwimming),
    heldBouquet,
    isSeated: Boolean(raw.isSeated),
    scene:
      raw.scene === 'house_downstairs' || raw.scene === 'house_upstairs'
        ? raw.scene
        : 'village',
    updatedAt: Date.now(),
  };
}

function releaseSlot(room: RoomState, conn: ClientConn): void {
  const slot = conn.characterId;
  if (!slot) return;
  if (room.slotOwners[slot]?.id === conn.id) {
    room.slotOwners[slot] = null;
    room.players[slot] = null;
    broadcastRoomWs(room, { type: 'player:left', characterId: slot }, conn);
  }
  conn.characterId = null;
}

function removeClient(room: RoomState, conn: ClientConn): void {
  if (conn.disconnectTimer) {
    clearTimeout(conn.disconnectTimer);
    conn.disconnectTimer = null;
  }
  releaseSlot(room, conn);
  if (room.clients.get(conn.id) === conn) {
    room.clients.delete(conn.id);
  }
  if (room.clients.size === 0) {
    rooms.delete(room.roomId);
  } else {
    broadcastRoomStateWs(room);
  }
}

function scheduleRemoveClient(room: RoomState, conn: ClientConn, delayMs = 4000): void {
  if (conn.disconnectTimer) {
    clearTimeout(conn.disconnectTimer);
  }
  conn.disconnectTimer = setTimeout(() => {
    conn.disconnectTimer = null;
    if (room.clients.get(conn.id) === conn && (!conn.ws || conn.ws.readyState !== WebSocket.OPEN)) {
      if (conn.transport === 'http' && Date.now() - conn.lastSeenAt < HTTP_CLIENT_TIMEOUT_MS) {
        return;
      }
      removeClient(room, conn);
    }
  }, delayMs);
}

function registerOrRefreshHttpClient(room: RoomState, clientId: string): ClientConn {
  const existing = room.clients.get(clientId);
  if (existing) {
    if (existing.disconnectTimer) {
      clearTimeout(existing.disconnectTimer);
      existing.disconnectTimer = null;
    }
    existing.alive = true;
    existing.lastSeenAt = Date.now();
    // Se antes estava como WS e caiu para HTTP, mantém o slot sem derrubar
    if (existing.transport !== 'http' && (!existing.ws || existing.ws.readyState !== WebSocket.OPEN)) {
      existing.transport = 'http';
      existing.ws = null;
    }
    return existing;
  }
  const conn: ClientConn = {
    id: clientId,
    transport: 'http',
    ws: null,
    roomId: room.roomId,
    characterId: null,
    alive: true,
    lastSeenAt: Date.now(),
    disconnectTimer: null,
  };
  room.clients.set(clientId, conn);
  return conn;
}

function processRoomMessage(
  room: RoomState,
  conn: ClientConn,
  msg: Record<string, unknown>,
): unknown | null {
  conn.alive = true;
  conn.lastSeenAt = Date.now();
  const type = msg.type;

  if (type === 'slot:claim') {
    const requested = msg.characterId;
    if (typeof requested !== 'string' || !VALID_CHARACTERS.has(requested as CharacterId)) {
      return null;
    }
    const characterId = requested as CharacterId;
    const currentOwner = room.slotOwners[characterId];

    if (currentOwner && currentOwner.id !== conn.id) {
      return {
        type: 'slot:rejected',
        characterId,
        reason: `${characterId === 'marcos' ? 'Marcos' : 'Noy'} já está sendo controlado por outro jogador.`,
        room: buildRoomSnapshot(room, conn.characterId),
      };
    }

    if (conn.characterId && conn.characterId !== characterId) {
      releaseSlot(room, conn);
    }

    conn.characterId = characterId;
    conn.selectingCharacterId = null;
    room.slotOwners[characterId] = conn;
    const initialRaw =
      msg.initialState && typeof msg.initialState === 'object'
        ? (msg.initialState as Record<string, unknown>)
        : {};
    room.players[characterId] = sanitizePlayerState(characterId, initialRaw);

    const reply = {
      type: 'slot:claimed',
      characterId,
      room: buildRoomSnapshot(room, conn.characterId),
    };
    broadcastRoomWs(room, { type: 'player:state', state: room.players[characterId] }, conn);
    broadcastRoomStateWs(room);
    return reply;
  }

  if (type === 'slot:selecting') {
    const requested = msg.characterId;
    if (requested === null) {
      conn.selectingCharacterId = null;
    } else if (typeof requested === 'string' && VALID_CHARACTERS.has(requested as CharacterId)) {
      conn.selectingCharacterId = requested as CharacterId;
    } else {
      return null;
    }
    broadcastRoomStateWs(room);
    return null;
  }

  if (type === 'slot:release') {
    conn.selectingCharacterId = null;
    releaseSlot(room, conn);
    broadcastRoomStateWs(room);
    return {
      type: 'room:state',
      room: buildRoomSnapshot(room, conn.characterId),
    };
  }

  if (type === 'player:state') {
    if (!conn.characterId) return null;
    if (!msg.state || typeof msg.state !== 'object') return null;
    const sanitized = sanitizePlayerState(
      conn.characterId,
      msg.state as Record<string, unknown>,
    );
    room.players[conn.characterId] = sanitized;
    broadcastRoomWs(room, { type: 'player:state', state: sanitized }, conn);
    return null;
  }

  if (type === 'dialogue:send') {
    const rawChar = msg.characterId;
    const requestedChar =
      typeof rawChar === 'string' && VALID_CHARACTERS.has(rawChar as CharacterId)
        ? (rawChar as CharacterId)
        : conn.characterId;
    if (!requestedChar) return null;
    // Bloqueio estrito: no multiplayer cada jogador fala apenas pelo próprio personagem
    const characterId: CharacterId = conn.characterId ?? requestedChar;

    const rawId = typeof msg.id === 'string' ? msg.id.trim().slice(0, 80) : '';
    const id = rawId || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (room.seenDialogueIds.has(id)) return null;

    const rawText = typeof msg.text === 'string' ? msg.text.replace(/\s+/g, ' ').trim() : '';
    if (!rawText) return null;
    const text = rawText.slice(0, MAX_DIALOGUE_LENGTH);

    const message: DialogueMessage = {
      id,
      characterId,
      text,
      timestamp: Date.now(),
    };
    room.seenDialogueIds.add(id);
    room.dialogueHistory.push(message);
    if (room.dialogueHistory.length > MAX_DIALOGUE_HISTORY) {
      room.dialogueHistory.shift();
    }
    const payload = { type: 'dialogue:message', message };
    broadcastRoomWs(room, payload);
    return payload;
  }

  if (type === 'dialogue:clear') {
    room.dialogueHistory = [];
    room.seenDialogueIds.clear();
    room.dialogueEpoch += 1;
    const payload = { type: 'dialogue:cleared' };
    broadcastRoomWs(room, payload);
    return payload;
  }

  if (type === 'flower:transfer') {
    const fromCharacterId = conn.characterId;
    if (!fromCharacterId) {
      return {
        type: 'flower:transfer_rejected',
        id: typeof msg.id === 'string' ? msg.id : '',
        reason: 'Você precisa entrar na sala para transferir flores.',
      };
    }
    const rawId = typeof msg.id === 'string' ? msg.id.trim().slice(0, 80) : '';
    const id = rawId || `flw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    if (room.seenTransferIds.has(id)) return null;

    const rawTarget = msg.toCharacterId;
    const targetId: CharacterId =
      typeof rawTarget === 'string' && VALID_CHARACTERS.has(rawTarget as CharacterId)
        ? (rawTarget as CharacterId)
        : fromCharacterId === 'marcos'
          ? 'noy'
          : 'marcos';
    const rawFlower = msg.flowerType;
    if (rawFlower !== 'pinkFlower' && rawFlower !== 'whiteFlower') {
      return {
        type: 'flower:transfer_rejected',
        id,
        reason: 'Tipo de buquê inválido.',
      };
    }
    if (targetId === fromCharacterId || !room.slotOwners[targetId]) {
      return {
        type: 'flower:transfer_rejected',
        id,
        reason: `${targetId === 'marcos' ? 'Marcos' : 'Noy'} não está online na sala.`,
      };
    }

    if (room.seenTransferIds.size > 500) {
      room.seenTransferIds.clear();
    }
    room.seenTransferIds.add(id);

    const senderState = room.players[fromCharacterId];
    if (senderState && senderState.heldBouquet === rawFlower) {
      senderState.heldBouquet = null;
      senderState.updatedAt = Date.now();
    }

    const transfer: FlowerTransferEvent = {
      id,
      fromCharacterId,
      toCharacterId: targetId,
      flowerType: rawFlower,
      timestamp: Date.now(),
    };
    pruneRecentTransfers(room);
    room.recentTransfers.push(transfer);
    if (room.recentTransfers.length > 30) {
      room.recentTransfers.shift();
    }

    const payload = { type: 'flower:transferred', transfer };
    broadcastRoomWs(room, payload);
    return payload;
  }

  if (type === 'radio:sync') {
    const rawState =
      msg.state && typeof msg.state === 'object' ? (msg.state as Record<string, unknown>) : null;
    if (!rawState) return null;
    const rawSlots = Array.isArray(rawState.slots) ? rawState.slots : [];
    const slots: RadioSyncSlot[] = rawSlots.slice(0, 3).map((item, idx) => {
      const s = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      return {
        id: typeof s.id === 'number' && Number.isFinite(s.id) ? s.id : idx,
        url: typeof s.url === 'string' ? s.url.slice(0, 500) : '',
        label: typeof s.label === 'string' ? s.label.slice(0, 40) : `Música ${idx + 1}`,
      };
    });
    const activeSlot =
      typeof rawState.activeSlot === 'number' &&
      Number.isInteger(rawState.activeSlot) &&
      rawState.activeSlot >= 0 &&
      rawState.activeSlot <= 2
        ? rawState.activeSlot
        : null;
    const state: RadioSyncState = {
      activeSlot,
      videoId: typeof rawState.videoId === 'string' ? rawState.videoId.slice(0, 32) : null,
      url: typeof rawState.url === 'string' ? rawState.url.slice(0, 500) : '',
      isPlaying: Boolean(rawState.isPlaying),
      slots,
      updatedAt: Date.now(),
      updatedBy: conn.characterId ?? 'marcos',
    };
    room.radioState = state;
    const payload = { type: 'radio:state', state };
    broadcastRoomWs(room, payload, conn);
    return payload;
  }

  if (type === 'world:action') {
    const rawId = typeof msg.id === 'string' ? msg.id.trim().slice(0, 80) : '';
    const id = rawId || `wld_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    if (room.seenWorldEventIds.has(id)) return null;
    const rawAction =
      msg.action && typeof msg.action === 'object' ? (msg.action as Record<string, unknown>) : null;
    if (!rawAction || typeof rawAction.kind !== 'string') return null;

    if (room.seenWorldEventIds.size > 500) {
      room.seenWorldEventIds.clear();
    }
    room.seenWorldEventIds.add(id);

    const byCharacterId: CharacterId = conn.characterId ?? 'marcos';
    if (!room.worldState) {
      room.worldState = {
        plots: [],
        placedFlowers: { breakfast_table: null, picnic_blanket: null },
        bushCooldowns: {},
        dogTargetCharacterId: null,
        swingOccupiedBy: null,
        chairsOccupiedBy: { left: null, right: null },
        updatedAt: Date.now(),
      };
    }
    const ws = room.worldState;
    const kind = rawAction.kind;
    if (kind !== 'player:action') {
      ws.updatedAt = Date.now();
    }
    if (kind === 'garden:plant' && typeof rawAction.plotId === 'number') {
      const crop = rawAction.crop;
      if (crop === 'carrot' || crop === 'tomato' || crop === 'lettuce' || crop === 'strawberry') {
        const idx = ws.plots.findIndex((p) => p.id === rawAction.plotId);
        const next: SharedGardenPlotState = { id: rawAction.plotId, crop, stage: 0, watered: false, growthProgress: 0 };
        if (idx >= 0) ws.plots[idx] = next;
        else ws.plots.push(next);
      }
    } else if (kind === 'garden:water' && typeof rawAction.plotId === 'number') {
      let plot = ws.plots.find((p) => p.id === rawAction.plotId);
      const crop = rawAction.crop;
      const validCrop =
        crop === 'carrot' || crop === 'tomato' || crop === 'lettuce' || crop === 'strawberry'
          ? crop
          : null;
      const rawStage = rawAction.stage;
      const validStage: 0 | 1 | 2 | 3 =
        rawStage === 1 || rawStage === 2 || rawStage === 3 ? rawStage : 0;
      if (!plot && validCrop) {
        plot = { id: rawAction.plotId, crop: validCrop, stage: validStage, watered: true, growthProgress: 0 };
        ws.plots.push(plot);
      } else if (plot) {
        plot.watered = true;
        if (!plot.crop && validCrop) plot.crop = validCrop;
        if (validStage > plot.stage) plot.stage = validStage;
      }
    } else if ((kind === 'garden:harvest' || kind === 'garden:remove') && typeof rawAction.plotId === 'number') {
      const idx = ws.plots.findIndex((p) => p.id === rawAction.plotId);
      const empty: SharedGardenPlotState = { id: rawAction.plotId, crop: null, stage: 0, watered: false, growthProgress: 0 };
      if (idx >= 0) ws.plots[idx] = empty;
      else ws.plots.push(empty);
    } else if (kind === 'flower:pick_bush' && typeof rawAction.bushId === 'string') {
      ws.bushCooldowns[rawAction.bushId.slice(0, 64)] = 18;
    } else if (kind === 'flower:spot' && (rawAction.spotId === 'breakfast_table' || rawAction.spotId === 'picnic_blanket')) {
      const placed =
        rawAction.placedFlower === 'pinkFlower' || rawAction.placedFlower === 'whiteFlower'
          ? rawAction.placedFlower
          : null;
      ws.placedFlowers[rawAction.spotId] = placed;
    } else if (kind === 'dog:whistle') {
      ws.dogTargetCharacterId = byCharacterId;
    } else if (kind === 'dog:send_home') {
      ws.dogTargetCharacterId = null;
    } else if (kind === 'swing:state') {
      ws.swingOccupiedBy = Boolean(rawAction.occupied)
        ? byCharacterId
        : ws.swingOccupiedBy === byCharacterId
          ? null
          : ws.swingOccupiedBy;
    } else if (kind === 'chair:state') {
      if (ws.chairsOccupiedBy.left === byCharacterId) ws.chairsOccupiedBy.left = null;
      if (ws.chairsOccupiedBy.right === byCharacterId) ws.chairsOccupiedBy.right = null;
      if (rawAction.side === 'left' || rawAction.side === 'right') {
        ws.chairsOccupiedBy[rawAction.side] = byCharacterId;
      }
    }

    const event: WorldActionEventRecord = {
      id,
      byCharacterId,
      timestamp: Date.now(),
      action: rawAction,
    };
    pruneRecentWorldEvents(room);
    room.recentWorldEvents.push(event);
    if (room.recentWorldEvents.length > MAX_RECENT_WORLD_EVENTS) {
      room.recentWorldEvents.shift();
    }
    const payload = { type: 'world:event', event };
    broadcastRoomWs(room, payload, conn);
    return null;
  }

  if (type === 'room:request_state') {
    return {
      type: 'room:state',
      room: buildRoomSnapshot(room, conn.characterId),
    };
  }

  return null;
}

function setNoStore(res: express.Response): void {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '32kb' }));
  // Suporte a sendBeacon text/plain JSON ao fechar aba
  app.use(express.text({ type: 'text/plain', limit: '4kb' }));

  const server = http.createServer(app);

  // Health/room status endpoint (read-only metadata)
  app.get('/api/room-status', (req, res) => {
    setNoStore(res);
    const roomId = sanitizeRoomId(typeof req.query.room === 'string' ? req.query.room : 'vila');
    const room = rooms.get(roomId);
    res.json({
      roomId,
      slots: {
        marcos: Boolean(room?.slotOwners.marcos),
        noy: Boolean(room?.slotOwners.noy),
      },
      onlineCount: room?.clients.size ?? 0,
    });
  });

  // HTTP realtime sync (compartilha exatamente as mesmas salas do WebSocket!)
  app.post('/api/mp/sync', (req, res) => {
    setNoStore(res);
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const roomId = sanitizeRoomId(typeof body.roomId === 'string' ? body.roomId : 'vila');
    const clientId = sanitizeClientId(body.clientId);
    const room = getOrCreateRoom(roomId);
    const conn = registerOrRefreshHttpClient(room, clientId);

    if (conn.characterId && body.state && typeof body.state === 'object') {
      const sanitized = sanitizePlayerState(
        conn.characterId,
        body.state as Record<string, unknown>,
      );
      room.players[conn.characterId] = sanitized;
      broadcastRoomWs(room, { type: 'player:state', state: sanitized }, conn);
    }

    res.json({
      ok: true,
      clientId,
      room: buildRoomSnapshot(room, conn.characterId),
    });
  });

  // Ações imediatas via HTTP (entrar no slot, chat, limpar chat, transferir flor)
  app.post('/api/mp/action', (req, res) => {
    setNoStore(res);
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const roomId = sanitizeRoomId(typeof body.roomId === 'string' ? body.roomId : 'vila');
    const clientId = sanitizeClientId(body.clientId);
    const action =
      body.action && typeof body.action === 'object'
        ? (body.action as Record<string, unknown>)
        : null;
    if (!action) {
      res.status(400).json({ ok: false, error: 'Ação inválida.' });
      return;
    }

    const room = getOrCreateRoom(roomId);
    const conn = registerOrRefreshHttpClient(room, clientId);
    const reply = processRoomMessage(room, conn, action);

    res.json({
      ok: true,
      reply,
      room: buildRoomSnapshot(room, conn.characterId),
    });
  });

  // Saída limpa via HTTP / navigator.sendBeacon
  app.post('/api/mp/leave', (req, res) => {
    setNoStore(res);
    let body: Record<string, unknown> = {};
    if (typeof req.body === 'string') {
      try {
        body = JSON.parse(req.body) as Record<string, unknown>;
      } catch {
        body = {};
      }
    } else if (req.body && typeof req.body === 'object') {
      body = req.body as Record<string, unknown>;
    }
    const roomId = sanitizeRoomId(typeof body.roomId === 'string' ? body.roomId : 'vila');
    const clientId = typeof body.clientId === 'string' ? sanitizeClientId(body.clientId) : '';
    const room = rooms.get(roomId);
    if (room && clientId) {
      const conn = room.clients.get(clientId);
      if (conn) {
        removeClient(room, conn);
      }
    }
    res.json({ ok: true });
  });

  const wss = new WebSocketServer({
    server,
    path: '/ws',
    perMessageDeflate: false,
  });

  wss.on('connection', (ws, req) => {
    const reqUrl = new URL(req.url ?? '/ws', `http://${req.headers.host ?? 'localhost'}`);
    const roomId = sanitizeRoomId(reqUrl.searchParams.get('room'));
    const clientId = sanitizeClientId(reqUrl.searchParams.get('clientId'));
    const room = getOrCreateRoom(roomId);

    const existing = room.clients.get(clientId);
    let conn: ClientConn;
    if (existing) {
      if (existing.disconnectTimer) {
        clearTimeout(existing.disconnectTimer);
        existing.disconnectTimer = null;
      }
      if (existing.ws && existing.ws !== ws && existing.ws.readyState === WebSocket.OPEN) {
        existing.ws.close();
      }
      existing.transport = 'ws';
      existing.ws = ws;
      existing.alive = true;
      existing.lastSeenAt = Date.now();
      conn = existing;
    } else {
      conn = {
        id: clientId,
        transport: 'ws',
        ws,
        roomId,
        characterId: null,
        alive: true,
        lastSeenAt: Date.now(),
        disconnectTimer: null,
      };
      room.clients.set(clientId, conn);
    }

    // Envia estado inicial imediato ao conectar
    sendJson(ws, {
      type: 'room:state',
      room: buildRoomSnapshot(room, conn.characterId),
    });

    ws.on('pong', () => {
      conn.alive = true;
      conn.lastSeenAt = Date.now();
    });

    ws.on('message', (data) => {
      let msg: Record<string, unknown>;
      try {
        const text = typeof data === 'string' ? data : data.toString('utf8');
        if (text.length > 4096) return;
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object') return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const reply = processRoomMessage(room, conn, msg);
      if (reply) {
        sendJson(ws, reply);
      }
    });

    ws.on('close', () => {
      // Aguarda um pequeno intervalo para reconexões curtas não fazerem o jogador piscar
      if (room.clients.get(conn.id)?.ws === ws) {
        conn.ws = null;
        scheduleRemoveClient(room, conn, 4000);
      }
    });

    ws.on('error', () => {
      if (room.clients.get(conn.id)?.ws === ws) {
        conn.ws = null;
        scheduleRemoveClient(room, conn, 4000);
      }
    });
  });

  // Heartbeat rápido para liberar slots tanto de WebSocket quanto de HTTP caídos
  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      let changed = false;
      for (const conn of [...room.clients.values()]) {
        if (conn.transport === 'http') {
          if (now - conn.lastSeenAt > HTTP_CLIENT_TIMEOUT_MS) {
            releaseSlot(room, conn);
            room.clients.delete(conn.id);
            changed = true;
          }
          continue;
        }

        // WebSocket
        if (!conn.alive && now - conn.lastSeenAt > WS_CLIENT_TIMEOUT_MS) {
          releaseSlot(room, conn);
          room.clients.delete(conn.id);
          conn.ws?.terminate();
          changed = true;
          continue;
        }
        conn.alive = false;
        if (conn.ws && conn.ws.readyState === WebSocket.OPEN) {
          conn.ws.ping();
        }
      }

      if (room.clients.size === 0) {
        rooms.delete(room.roomId);
      } else if (changed) {
        broadcastRoomStateWs(room);
      }
    }
  }, 8000);

  wss.on('close', () => clearInterval(heartbeat));

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, HOST, () => {
    console.log(`[server] Running on http://${HOST}:${PORT} (WebSocket /ws + HTTP /api/mp ready)`);
  });
}

startServer().catch((err) => {
  console.error('[server] Failed to start:', err);
  process.exit(1);
});
