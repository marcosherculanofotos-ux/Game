import {
  Coffee,
  Dog,
  Fish,
  Gamepad2,
  MessageCircle,
  Pause,
  RotateCcw,
  Square,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CommandsPanel } from './components/CommandsPanel';
import { CrateInventoryModal } from './components/CrateInventoryModal';
import { DialogueBubbles } from './components/DialogueBubbles';
import { DialogueHistoryPanel } from './components/DialogueHistoryPanel';
import { FlowerHud } from './components/FlowerHud';
import { GameCanvas } from './components/GameCanvas';
import { GardenHud } from './components/GardenHud';
import { PauseModal } from './components/PauseModal';
import { TitleOverlay } from './components/TitleOverlay';
import { TouchControls } from './components/TouchControls';
import { CHARACTER_ACTION_MAP } from './game/animation/actionSprites';
import { CHARACTER_MAP } from './game/animation/characters';
import { ANIM_STATE_LABELS, FACING_LABELS } from './game/config';
import {
  BUBBLE_LIFETIME_MS,
  createDialogueId,
  MAX_ACTIVE_BUBBLES,
  SAMPLE_DIALOGUES,
} from './game/dialogue/dialogueConfig';
import type { GameEngine } from './game/GameEngine';
import {
  buildRoomShareUrl,
  getInitialRoomId,
  MultiplayerClient,
} from './game/multiplayer/MultiplayerClient';
import type {
  ConnectionStatus,
  DialogueMessage,
  PlaySessionMode,
  RemotePlayerState,
  RoomSnapshot,
} from './game/multiplayer/types';
import type { CharacterActionId, CharacterId, GameMode, TelemetrySnapshot } from './game/types';
import {
  emptyInventory,
  type CrateItemType,
  type GardenSnapshot,
  type VeggieType,
} from './game/world/garden';
import {
  emptyFlowerInventory,
  type FlowerSnapshot,
  type FlowerSpotId,
  type FlowerType,
} from './game/world/flowers';

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  xMeters: 0,
  yMeters: 0,
  zMeters: 0,
  speed: 0,
  grounded: true,
  facing: 'down',
  animState: 'idle',
  activeAction: null,
  waterDepth: 0,
  isSwimming: false,
  swingState: 'idle',
  dogState: 'sleeping',
  canFish: false,
  fishingPhase: 'idle',
  chairState: 'idle',
};

const INITIAL_GARDEN: GardenSnapshot = {
  nearGarden: false,
  nearCrate: false,
  targetPlot: null,
  selectedSeed: 'carrot',
  bag: emptyInventory(),
  crate: emptyInventory(),
  bagFish: 0,
  crateFish: 0,
  bagTotal: 0,
  crateTotal: 0,
  totalHarvested: 0,
  totalFishCaught: 0,
  matureCount: 0,
  needsWaterCount: 0,
  revision: 0,
};

const INITIAL_FLOWERS: FlowerSnapshot = {
  heldBouquet: null,
  bag: emptyFlowerInventory(),
  crate: emptyFlowerInventory(),
  bagTotal: 0,
  crateTotal: 0,
  placed: {
    breakfast_table: null,
    picnic_blanket: null,
  },
  nearBush: null,
  nearSpot: null,
  totalPicked: 0,
  revision: 0,
};

export default function App() {
  const engineRef = useRef<GameEngine | null>(null);
  const [mode, setMode] = useState<GameMode>('TITLE_MENU');
  const [characterId, setCharacterId] = useState<CharacterId>('marcos');
  const [muted, setMuted] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [crateOpen, setCrateOpen] = useState(false);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);
  const [garden, setGarden] = useState<GardenSnapshot>(INITIAL_GARDEN);
  const [flowers, setFlowers] = useState<FlowerSnapshot>(INITIAL_FLOWERS);

  // Estado do multiplayer (Solo vs sala de 2 jogadores: Marcos e Noy)
  const [playMode, setPlayMode] = useState<PlaySessionMode>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('room')
      ? 'multiplayer'
      : 'solo',
  );
  const [roomId, setRoomId] = useState<string>(() => getInitialRoomId());
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [occupiedSlots, setOccupiedSlots] = useState<Record<CharacterId, boolean>>({
    marcos: false,
    noy: false,
  });
  const [slotError, setSlotError] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [nearRemotePlayer, setNearRemotePlayer] = useState(false);

  // Estado do sistema de diálogo (balões animados + histórico rolável)
  const [dialogueOpen, setDialogueOpen] = useState(false);
  const [dialogueHistory, setDialogueHistory] = useState<DialogueMessage[]>([]);
  const [activeBubbles, setActiveBubbles] = useState<DialogueMessage[]>([]);

  const mpClientRef = useRef<MultiplayerClient | null>(null);
  const bubbleTimersRef = useRef<Map<string, number>>(new Map());
  const seenDialogueIdsRef = useRef<Set<string>>(new Set());
  const seenTransferIdsRef = useRef<Set<string>>(new Set());
  const nextTestSpeakerRef = useRef<CharacterId>('marcos');
  const testLineIdxRef = useRef<Record<CharacterId, number>>({ marcos: 0, noy: 0 });
  const copyTimerRef = useRef<number | null>(null);

  const remoteConnectedRef = useRef<boolean>(remoteConnected);
  remoteConnectedRef.current = remoteConnected;

  const modeRef = useRef<GameMode>(mode);
  modeRef.current = mode;

  const characterIdRef = useRef<CharacterId>(characterId);
  characterIdRef.current = characterId;

  const commandsOpenRef = useRef<boolean>(commandsOpen);
  commandsOpenRef.current = commandsOpen;

  const crateOpenRef = useRef<boolean>(crateOpen);
  crateOpenRef.current = crateOpen;

  const dialogueOpenRef = useRef<boolean>(dialogueOpen);
  dialogueOpenRef.current = dialogueOpen;

  const playModeRef = useRef<PlaySessionMode>(playMode);
  playModeRef.current = playMode;

  useEffect(() => {
    engineRef.current?.setInputBlocked(commandsOpen || crateOpen);
  }, [commandsOpen, crateOpen]);

  const clearBubbleTimers = useCallback(() => {
    bubbleTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    bubbleTimersRef.current.clear();
  }, []);

  const clearDialogueLocal = useCallback(() => {
    clearBubbleTimers();
    seenDialogueIdsRef.current.clear();
    setDialogueHistory([]);
    setActiveBubbles([]);
  }, [clearBubbleTimers]);

  const pushDialogueMessage = useCallback((msg: DialogueMessage) => {
    if (seenDialogueIdsRef.current.has(msg.id)) return;
    seenDialogueIdsRef.current.add(msg.id);

    setDialogueHistory((prev) => {
      const next = [...prev, msg];
      return next.length > 200 ? next.slice(next.length - 200) : next;
    });

    setActiveBubbles((prev) => {
      const next = [...prev, msg];
      if (next.length > MAX_ACTIVE_BUBBLES) {
        const evicted = next.slice(0, next.length - MAX_ACTIVE_BUBBLES);
        for (const old of evicted) {
          const oldTimer = bubbleTimersRef.current.get(old.id);
          if (oldTimer !== undefined) {
            window.clearTimeout(oldTimer);
            bubbleTimersRef.current.delete(old.id);
          }
        }
        return next.slice(next.length - MAX_ACTIVE_BUBBLES);
      }
      return next;
    });

    const timerId = window.setTimeout(() => {
      bubbleTimersRef.current.delete(msg.id);
      setActiveBubbles((prev) => prev.filter((item) => item.id !== msg.id));
    }, BUBBLE_LIFETIME_MS);
    bubbleTimersRef.current.set(msg.id, timerId);
  }, []);

  const applyMode = useCallback((nextMode: GameMode) => {
    modeRef.current = nextMode;
    setMode(nextMode);
    if (nextMode !== 'PLAYING') {
      commandsOpenRef.current = false;
      crateOpenRef.current = false;
      setCommandsOpen(false);
      setCrateOpen(false);
    }
    engineRef.current?.setMode(nextMode);
  }, []);

  const syncRoomSnapshot = useCallback((room: RoomSnapshot) => {
    setOccupiedSlots(room.slots);

    // Sincroniza histórico existente na sala sem disparar balões antigos
    if (Array.isArray(room.dialogueHistory)) {
      const fresh = room.dialogueHistory.filter((m) => !seenDialogueIdsRef.current.has(m.id));
      if (fresh.length > 0) {
        for (const m of fresh) {
          seenDialogueIdsRef.current.add(m.id);
        }
        setDialogueHistory((prev) => {
          const merged = [...prev, ...fresh].sort((a, b) => a.timestamp - b.timestamp);
          return merged.length > 200 ? merged.slice(merged.length - 200) : merged;
        });
      }
    }

    if (modeRef.current === 'TITLE_MENU') {
      const current = characterIdRef.current;
      const other: CharacterId = current === 'marcos' ? 'noy' : 'marcos';
      if (room.slots[current] && !room.slots[other]) {
        characterIdRef.current = other;
        setCharacterId(other);
        engineRef.current?.setCharacter(other);
      }
      return;
    }

    const other: CharacterId = characterIdRef.current === 'marcos' ? 'noy' : 'marcos';
    const otherState = room.players[other];
    if (otherState) {
      engineRef.current?.setRemotePlayer(otherState);
      setRemoteConnected(true);
    } else if (!room.slots[other]) {
      engineRef.current?.setRemotePlayer(null);
      setRemoteConnected(false);
    }
  }, []);

  // Ciclo de vida do cliente WebSocket quando em modo Multiplayer
  useEffect(() => {
    if (playMode !== 'multiplayer') {
      mpClientRef.current?.disconnect();
      mpClientRef.current = null;
      engineRef.current?.setRemotePlayer(null);
      setRemoteConnected(false);
      setConnectionStatus('disconnected');
      setOccupiedSlots({ marcos: false, noy: false });
      setSlotError(null);
      return;
    }

    const cleanedRoom =
      roomId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'vila';

    const timer = window.setTimeout(() => {
      const existing = mpClientRef.current;
      if (existing) {
        existing.disconnect();
      }
      const client = new MultiplayerClient({
        onStatusChange: (status) => setConnectionStatus(status),
        onRoomState: (room) => syncRoomSnapshot(room),
        onSlotClaimed: (claimedId, room) => {
          setSlotError(null);
          characterIdRef.current = claimedId;
          setCharacterId(claimedId);
          engineRef.current?.setCharacter(claimedId);
          syncRoomSnapshot(room);
          applyMode('PLAYING');
          const snapshot = engineRef.current?.getLocalStateSnapshot();
          if (snapshot) {
            client.sendPlayerState(snapshot);
          }
        },
        onSlotRejected: (_rejectedId, reason, room) => {
          setSlotError(reason);
          syncRoomSnapshot(room);
        },
        onRemotePlayerState: (state: RemotePlayerState) => {
          if (state.characterId === characterIdRef.current) return;
          engineRef.current?.setRemotePlayer(state);
          setRemoteConnected(true);
        },
        onRemotePlayerLeft: (leftId) => {
          if (leftId === characterIdRef.current) return;
          engineRef.current?.setRemotePlayer(null);
          setRemoteConnected(false);
          setNearRemotePlayer(false);
        },
        onDialogueMessage: (msg) => {
          pushDialogueMessage(msg);
        },
        onDialogueCleared: () => {
          clearDialogueLocal();
        },
        onFlowerTransferred: (transfer) => {
          if (seenTransferIdsRef.current.has(transfer.id)) return;
          seenTransferIdsRef.current.add(transfer.id);
          if (seenTransferIdsRef.current.size > 300) {
            seenTransferIdsRef.current.clear();
          }
          const myId = characterIdRef.current;
          if (transfer.fromCharacterId === myId) {
            const recipientName = CHARACTER_MAP[transfer.toCharacterId].name;
            engineRef.current?.consumeTransferredBouquet(transfer.flowerType, recipientName);
            engineRef.current?.celebrateRemoteFlowerReceipt(
              transfer.toCharacterId,
              transfer.flowerType,
            );
          } else if (transfer.toCharacterId === myId) {
            engineRef.current?.receiveTransferredBouquet(transfer.flowerType);
          }
        },
        onFlowerTransferRejected: (_id, reason) => {
          engineRef.current?.showInfoPopup(reason, '#fca5a5');
        },
      });
      mpClientRef.current = client;
      client.connect(cleanedRoom);
    }, 180);

    return () => {
      window.clearTimeout(timer);
      if (mpClientRef.current) {
        mpClientRef.current.disconnect();
        mpClientRef.current = null;
      }
    };
  }, [playMode, roomId, syncRoomSnapshot, applyMode, pushDialogueMessage, clearDialogueLocal]);

  // Limpa timers ao desmontar
  useEffect(() => {
    return () => {
      clearBubbleTimers();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [clearBubbleTimers]);

  const handleEngineReady = useCallback((engine: GameEngine | null) => {
    engineRef.current = engine;
    if (engine) {
      engine.setMode(modeRef.current);
      engine.setCharacter(characterIdRef.current);
      engine.setInputBlocked(commandsOpenRef.current || crateOpenRef.current);
    }
  }, []);

  const handleSelectCharacter = useCallback((nextId: CharacterId) => {
    if (modeRef.current !== 'TITLE_MENU') return;
    setSlotError(null);
    characterIdRef.current = nextId;
    setCharacterId(nextId);
    engineRef.current?.setCharacter(nextId);
  }, []);

  const handlePlayModeChange = useCallback((nextPlayMode: PlaySessionMode) => {
    setSlotError(null);
    playModeRef.current = nextPlayMode;
    setPlayMode(nextPlayMode);
  }, []);

  const handleRoomIdChange = useCallback((nextRoom: string) => {
    const cleaned = nextRoom.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
    setSlotError(null);
    setRoomId(cleaned);
  }, []);

  const handleCopyInviteLink = useCallback(() => {
    const cleaned = roomId.trim() || 'vila';
    const url = buildRoomShareUrl(cleaned);
    if (!url) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    setCopiedInvite(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedInvite(false);
    }, 2000);
  }, [roomId]);

  const handleSendDialogue = useCallback(
    (speaker: CharacterId, rawText: string) => {
      const trimmed = rawText.trim().slice(0, 240);
      if (!trimmed) return;
      const msg: DialogueMessage = {
        id: createDialogueId(),
        characterId: speaker,
        text: trimmed,
        timestamp: Date.now(),
      };
      // Exibe imediatamente no cliente local (deduplicado via seenDialogueIdsRef quando o servidor retransmitir)
      pushDialogueMessage(msg);
      if (playModeRef.current === 'multiplayer' && mpClientRef.current?.isConnected()) {
        mpClientRef.current.sendDialogue(msg.id, msg.characterId, msg.text);
      }
    },
    [pushDialogueMessage],
  );

  const handleSendTestLine = useCallback(
    (speaker: CharacterId) => {
      const lines = SAMPLE_DIALOGUES[speaker];
      const idx = testLineIdxRef.current[speaker] % lines.length;
      testLineIdxRef.current[speaker] = idx + 1;
      handleSendDialogue(speaker, lines[idx]);
    },
    [handleSendDialogue],
  );

  const handleAlternateTestLine = useCallback(() => {
    const speaker = nextTestSpeakerRef.current;
    handleSendTestLine(speaker);
    nextTestSpeakerRef.current = speaker === 'marcos' ? 'noy' : 'marcos';
  }, [handleSendTestLine]);

  const handleClearDialogue = useCallback(() => {
    clearDialogueLocal();
    if (playModeRef.current === 'multiplayer' && mpClientRef.current?.isConnected()) {
      mpClientRef.current.clearDialogue();
    }
  }, [clearDialogueLocal]);

  const handleTriggerAction = useCallback((actionId: CharacterActionId) => {
    engineRef.current?.triggerAction(actionId);
  }, []);

  const handleClearAction = useCallback(() => {
    engineRef.current?.clearAction();
  }, []);

  const handleToggleSwing = useCallback(() => {
    engineRef.current?.unlockAudio();
    engineRef.current?.toggleSwing();
  }, []);

  const handleToggleChair = useCallback(() => {
    engineRef.current?.unlockAudio();
    engineRef.current?.toggleBreakfastChair();
  }, []);

  const handleWhistle = useCallback(() => {
    engineRef.current?.whistleDog();
  }, []);

  const handleTransferBouquet = useCallback((preferredType?: FlowerType) => {
    engineRef.current?.unlockAudio();
    const transferable = engineRef.current?.getTransferableBouquet(preferredType);
    if (!transferable) {
      engineRef.current?.showInfoPopup('Colha um buquê primeiro!', '#fde68a');
      return;
    }
    if (playModeRef.current !== 'multiplayer' || !mpClientRef.current?.isConnected()) {
      engineRef.current?.showInfoPopup('Entre no Multiplayer para entregar flores!', '#fde68a');
      return;
    }
    if (!remoteConnectedRef.current) {
      const otherName = characterIdRef.current === 'marcos' ? 'Noy' : 'Marcos';
      engineRef.current?.showInfoPopup(`Aguardando ${otherName} entrar na sala...`, '#fde68a');
      return;
    }
    const targetId: CharacterId = characterIdRef.current === 'marcos' ? 'noy' : 'marcos';
    const transferId = `flw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    mpClientRef.current.sendFlowerTransfer(transferId, targetId, transferable);
  }, []);

  const handleStart = useCallback(() => {
    engineRef.current?.unlockAudio();
    if (playModeRef.current === 'multiplayer') {
      const client = mpClientRef.current;
      if (!client || !client.isConnected()) {
        setSlotError('Aguardando conexão com a sala multiplayer...');
        return;
      }
      setSlotError(null);
      const snapshot = engineRef.current?.getLocalStateSnapshot();
      client.claimSlot(characterIdRef.current, snapshot);
      return;
    }
    applyMode('PLAYING');
  }, [applyMode]);

  const handleOpenCrate = useCallback(() => {
    if (modeRef.current !== 'PLAYING') return;
    crateOpenRef.current = true;
    setCrateOpen(true);
    setCommandsOpen(false);
    engineRef.current?.playCrateSound(true);
  }, []);

  const handleCloseCrate = useCallback(() => {
    if (!crateOpenRef.current) return;
    crateOpenRef.current = false;
    setCrateOpen(false);
    engineRef.current?.playCrateSound(false);
  }, []);

  const handleSelectSeed = useCallback((seed: VeggieType) => {
    engineRef.current?.setSelectedSeed(seed);
  }, []);

  const handleGardenPlant = useCallback(() => {
    engineRef.current?.plantTargetPlot();
  }, []);

  const handleGardenWater = useCallback(() => {
    engineRef.current?.waterTargetPlot();
  }, []);

  const handleGardenHarvest = useCallback(() => {
    engineRef.current?.harvestTargetPlot();
  }, []);

  const handleGardenRemove = useCallback(() => {
    engineRef.current?.removeTargetPlot();
  }, []);

  const handleDeposit = useCallback((target: CrateItemType | 'all') => {
    engineRef.current?.depositVeggies(target);
  }, []);

  const handleWithdraw = useCallback((target: CrateItemType | 'all') => {
    engineRef.current?.withdrawVeggies(target);
  }, []);

  const handlePickBush = useCallback(() => {
    engineRef.current?.pickFlowerBush();
  }, []);

  const handleInteractSpot = useCallback((spotId: FlowerSpotId) => {
    engineRef.current?.interactFlowerSpotById(spotId);
  }, []);

  const handleStowHeldBouquet = useCallback(() => {
    engineRef.current?.stowHeldBouquet();
  }, []);

  const handleDepositFlowers = useCallback((target: FlowerType | 'held' | 'all') => {
    engineRef.current?.depositFlowers(target);
  }, []);

  const handleWithdrawFlowers = useCallback((target: FlowerType | 'all') => {
    engineRef.current?.withdrawFlowers(target);
  }, []);

  const handleHoldBouquet = useCallback((type: FlowerType) => {
    engineRef.current?.holdBouquet(type);
  }, []);

  const handlePauseToggle = useCallback(() => {
    if (crateOpenRef.current) {
      handleCloseCrate();
      return;
    }
    if (commandsOpenRef.current) {
      commandsOpenRef.current = false;
      setCommandsOpen(false);
      return;
    }
    if (dialogueOpenRef.current) {
      dialogueOpenRef.current = false;
      setDialogueOpen(false);
      return;
    }
    const current = modeRef.current;
    if (current === 'PLAYING') {
      applyMode('PAUSED');
    } else if (current === 'PAUSED') {
      applyMode('PLAYING');
    }
  }, [applyMode, handleCloseCrate]);

  const handleReset = useCallback(() => {
    engineRef.current?.unlockAudio();
    engineRef.current?.resetPlayer();
    if (modeRef.current === 'PAUSED') {
      applyMode('PLAYING');
    }
  }, [applyMode]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = engineRef.current?.toggleMute();
    if (typeof nextMuted === 'boolean') {
      setMuted(nextMuted);
    }
  }, []);

  const handleReturnTitle = useCallback(() => {
    if (playModeRef.current === 'multiplayer') {
      mpClientRef.current?.releaseSlot();
      engineRef.current?.setRemotePlayer(null);
      setRemoteConnected(false);
    }
    dialogueOpenRef.current = false;
    setDialogueOpen(false);
    engineRef.current?.resetPlayer();
    applyMode('TITLE_MENU');
  }, [applyMode]);

  const handleMoveVector = useCallback((x: number, y: number) => {
    engineRef.current?.input.setTouchMoveVector(x, y);
  }, []);

  const handleSprintChange = useCallback((active: boolean) => {
    engineRef.current?.input.setTouchSprint(active);
  }, []);

  const handleJumpChange = useCallback((active: boolean) => {
    engineRef.current?.input.setTouchJump(active);
  }, []);

  const handleFirstInteract = useCallback(() => {
    engineRef.current?.unlockAudio();
  }, []);

  const callbacks = useMemo(
    () => ({
      onTelemetry: (snapshot: TelemetrySnapshot) => setTelemetry(snapshot),
      onModeRequest: (action: 'start' | 'pause-toggle') => {
        if (action === 'start') {
          handleStart();
        } else {
          handlePauseToggle();
        }
      },
      onMuteChange: (nextMuted: boolean) => setMuted(nextMuted),
      onCharacterChange: (nextId: CharacterId) => {
        characterIdRef.current = nextId;
        setCharacterId(nextId);
      },
      onCommandsToggle: () => {
        setCommandsOpen((prev) => !prev);
      },
      onDialogueToggle: () => {
        setDialogueOpen((prev) => !prev);
      },
      onLocalStateSync: (state: Omit<RemotePlayerState, 'characterId' | 'updatedAt'>) => {
        if (playModeRef.current === 'multiplayer') {
          mpClientRef.current?.sendPlayerState(state);
        }
      },
      onFlowerTransferRequest: (flowerType: FlowerType) => handleTransferBouquet(flowerType),
      onNearRemotePlayerChange: (near: boolean) => setNearRemotePlayer(near),
      onGardenChange: (snapshot: GardenSnapshot) => setGarden(snapshot),
      onFlowerChange: (snapshot: FlowerSnapshot) => setFlowers(snapshot),
      onCrateOpenRequest: () => handleOpenCrate(),
    }),
    [handleStart, handlePauseToggle, handleOpenCrate, handleTransferBouquet],
  );

  const activeCharacter = CHARACTER_MAP[characterId];
  const activeName = activeCharacter.name;
  const activeActionMeta = telemetry.activeAction
    ? CHARACTER_ACTION_MAP[telemetry.activeAction]
    : null;
  const isSittingChair =
    telemetry.chairState === 'sitting_left' || telemetry.chairState === 'sitting_right';
  const stateLabel =
    telemetry.swingState === 'swinging'
      ? 'Balançando'
      : isSittingChair
        ? 'Tomando chá'
        : telemetry.fishingPhase === 'bite'
          ? 'Peixe fisgou!'
          : telemetry.fishingPhase === 'caught'
            ? 'Peixe fisgado!'
            : telemetry.fishingPhase === 'waiting' || telemetry.fishingPhase === 'casting'
              ? 'Pescando'
              : activeActionMeta
                ? activeActionMeta.label
                : ANIM_STATE_LABELS[telemetry.animState];
  const facingMeta = FACING_LABELS[telemetry.facing];
  const fmt = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#2E7293]">
      {/* Canvas isolado a 60fps */}
      <GameCanvas callbacks={callbacks} onEngineReady={handleEngineReady} />

      {/* Cabeçalho compacto com nome de Marcos ou Noy, estado atual e acesso aos comandos */}
      {mode !== 'TITLE_MENU' && (
        <header className="safe-area-hud pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-2">
          <div className="pointer-events-auto flex items-center gap-2.5 rounded-2xl border border-[#1E293B]/12 bg-[#F8FAFC]/88 px-3.5 py-2 shadow-sm backdrop-blur-md">
            <div className="flex flex-col leading-tight">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                    characterId === 'noy' ? 'bg-[#9B4D6A]' : 'bg-[#2B3A4D]'
                  }`}
                />
                <h1 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                  {activeName}
                </h1>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                    activeActionMeta
                      ? 'bg-[#E07A5F] text-white'
                      : 'bg-[#1E293B]/8 text-[#334155]'
                  }`}
                >
                  {stateLabel}
                </span>
                {playMode === 'multiplayer' && (
                  <span
                    title={
                      remoteConnected
                        ? `${characterId === 'marcos' ? 'Noy' : 'Marcos'} online na sala ${roomId || 'vila'}`
                        : `Aguardando segundo jogador na sala ${roomId || 'vila'}`
                    }
                    className={`hidden items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold sm:inline-flex ${
                      remoteConnected
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    <Users className="h-3 w-3" />
                    <span>{remoteConnected ? '2/2' : '1/2'}</span>
                  </span>
                )}
                {activeActionMeta && !telemetry.isSwimming && (
                  <button
                    type="button"
                    onClick={handleClearAction}
                    aria-label="Parar ação"
                    title="Parar ação"
                    className="flex h-6 cursor-pointer items-center gap-1 rounded-md bg-[#1E293B] px-2 text-[10px] font-semibold text-white transition-colors hover:bg-[#334155]"
                  >
                    <Square className="h-2.5 w-2.5 fill-current" />
                    Parar
                  </button>
                )}
              </div>
              <div className="font-mono-tabular mt-0.5 hidden items-center gap-x-1.5 text-[10px] text-[#475569] sm:flex">
                <span>X {fmt(telemetry.xMeters)}</span>
                <span aria-hidden="true">·</span>
                <span>Y {fmt(telemetry.yMeters)}</span>
                <span aria-hidden="true">·</span>
                <span aria-label={`Olhando para ${facingMeta.name}`}>{facingMeta.arrow}</span>
                <span aria-hidden="true">·</span>
                <span>{telemetry.speed} px/s</span>
              </div>
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-[#1E293B]/12 bg-[#F8FAFC]/88 p-1 shadow-sm backdrop-blur-md">
            <button
              type="button"
              onClick={() => setDialogueOpen((prev) => !prev)}
              aria-label="Abrir ou fechar conversas"
              aria-expanded={dialogueOpen}
              title="Conversas e falas (T)"
              className={`relative flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F] ${
                dialogueOpen
                  ? 'bg-[#E07A5F] text-white'
                  : 'text-[#1E293B] hover:bg-[#1E293B]/10'
              }`}
            >
              <MessageCircle className="h-[16px] w-[16px]" />
              <span className="hidden sm:inline">Conversas</span>
              {dialogueHistory.length > 0 && (
                <span
                  className={`font-mono-tabular rounded-md px-1 py-0.5 text-[10px] leading-none font-bold ${
                    dialogueOpen
                      ? 'bg-white/25 text-white'
                      : 'bg-[#1E293B]/10 text-[#1E293B]'
                  }`}
                >
                  {dialogueHistory.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setCommandsOpen((prev) => !prev)}
              aria-label="Ver comandos"
              aria-expanded={commandsOpen}
              title="Ver comandos (H)"
              className={`flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F] ${
                commandsOpen
                  ? 'bg-[#E07A5F] text-white'
                  : 'bg-[#1E293B] text-[#F8FAFC] hover:bg-[#334155]'
              }`}
            >
              <Gamepad2 className="h-[16px] w-[16px]" />
              <span className="hidden sm:inline">Comandos</span>
            </button>

            <button
              type="button"
              onClick={handleWhistle}
              aria-label={
                telemetry.dogState === 'sleeping' || telemetry.dogState === 'returning'
                  ? 'Assoviar para chamar o cachorrinho'
                  : 'Assoviar para mandar o cachorrinho à casinha'
              }
              title={
                telemetry.dogState === 'sleeping' || telemetry.dogState === 'returning'
                  ? 'Chamar cachorrinho (V)'
                  : 'Voltar para a casinha (V)'
              }
              className={`flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F] ${
                telemetry.dogState === 'sleeping' || telemetry.dogState === 'returning'
                  ? 'bg-[#E07A5F]/15 text-[#9A3412] hover:bg-[#E07A5F]/25'
                  : 'text-[#1E293B] hover:bg-[#1E293B]/10'
              }`}
            >
              <Dog className="h-[16px] w-[16px]" />
              <span className="hidden md:inline">Assoviar</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              aria-label={`Voltar ${activeName} ao início`}
              title="Reiniciar posição (R)"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-[#334155] transition-colors duration-150 hover:bg-[#1E293B]/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F]"
            >
              <RotateCcw className="h-[17px] w-[17px]" />
            </button>

            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={muted ? 'Ativar som' : 'Silenciar som'}
              title={muted ? 'Ativar som (M)' : 'Silenciar som (M)'}
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-[#334155] transition-colors duration-150 hover:bg-[#1E293B]/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F]"
            >
              {muted ? <VolumeX className="h-[17px] w-[17px]" /> : <Volume2 className="h-[17px] w-[17px]" />}
            </button>

            <button
              type="button"
              onClick={handlePauseToggle}
              aria-label="Pausar"
              title="Pausar (Esc)"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-[#334155] transition-colors duration-150 hover:bg-[#1E293B]/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F]"
            >
              <Pause className="h-[17px] w-[17px]" />
            </button>
          </div>
        </header>
      )}

      {/* Tela inicial limpa com escolha Solo/Multiplayer e Marcos/Noy */}
      {mode === 'TITLE_MENU' && (
        <TitleOverlay
          activeCharacterId={characterId}
          playMode={playMode}
          roomId={roomId}
          connectionStatus={connectionStatus}
          occupiedSlots={occupiedSlots}
          slotError={slotError}
          copiedInvite={copiedInvite}
          onSelectCharacter={handleSelectCharacter}
          onPlayModeChange={handlePlayModeChange}
          onRoomIdChange={handleRoomIdChange}
          onCopyInviteLink={handleCopyInviteLink}
          onStart={handleStart}
        />
      )}

      {/* Botão compacto de interação com o balanço (desktop e celular) */}
      {mode === 'PLAYING' && !commandsOpen && telemetry.swingState !== 'idle' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 z-20 flex justify-center sm:bottom-8">
          <button
            type="button"
            onClick={handleToggleSwing}
            className={`pointer-events-auto flex cursor-pointer items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-semibold shadow-lg backdrop-blur-md transition-transform active:scale-95 ${
              telemetry.swingState === 'swinging'
                ? 'border-[#1E293B]/20 bg-[#1E293B]/92 text-white hover:bg-[#334155]'
                : 'border-[#E07A5F]/40 bg-[#F8FAFC]/95 text-[#0F172A] hover:bg-white'
            }`}
          >
            <span
              className={`font-mono-tabular rounded-md px-1.5 py-0.5 text-xs font-bold ${
                telemetry.swingState === 'swinging'
                  ? 'bg-white/20 text-white'
                  : 'bg-[#E07A5F] text-white'
              }`}
            >
              B
            </span>
            <span>{telemetry.swingState === 'swinging' ? 'Descer do balanço' : 'Balançar'}</span>
          </button>
        </div>
      )}

      {/* Botão compacto de interação com as cadeiras da mesa de café da manhã */}
      {mode === 'PLAYING' &&
        !commandsOpen &&
        !crateOpen &&
        telemetry.swingState === 'idle' &&
        telemetry.chairState !== 'idle' && (
          <div className="pointer-events-none fixed inset-x-0 bottom-24 z-20 flex justify-center sm:bottom-8">
            <button
              type="button"
              onClick={handleToggleChair}
              className={`pointer-events-auto flex cursor-pointer items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-semibold shadow-lg backdrop-blur-md transition-transform active:scale-95 ${
                isSittingChair
                  ? 'border-[#1E293B]/20 bg-[#1E293B]/92 text-white hover:bg-[#334155]'
                  : 'border-[#B45309]/40 bg-[#FFFBEB]/95 text-[#451A03] hover:bg-white'
              }`}
            >
              <span
                className={`font-mono-tabular rounded-md px-1.5 py-0.5 text-xs font-bold ${
                  isSittingChair ? 'bg-white/20 text-white' : 'bg-[#B45309] text-white'
                }`}
              >
                B
              </span>
              <Coffee className="h-4 w-4" />
              <span>{isSittingChair ? 'Levantar da cadeira' : 'Sentar e tomar chá'}</span>
            </button>
          </div>
        )}

      {/* Botão contextual de pescaria na beira do mar ou do cais */}
      {mode === 'PLAYING' &&
        !commandsOpen &&
        !crateOpen &&
        telemetry.swingState === 'idle' &&
        (telemetry.canFish || telemetry.fishingPhase !== 'idle') && (
          <div className="pointer-events-none fixed inset-x-0 bottom-24 z-20 flex justify-center sm:bottom-8">
            <button
              type="button"
              disabled={telemetry.fishingPhase === 'caught'}
              onClick={() => {
                engineRef.current?.unlockAudio();
                handleTriggerAction('fishing');
              }}
              className={`pointer-events-auto flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-bold shadow-lg backdrop-blur-md transition-all active:scale-95 ${
                telemetry.fishingPhase === 'bite'
                  ? 'animate-bounce cursor-pointer border-[#b45309] bg-[#f59e0b] text-[#1c1917] shadow-[0_0_24px_rgba(245,158,11,0.55)] hover:bg-[#fbbf24]'
                  : telemetry.fishingPhase === 'caught'
                    ? 'cursor-default border-[#0284c7]/50 bg-[#e0f2fe]/95 text-[#075985]'
                    : telemetry.fishingPhase === 'waiting' || telemetry.fishingPhase === 'casting'
                      ? 'cursor-pointer border-[#1E293B]/20 bg-[#1E293B]/92 text-white hover:bg-[#334155]'
                      : 'cursor-pointer border-[#0284c7]/40 bg-[#F8FAFC]/95 text-[#0F172A] hover:bg-white'
              }`}
            >
              {telemetry.fishingPhase !== 'caught' && (
                <span
                  className={`font-mono-tabular rounded-md px-1.5 py-0.5 text-xs font-bold ${
                    telemetry.fishingPhase === 'bite'
                      ? 'bg-[#1c1917] text-[#fbbf24]'
                      : telemetry.fishingPhase === 'waiting' || telemetry.fishingPhase === 'casting'
                        ? 'bg-white/20 text-white'
                        : 'bg-[#0284c7] text-white'
                  }`}
                >
                  3
                </span>
              )}
              <Fish className="h-4 w-4" />
              <span>
                {telemetry.fishingPhase === 'bite'
                  ? 'Fisgar peixe!'
                  : telemetry.fishingPhase === 'caught'
                    ? 'Peixe fisgado!'
                    : telemetry.fishingPhase === 'waiting' || telemetry.fishingPhase === 'casting'
                      ? 'Recolher isca'
                      : 'Pescar'}
              </span>
            </button>
          </div>
        )}

      {/* HUD contextual da horta compacta (aparece apenas perto da horta ou da caixa) */}
      {mode === 'PLAYING' && !commandsOpen && !crateOpen && telemetry.swingState === 'idle' && (
        <GardenHud
          garden={garden}
          flowerBagTotal={flowers.bagTotal + (flowers.heldBouquet ? 1 : 0)}
          flowerCrateTotal={flowers.crateTotal}
          onSelectSeed={handleSelectSeed}
          onPlant={handleGardenPlant}
          onWater={handleGardenWater}
          onHarvest={handleGardenHarvest}
          onRemove={handleGardenRemove}
          onOpenCrate={handleOpenCrate}
        />
      )}

      {/* HUD contextual de flores (buquê na mão, colher do arbusto, entregar ao outro jogador) */}
      {mode === 'PLAYING' && !commandsOpen && !crateOpen && (
        <FlowerHud
          flowers={flowers}
          recipientName={characterId === 'marcos' ? 'Noy' : 'Marcos'}
          canTransfer={playMode === 'multiplayer' && remoteConnected}
          nearRemotePlayer={nearRemotePlayer}
          isMultiplayer={playMode === 'multiplayer'}
          hideBottomPrompt={
            telemetry.swingState !== 'idle' ||
            telemetry.chairState !== 'idle' ||
            telemetry.fishingPhase !== 'idle' ||
            garden.nearGarden ||
            garden.nearCrate
          }
          onPickBush={handlePickBush}
          onInteractSpot={handleInteractSpot}
          onStowHeld={handleStowHeldBouquet}
          onTransferBouquet={handleTransferBouquet}
        />
      )}

      {/* Display touch com joystick 360° + Correr + Pular */}
      <TouchControls
        visible={mode === 'PLAYING' && !commandsOpen && !crateOpen}
        onMoveVectorChange={handleMoveVector}
        onSprintChange={handleSprintChange}
        onJumpChange={handleJumpChange}
        onFirstInteract={handleFirstInteract}
      />

      {/* Inventário bonito da Caixa de Hortaliças e Buquês */}
      {mode === 'PLAYING' && crateOpen && (
        <CrateInventoryModal
          garden={garden}
          flowers={flowers}
          onDeposit={handleDeposit}
          onWithdraw={handleWithdraw}
          onDepositFlowers={handleDepositFlowers}
          onWithdrawFlowers={handleWithdrawFlowers}
          onHoldBouquet={handleHoldBouquet}
          onClose={handleCloseCrate}
        />
      )}

      {/* Balões animados de fala (não bloqueiam controles nem cliques no jogo) */}
      {mode === 'PLAYING' && <DialogueBubbles bubbles={activeBubbles} />}

      {/* Painel retrátil de histórico de conversas e botões de teste */}
      {mode === 'PLAYING' && dialogueOpen && !commandsOpen && !crateOpen && (
        <DialogueHistoryPanel
          activeCharacterId={characterId}
          history={dialogueHistory}
          onSendMessage={handleSendDialogue}
          onSendTestLine={handleSendTestLine}
          onAlternateTestLine={handleAlternateTestLine}
          onClearHistory={handleClearDialogue}
          onClose={() => setDialogueOpen(false)}
        />
      )}

      {/* Painel completo de comandos e sprites extras */}
      {mode === 'PLAYING' && commandsOpen && (
        <CommandsPanel
          characterName={activeName}
          activeAction={telemetry.activeAction}
          isSwimming={telemetry.isSwimming}
          canFish={telemetry.canFish}
          fishingPhase={telemetry.fishingPhase}
          onTriggerAction={handleTriggerAction}
          onClearAction={handleClearAction}
          onClose={() => setCommandsOpen(false)}
        />
      )}

      {/* Pausa */}
      {mode === 'PAUSED' && (
        <PauseModal
          characterName={activeName}
          onResume={handlePauseToggle}
          onReset={handleReset}
          onReturnTitle={handleReturnTitle}
        />
      )}
    </main>
  );
}
