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
  updatedAt: number;
}

interface DialogueMessage {
  id: string;
  characterId: CharacterId;
  text: string;
  timestamp: number;
}

interface ClientConn {
  ws: WebSocket;
  roomId: string;
  characterId: CharacterId | null;
  alive: boolean;
}

interface RoomState {
  roomId: string;
  clients: Set<ClientConn>;
  slotOwners: Record<CharacterId, ClientConn | null>;
  players: Record<CharacterId, RemotePlayerState | null>;
  dialogueHistory: DialogueMessage[];
  seenDialogueIds: Set<string>;
  seenTransferIds: Set<string>;
}

const PORT = 3000;
const HOST = '0.0.0.0';
const MAX_DIALOGUE_HISTORY = 200;
const MAX_DIALOGUE_LENGTH = 240;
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

function getOrCreateRoom(roomId: string): RoomState {
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      roomId,
      clients: new Set<ClientConn>(),
      slotOwners: { marcos: null, noy: null },
      players: { marcos: null, noy: null },
      dialogueHistory: [],
      seenDialogueIds: new Set<string>(),
      seenTransferIds: new Set<string>(),
    };
    rooms.set(roomId, room);
  }
  return room;
}

function buildRoomSnapshot(room: RoomState, assignedSlot: CharacterId | null) {
  return {
    roomId: room.roomId,
    slots: {
      marcos: room.slotOwners.marcos !== null,
      noy: room.slotOwners.noy !== null,
    },
    players: {
      marcos: room.players.marcos,
      noy: room.players.noy,
    },
    dialogueHistory: room.dialogueHistory,
    assignedSlot,
  };
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: RoomState, payload: unknown, except?: ClientConn): void {
  const serialized = JSON.stringify(payload);
  for (const conn of room.clients) {
    if (conn === except) continue;
    if (conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(serialized);
    }
  }
}

function broadcastRoomState(room: RoomState): void {
  for (const conn of room.clients) {
    sendJson(conn.ws, {
      type: 'room:state',
      room: buildRoomSnapshot(room, conn.characterId),
    });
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
    updatedAt: Date.now(),
  };
}

function releaseSlot(room: RoomState, conn: ClientConn): void {
  const slot = conn.characterId;
  if (!slot) return;
  if (room.slotOwners[slot] === conn) {
    room.slotOwners[slot] = null;
    room.players[slot] = null;
    broadcastRoom(room, { type: 'player:left', characterId: slot }, conn);
  }
  conn.characterId = null;
}

async function startServer(): Promise<void> {
  const app = express();
  const server = http.createServer(app);

  // Health/room status endpoint (safe read-only metadata)
  app.get('/api/room-status', (req, res) => {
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

  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const reqUrl = new URL(req.url ?? '/ws', `http://${req.headers.host ?? 'localhost'}`);
    const roomId = sanitizeRoomId(reqUrl.searchParams.get('room'));
    const room = getOrCreateRoom(roomId);
    const conn: ClientConn = { ws, roomId, characterId: null, alive: true };
    room.clients.add(conn);

    // Envia estado inicial imediato ao conectar
    sendJson(ws, {
      type: 'room:state',
      room: buildRoomSnapshot(room, conn.characterId),
    });

    ws.on('pong', () => {
      conn.alive = true;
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

      const type = msg.type;

      if (type === 'slot:claim') {
        const requested = msg.characterId;
        if (typeof requested !== 'string' || !VALID_CHARACTERS.has(requested as CharacterId)) {
          return;
        }
        const characterId = requested as CharacterId;
        const currentOwner = room.slotOwners[characterId];

        if (currentOwner && currentOwner !== conn) {
          sendJson(ws, {
            type: 'slot:rejected',
            characterId,
            reason: `${characterId === 'marcos' ? 'Marcos' : 'Noy'} já está sendo controlado por outro jogador.`,
            room: buildRoomSnapshot(room, conn.characterId),
          });
          return;
        }

        // Libera slot anterior se o mesmo socket trocar antes de iniciar
        if (conn.characterId && conn.characterId !== characterId) {
          releaseSlot(room, conn);
        }

        conn.characterId = characterId;
        room.slotOwners[characterId] = conn;
        const initialRaw =
          msg.initialState && typeof msg.initialState === 'object'
            ? (msg.initialState as Record<string, unknown>)
            : {};
        room.players[characterId] = sanitizePlayerState(characterId, initialRaw);

        sendJson(ws, {
          type: 'slot:claimed',
          characterId,
          room: buildRoomSnapshot(room, conn.characterId),
        });
        broadcastRoom(room, { type: 'player:state', state: room.players[characterId] }, conn);
        broadcastRoomState(room);
        return;
      }

      if (type === 'slot:release') {
        releaseSlot(room, conn);
        broadcastRoomState(room);
        return;
      }

      if (type === 'player:state') {
        if (!conn.characterId) return;
        if (!msg.state || typeof msg.state !== 'object') return;
        const sanitized = sanitizePlayerState(
          conn.characterId,
          msg.state as Record<string, unknown>,
        );
        room.players[conn.characterId] = sanitized;
        broadcastRoom(room, { type: 'player:state', state: sanitized }, conn);
        return;
      }

      if (type === 'dialogue:send') {
        const rawChar = msg.characterId;
        if (typeof rawChar !== 'string' || !VALID_CHARACTERS.has(rawChar as CharacterId)) {
          return;
        }
        const characterId = rawChar as CharacterId;
        const rawId = typeof msg.id === 'string' ? msg.id.trim().slice(0, 80) : '';
        const id = rawId || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        // Idempotência: ignora duplicatas
        if (room.seenDialogueIds.has(id)) return;

        const rawText = typeof msg.text === 'string' ? msg.text.replace(/\s+/g, ' ').trim() : '';
        if (!rawText) return;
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
        broadcastRoom(room, { type: 'dialogue:message', message });
        return;
      }

      if (type === 'dialogue:clear') {
        room.dialogueHistory = [];
        room.seenDialogueIds.clear();
        broadcastRoom(room, { type: 'dialogue:cleared' });
        return;
      }

      if (type === 'flower:transfer') {
        const fromCharacterId = conn.characterId;
        if (!fromCharacterId) {
          sendJson(ws, {
            type: 'flower:transfer_rejected',
            id: typeof msg.id === 'string' ? msg.id : '',
            reason: 'Você precisa entrar na sala para transferir flores.',
          });
          return;
        }
        const rawId = typeof msg.id === 'string' ? msg.id.trim().slice(0, 80) : '';
        const id = rawId || `flw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

        // Idempotência: ignora transferência duplicada
        if (room.seenTransferIds.has(id)) return;

        const rawTarget = msg.toCharacterId;
        const targetId: CharacterId =
          typeof rawTarget === 'string' && VALID_CHARACTERS.has(rawTarget as CharacterId)
            ? (rawTarget as CharacterId)
            : fromCharacterId === 'marcos'
              ? 'noy'
              : 'marcos';
        const rawFlower = msg.flowerType;
        if (rawFlower !== 'pinkFlower' && rawFlower !== 'whiteFlower') {
          sendJson(ws, {
            type: 'flower:transfer_rejected',
            id,
            reason: 'Tipo de buquê inválido.',
          });
          return;
        }
        if (targetId === fromCharacterId || !room.slotOwners[targetId]) {
          sendJson(ws, {
            type: 'flower:transfer_rejected',
            id,
            reason: `${targetId === 'marcos' ? 'Marcos' : 'Noy'} não está online na sala.`,
          });
          return;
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

        broadcastRoom(room, {
          type: 'flower:transferred',
          transfer: {
            id,
            fromCharacterId,
            toCharacterId: targetId,
            flowerType: rawFlower,
            timestamp: Date.now(),
          },
        });
      }
    });

    ws.on('close', () => {
      releaseSlot(room, conn);
      room.clients.delete(conn);
      if (room.clients.size === 0) {
        rooms.delete(roomId);
      } else {
        broadcastRoomState(room);
      }
    });

    ws.on('error', () => {
      releaseSlot(room, conn);
      room.clients.delete(conn);
    });
  });

  // Keepalive para liberar automaticamente slots de conexões caídas
  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const conn of room.clients) {
        if (!conn.alive) {
          releaseSlot(room, conn);
          room.clients.delete(conn);
          conn.ws.terminate();
          continue;
        }
        conn.alive = false;
        if (conn.ws.readyState === WebSocket.OPEN) {
          conn.ws.ping();
        }
      }
      if (room.clients.size === 0) {
        rooms.delete(room.roomId);
      }
    }
  }, 25000);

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
    console.log(`[server] Running on http://${HOST}:${PORT} (WebSocket /ws ready)`);
  });
}

startServer().catch((err) => {
  console.error('[server] Failed to start:', err);
  process.exit(1);
});
