import {
  ArrowDown,
  ArrowUp,
  Coffee,
  DoorOpen,
  Fish,
  Gamepad2,
  Image as ImageIcon,
  MessageCircle,
  Minimize2,
  Pause,
  Radio,
  RotateCcw,
  Smartphone,
  Square,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CommandsPanel } from './components/CommandsPanel';
import { CrateInventoryModal } from './components/CrateInventoryModal';
import { DialogueBubbles } from './components/DialogueBubbles';
import { DialogueHistoryPanel } from './components/DialogueHistoryPanel';
import { FlowerHud } from './components/FlowerHud';
import { GameCanvas } from './components/GameCanvas';
import { GardenHud } from './components/GardenHud';
import { MobileExtraActions } from './components/MobileExtraActions';
import { PauseModal } from './components/PauseModal';
import { RadioModal } from './components/RadioModal';
import { TitleOverlay } from './components/TitleOverlay';
import { TouchControls } from './components/TouchControls';
import { useFullscreen } from './hooks/useFullscreen';
import {
  requestBrowserMicPermission,
  type MicPermissionState,
} from './hooks/useSpeechToText';
import { CHARACTER_ACTION_MAP } from './game/animation/actionSprites';
import { CHARACTER_MAP } from './game/animation/characters';
import {
  BUBBLE_LIFETIME_MS,
  createDialogueId,
  MAX_ACTIVE_BUBBLES,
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
  RadioSyncState,
  RemotePlayerState,
  RoomSnapshot,
  WorldActionEvent,
  WorldActionPayload,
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
import { COUPLE_PORTRAIT_IMG_SRC } from './game/world/houseInterior';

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
  radioNear: false,
  scene: 'village',
  housePrompt: null,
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
  const [radioOpen, setRadioOpen] = useState(false);
  const [radioPlaying, setRadioPlaying] = useState(false);
  const [remoteRadioState, setRemoteRadioState] = useState<RadioSyncState | null>(null);
  const [extrasOpen, setExtrasOpen] = useState(false);
  const { isFullscreen, verticalMode, toggleFullscreen, toggleVerticalFullscreen } =
    useFullscreen();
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
  const [selectingSlots, setSelectingSlots] = useState<Record<CharacterId, boolean>>({
    marcos: false,
    noy: false,
  });
  const [slotError, setSlotError] = useState<string | null>(null);
  const [isJoiningSlot, setIsJoiningSlot] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [nearRemotePlayer, setNearRemotePlayer] = useState(false);

  // Estado do sistema de diálogo (balões animados + histórico rolável)
  const [dialogueOpen, setDialogueOpen] = useState(false);
  const [portraitOpen, setPortraitOpen] = useState(false);
  const [autoStartVoice, setAutoStartVoice] = useState(false);
  const [dialogueHistory, setDialogueHistory] = useState<DialogueMessage[]>([]);
  const [activeBubbles, setActiveBubbles] = useState<DialogueMessage[]>([]);
  const [micPermissionState, setMicPermissionState] =
    useState<MicPermissionState>('unknown');
  const [micRequesting, setMicRequesting] = useState(false);
  const micAutoAskedRef = useRef(false);
  const micSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const mpClientRef = useRef<MultiplayerClient | null>(null);
  const bubbleTimersRef = useRef<Map<string, number>>(new Map());
  const seenDialogueIdsRef = useRef<Set<string>>(new Set());
  const seenTransferIdsRef = useRef<Set<string>>(new Set());
  const seenWorldEventIdsRef = useRef<Set<string>>(new Set());
  const lastWorldStateAtRef = useRef<number>(0);
  const copyTimerRef = useRef<number | null>(null);
  const joinTimerRef = useRef<number | null>(null);
  const assignedSlotRef = useRef<CharacterId | null>(null);
  const isJoiningSlotRef = useRef<boolean>(false);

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

  const handleRadioPlayingChange = useCallback((playing: boolean) => {
    setRadioPlaying(playing);
    engineRef.current?.setRadioPlaying(playing);
  }, []);

  const handleLocalRadioSync = useCallback(
    (state: Omit<RadioSyncState, 'updatedAt' | 'updatedBy'>) => {
      if (playModeRef.current === 'multiplayer') {
        mpClientRef.current?.sendRadioState(state);
      }
    },
    [],
  );

  useEffect(() => {
    engineRef.current?.setInputBlocked(commandsOpen || crateOpen || radioOpen);
  }, [commandsOpen, crateOpen, radioOpen]);

  // Monitora permissão do microfone em sites reais (onde metadata.json não atua)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    let active = true;
    let statusRef: PermissionStatus | null = null;
    const onChange = () => {
      if (!active || !statusRef) return;
      setMicPermissionState(statusRef.state as MicPermissionState);
    };
    navigator.permissions
      .query({ name: 'microphone' as PermissionName })
      .then((status) => {
        if (!active) return;
        statusRef = status;
        setMicPermissionState(status.state as MicPermissionState);
        status.addEventListener('change', onChange);
      })
      .catch(() => {
        // Navegador não suporta consulta de permissão 'microphone'
      });
    return () => {
      active = false;
      statusRef?.removeEventListener('change', onChange);
    };
  }, []);

  const handleRequestMicPermission = useCallback(async () => {
    if (!micSupported) return;
    setMicRequesting(true);
    try {
      const result = await requestBrowserMicPermission();
      if (result.granted) {
        setMicPermissionState('granted');
      } else if (result.denied) {
        setMicPermissionState('denied');
      }
    } finally {
      setMicRequesting(false);
    }
  }, [micSupported]);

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
      setExtrasOpen(false);
    }
    engineRef.current?.setMode(nextMode);
  }, []);

  const syncRoomSnapshot = useCallback((room: RoomSnapshot) => {
    setOccupiedSlots(room.slots);
    if (room.selectingSlots) {
      setSelectingSlots(room.selectingSlots);
    }

    if (room.assignedSlot) {
      assignedSlotRef.current = room.assignedSlot;
    }

    // Sincroniza rádio da sala para quem acabou de entrar ou reconectou
    if (room.radioState) {
      setRemoteRadioState((prev) =>
        !prev || room.radioState!.updatedAt > prev.updatedAt ? room.radioState! : prev,
      );
    }

    // Sincroniza estado compartilhado da vila (horta, flores, cachorro, balanço e cadeiras)
    if (room.worldState && room.worldState.updatedAt > lastWorldStateAtRef.current) {
      lastWorldStateAtRef.current = room.worldState.updatedAt;
      engineRef.current?.applySharedWorldSnapshot(room.worldState);
    }

    // Sincroniza histórico existente; dispara balão se a mensagem acabou de chegar
    if (Array.isArray(room.dialogueHistory)) {
      const fresh = room.dialogueHistory.filter((m) => !seenDialogueIdsRef.current.has(m.id));
      if (fresh.length > 0) {
        const now = Date.now();
        const older: DialogueMessage[] = [];
        const recent: DialogueMessage[] = [];
        for (const m of fresh) {
          if (modeRef.current === 'PLAYING' && Math.abs(now - m.timestamp) < 15_000) {
            recent.push(m);
          } else {
            older.push(m);
          }
        }
        if (older.length > 0) {
          for (const m of older) {
            seenDialogueIdsRef.current.add(m.id);
          }
          setDialogueHistory((prev) => {
            const merged = [...prev, ...older].sort((a, b) => a.timestamp - b.timestamp);
            return merged.length > 200 ? merged.slice(merged.length - 200) : merged;
          });
        }
        for (const m of recent.sort((a, b) => a.timestamp - b.timestamp)) {
          pushDialogueMessage(m);
        }
      }
    }

    if (modeRef.current === 'TITLE_MENU') {
      // NUNCA troca o personagem que o próprio jogador escolheu ou está entrando para controlar!
      if (room.assignedSlot || isJoiningSlotRef.current) {
        return;
      }
      const current = characterIdRef.current;
      const other: CharacterId = current === 'marcos' ? 'noy' : 'marcos';
      if (room.slots[current] && !room.slots[other]) {
        characterIdRef.current = other;
        setCharacterId(other);
        engineRef.current?.setCharacter(other);
      }
      return;
    }

    const myId = assignedSlotRef.current ?? characterIdRef.current;
    const other: CharacterId = myId === 'marcos' ? 'noy' : 'marcos';
    const otherState = room.players[other];
    if (otherState && otherState.characterId === other && room.slots[other]) {
      engineRef.current?.setRemotePlayer(otherState);
      setRemoteConnected(true);
    } else if (!room.slots[other]) {
      engineRef.current?.setRemotePlayer(null);
      setRemoteConnected(false);
      setNearRemotePlayer(false);
    }
  }, [pushDialogueMessage]);

  // Ciclo de vida do cliente Multiplayer
  useEffect(() => {
    if (playMode !== 'multiplayer') {
      assignedSlotRef.current = null;
      isJoiningSlotRef.current = false;
      lastWorldStateAtRef.current = 0;
      seenWorldEventIdsRef.current.clear();
      mpClientRef.current?.disconnect();
      mpClientRef.current = null;
      engineRef.current?.setRemotePlayer(null);
      setRemoteConnected(false);
      setRemoteRadioState(null);
      setConnectionStatus('disconnected');
      setOccupiedSlots({ marcos: false, noy: false });
      setSelectingSlots({ marcos: false, noy: false });
      setSlotError(null);
      return;
    }

    const cleanedRoom =
      roomId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'vila';

    const timer = window.setTimeout(() => {
      const existing = mpClientRef.current;
      if (existing && existing.getRoomId() === cleanedRoom) {
        return;
      }
      if (existing) {
        existing.disconnect();
      }
      const client = new MultiplayerClient({
        onStatusChange: (status) => {
          setConnectionStatus(status);
          if (status === 'connected') {
            setSlotError((prev) =>
              prev && prev.includes('Aguardando conexão') ? null : prev,
            );
          }
        },
        onError: (msg) => {
          if (joinTimerRef.current !== null) {
            window.clearTimeout(joinTimerRef.current);
            joinTimerRef.current = null;
          }
          isJoiningSlotRef.current = false;
          setIsJoiningSlot(false);
          setSlotError(msg);
        },
        onRoomState: (room) => syncRoomSnapshot(room),
        onSlotClaimed: (claimedId, room) => {
          if (joinTimerRef.current !== null) {
            window.clearTimeout(joinTimerRef.current);
            joinTimerRef.current = null;
          }
          isJoiningSlotRef.current = false;
          assignedSlotRef.current = claimedId;
          setIsJoiningSlot(false);
          setSlotError(null);
          characterIdRef.current = claimedId;
          setCharacterId(claimedId);
          engineRef.current?.setCharacter(claimedId, true);
          applyMode('PLAYING');
          syncRoomSnapshot(room);
          const snapshot = engineRef.current?.getLocalStateSnapshot();
          if (snapshot) {
            client.sendPlayerState(snapshot, true);
          }
        },
        onSlotRejected: (_rejectedId, reason, room) => {
          if (joinTimerRef.current !== null) {
            window.clearTimeout(joinTimerRef.current);
            joinTimerRef.current = null;
          }
          isJoiningSlotRef.current = false;
          setIsJoiningSlot(false);
          setSlotError(reason);
          syncRoomSnapshot(room);
        },
        onRemotePlayerState: (state: RemotePlayerState) => {
          const myId = assignedSlotRef.current ?? characterIdRef.current;
          if (state.characterId === myId) return;
          engineRef.current?.setRemotePlayer(state);
          setRemoteConnected(true);
        },
        onRemotePlayerLeft: (leftId) => {
          const myId = assignedSlotRef.current ?? characterIdRef.current;
          if (leftId === myId) return;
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
          const myId = assignedSlotRef.current ?? characterIdRef.current;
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
        onRadioState: (state) => {
          setRemoteRadioState(state);
        },
        onWorldEvent: (event: WorldActionEvent) => {
          if (seenWorldEventIdsRef.current.has(event.id)) return;
          if (seenWorldEventIdsRef.current.size > 400) {
            seenWorldEventIdsRef.current.clear();
          }
          seenWorldEventIdsRef.current.add(event.id);
          engineRef.current?.applyRemoteWorldAction(event);
        },
      });
      mpClientRef.current = client;
      client.connect(cleanedRoom);
    }, 80);

    return () => {
      window.clearTimeout(timer);
      if (joinTimerRef.current !== null) {
        window.clearTimeout(joinTimerRef.current);
        joinTimerRef.current = null;
      }
      isJoiningSlotRef.current = false;
      setIsJoiningSlot(false);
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
      if (joinTimerRef.current !== null) {
        window.clearTimeout(joinTimerRef.current);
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
    if (playModeRef.current === 'multiplayer') {
      mpClientRef.current?.sendSelectingSlot(nextId);
    }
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

    const fallbackCopy = () => {
      try {
        const el = document.createElement('textarea');
        el.value = url;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.left = '-9999px';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      } catch {
        // Sem ação
      }
    };

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).catch(fallbackCopy);
    } else {
      fallbackCopy();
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
      const effectiveSpeaker: CharacterId =
        playModeRef.current === 'multiplayer'
          ? (assignedSlotRef.current ?? characterIdRef.current)
          : speaker;
      const msg: DialogueMessage = {
        id: createDialogueId(),
        characterId: effectiveSpeaker,
        text: trimmed,
        timestamp: Date.now(),
      };
      // Exibe imediatamente no cliente local (deduplicado via seenDialogueIdsRef quando retransmitido)
      pushDialogueMessage(msg);
      // Sempre envia/enfileira no cliente multiplayer mesmo em reconexões curtas
      if (playModeRef.current === 'multiplayer' && mpClientRef.current) {
        mpClientRef.current.sendDialogue(msg.id, msg.characterId, msg.text);
      }
    },
    [pushDialogueMessage],
  );

  const handleMessageSentViaEnter = useCallback(() => {
    engineRef.current?.playMessageSentSound();
  }, []);

  const handleAudioKeepAlive = useCallback(() => {
    engineRef.current?.keepMusicAlive();
  }, []);

  const handleClearDialogue = useCallback(() => {
    clearDialogueLocal();
    if (playModeRef.current === 'multiplayer' && mpClientRef.current) {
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
    if (
      micSupported &&
      !micAutoAskedRef.current &&
      micPermissionState !== 'granted' &&
      micPermissionState !== 'denied'
    ) {
      micAutoAskedRef.current = true;
      void handleRequestMicPermission();
    }
    if (playModeRef.current === 'multiplayer') {
      const cleanedRoom =
        roomId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'vila';
      let client = mpClientRef.current;
      if (!client) {
        // Se o usuário clicou antes do debounce criar o cliente, força reconexão imediata
        setSlotError(null);
        setIsJoiningSlot(true);
        const instantClient = new MultiplayerClient({
          onStatusChange: (status) => setConnectionStatus(status),
          onError: (msg) => {
            if (joinTimerRef.current !== null) {
              window.clearTimeout(joinTimerRef.current);
              joinTimerRef.current = null;
            }
            isJoiningSlotRef.current = false;
            setIsJoiningSlot(false);
            setSlotError(msg);
          },
          onRoomState: (room) => syncRoomSnapshot(room),
          onSlotClaimed: (claimedId, room) => {
            if (joinTimerRef.current !== null) {
              window.clearTimeout(joinTimerRef.current);
              joinTimerRef.current = null;
            }
            isJoiningSlotRef.current = false;
            assignedSlotRef.current = claimedId;
            setIsJoiningSlot(false);
            setSlotError(null);
            characterIdRef.current = claimedId;
            setCharacterId(claimedId);
            engineRef.current?.setCharacter(claimedId, true);
            applyMode('PLAYING');
            syncRoomSnapshot(room);
            const snap = engineRef.current?.getLocalStateSnapshot();
            if (snap) instantClient.sendPlayerState(snap, true);
          },
          onSlotRejected: (_rejectedId, reason, room) => {
            if (joinTimerRef.current !== null) {
              window.clearTimeout(joinTimerRef.current);
              joinTimerRef.current = null;
            }
            isJoiningSlotRef.current = false;
            setIsJoiningSlot(false);
            setSlotError(reason);
            syncRoomSnapshot(room);
          },
          onRemotePlayerState: (state: RemotePlayerState) => {
            const myId = assignedSlotRef.current ?? characterIdRef.current;
            if (state.characterId === myId) return;
            engineRef.current?.setRemotePlayer(state);
            setRemoteConnected(true);
          },
          onRemotePlayerLeft: (leftId) => {
            const myId = assignedSlotRef.current ?? characterIdRef.current;
            if (leftId === myId) return;
            engineRef.current?.setRemotePlayer(null);
            setRemoteConnected(false);
            setNearRemotePlayer(false);
          },
          onDialogueMessage: (msg) => pushDialogueMessage(msg),
          onDialogueCleared: () => clearDialogueLocal(),
          onFlowerTransferred: (transfer) => {
            if (seenTransferIdsRef.current.has(transfer.id)) return;
            seenTransferIdsRef.current.add(transfer.id);
            const myId = assignedSlotRef.current ?? characterIdRef.current;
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
          onRadioState: (state) => {
            setRemoteRadioState(state);
          },
          onWorldEvent: (event: WorldActionEvent) => {
            if (seenWorldEventIdsRef.current.has(event.id)) return;
            if (seenWorldEventIdsRef.current.size > 400) {
              seenWorldEventIdsRef.current.clear();
            }
            seenWorldEventIdsRef.current.add(event.id);
            engineRef.current?.applyRemoteWorldAction(event);
          },
        });
        mpClientRef.current = instantClient;
        instantClient.connect(cleanedRoom);
        client = instantClient;
      }
      setSlotError(null);
      isJoiningSlotRef.current = true;
      setIsJoiningSlot(true);
      if (joinTimerRef.current !== null) {
        window.clearTimeout(joinTimerRef.current);
      }
      joinTimerRef.current = window.setTimeout(() => {
        joinTimerRef.current = null;
        isJoiningSlotRef.current = false;
        setIsJoiningSlot(false);
        setSlotError(
          'Não foi possível conectar a essa sala agora. Tente trocar o código da sala (ex: vila2) ou abrir o jogo pelo link publicado.',
        );
      }, 14000);
      const snapshot = engineRef.current?.getLocalStateSnapshot();
      client.claimSlot(characterIdRef.current, snapshot);
      return;
    }
    applyMode('PLAYING');
  }, [
    applyMode,
    roomId,
    syncRoomSnapshot,
    pushDialogueMessage,
    clearDialogueLocal,
    micSupported,
    micPermissionState,
    handleRequestMicPermission,
  ]);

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
    assignedSlotRef.current = null;
    isJoiningSlotRef.current = false;
    if (playModeRef.current === 'multiplayer') {
      mpClientRef.current?.releaseSlot();
      engineRef.current?.setRemotePlayer(null);
      setRemoteConnected(false);
      setNearRemotePlayer(false);
    }
    dialogueOpenRef.current = false;
    setDialogueOpen(false);
    setPortraitOpen(false);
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
      onRadioToggle: () => {
        setCommandsOpen(false);
        setCrateOpen(false);
        setRadioOpen((prev) => !prev);
      },
      onLocalStateSync: (
        state: Omit<RemotePlayerState, 'characterId' | 'updatedAt'>,
        immediate?: boolean,
      ) => {
        if (
          modeRef.current === 'PLAYING' &&
          playModeRef.current === 'multiplayer' &&
          assignedSlotRef.current !== null
        ) {
          mpClientRef.current?.sendPlayerState(state, immediate);
        }
      },
      onLocalWorldAction: (action: WorldActionPayload) => {
        if (
          modeRef.current === 'PLAYING' &&
          playModeRef.current === 'multiplayer' &&
          assignedSlotRef.current !== null
        ) {
          mpClientRef.current?.sendWorldAction(action);
        }
      },
      onFlowerTransferRequest: (flowerType: FlowerType) => handleTransferBouquet(flowerType),
      onNearRemotePlayerChange: (near: boolean) => setNearRemotePlayer(near),
      onGardenChange: (snapshot: GardenSnapshot) => setGarden(snapshot),
      onFlowerChange: (snapshot: FlowerSnapshot) => setFlowers(snapshot),
      onCrateOpenRequest: () => handleOpenCrate(),
      onPortraitOpenRequest: () => {
        setCommandsOpen(false);
        setCrateOpen(false);
        setPortraitOpen(true);
      },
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

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#2E7293]">
      {/* Canvas isolado a 60fps */}
      <GameCanvas callbacks={callbacks} onEngineReady={handleEngineReady} />

      {/* Cabeçalho compacto com nome de Marcos ou Noy e acesso aos comandos */}
      {mode !== 'TITLE_MENU' && (
        <header className="safe-area-hud pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-2">
          <div className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-2xl border border-[#1E293B]/12 bg-[#F8FAFC]/90 px-2.5 py-1.5 shadow-sm backdrop-blur-md sm:gap-2.5 sm:px-3.5 sm:py-2">
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full sm:h-2.5 sm:w-2.5 ${
                  characterId === 'noy' ? 'bg-[#9B4D6A]' : 'bg-[#2B3A4D]'
                }`}
              />
              <h1 className="font-display truncate text-sm font-bold text-[#0F172A] sm:text-lg">
                {activeName}
              </h1>
              {telemetry.scene !== 'village' && (
                <span className="truncate text-[11px] font-semibold text-[#78350F] sm:text-xs">
                  · {telemetry.scene === 'house_downstairs' ? 'Casa (Térreo)' : 'Casa (2º andar)'}
                </span>
              )}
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
          </div>

          <div className="pointer-events-auto flex shrink-0 items-center gap-0.5 rounded-2xl border border-[#1E293B]/12 bg-[#F8FAFC]/90 p-1 shadow-sm backdrop-blur-md sm:gap-1">
            <button
              type="button"
              onClick={() => setDialogueOpen((prev) => !prev)}
              aria-label="Abrir ou fechar conversas"
              aria-expanded={dialogueOpen}
              title="Conversas e falas (T)"
              className={`relative flex h-10 min-w-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F] sm:px-2.5 ${
                dialogueOpen
                  ? 'bg-[#E07A5F] text-white'
                  : 'text-[#1E293B] hover:bg-[#1E293B]/10'
              }`}
            >
              <MessageCircle className="h-[17px] w-[17px] shrink-0" />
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
              className={`flex h-10 min-w-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F] sm:px-3 ${
                commandsOpen
                  ? 'bg-[#E07A5F] text-white'
                  : 'bg-[#1E293B] text-[#F8FAFC] hover:bg-[#334155]'
              }`}
            >
              <Gamepad2 className="h-[17px] w-[17px] shrink-0" />
              <span className="hidden sm:inline">Comandos</span>
            </button>

            <button
              type="button"
              onClick={toggleVerticalFullscreen}
              aria-label={
                isFullscreen && verticalMode
                  ? 'Sair da tela inteira vertical'
                  : 'Jogar em tela inteira vertical'
              }
              title={
                isFullscreen && verticalMode
                  ? 'Sair da tela inteira vertical'
                  : 'Tela inteira vertical'
              }
              className={`flex h-10 min-w-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F] sm:px-2.5 ${
                isFullscreen && verticalMode
                  ? 'bg-[#2B3A4D] text-white'
                  : 'text-[#1E293B] hover:bg-[#1E293B]/10'
              }`}
            >
              {isFullscreen && verticalMode ? (
                <Minimize2 className="h-[17px] w-[17px] shrink-0" />
              ) : (
                <Smartphone className="h-[17px] w-[17px] shrink-0" />
              )}
              <span className="hidden lg:inline">
                {isFullscreen && verticalMode ? 'Sair cheia' : 'Vertical'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              aria-label={`Voltar ${activeName} ao início`}
              title="Reiniciar posição (R)"
              className="hidden h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-[#334155] transition-colors duration-150 hover:bg-[#1E293B]/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E07A5F] sm:flex"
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

      {/* Tela inicial limpa com escolha Solo/Multiplayer, Marcos/Noy e Tela cheia vertical */}
      {mode === 'TITLE_MENU' && (
        <TitleOverlay
          activeCharacterId={characterId}
          playMode={playMode}
          roomId={roomId}
          connectionStatus={connectionStatus}
          occupiedSlots={occupiedSlots}
          selectingSlots={selectingSlots}
          slotError={slotError}
          copiedInvite={copiedInvite}
          isJoining={isJoiningSlot}
          isFullscreen={isFullscreen}
          verticalMode={verticalMode}
          micPermissionState={micPermissionState}
          micRequesting={micRequesting}
          micSupported={micSupported}
          onSelectCharacter={handleSelectCharacter}
          onPlayModeChange={handlePlayModeChange}
          onRoomIdChange={handleRoomIdChange}
          onCopyInviteLink={handleCopyInviteLink}
          onToggleVerticalFullscreen={toggleVerticalFullscreen}
          onRequestMicPermission={() => void handleRequestMicPermission()}
          onStart={handleStart}
        />
      )}

      {/* Botão contextual da porta da casa, escadas e retrato de Marcos e Noy */}
      {mode === 'PLAYING' &&
        !commandsOpen &&
        !crateOpen &&
        !portraitOpen &&
        telemetry.swingState === 'idle' &&
        telemetry.chairState === 'idle' &&
        telemetry.housePrompt && (
          <div
            className={`pointer-events-none fixed inset-x-0 z-20 flex justify-center px-3 ${
              extrasOpen ? 'bottom-[242px] sm:bottom-[260px]' : 'bottom-[138px] sm:bottom-8'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                engineRef.current?.triggerHousePrompt();
              }}
              className="pointer-events-auto flex min-h-[44px] cursor-pointer items-center gap-2 rounded-2xl border border-[#92400e]/45 bg-[#FFFBEB]/95 px-4 py-2.5 text-sm font-bold text-[#451A03] shadow-lg backdrop-blur-md transition-transform hover:bg-white active:scale-95"
            >
              <span className="font-mono-tabular hidden rounded-md bg-[#92400e] px-1.5 py-0.5 text-xs font-bold text-white sm:inline">
                E
              </span>
              {telemetry.housePrompt === 'enter_house' && (
                <>
                  <DoorOpen className="h-4 w-4 text-[#92400e]" />
                  <span>Entrar em casa</span>
                </>
              )}
              {telemetry.housePrompt === 'exit_house' && (
                <>
                  <DoorOpen className="h-4 w-4 text-[#92400e]" />
                  <span>Sair da casa</span>
                </>
              )}
              {telemetry.housePrompt === 'stairs_up' && (
                <>
                  <ArrowUp className="h-4 w-4 text-[#92400e]" />
                  <span>Subir escada</span>
                </>
              )}
              {telemetry.housePrompt === 'stairs_down' && (
                <>
                  <ArrowDown className="h-4 w-4 text-[#92400e]" />
                  <span>Descer escada</span>
                </>
              )}
              {telemetry.housePrompt === 'view_portrait' && (
                <>
                  <ImageIcon className="h-4 w-4 text-[#92400e]" />
                  <span>Ver foto de Marcos e Noy</span>
                </>
              )}
            </button>
          </div>
        )}

      {/* Botão compacto de interação com o balanço (desktop e celular) */}
      {mode === 'PLAYING' &&
        telemetry.scene === 'village' &&
        !commandsOpen &&
        telemetry.housePrompt !== 'enter_house' &&
        telemetry.swingState !== 'idle' && (
        <div
          className={`pointer-events-none fixed inset-x-0 z-20 flex justify-center px-3 ${
            extrasOpen ? 'bottom-[242px] sm:bottom-[260px]' : 'bottom-[138px] sm:bottom-8'
          }`}
        >
          <button
            type="button"
            onClick={handleToggleSwing}
            className={`pointer-events-auto flex min-h-[44px] cursor-pointer items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-semibold shadow-lg backdrop-blur-md transition-transform active:scale-95 ${
              telemetry.swingState === 'swinging'
                ? 'border-[#1E293B]/20 bg-[#1E293B]/92 text-white hover:bg-[#334155]'
                : 'border-[#E07A5F]/40 bg-[#F8FAFC]/95 text-[#0F172A] hover:bg-white'
            }`}
          >
            <span
              className={`font-mono-tabular hidden rounded-md px-1.5 py-0.5 text-xs font-bold sm:inline ${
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
        telemetry.scene === 'village' &&
        !commandsOpen &&
        !crateOpen &&
        telemetry.swingState === 'idle' &&
        telemetry.chairState !== 'idle' && (
          <div
            className={`pointer-events-none fixed inset-x-0 z-20 flex justify-center px-3 ${
              extrasOpen ? 'bottom-[242px] sm:bottom-[260px]' : 'bottom-[138px] sm:bottom-8'
            }`}
          >
            <button
              type="button"
              onClick={handleToggleChair}
              className={`pointer-events-auto flex min-h-[44px] cursor-pointer items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-semibold shadow-lg backdrop-blur-md transition-transform active:scale-95 ${
                isSittingChair
                  ? 'border-[#1E293B]/20 bg-[#1E293B]/92 text-white hover:bg-[#334155]'
                  : 'border-[#B45309]/40 bg-[#FFFBEB]/95 text-[#451A03] hover:bg-white'
              }`}
            >
              <span
                className={`font-mono-tabular hidden rounded-md px-1.5 py-0.5 text-xs font-bold sm:inline ${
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
        telemetry.scene === 'village' &&
        !commandsOpen &&
        !crateOpen &&
        telemetry.swingState === 'idle' &&
        (telemetry.canFish || telemetry.fishingPhase !== 'idle') && (
          <div
            className={`pointer-events-none fixed inset-x-0 z-20 flex justify-center px-3 ${
              extrasOpen ? 'bottom-[242px] sm:bottom-[260px]' : 'bottom-[138px] sm:bottom-8'
            }`}
          >
            <button
              type="button"
              disabled={telemetry.fishingPhase === 'caught'}
              onClick={() => {
                engineRef.current?.unlockAudio();
                handleTriggerAction('fishing');
              }}
              className={`pointer-events-auto flex min-h-[44px] items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-bold shadow-lg backdrop-blur-md transition-all active:scale-95 ${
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
                  className={`font-mono-tabular hidden rounded-md px-1.5 py-0.5 text-xs font-bold sm:inline ${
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
      {mode === 'PLAYING' &&
        telemetry.scene === 'village' &&
        !commandsOpen &&
        !crateOpen &&
        telemetry.swingState === 'idle' && (
        <GardenHud
          garden={garden}
          flowerBagTotal={flowers.bagTotal + (flowers.heldBouquet ? 1 : 0)}
          flowerCrateTotal={flowers.crateTotal}
          extrasOpen={extrasOpen}
          onSelectSeed={handleSelectSeed}
          onPlant={handleGardenPlant}
          onWater={handleGardenWater}
          onHarvest={handleGardenHarvest}
          onRemove={handleGardenRemove}
          onOpenCrate={handleOpenCrate}
        />
      )}

      {/* HUD contextual de flores (buquê na mão, colher do arbusto, entregar ao outro jogador) */}
      {mode === 'PLAYING' && !commandsOpen && !crateOpen && !portraitOpen && (
        <FlowerHud
          flowers={flowers}
          recipientName={characterId === 'marcos' ? 'Noy' : 'Marcos'}
          canTransfer={playMode === 'multiplayer' && remoteConnected}
          nearRemotePlayer={nearRemotePlayer}
          isMultiplayer={playMode === 'multiplayer'}
          extrasOpen={extrasOpen}
          hideBottomPrompt={
            telemetry.scene !== 'village' ||
            telemetry.swingState !== 'idle' ||
            telemetry.chairState !== 'idle' ||
            telemetry.fishingPhase !== 'idle' ||
            telemetry.housePrompt !== null ||
            garden.nearGarden ||
            garden.nearCrate
          }
          onPickBush={handlePickBush}
          onInteractSpot={handleInteractSpot}
          onStowHeld={handleStowHeldBouquet}
          onTransferBouquet={handleTransferBouquet}
        />
      )}

      {/* Botão contextual do rádio quando o personagem chega perto dele */}
      {mode === 'PLAYING' &&
        telemetry.scene === 'village' &&
        !commandsOpen &&
        !crateOpen &&
        !radioOpen &&
        telemetry.swingState === 'idle' &&
        telemetry.chairState === 'idle' &&
        telemetry.housePrompt === null &&
        telemetry.radioNear && (
          <div
            className={`pointer-events-none fixed inset-x-0 z-20 flex justify-center px-3 ${
              extrasOpen ? 'bottom-[242px] sm:bottom-[260px]' : 'bottom-[138px] sm:bottom-8'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setCommandsOpen(false);
                setExtrasOpen(false);
                setRadioOpen(true);
              }}
              className="pointer-events-auto flex min-h-[44px] cursor-pointer items-center gap-2 rounded-2xl border border-[#b45309]/50 bg-[#FFFBEB]/95 px-4 py-2.5 text-sm font-bold text-[#451A03] shadow-lg backdrop-blur-md transition-transform active:scale-95 hover:bg-white"
            >
              <span className="font-mono-tabular hidden rounded-md bg-[#b45309] px-1.5 py-0.5 text-xs font-bold text-white sm:inline">
                U
              </span>
              <Radio className={`h-4 w-4 text-[#b45309] ${radioPlaying ? 'animate-pulse' : ''}`} />
              <span>{radioPlaying ? 'Configurar Rádio' : 'Abrir Rádio'}</span>
            </button>
          </div>
        )}

      {/* Barra flutuante de botões extras para celular (não bloqueia caminhar!) */}
      <MobileExtraActions
        visible={mode === 'PLAYING' && extrasOpen && !commandsOpen && !crateOpen && !radioOpen}
        activeAction={telemetry.activeAction}
        isSwimming={telemetry.isSwimming}
        canFish={telemetry.canFish}
        fishingPhase={telemetry.fishingPhase}
        isFullscreen={isFullscreen}
        verticalMode={verticalMode}
        dogState={telemetry.dogState}
        onTriggerAction={(actionId) => {
          engineRef.current?.unlockAudio();
          handleTriggerAction(actionId);
        }}
        onClearAction={handleClearAction}
        onWhistle={handleWhistle}
        onOpenCrate={handleOpenCrate}
        onOpenRadio={() => {
          setExtrasOpen(false);
          setCommandsOpen(false);
          setRadioOpen(true);
        }}
        radioPlaying={radioPlaying}
        onToggleDialogue={() => {
          setAutoStartVoice(false);
          setDialogueOpen((prev) => !prev);
        }}
        onStartVoiceChat={() => {
          setExtrasOpen(false);
          setAutoStartVoice(true);
          setDialogueOpen(true);
        }}
        onReset={handleReset}
        onToggleVerticalFullscreen={toggleVerticalFullscreen}
        onClose={() => setExtrasOpen(false)}
      />

      {/* Display touch com joystick 360° + Cão + Extras + Correr + Pular */}
      <TouchControls
        visible={mode === 'PLAYING' && !commandsOpen && !crateOpen && !radioOpen}
        extrasOpen={extrasOpen}
        dogAway={telemetry.dogState === 'sleeping' || telemetry.dogState === 'returning'}
        onMoveVectorChange={handleMoveVector}
        onSprintChange={handleSprintChange}
        onJumpChange={handleJumpChange}
        onToggleExtras={() => setExtrasOpen((prev) => !prev)}
        onWhistle={handleWhistle}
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

      {/* Painel retrátil de chat (cada personagem fala apenas por si) */}
      {mode === 'PLAYING' && dialogueOpen && !commandsOpen && !crateOpen && (
        <DialogueHistoryPanel
          activeCharacterId={characterId}
          history={dialogueHistory}
          autoStartVoice={autoStartVoice}
          onVoiceAutoStarted={() => setAutoStartVoice(false)}
          onAudioKeepAlive={handleAudioKeepAlive}
          onSendMessage={handleSendDialogue}
          onMessageSentViaEnter={handleMessageSentViaEnter}
          onClearHistory={handleClearDialogue}
          onClose={() => {
            setAutoStartVoice(false);
            setDialogueOpen(false);
          }}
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
          isFullscreen={isFullscreen}
          verticalMode={verticalMode}
          extrasOpen={extrasOpen}
          onToggleFullscreen={toggleFullscreen}
          onToggleVerticalFullscreen={toggleVerticalFullscreen}
          onToggleExtras={() => {
            setExtrasOpen((prev) => !prev);
            applyMode('PLAYING');
          }}
          onResume={handlePauseToggle}
          onReset={handleReset}
          onReturnTitle={handleReturnTitle}
        />
      )}

      {/* Rádio da Vila com até 3 links do YouTube (fica montado para continuar tocando) */}
      {mode !== 'TITLE_MENU' && (
        <RadioModal
          isOpen={radioOpen}
          remoteRadioState={playMode === 'multiplayer' ? remoteRadioState : null}
          onLocalRadioSync={handleLocalRadioSync}
          onOpen={() => {
            setCommandsOpen(false);
            setCrateOpen(false);
            setRadioOpen(true);
          }}
          onClose={() => setRadioOpen(false)}
          onPlayingChange={handleRadioPlayingChange}
        />
      )}

      {/* Moldura ampliada do retrato de Marcos e Noy na parede da sala */}
      {mode === 'PLAYING' && portraitOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Retrato de Marcos e Noy"
          onClick={() => setPortraitOpen(false)}
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#1c1614]/75 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-[360px] rounded-3xl border-[6px] border-[#6b4423] bg-[#FFFBEB] p-3 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setPortraitOpen(false)}
              aria-label="Fechar foto"
              className="absolute top-3 right-3 z-10 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#1E293B]/80 text-white shadow transition-colors hover:bg-[#1E293B]"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="overflow-hidden rounded-2xl border-2 border-[#a16207]/40 bg-[#4a321e]">
              <img
                src={COUPLE_PORTRAIT_IMG_SRC}
                alt="Retrato de Marcos e Noy"
                referrerPolicy="no-referrer"
                className="aspect-square w-full object-cover [image-rendering:pixelated]"
              />
            </div>
            <p className="font-display mt-3 text-center text-base font-bold text-[#451A03]">
              Marcos &amp; Noy
            </p>
          </div>
        </div>
      )}
    </main>
  );
}
