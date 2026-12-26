import { CHARACTER_ACTION_MAP } from './animation/actionSprites';
import {
  CHARACTER_MAP,
  getAllCharacterSpriteFrames,
} from './animation/characters';
import { MarcosAnimator, type RenderPose } from './animation/MarcosAnimator';
import { SpriteLoader } from './animation/SpriteLoader';
import { SoundFX } from './audio/SoundFX';
import { ARENA_CONFIG, PLAYER_PHYSICS_CONFIG } from './config';
import { InputManager } from './input/InputManager';
import { PlayerPhysics } from './physics/PlayerPhysics';
import { GameRenderer } from './render/GameRenderer';
import { ParticlePool } from './render/ParticlePool';
import type {
  CharacterActionId,
  CharacterId,
  GameMode,
  HousePromptId,
  TelemetrySnapshot,
  WorldSceneId,
} from './types';
import type {
  RemotePlayerState,
  SharedWorldState,
  WorldActionEvent,
  WorldActionPayload,
} from './multiplayer/types';
import { ChimneySmoke } from './world/ChimneySmoke';
import { updateChickens } from './world/chickenCoop';
import { updateDuckPond } from './world/duckPond';
import {
  canFishAt,
  cancelFishing,
  getFishingBobOffsetY,
  getFishingFrameIndex,
  startFishing,
  triggerHook,
  updateFishing,
} from './world/fishing';
import {
  VEGGIE_CATALOG,
  addCaughtFishToCrate,
  createInitialGardenState,
  depositToCrate,
  findPlotAtWorldPoint,
  getGardenSnapshot,
  getNearestGardenPlot,
  harvestPlot,
  isPlayerNearCrate,
  isPlayerNearGarden,
  isPointOnCrate,
  plantCrop,
  removeCrop,
  saveGardenState,
  showWorldPopup,
  updateGarden,
  waterPlot,
  withdrawFromCrate,
  type CrateItemType,
  type GardenSnapshot,
  type VeggieType,
} from './world/garden';
import {
  FLOWER_CATALOG,
  FLOWER_REGROW_SEC,
  consumeBouquetForTransfer,
  createInitialFlowerState,
  depositFlowersToCrate,
  findFlowerBushAtWorldPoint,
  findFlowerSpotAtWorldPoint,
  getFlowerSnapshot,
  getFlowerSpotMeta,
  getNearestFlowerBush,
  getNearestFlowerSpot,
  holdBouquetFromBag,
  interactFlowerSpot,
  pickFlowerFromBush,
  receiveBouquetFromTransfer,
  saveFlowerState,
  stowHeldBouquetToBag,
  sumFlowerInventory,
  updateFlowerState,
  withdrawFlowersFromCrate,
  type FlowerSnapshot,
  type FlowerSpotId,
  type FlowerType,
} from './world/flowers';
import {
  createInitialDogState,
  getDogTelemetryState,
  updatePetDog,
  whistleForDog,
} from './world/petDog';
import { updatePorchCat } from './world/porchCat';
import { updateSeagull } from './world/seagull';
import { PIGPEN_META, updatePigpen } from './world/pigpen';
import {
  findChairAtWorldPoint,
  getChairDismountWorldPos,
  getChairInteractionState,
  getChairSeatWorldPos,
  updateBreakfastChairs,
  type ChairSide,
} from './world/oakBreakfastSpot';
import {
  TREE_SWING_META,
  dismountSwing,
  getSwingInteractionState,
  mountSwing,
  updateTreeSwing,
} from './world/treeSwing';
import { HOUSE_MARCOS_META, getAllWorldSpriteFrames } from './world/worldAssets';
import { isNearVillageRadio } from './world/villageRadio';
import {
  HOUSE_PORTRAIT_PLACEMENT,
  HOUSE_SPAWN_DOWNSTAIRS_FROM_UPSTAIRS,
  HOUSE_SPAWN_DOWNSTAIRS_FROM_VILLAGE,
  HOUSE_SPAWN_UPSTAIRS_FROM_DOWNSTAIRS,
  getActiveHousePrompt,
  getExteriorHouseDoorInfo,
  isHouseInteriorBlocked,
} from './world/houseInterior';
import {
  SWIM_ENTER_DEPTH,
  SWIM_EXIT_DEPTH,
  createWorldMap,
  getWaterDepthAt,
  isWorldBlocked,
  updateWorldCrabs,
  type GeneratedWorld,
} from './world/worldMap';

export interface GameEngineCallbacks {
  onTelemetry?: (snapshot: TelemetrySnapshot) => void;
  onModeRequest?: (action: 'start' | 'pause-toggle') => void;
  onMuteChange?: (muted: boolean) => void;
  onCharacterChange?: (characterId: CharacterId) => void;
  onActionChange?: (actionId: CharacterActionId | null) => void;
  onCommandsToggle?: () => void;
  onGardenChange?: (snapshot: GardenSnapshot) => void;
  onFlowerChange?: (snapshot: FlowerSnapshot) => void;
  onCrateOpenRequest?: () => void;
  onDialogueToggle?: () => void;
  onRadioToggle?: () => void;
  onLocalStateSync?: (
    state: Omit<RemotePlayerState, 'characterId' | 'updatedAt'>,
    immediate?: boolean,
  ) => void;
  onLocalWorldAction?: (action: WorldActionPayload) => void;
  onFlowerTransferRequest?: (flowerType: FlowerType) => void;
  onNearRemotePlayerChange?: (near: boolean) => void;
  onPortraitOpenRequest?: () => void;
}

/**
 * Loop principal isolado a 60fps para movimentação 2.5D top-down (Harvest Moon / Zelda).
 * Conecta Input -> Física -> Animação -> Partículas/Áudio -> Renderização Canvas.
 */
export class GameEngine {
  public readonly input: InputManager;
  public readonly sound: SoundFX;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private physics: PlayerPhysics;
  private animator: MarcosAnimator;
  private sprites: SpriteLoader;
  private particles: ParticlePool;
  private renderer: GameRenderer;
  private world: GeneratedWorld;
  private smoke: ChimneySmoke;
  private callbacks: GameEngineCallbacks;

  private mode: GameMode = 'TITLE_MENU';
  private inputBlocked = false;
  private activeCharacterId: CharacterId = 'marcos';
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private worldTime = 0;
  private viewportWidth = 1;
  private viewportHeight = 1;
  private telemetryTimer = 0;
  private lastTelemetryKey = '';
  private lastGardenKey = '';
  private lastFlowerKey = '';
  private lastPose: RenderPose | null = null;
  private remotePlayer: RemotePlayerState | null = null;
  private remoteActionOverride: {
    characterId: CharacterId;
    action: CharacterActionId;
    elapsed: number;
    duration: number | null;
  } | null = null;
  private remoteGiftBouquetOverride: {
    characterId: CharacterId;
    flowerType: FlowerType;
    timer: number;
  } | null = null;
  private giftActionTimer = 0;
  private lastNearRemote = false;
  private radioPlaying = false;
  private dogTargetCharacterId: CharacterId | null = null;
  private remoteSwingOccupied = false;
  private currentScene: WorldSceneId = 'village';
  private savedVillagePos: { x: number; y: number } | null = null;
  private sceneTransition: {
    phase: 'fade_out' | 'fade_in';
    alpha: number;
    targetScene: WorldSceneId;
    spawnX: number;
    spawnY: number;
    facing: 'up' | 'down' | 'left' | 'right';
    soundKind: 'door' | 'stairs';
  } | null = null;
  private lastHousePrompt: HousePromptId | null = null;

  private resizeObserver: ResizeObserver | null = null;

  constructor(canvas: HTMLCanvasElement, callbacks: GameEngineCallbacks = {}) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Não foi possível inicializar o contexto 2D do Canvas.');
    }
    this.ctx = ctx;
    this.callbacks = callbacks;

    this.sound = new SoundFX();
    this.input = new InputManager({
      onPauseToggle: () => this.callbacks.onModeRequest?.('pause-toggle'),
      onStartShortcut: () => {
        if (this.mode === 'TITLE_MENU') {
          this.callbacks.onModeRequest?.('start');
        }
      },
      onMuteToggle: () => {
        const muted = this.sound.toggleMute();
        this.callbacks.onMuteChange?.(muted);
      },
      onResetShortcut: () => {
        if (this.mode === 'PLAYING') {
          this.resetPlayer();
        }
      },
      onActionTrigger: (actionId) => {
        if (this.mode === 'PLAYING') {
          this.triggerAction(actionId);
        }
      },
      onCommandsToggle: () => {
        if (this.mode === 'PLAYING') {
          this.callbacks.onCommandsToggle?.();
        }
      },
      onInteract: () => {
        if (this.mode === 'PLAYING') {
          if (this.triggerHousePrompt()) {
            return;
          }
          if (this.currentScene === 'village' && isNearVillageRadio(this.physics.state.x, this.physics.state.y)) {
            this.callbacks.onRadioToggle?.();
            return;
          }
          if (this.currentScene === 'village' && !this.toggleSwing()) {
            this.toggleBreakfastChair();
          }
        }
      },
      onWhistle: () => {
        if (this.mode === 'PLAYING') {
          this.whistleDog();
        }
      },
      onFlowerInteract: () => {
        if (this.mode === 'PLAYING') {
          this.interactNearbyFlower();
        }
      },
      onDialogueToggle: () => {
        if (this.mode === 'PLAYING') {
          this.callbacks.onDialogueToggle?.();
        }
      },
      onRadioToggle: () => {
        if (this.mode === 'PLAYING') {
          this.callbacks.onRadioToggle?.();
        }
      },
    });

    this.world = createWorldMap(this.activeCharacterId);

    const houseDrawW = HOUSE_MARCOS_META.width * HOUSE_MARCOS_META.scale;
    const houseDrawH = HOUSE_MARCOS_META.height * HOUSE_MARCOS_META.scale;
    const houseLeft = HOUSE_MARCOS_META.worldX - houseDrawW * 0.5;
    const houseTop = HOUSE_MARCOS_META.worldBaseY - houseDrawH;
    const chimneyWorldX = houseLeft + HOUSE_MARCOS_META.chimneyOffsetX * HOUSE_MARCOS_META.scale;
    const chimneyWorldY = houseTop + HOUSE_MARCOS_META.chimneyOffsetY * HOUSE_MARCOS_META.scale;
    this.smoke = new ChimneySmoke(chimneyWorldX, chimneyWorldY);

    this.physics = new PlayerPhysics(
      PLAYER_PHYSICS_CONFIG,
      ARENA_CONFIG,
      this.world.spawnX,
      this.world.spawnY,
    );
    this.animator = new MarcosAnimator();
    this.sprites = new SpriteLoader();
    this.particles = new ParticlePool();
    this.renderer = new GameRenderer();
  }

  public start(): void {
    this.updateCanvasSize();
    this.renderer.resetCamera(
      this.physics.state.x,
      this.physics.state.y,
      this.viewportWidth,
      this.viewportHeight,
      ARENA_CONFIG,
    );
    this.input.attach();
    this.input.setEnabled(this.mode === 'PLAYING' && !this.inputBlocked);

    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => this.updateCanvasSize());
      this.resizeObserver.observe(this.canvas.parentElement);
    } else {
      window.addEventListener('resize', this.handleWindowResize);
    }

    void this.sprites.preload([
      ...getAllCharacterSpriteFrames(),
      ...getAllWorldSpriteFrames(),
    ]);

    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
    window.addEventListener('pointerdown', this.handleFirstGesture, { passive: true });
    window.addEventListener('keydown', this.handleFirstGesture, { passive: true });
    this.emitTelemetry(true);
    this.emitGarden(true);
    this.emitFlowers(true);
  }

  private handleFirstGesture = (): void => {
    this.sound.unlock();
  };

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('pointerdown', this.handleFirstGesture);
    window.removeEventListener('keydown', this.handleFirstGesture);
    this.sound.destroy();
    this.input.detach();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    } else {
      window.removeEventListener('resize', this.handleWindowResize);
    }
  }

  public setMode(mode: GameMode): void {
    this.mode = mode;
    this.input.setEnabled(mode === 'PLAYING' && !this.inputBlocked);
    if (mode !== 'PLAYING') {
      this.input.clearAll();
      this.sound.updateChickenProximity(Infinity, false, 0.1);
      this.sound.updatePigProximity(Infinity, Infinity, false, 0.1);
      this.sound.updateSeagullDistance(Infinity, 0, false);
    }
  }

  public setInputBlocked(blocked: boolean): void {
    if (this.inputBlocked === blocked) return;
    this.inputBlocked = blocked;
    this.input.setEnabled(this.mode === 'PLAYING' && !this.inputBlocked);
    if (blocked) {
      this.input.clearAll();
    }
  }

  public setRemotePlayer(remote: RemotePlayerState | null): void {
    // Garante que o jogador local nunca seja desenhado como clone remoto de si mesmo
    if (remote && remote.characterId === this.activeCharacterId) {
      return;
    }
    this.remotePlayer = remote;
    if (!remote && this.lastNearRemote) {
      this.lastNearRemote = false;
      this.callbacks.onNearRemotePlayerChange?.(false);
    }
  }

  public isNearRemotePlayer(maxDist = 175): boolean {
    if (!this.remotePlayer) return false;
    if ((this.remotePlayer.scene ?? 'village') !== this.currentScene) return false;
    const d = Math.hypot(
      this.physics.state.x - this.remotePlayer.x,
      this.physics.state.y - this.remotePlayer.y,
    );
    return d <= maxDist;
  }

  public getCurrentScene(): WorldSceneId {
    return this.currentScene;
  }

  public triggerHousePrompt(): boolean {
    if (this.mode !== 'PLAYING' || this.sceneTransition) return false;
    const prompt = getActiveHousePrompt(this.currentScene, this.physics.state.x, this.physics.state.y);
    if (!prompt) return false;
    this.sound.unlock();

    if (prompt === 'view_portrait') {
      this.callbacks.onPortraitOpenRequest?.();
      return true;
    }

    if (prompt === 'enter_house') {
      const doorInfo = getExteriorHouseDoorInfo();
      this.savedVillagePos = { x: doorInfo.returnSpawn.x, y: doorInfo.returnSpawn.y };
      this.startSceneTransition(
        'house_downstairs',
        HOUSE_SPAWN_DOWNSTAIRS_FROM_VILLAGE.x,
        HOUSE_SPAWN_DOWNSTAIRS_FROM_VILLAGE.y,
        'up',
        'door',
      );
      return true;
    }

    if (prompt === 'exit_house') {
      const fallback = getExteriorHouseDoorInfo().returnSpawn;
      const target = this.savedVillagePos ?? fallback;
      this.startSceneTransition('village', target.x, target.y, 'down', 'door');
      return true;
    }

    if (prompt === 'stairs_up') {
      this.startSceneTransition(
        'house_upstairs',
        HOUSE_SPAWN_UPSTAIRS_FROM_DOWNSTAIRS.x,
        HOUSE_SPAWN_UPSTAIRS_FROM_DOWNSTAIRS.y,
        'left',
        'stairs',
      );
      return true;
    }

    if (prompt === 'stairs_down') {
      this.startSceneTransition(
        'house_downstairs',
        HOUSE_SPAWN_DOWNSTAIRS_FROM_UPSTAIRS.x,
        HOUSE_SPAWN_DOWNSTAIRS_FROM_UPSTAIRS.y,
        'down',
        'stairs',
      );
      return true;
    }

    return false;
  }

  private startSceneTransition(
    targetScene: WorldSceneId,
    spawnX: number,
    spawnY: number,
    facing: 'up' | 'down' | 'left' | 'right',
    soundKind: 'door' | 'stairs',
  ): void {
    if (this.sceneTransition) return;
    if (this.world.swing.occupied) {
      dismountSwing(this.world.swing);
    }
    if (this.world.breakfastChair.occupied !== null) {
      this.world.breakfastChair.occupied = null;
    }
    cancelFishing(this.world.fishing);
    this.animator.clearActionIf('swimming');
    this.sound.playDoorTransition(soundKind);
    this.input.clearAll();
    this.sceneTransition = {
      phase: 'fade_out',
      alpha: 0,
      targetScene,
      spawnX,
      spawnY,
      facing,
      soundKind,
    };
  }

  private applySceneSwap(transition: {
    targetScene: WorldSceneId;
    spawnX: number;
    spawnY: number;
    facing: 'up' | 'down' | 'left' | 'right';
  }): void {
    this.currentScene = transition.targetScene;
    this.physics.reset(transition.spawnX, transition.spawnY);
    this.physics.state.facing = transition.facing;
    this.physics.state.waterDepth = 0;
    this.physics.state.isSwimming = false;
    this.particles.clear();
    if (transition.targetScene === 'village') {
      this.renderer.resetCamera(
        this.physics.state.x,
        this.physics.state.y,
        this.viewportWidth,
        this.viewportHeight,
        ARENA_CONFIG,
      );
    } else {
      this.renderer.resetInteriorCamera(
        this.physics.state.x,
        this.physics.state.y,
        this.viewportWidth,
        this.viewportHeight,
      );
    }
    this.lastHousePrompt = getActiveHousePrompt(
      this.currentScene,
      this.physics.state.x,
      this.physics.state.y,
    );
    this.emitTelemetry(true);
    this.pushLocalStateNow();
  }

  public getTransferableBouquet(preferred?: FlowerType): FlowerType | null {
    if (preferred && this.world.flowers.heldBouquet === preferred) return preferred;
    if (!preferred && this.world.flowers.heldBouquet) return this.world.flowers.heldBouquet;
    if (preferred && this.world.flowers.bag[preferred] > 0) return preferred;
    if (this.world.flowers.bag.pinkFlower > 0) return 'pinkFlower';
    if (this.world.flowers.bag.whiteFlower > 0) return 'whiteFlower';
    return this.world.flowers.heldBouquet;
  }

  private pushLocalStateNow(): void {
    this.lastPose = this.animator.update(0, this.physics.state, PLAYER_PHYSICS_CONFIG, {
      fishingFrameIndex:
        this.world.fishing.phase !== 'idle'
          ? getFishingFrameIndex(this.world.fishing)
          : undefined,
      fishingBobOffsetY:
        this.world.fishing.phase !== 'idle'
          ? getFishingBobOffsetY(this.world.fishing)
          : undefined,
    });
    this.callbacks.onLocalStateSync?.(this.getLocalStateSnapshot(), true);
  }

  private triggerRemoteActionOverride(
    characterId: CharacterId,
    action: CharacterActionId,
    duration: number | null,
  ): void {
    this.remoteActionOverride = {
      characterId,
      action,
      elapsed: 0,
      duration,
    };
  }

  private getRenderRemotePlayer(): RemotePlayerState | null {
    const base = this.remotePlayer;
    if (!base) return null;
    if ((base.scene ?? 'village') !== this.currentScene) return null;

    let result: RemotePlayerState = base;

    if (
      this.remoteGiftBouquetOverride &&
      this.remoteGiftBouquetOverride.characterId === base.characterId &&
      !base.heldBouquet
    ) {
      result = {
        ...result,
        heldBouquet: this.remoteGiftBouquetOverride.flowerType,
      };
    }

    const activeOverride =
      this.remoteActionOverride && this.remoteActionOverride.characterId === base.characterId
        ? this.remoteActionOverride
        : null;

    const animAction: CharacterActionId | null = activeOverride
      ? activeOverride.action
      : base.activeAction;

    if (animAction) {
      const meta = CHARACTER_ACTION_MAP[animAction];
      const frames = CHARACTER_MAP[base.characterId]?.actions[animAction];
      if (meta && frames && frames.length > 0) {
        const elapsed = activeOverride ? activeOverride.elapsed : this.worldTime;
        let idx = 0;
        if (frames.length > 1) {
          const rawIdx = Math.floor(elapsed * meta.fps);
          idx = meta.loop ? rawIdx % frames.length : Math.min(frames.length - 1, rawIdx);
        }
        const frame = frames[idx];
        const nativeFacing = frame.nativeFacing ?? meta.defaultFacing;
        const facingLeft = base.facing.includes('left');
        const facingRight = base.facing.includes('right');
        const flipX =
          animAction === 'dance'
            ? base.flipX
            : (facingLeft && nativeFacing === 'right') ||
              (facingRight && nativeFacing === 'left') ||
              (!facingLeft && !facingRight ? base.flipX : false);
        result = {
          ...result,
          activeAction: animAction,
          frameSrc: activeOverride || meta.loop ? frame.src : base.frameSrc,
          flipX: activeOverride ? flipX : base.flipX,
        };
      }
    }

    return result;
  }

  /**
   * Conclui o envio do buquê no remetente após confirmação do servidor.
   * Quem entrega NÃO mostra a caixa de presente (ela aparece apenas para quem recebe).
   */
  public consumeTransferredBouquet(flowerType: FlowerType, recipientName: string): void {
    const consumed = consumeBouquetForTransfer(this.world.flowers, flowerType);
    if (!consumed) return;
    if (this.remotePlayer) {
      this.faceWorldPoint(this.remotePlayer.x, this.remotePlayer.y);
    }
    this.sound.playPlaceBouquet();
    this.particles.emitFlowerPetals(
      this.physics.state.x,
      this.physics.state.y - 46,
      FLOWER_CATALOG[consumed].petalColors,
    );
    showWorldPopup(
      this.world.garden,
      this.physics.state.x,
      this.physics.state.y - 98,
      `Entregou ${FLOWER_CATALOG[consumed].shortLabel} para ${recipientName}!`,
      consumed === 'pinkFlower' ? '#f9a8d4' : '#fef08a',
    );
    this.emitFlowers(true);
    this.emitTelemetry(true);
    this.pushLocalStateNow();
  }

  /**
   * Recebe flores transferidas: adiciona o buquê diretamente na mão do jogador,
   * exibe a animação da caixa de presente (gift_giving) com pétalas e a frase "Oba!Flores!".
   */
  public receiveTransferredBouquet(flowerType: FlowerType): void {
    this.sound.unlock();
    this.sound.playPickFlower();
    receiveBouquetFromTransfer(this.world.flowers, flowerType);
    this.physics.state.vx = 0;
    this.physics.state.vy = 0;
    if (this.remotePlayer) {
      this.faceWorldPoint(this.remotePlayer.x, this.remotePlayer.y);
    }
    this.particles.emitFlowerPetals(
      this.physics.state.x,
      this.physics.state.y - 54,
      FLOWER_CATALOG[flowerType].petalColors,
    );
    this.animator.setForcedAction('gift_giving');
    this.giftActionTimer = 2.6;
    this.callbacks.onActionChange?.('gift_giving');
    this.renderer.triggerOverheadPhrase(
      this.activeCharacterId,
      'Oba!Flores!',
      flowerType === 'pinkFlower' ? '#be185d' : '#a16207',
      4.0,
    );
    showWorldPopup(
      this.world.garden,
      this.physics.state.x,
      this.physics.state.y - 108,
      `Recebeu ${FLOWER_CATALOG[flowerType].label}!`,
      flowerType === 'pinkFlower' ? '#f9a8d4' : '#fef08a',
    );
    this.emitFlowers(true);
    this.emitTelemetry(true);
    this.pushLocalStateNow();
  }

  /**
   * Exibe também no lado do remetente a animação da caixa de presente, o buquê na mão,
   * as pétalas e a frase "Oba!Flores!" acima do destinatário imediatamente.
   */
  public celebrateRemoteFlowerReceipt(targetId: CharacterId, flowerType: FlowerType): void {
    this.triggerRemoteActionOverride(targetId, 'gift_giving', 2.6);
    this.remoteGiftBouquetOverride = {
      characterId: targetId,
      flowerType,
      timer: 4.5,
    };
    if (this.remotePlayer && this.remotePlayer.characterId === targetId) {
      this.remotePlayer = {
        ...this.remotePlayer,
        heldBouquet: flowerType,
        activeAction: 'gift_giving',
      };
      this.particles.emitFlowerPetals(
        this.remotePlayer.x,
        this.remotePlayer.y - 54,
        FLOWER_CATALOG[flowerType].petalColors,
      );
    }
    this.renderer.triggerOverheadPhrase(
      targetId,
      'Oba!Flores!',
      flowerType === 'pinkFlower' ? '#be185d' : '#a16207',
      4.0,
    );
  }

  public showInfoPopup(text: string, color = '#fde68a'): void {
    showWorldPopup(
      this.world.garden,
      this.physics.state.x,
      this.physics.state.y - 96,
      text,
      color,
    );
  }

  /**
   * Aplica em tempo real uma ação do mundo realizada pelo outro jogador
   * (plantar, regar, colher, remover, flores, cachorro, balanço e cadeiras).
   */
  public applyRemoteWorldAction(event: WorldActionEvent): void {
    const actorName = CHARACTER_MAP[event.byCharacterId]?.name ?? 'Outro jogador';
    const act = event.action;

    switch (act.kind) {
      case 'garden:plant': {
        const plot = this.world.garden.plots.find((p) => p.id === act.plotId);
        if (!plot) return;
        plot.crop = act.crop;
        plot.stage = 0;
        plot.watered = false;
        plot.growthProgress = 0;
        plot.pulseTimer = 0.45;
        this.world.garden.revision += 1;
        this.triggerRemoteActionOverride(event.byCharacterId, 'planting', 0.95);
        this.sound.playPlantSeed();
        this.particles.emitGardenSoil(plot.x, plot.y, false);
        showWorldPopup(
          this.world.garden,
          plot.x,
          plot.y - 34,
          `${actorName} plantou ${VEGGIE_CATALOG[act.crop].label}!`,
          '#fde68a',
        );
        saveGardenState(this.world.garden);
        this.emitGarden(true);
        break;
      }
      case 'garden:water': {
        const plot = this.world.garden.plots.find((p) => p.id === act.plotId);
        if (!plot) return;
        if (!plot.crop && act.crop) {
          plot.crop = act.crop;
          plot.stage = act.stage ?? 0;
        }
        if (plot.crop) {
          plot.watered = true;
          plot.pulseTimer = 0.45;
          this.world.garden.revision += 1;
        }
        this.triggerRemoteActionOverride(event.byCharacterId, 'watering', 1.05);
        this.sound.playWaterPour();
        this.particles.emitGardenWater(plot.x, plot.y);
        saveGardenState(this.world.garden);
        this.emitGarden(true);
        break;
      }
      case 'garden:harvest': {
        const plot = this.world.garden.plots.find((p) => p.id === act.plotId);
        if (!plot) return;
        const oldCrop = plot.crop;
        plot.crop = null;
        plot.stage = 0;
        plot.watered = false;
        plot.growthProgress = 0;
        plot.pulseTimer = 0.45;
        this.world.garden.revision += 1;
        this.triggerRemoteActionOverride(event.byCharacterId, 'harvesting', 0.85);
        this.sound.playHarvestPop();
        this.particles.emitGardenSoil(plot.x, plot.y, true);
        if (oldCrop) {
          showWorldPopup(
            this.world.garden,
            plot.x,
            plot.y - 34,
            `${actorName} colheu ${VEGGIE_CATALOG[oldCrop].label}!`,
            '#86efac',
          );
        }
        saveGardenState(this.world.garden);
        this.emitGarden(true);
        break;
      }
      case 'garden:remove': {
        const plot = this.world.garden.plots.find((p) => p.id === act.plotId);
        if (!plot) return;
        plot.crop = null;
        plot.stage = 0;
        plot.watered = false;
        plot.growthProgress = 0;
        plot.pulseTimer = 0.4;
        this.world.garden.revision += 1;
        this.triggerRemoteActionOverride(event.byCharacterId, 'harvesting', 0.85);
        this.sound.playRemoveCrop();
        this.particles.emitGardenSoil(plot.x, plot.y, true);
        saveGardenState(this.world.garden);
        this.emitGarden(true);
        break;
      }
      case 'flower:pick_bush': {
        const bush = this.world.bushes.find((b) => b.id === act.bushId);
        this.world.flowers.bushCooldowns[act.bushId] = FLOWER_REGROW_SEC;
        this.world.flowers.revision += 1;
        this.triggerRemoteActionOverride(event.byCharacterId, 'harvesting', 0.8);
        this.sound.playPickFlower();
        if (bush) {
          this.particles.emitFlowerPetals(
            bush.x,
            bush.y - 46,
            FLOWER_CATALOG[act.flowerType].petalColors,
          );
          showWorldPopup(
            this.world.garden,
            bush.x,
            bush.y - 98,
            `${actorName} colheu ${FLOWER_CATALOG[act.flowerType].shortLabel}!`,
            act.flowerType === 'pinkFlower' ? '#f9a8d4' : '#fef08a',
          );
        }
        this.emitFlowers(true);
        break;
      }
      case 'flower:spot': {
        const meta = getFlowerSpotMeta(act.spotId);
        this.world.flowers.placed[act.spotId] = act.placedFlower;
        this.world.flowers.revision += 1;
        if (act.placedFlower) {
          this.sound.playPlaceBouquet();
          this.particles.emitFlowerPetals(
            meta.worldX,
            meta.worldY - 22,
            FLOWER_CATALOG[act.placedFlower].petalColors,
          );
          showWorldPopup(
            this.world.garden,
            meta.worldX,
            meta.worldY - 46,
            `${actorName} colocou ${FLOWER_CATALOG[act.placedFlower].shortLabel}!`,
            act.placedFlower === 'pinkFlower' ? '#f9a8d4' : '#fef08a',
          );
        } else {
          this.sound.playPickFlower();
        }
        saveFlowerState(this.world.flowers);
        this.emitFlowers(true);
        break;
      }
      case 'dog:whistle': {
        this.dogTargetCharacterId = event.byCharacterId;
        this.sound.playWhistle();
        const dog = this.world.dog;
        dog.awake = true;
        dog.stuckTimer = 0;
        dog.whistleNoteTimer = 1.2;
        dog.comingByWhistle = true;
        dog.barkTimer = 0.2;
        if (dog.behavior === 'sleeping_home') {
          dog.behavior = 'waking_bark';
          dog.stateTimer = 0.45;
          dog.animTime = 0;
          dog.animPhase = 0;
          dog.facing = 'right';
          dog.lastHorizFacing = 'right';
          dog.dirSwitchCooldown = 0;
        } else {
          dog.behavior = 'follow';
        }
        if (this.remotePlayer && this.remotePlayer.characterId === event.byCharacterId) {
          showWorldPopup(
            this.world.garden,
            this.remotePlayer.x,
            this.remotePlayer.y - 98,
            `${actorName} chamou o cachorrinho!`,
            '#fde68a',
          );
        }
        this.emitTelemetry(true);
        break;
      }
      case 'dog:send_home': {
        this.dogTargetCharacterId = null;
        this.world.dog.comingByWhistle = false;
        this.world.dog.behavior = 'returning_home';
        this.sound.playWhistle();
        this.emitTelemetry(true);
        break;
      }
      case 'swing:state': {
        this.remoteSwingOccupied = act.occupied;
        break;
      }
      case 'chair:state': {
        // Posição sentada do outro jogador já é sincronizada por player:state
        break;
      }
      case 'player:action': {
        if (act.action) {
          const isAutoShort =
            act.action === 'knocking_on_door' ||
            act.action === 'watering' ||
            act.action === 'harvesting' ||
            act.action === 'planting';
          this.triggerRemoteActionOverride(
            event.byCharacterId,
            act.action,
            isAutoShort ? 1.15 : null,
          );
          if (act.action === 'knocking_on_door') {
            this.sound.playDoorKnock(0);
          }
        } else if (
          this.remoteActionOverride &&
          this.remoteActionOverride.characterId === event.byCharacterId
        ) {
          this.remoteActionOverride = null;
        }
        break;
      }
    }
  }

  /**
   * Sincroniza o estado compartilhado da sala para quem entrou depois ou reconectou.
   */
  public applySharedWorldSnapshot(snapshot: SharedWorldState): void {
    let gardenChanged = false;
    if (Array.isArray(snapshot.plots) && snapshot.plots.length > 0) {
      for (const remotePlot of snapshot.plots) {
        const local = this.world.garden.plots.find((p) => p.id === remotePlot.id);
        if (!local) continue;
        if (
          local.crop !== remotePlot.crop ||
          local.stage !== remotePlot.stage ||
          local.watered !== remotePlot.watered
        ) {
          local.crop = remotePlot.crop;
          local.stage = remotePlot.stage;
          local.watered = remotePlot.watered;
          local.growthProgress = remotePlot.growthProgress;
          gardenChanged = true;
        }
      }
      if (gardenChanged) {
        this.world.garden.revision += 1;
        saveGardenState(this.world.garden);
        this.emitGarden(true);
      }
    }

    let flowersChanged = false;
    if (snapshot.placedFlowers) {
      for (const spotId of ['breakfast_table', 'picnic_blanket'] as FlowerSpotId[]) {
        const incoming = snapshot.placedFlowers[spotId] ?? null;
        if (this.world.flowers.placed[spotId] !== incoming) {
          this.world.flowers.placed[spotId] = incoming;
          flowersChanged = true;
        }
      }
    }
    if (snapshot.bushCooldowns) {
      for (const [bushId, cd] of Object.entries(snapshot.bushCooldowns)) {
        if (typeof cd === 'number' && cd > 0) {
          this.world.flowers.bushCooldowns[bushId] = Math.max(
            this.world.flowers.bushCooldowns[bushId] ?? 0,
            cd,
          );
          flowersChanged = true;
        }
      }
    }
    if (flowersChanged) {
      this.world.flowers.revision += 1;
      saveFlowerState(this.world.flowers);
      this.emitFlowers(true);
    }

    if (snapshot.dogTargetCharacterId) {
      if (this.dogTargetCharacterId !== snapshot.dogTargetCharacterId) {
        this.world.dog.whistleNoteTimer = 0.9;
      }
      this.dogTargetCharacterId = snapshot.dogTargetCharacterId;
      if (this.world.dog.behavior === 'sleeping_home') {
        this.world.dog.awake = true;
        this.world.dog.behavior = 'follow';
      }
    } else if (snapshot.dogTargetCharacterId === null && this.dogTargetCharacterId !== null) {
      this.dogTargetCharacterId = null;
      if (this.world.dog.behavior !== 'sleeping_home') {
        this.world.dog.behavior = 'returning_home';
      }
    }

    if (snapshot.swingOccupiedBy && snapshot.swingOccupiedBy !== this.activeCharacterId) {
      this.remoteSwingOccupied = true;
    } else {
      this.remoteSwingOccupied = false;
    }
  }

  public getLocalStateSnapshot(): Omit<RemotePlayerState, 'characterId' | 'updatedAt'> {
    const p = this.physics.state;
    const pose = this.lastPose ?? this.animator.update(0, p, PLAYER_PHYSICS_CONFIG);
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      vx: p.vx,
      vy: p.vy,
      facing: p.facing,
      animState: this.animator.getState(),
      activeAction: this.animator.getActiveAction(),
      frameSrc: pose.frame.src,
      flipX: pose.flipX,
      scale: pose.spriteScale,
      waterDepth: p.waterDepth,
      isSwimming: p.isSwimming,
      heldBouquet: this.world.flowers.heldBouquet,
      isSeated: this.world.swing.occupied || this.world.breakfastChair.occupied !== null,
      scene: this.currentScene,
    };
  }

  public resetPlayer(): void {
    if (this.world.swing.occupied) {
      dismountSwing(this.world.swing);
    }
    this.world.breakfastChair.occupied = null;
    this.world.breakfastChair.nearby = null;
    this.world.breakfastChair.cooldown = 0;
    cancelFishing(this.world.fishing);
    this.world.dog = createInitialDogState();
    this.currentScene = 'village';
    this.sceneTransition = null;
    this.savedVillagePos = null;
    this.physics.reset(this.world.spawnX, this.world.spawnY);
    this.animator.reset();
    this.particles.clear();
    this.renderer.resetCamera(
      this.physics.state.x,
      this.physics.state.y,
      this.viewportWidth,
      this.viewportHeight,
      ARENA_CONFIG,
    );
    this.callbacks.onActionChange?.(null);
    this.emitTelemetry(true);
    this.pushLocalStateNow();
  }

  public whistleDog(): void {
    this.sound.unlock();
    this.sound.playWhistle();
    whistleForDog(this.world.dog);
    if (this.world.dog.behavior === 'returning_home') {
      this.dogTargetCharacterId = null;
      this.callbacks.onLocalWorldAction?.({ kind: 'dog:send_home' });
    } else {
      this.dogTargetCharacterId = this.activeCharacterId;
      this.callbacks.onLocalWorldAction?.({ kind: 'dog:whistle' });
    }
    this.emitTelemetry(true);
  }

  public setSelectedSeed(seed: VeggieType): void {
    this.world.garden.selectedSeed = seed;
    this.world.garden.revision += 1;
    saveGardenState(this.world.garden);
    this.emitGarden(true);
  }

  public waterTargetPlot(plotId?: number): boolean {
    const plot =
      plotId !== undefined
        ? this.world.garden.plots.find((p) => p.id === plotId) ?? null
        : getNearestGardenPlot(this.world.garden, this.physics.state.x, this.physics.state.y);
    if (!plot) return false;
    this.sound.unlock();
    this.faceWorldPoint(plot.x, plot.y);
    const ok = waterPlot(this.world.garden, plot.id);
    if (!ok) return false;
    this.animator.setForcedAction('watering');
    this.callbacks.onActionChange?.('watering');
    this.sound.playWaterPour();
    this.particles.emitGardenWater(plot.x, plot.y);
    this.callbacks.onLocalWorldAction?.({
      kind: 'garden:water',
      plotId: plot.id,
      crop: plot.crop ?? undefined,
      stage: plot.stage,
    });
    this.emitGarden(true);
    this.emitTelemetry(true);
    this.pushLocalStateNow();
    return true;
  }

  public plantTargetPlot(plotId?: number, seed?: VeggieType): boolean {
    const plot =
      plotId !== undefined
        ? this.world.garden.plots.find((p) => p.id === plotId) ?? null
        : getNearestGardenPlot(this.world.garden, this.physics.state.x, this.physics.state.y);
    if (!plot) return false;
    this.sound.unlock();
    this.faceWorldPoint(plot.x, plot.y);
    const usedSeed = seed ?? this.world.garden.selectedSeed;
    const ok = plantCrop(this.world.garden, plot.id, usedSeed);
    if (!ok) return false;
    this.animator.setForcedAction('planting');
    this.callbacks.onActionChange?.('planting');
    this.sound.playPlantSeed();
    this.particles.emitGardenSoil(plot.x, plot.y, false);
    this.callbacks.onLocalWorldAction?.({
      kind: 'garden:plant',
      plotId: plot.id,
      crop: usedSeed,
    });
    this.emitGarden(true);
    this.emitTelemetry(true);
    this.pushLocalStateNow();
    return true;
  }

  public harvestTargetPlot(plotId?: number): boolean {
    const plot =
      plotId !== undefined
        ? this.world.garden.plots.find((p) => p.id === plotId) ?? null
        : getNearestGardenPlot(this.world.garden, this.physics.state.x, this.physics.state.y);
    if (!plot) return false;
    this.sound.unlock();
    this.faceWorldPoint(plot.x, plot.y);
    const harvested = harvestPlot(this.world.garden, plot.id);
    if (!harvested) return false;
    this.animator.setForcedAction('harvesting');
    this.callbacks.onActionChange?.('harvesting');
    this.sound.playHarvestPop();
    this.particles.emitGardenSoil(plot.x, plot.y, true);
    this.callbacks.onLocalWorldAction?.({ kind: 'garden:harvest', plotId: plot.id });
    this.emitGarden(true);
    this.emitTelemetry(true);
    this.pushLocalStateNow();
    return true;
  }

  public removeTargetPlot(plotId?: number): boolean {
    const plot =
      plotId !== undefined
        ? this.world.garden.plots.find((p) => p.id === plotId) ?? null
        : getNearestGardenPlot(this.world.garden, this.physics.state.x, this.physics.state.y);
    if (!plot) return false;
    this.sound.unlock();
    this.faceWorldPoint(plot.x, plot.y);
    const removed = removeCrop(this.world.garden, plot.id);
    if (!removed) return false;
    this.animator.setForcedAction('harvesting');
    this.callbacks.onActionChange?.('harvesting');
    this.sound.playRemoveCrop();
    this.particles.emitGardenSoil(plot.x, plot.y, true);
    this.callbacks.onLocalWorldAction?.({ kind: 'garden:remove', plotId: plot.id });
    this.emitGarden(true);
    this.emitTelemetry(true);
    this.pushLocalStateNow();
    return true;
  }

  public depositVeggies(target: CrateItemType | 'all'): void {
    this.sound.unlock();
    const moved = depositToCrate(this.world.garden, target);
    if (moved > 0) {
      this.sound.playPlantSeed();
      this.emitGarden(true);
    }
  }

  public withdrawVeggies(target: CrateItemType | 'all'): void {
    this.sound.unlock();
    const moved = withdrawFromCrate(this.world.garden, target);
    if (moved > 0) {
      this.sound.playHarvestPop();
      this.emitGarden(true);
    }
  }

  public playCrateSound(open: boolean): void {
    this.sound.unlock();
    this.sound.playCrateToggle(open);
  }

  public playMessageSentSound(): void {
    this.sound.playMessageSent();
  }

  public keepMusicAlive(): void {
    this.sound.keepMusicAlive();
  }

  public setRadioPlaying(playing: boolean): void {
    this.radioPlaying = playing;
    this.sound.setRadioPlaying(playing);
  }

  public pickFlowerBush(bushId?: string): boolean {
    if (this.physics.state.isSwimming || this.world.swing.occupied) return false;
    const bush = bushId
      ? this.world.bushes.find((b) => b.id === bushId && (b.variant === 'pinkFlower' || b.variant === 'whiteFlower'))
      : getNearestFlowerBush(this.world.bushes, this.physics.state.x, this.physics.state.y);
    if (!bush || (bush.variant !== 'pinkFlower' && bush.variant !== 'whiteFlower')) return false;
    this.sound.unlock();
    this.faceWorldPoint(bush.x, bush.y);
    const result = pickFlowerFromBush(
      this.world.flowers,
      this.world.garden,
      bush as typeof bush & { variant: FlowerType },
    );
    if (!result) return false;
    this.animator.setForcedAction('harvesting');
    this.callbacks.onActionChange?.('harvesting');
    this.sound.playPickFlower();
    this.particles.emitFlowerPetals(
      bush.x,
      bush.y - 46,
      FLOWER_CATALOG[result.type].petalColors,
    );
    this.callbacks.onLocalWorldAction?.({
      kind: 'flower:pick_bush',
      bushId: bush.id,
      flowerType: result.type,
    });
    this.emitFlowers(true);
    this.emitTelemetry(true);
    this.pushLocalStateNow();
    return true;
  }

  public interactFlowerSpotById(spotId: FlowerSpotId): boolean {
    if (this.physics.state.isSwimming || this.world.swing.occupied) return false;
    const meta = getFlowerSpotMeta(spotId);
    this.sound.unlock();
    this.faceWorldPoint(meta.worldX, meta.worldY);
    const outcome = interactFlowerSpot(this.world.flowers, this.world.garden, spotId);
    if (outcome === 'none') return false;
    const placedType = this.world.flowers.placed[spotId];
    if (outcome === 'taken') {
      this.sound.playPickFlower();
    } else {
      this.sound.playPlaceBouquet();
      if (placedType) {
        this.particles.emitFlowerPetals(
          meta.worldX,
          meta.worldY - 22,
          FLOWER_CATALOG[placedType].petalColors,
        );
      }
    }
    this.callbacks.onLocalWorldAction?.({
      kind: 'flower:spot',
      spotId,
      placedFlower: placedType,
    });
    this.emitFlowers(true);
    this.emitTelemetry(true);
    this.pushLocalStateNow();
    return true;
  }

  public interactNearbyFlower(): boolean {
    const transferable = this.getTransferableBouquet();
    if (transferable && this.isNearRemotePlayer(175)) {
      this.callbacks.onFlowerTransferRequest?.(transferable);
      return true;
    }
    const spot = getNearestFlowerSpot(this.physics.state.x, this.physics.state.y);
    if (spot && (this.world.flowers.heldBouquet !== null || this.world.flowers.placed[spot.id] !== null)) {
      return this.interactFlowerSpotById(spot.id);
    }
    const bush = getNearestFlowerBush(this.world.bushes, this.physics.state.x, this.physics.state.y);
    if (bush) {
      return this.pickFlowerBush(bush.id);
    }
    return false;
  }

  public holdBouquet(type: FlowerType): void {
    this.sound.unlock();
    if (holdBouquetFromBag(this.world.flowers, type)) {
      this.sound.playPickFlower();
      this.emitFlowers(true);
      this.emitTelemetry(true);
      this.pushLocalStateNow();
    }
  }

  public stowHeldBouquet(): void {
    this.sound.unlock();
    if (
      stowHeldBouquetToBag(
        this.world.flowers,
        this.world.garden,
        this.physics.state.x,
        this.physics.state.y,
      )
    ) {
      this.sound.playPlantSeed();
      this.emitFlowers(true);
      this.emitTelemetry(true);
      this.pushLocalStateNow();
    }
  }

  public depositFlowers(target: FlowerType | 'held' | 'all'): void {
    this.sound.unlock();
    const moved = depositFlowersToCrate(this.world.flowers, this.world.garden, target);
    if (moved > 0) {
      this.sound.playPlantSeed();
      this.emitFlowers(true);
      this.emitTelemetry(true);
    }
  }

  public withdrawFlowers(target: FlowerType | 'all'): void {
    this.sound.unlock();
    const moved = withdrawFlowersFromCrate(this.world.flowers, target);
    if (moved > 0) {
      this.sound.playHarvestPop();
      this.emitFlowers(true);
      this.emitTelemetry(true);
    }
  }

  public handleCanvasClick(clientX: number, clientY: number): boolean {
    if (this.mode !== 'PLAYING' || this.inputBlocked || this.world.swing.occupied) {
      return false;
    }
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const worldPt = this.renderer.screenToWorld(sx, sy, this.viewportWidth, this.viewportHeight);

    if (isPointOnCrate(worldPt.x, worldPt.y)) {
      if (isPlayerNearCrate(this.physics.state.x, this.physics.state.y, 260)) {
        this.sound.unlock();
        this.callbacks.onCrateOpenRequest?.();
        return true;
      }
      return false;
    }

    // Clique no outro jogador para entregar um buquê diretamente
    if (this.remotePlayer && (this.remotePlayer.scene ?? 'village') === this.currentScene) {
      const clickDist = Math.hypot(worldPt.x - this.remotePlayer.x, worldPt.y - (this.remotePlayer.y - 46));
      const playerDist = Math.hypot(
        this.physics.state.x - this.remotePlayer.x,
        this.physics.state.y - this.remotePlayer.y,
      );
      const hasAnyBouquet =
        this.world.flowers.heldBouquet !== null || sumFlowerInventory(this.world.flowers.bag) > 0;
      if (hasAnyBouquet && clickDist <= 58 && playerDist <= 240) {
        const transferable = this.getTransferableBouquet();
        if (transferable) {
          this.callbacks.onFlowerTransferRequest?.(transferable);
          return true;
        }
      }
    }

    // Dentro da casa não há coleta externa, horta ou caixa da vila; permite clicar no quadro do casal
    if (this.currentScene !== 'village') {
      if (this.currentScene === 'house_downstairs') {
        const dx = Math.abs(worldPt.x - HOUSE_PORTRAIT_PLACEMENT.x);
        const dy = Math.abs(worldPt.y - HOUSE_PORTRAIT_PLACEMENT.y);
        if (dx <= HOUSE_PORTRAIT_PLACEMENT.size * 0.7 && dy <= HOUSE_PORTRAIT_PLACEMENT.size * 0.7) {
          this.callbacks.onPortraitOpenRequest?.();
          return true;
        }
      }
      return false;
    }

    // Clique em um arbusto de flores próximo para colher o buquê igual ao arbusto
    const clickedBush = findFlowerBushAtWorldPoint(this.world.bushes, worldPt.x, worldPt.y);
    if (clickedBush && Math.hypot(this.physics.state.x - clickedBush.x, this.physics.state.y - (clickedBush.y - 28)) <= 165) {
      return this.pickFlowerBush(clickedBush.id);
    }

    // Clique no vaso ou na mesa / toalha de piquenique para colocar ou pegar o buquê
    const clickedSpot = findFlowerSpotAtWorldPoint(worldPt.x, worldPt.y);
    if (
      clickedSpot &&
      (this.world.flowers.heldBouquet !== null || this.world.flowers.placed[clickedSpot.id] !== null) &&
      Math.hypot(this.physics.state.x - clickedSpot.interactX, this.physics.state.y - clickedSpot.interactY) <=
        clickedSpot.interactRadius + 45
    ) {
      return this.interactFlowerSpotById(clickedSpot.id);
    }

    const plot = findPlotAtWorldPoint(this.world.garden, worldPt.x, worldPt.y);
    if (plot && isPlayerNearGarden(this.physics.state.x, this.physics.state.y, 200)) {
      if (!plot.crop) {
        return this.plantTargetPlot(plot.id);
      }
      if (plot.stage >= 3) {
        return this.harvestTargetPlot(plot.id);
      }
      if (!plot.watered) {
        return this.waterTargetPlot(plot.id);
      }
    }
    const chairSide = findChairAtWorldPoint(worldPt.x, worldPt.y);
    if (chairSide) {
      if (this.world.breakfastChair.occupied === chairSide) {
        return this.toggleBreakfastChair(chairSide);
      }
      const seat = getChairSeatWorldPos(chairSide);
      if (Math.hypot(this.physics.state.x - seat.x, this.physics.state.y - seat.y) <= 135) {
        return this.toggleBreakfastChair(chairSide);
      }
    }
    return false;
  }

  private faceWorldPoint(wx: number, wy: number): void {
    const dx = wx - this.physics.state.x;
    if (Math.abs(dx) > 4) {
      this.physics.state.facing = dx >= 0 ? 'right' : 'left';
    }
  }

  public toggleSwing(): boolean {
    const swing = this.world.swing;
    if (this.physics.state.isSwimming) return false;

    if (swing.occupied) {
      dismountSwing(swing);
      this.physics.reset(TREE_SWING_META.dismountX, TREE_SWING_META.dismountY);
      this.physics.state.facing = 'down';
      this.animator.clearAction();
      this.sound.unlock();
      this.sound.playStep(0.6);
      this.callbacks.onLocalWorldAction?.({ kind: 'swing:state', occupied: false });
      this.emitTelemetry(true);
      this.pushLocalStateNow();
      return false;
    }

    if (swing.playerNear && swing.cooldown <= 0) {
      this.animator.clearAction();
      this.callbacks.onActionChange?.(null);
      mountSwing(swing);
      this.physics.state.vx = 0;
      this.physics.state.vy = 0;
      this.physics.state.vz = 0;
      this.physics.state.z = 0;
      this.physics.state.grounded = true;
      this.physics.state.facing = 'down';
      this.sound.unlock();
      this.sound.playSwingCreak();
      this.callbacks.onLocalWorldAction?.({ kind: 'swing:state', occupied: true });
      this.emitTelemetry(true);
      this.pushLocalStateNow();
      return true;
    }
    return false;
  }

  public toggleBreakfastChair(explicitSide?: ChairSide): boolean {
    const chair = this.world.breakfastChair;
    if (this.physics.state.isSwimming || this.world.swing.occupied) return false;

    if (chair.occupied !== null) {
      const dismount = getChairDismountWorldPos(chair.occupied);
      const exitFacing = chair.occupied === 'left' ? 'left' : 'right';
      chair.occupied = null;
      chair.cooldown = 0.25;
      this.physics.reset(dismount.x, dismount.y);
      this.physics.state.facing = exitFacing;
      this.animator.clearAction();
      this.sound.unlock();
      this.sound.playStep(0.55);
      this.callbacks.onLocalWorldAction?.({ kind: 'chair:state', side: null });
      this.emitTelemetry(true);
      this.pushLocalStateNow();
      return false;
    }

    const side = explicitSide ?? chair.nearby;
    if (side && chair.cooldown <= 0) {
      cancelFishing(this.world.fishing);
      this.animator.clearAction();
      this.callbacks.onActionChange?.(null);
      chair.occupied = side;
      chair.nearby = side;
      chair.cooldown = 0.25;
      const seat = getChairSeatWorldPos(side);
      this.physics.state.x = seat.x;
      this.physics.state.y = seat.y + 34;
      this.physics.state.vx = 0;
      this.physics.state.vy = 0;
      this.physics.state.vz = 0;
      this.physics.state.z = 0;
      this.physics.state.grounded = true;
      this.physics.state.facing = side === 'left' ? 'down_right' : 'down_left';
      this.sound.unlock();
      this.sound.playStep(0.45);
      this.callbacks.onLocalWorldAction?.({ kind: 'chair:state', side });
      this.emitTelemetry(true);
      this.pushLocalStateNow();
      return true;
    }
    return false;
  }

  public unlockAudio(): void {
    this.sound.unlock();
  }

  public setCharacter(characterId: CharacterId, force = false): void {
    // Só permite escolher Marcos ou Noy na tela inicial (exceto confirmação autoritativa da sala)
    if (!force && this.mode !== 'TITLE_MENU') return;
    if (this.remotePlayer && this.remotePlayer.characterId === characterId) {
      this.remotePlayer = null;
      if (this.lastNearRemote) {
        this.lastNearRemote = false;
        this.callbacks.onNearRemotePlayerChange?.(false);
      }
    }
    const next = CHARACTER_MAP[characterId];
    if (!next || this.activeCharacterId === characterId) return;
    this.activeCharacterId = characterId;
    this.animator.setCharacter(next);
    this.world.garden = createInitialGardenState(characterId);
    this.world.flowers = createInitialFlowerState(characterId);
    this.lastPose = this.animator.update(0, this.physics.state, PLAYER_PHYSICS_CONFIG);
    this.callbacks.onCharacterChange?.(characterId);
    this.emitGarden(true);
    this.emitFlowers(true);
    this.emitTelemetry(true);
  }

  public triggerAction(actionId: CharacterActionId): CharacterActionId | null {
    // Se estiver no balanço ou na cadeira de café da manhã, levanta suavemente antes de outra ação
    if (this.world.swing.occupied) {
      dismountSwing(this.world.swing);
      this.physics.reset(TREE_SWING_META.dismountX, TREE_SWING_META.dismountY);
    }
    if (this.world.breakfastChair.occupied !== null) {
      const dismount = getChairDismountWorldPos(this.world.breakfastChair.occupied);
      this.world.breakfastChair.occupied = null;
      this.physics.reset(dismount.x, dismount.y);
    }
    // Nadar (4) só funciona automaticamente dentro do mar fundo
    if (actionId === 'swimming') {
      if (!this.physics.state.isSwimming) {
        return this.animator.getActiveAction();
      }
      return 'swimming';
    }
    // Enquanto estiver nadando no mar fundo, não permite ações de terra firme (dormir, sentar, bater porta etc.)
    if (this.physics.state.isSwimming) {
      return 'swimming';
    }
    // Pescaria interativa (tecla 3 / botão Pescar): lança a isca, aguarda mordida com som e fisga com o mesmo botão!
    if (actionId === 'fishing') {
      const fishing = this.world.fishing;
      this.sound.unlock();

      if (fishing.phase === 'bite') {
        if (triggerHook(fishing)) {
          this.sound.playFishCatch();
          this.particles.emitWaterSplash(fishing.bobberX, fishing.bobberY, 1.0);
          addCaughtFishToCrate(this.world.garden, this.physics.state.x, this.physics.state.y);
          this.animator.setForcedAction('fishing');
          this.callbacks.onActionChange?.('fishing');
          this.emitGarden(true);
          this.emitTelemetry(true);
        }
        return 'fishing';
      }

      if (fishing.phase === 'caught') {
        return 'fishing';
      }

      if (fishing.phase === 'casting' || fishing.phase === 'waiting') {
        cancelFishing(fishing);
        this.animator.clearActionIf('fishing');
        showWorldPopup(this.world.garden, this.physics.state.x, this.physics.state.y - 84, 'Isca recolhida', '#e2e8f0');
        this.callbacks.onActionChange?.(null);
        this.emitTelemetry(true);
        return null;
      }

      // Só permite iniciar pescaria na beira do mar, no cais da praia, no cais do lago ou na margem do lago
      if (!canFishAt(this.world, this.physics.state)) {
        this.sound.playFishingDenied();
        showWorldPopup(
          this.world.garden,
          this.physics.state.x,
          this.physics.state.y - 88,
          'Vá até o cais, a praia ou a margem do lago',
          '#fde68a',
        );
        return this.animator.getActiveAction();
      }

      this.physics.state.vx = 0;
      this.physics.state.vy = 0;
      startFishing(fishing, this.physics.state);
      this.sound.playCastLine();
      this.animator.setForcedAction('fishing');
      this.callbacks.onActionChange?.('fishing');
      this.lastPose = this.animator.update(0, this.physics.state, PLAYER_PHYSICS_CONFIG, {
        fishingFrameIndex: getFishingFrameIndex(fishing),
        fishingBobOffsetY: getFishingBobOffsetY(fishing),
      });
      this.emitTelemetry(true);
      return 'fishing';
    }
    // Se apertar Regar (G) perto da horta, rega o canteiro alvo automaticamente!
    if (actionId === 'watering') {
      const target = getNearestGardenPlot(this.world.garden, this.physics.state.x, this.physics.state.y);
      if (target && target.crop && !target.watered && target.stage < 3) {
        this.waterTargetPlot(target.id);
        return 'watering';
      }
    }
    // Se apertar Colher (X) perto da horta, colhe madura ou remove planta existente!
    if (actionId === 'harvesting') {
      const target = getNearestGardenPlot(this.world.garden, this.physics.state.x, this.physics.state.y);
      if (target && target.crop) {
        if (target.stage >= 3) {
          this.harvestTargetPlot(target.id);
        } else {
          this.removeTargetPlot(target.id);
        }
        return 'harvesting';
      }
    }
    // Se apertar Plantar (Z) perto de um canteiro vazio, planta a semente selecionada!
    if (actionId === 'planting') {
      const target = getNearestGardenPlot(this.world.garden, this.physics.state.x, this.physics.state.y);
      if (target && !target.crop) {
        this.plantTargetPlot(target.id);
        return 'planting';
      }
    }
    // Outras ações cancelam a pescaria pendente
    if (this.world.fishing.phase !== 'idle') {
      cancelFishing(this.world.fishing);
    }
    this.sound.unlock();
    const next = this.animator.triggerAction(actionId);
    this.callbacks.onActionChange?.(next);
    this.callbacks.onLocalWorldAction?.({ kind: 'player:action', action: next });
    this.emitTelemetry(true);
    this.pushLocalStateNow();
    return next;
  }

  public clearAction(): void {
    // Não cancela nado manualmente enquanto o personagem ainda está no mar fundo
    if (this.physics.state.isSwimming) {
      return;
    }
    if (this.world.fishing.phase !== 'idle') {
      cancelFishing(this.world.fishing);
    }
    this.animator.clearAction();
    this.callbacks.onActionChange?.(null);
    this.callbacks.onLocalWorldAction?.({ kind: 'player:action', action: null });
    this.emitTelemetry(true);
    this.pushLocalStateNow();
  }

  public toggleMute(): boolean {
    this.sound.unlock();
    const muted = this.sound.toggleMute();
    this.callbacks.onMuteChange?.(muted);
    return muted;
  }

  private handleWindowResize = (): void => {
    this.updateCanvasSize();
  };

  private updateCanvasSize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;

    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.viewportWidth = Math.max(1, Math.round(rect.width));
    this.viewportHeight = Math.max(1, Math.round(rect.height));

    this.canvas.width = Math.round(this.viewportWidth * dpr);
    this.canvas.height = Math.round(this.viewportHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private loop = (timestamp: number): void => {
    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    const dt = Math.min(Math.max(rawDt, 0), 0.05);

    this.tick(dt);
    this.rafId = requestAnimationFrame(this.loop);
  };

  private tick(dt: number): void {
    if (this.mode === 'PLAYING') {
      this.worldTime += dt;

      // Avança transição suave de fade ao entrar/sair da casa ou usar a escada
      if (this.sceneTransition) {
        const tr = this.sceneTransition;
        if (tr.phase === 'fade_out') {
          tr.alpha = Math.min(1, tr.alpha + dt * 4.4);
          if (tr.alpha >= 1) {
            this.applySceneSwap(tr);
            tr.phase = 'fade_in';
          }
        } else {
          tr.alpha = Math.max(0, tr.alpha - dt * 4.2);
          if (tr.alpha <= 0.005) {
            this.sceneTransition = null;
          }
        }
      }

      // Silencia animais externos enquanto o jogador estiver dentro da casa
      if (this.currentScene !== 'village') {
        this.sound.updatePigProximity(Infinity, 9999, false, dt);
        this.sound.updateChickenProximity(Infinity, false, dt);
        this.sound.updateSeagullDistance(Infinity, 0, false);

        if (this.giftActionTimer > 0) {
          this.giftActionTimer -= dt;
        }
        if (this.remoteActionOverride) {
          this.remoteActionOverride.elapsed += dt;
          if (
            this.remoteActionOverride.duration !== null &&
            this.remoteActionOverride.elapsed >= this.remoteActionOverride.duration
          ) {
            this.remoteActionOverride = null;
          }
        }
        if (this.remoteGiftBouquetOverride) {
          this.remoteGiftBouquetOverride.timer -= dt;
          if (this.remoteGiftBouquetOverride.timer <= 0) {
            this.remoteGiftBouquetOverride = null;
          }
        }
        this.renderer.updateOverheadPhrases(dt);

        const nearRemoteNow = this.isNearRemotePlayer(175);
        if (nearRemoteNow !== this.lastNearRemote) {
          this.lastNearRemote = nearRemoteNow;
          this.callbacks.onNearRemotePlayerChange?.(nearRemoteNow);
        }

        const snapshot = this.sceneTransition
          ? {
              moveX: 0,
              moveY: 0,
              sprintHeld: false,
              jumpHeld: false,
              jumpJustPressed: false,
              jumpJustReleased: false,
            }
          : this.input.consumeSnapshot();

        const interiorScene = this.currentScene;
        const player = this.physics.update(
          dt,
          snapshot,
          {
            onJump: () => {
              this.sound.playJump();
              this.particles.emitJump(this.physics.state.x, this.physics.state.y);
            },
            onLand: (impactSpeed) => {
              if (impactSpeed > 120) {
                this.sound.playLand(impactSpeed);
                this.particles.emitLand(this.physics.state.x, this.physics.state.y, impactSpeed);
              }
            },
            onStep: (speedRatio) => {
              const speed = Math.hypot(this.physics.state.vx, this.physics.state.vy) || 1;
              this.sound.playStep(speedRatio * 0.85);
              this.particles.emitStep(
                this.physics.state.x,
                this.physics.state.y,
                this.physics.state.vx / speed,
                this.physics.state.vy / speed,
              );
            },
          },
          (x, y, rx, ry) => isHouseInteriorBlocked(interiorScene, x, y, rx, ry),
          { speedMultiplier: 0.9, disableJump: false },
        );
        player.waterDepth = 0;
        player.isSwimming = false;

        this.particles.update(dt);
        const pose = this.animator.update(dt, player, PLAYER_PHYSICS_CONFIG, {
          onActionEnd: () => {
            this.callbacks.onActionChange?.(null);
          },
        });
        this.lastPose = pose;
        this.lastHousePrompt = getActiveHousePrompt(this.currentScene, player.x, player.y);

        this.renderer.updateInteriorCamera(dt, player, this.viewportWidth, this.viewportHeight);
        this.renderer.render(
          this.ctx,
          this.viewportWidth,
          this.viewportHeight,
          ARENA_CONFIG,
          player,
          pose,
          this.sprites,
          this.particles,
          this.world,
          this.smoke,
          this.worldTime,
          this.activeCharacterId,
          this.getRenderRemotePlayer(),
          this.radioPlaying,
          this.currentScene,
          this.lastHousePrompt,
          this.sceneTransition?.alpha ?? 0,
        );
        this.callbacks.onLocalStateSync?.(this.getLocalStateSnapshot());

        this.telemetryTimer += dt;
        if (this.telemetryTimer >= 0.065) {
          this.telemetryTimer = 0;
          this.emitTelemetry(false);
          this.emitFlowers(false);
        }
        return;
      }

      this.smoke.update(dt);
      updateWorldCrabs(this.world, dt);
      updatePigpen(
        this.world.pigpen,
        this.physics.state.x,
        this.physics.state.y,
        PLAYER_PHYSICS_CONFIG.footRadiusX,
        PLAYER_PHYSICS_CONFIG.footRadiusY,
        dt,
        (open) => this.sound.playGateToggle(open),
      );
      {
        const px = this.physics.state.x;
        const py = this.physics.state.y;
        const fLeft = PIGPEN_META.left + 20;
        const fRight = PIGPEN_META.right - 20;
        const fTop = PIGPEN_META.top + 88;
        const fBottom = PIGPEN_META.top + 462;
        const dx = Math.max(fLeft - px, 0, px - fRight);
        const dy = Math.max(fTop - py, 0, py - fBottom);
        const distOutsideFence = Math.hypot(dx, dy);

        let minPigDist = Infinity;
        for (let i = 0; i < this.world.pigpen.pigs.length; i += 1) {
          const pig = this.world.pigpen.pigs[i];
          const d = Math.hypot(px - pig.x, py - pig.y);
          if (d < minPigDist) minPigDist = d;
        }
        this.sound.updatePigProximity(minPigDist, distOutsideFence, true, dt);
      }
      updateChickens(this.world.chickens, dt);
      updateDuckPond(this.world.pond, dt);
      let minChickenDist = Infinity;
      for (let i = 0; i < this.world.chickens.length; i += 1) {
        const c = this.world.chickens[i];
        const d = Math.hypot(this.physics.state.x - c.x, this.physics.state.y - c.y);
        if (d < minChickenDist) minChickenDist = d;
      }
      this.sound.updateChickenProximity(minChickenDist, true, dt);
      updateSeagull(
        this.world.seagull,
        this.physics.state.x,
        this.physics.state.y,
        dt,
        () => this.sound.playSeagullTakeoff(),
      );
      {
        const sg = this.world.seagull;
        const flying = sg.phase === 'takeoff' || sg.phase === 'flying';
        const sgDist = flying
          ? Math.hypot(this.physics.state.x - sg.x, this.physics.state.y - sg.y)
          : Infinity;
        this.sound.updateSeagullDistance(sgDist, sg.alpha, flying);
      }
      updateTreeSwing(
        this.world.swing,
        this.physics.state.x,
        this.physics.state.y,
        dt,
        () => this.sound.playSwingCreak(),
      );
      if (this.remoteSwingOccupied && !this.world.swing.occupied) {
        this.world.swing.angle = Math.sin(this.worldTime * 2.5) * 0.16;
      }
      updateBreakfastChairs(
        this.world.breakfastChair,
        this.physics.state.x,
        this.physics.state.y,
        dt,
      );
      const localRunning =
        this.animator.getState() === 'run' ||
        Math.hypot(this.physics.state.vx, this.physics.state.vy) > 195;
      const remoteRunning = Boolean(
        this.remotePlayer &&
          (this.remotePlayer.animState === 'run' ||
            Math.hypot(this.remotePlayer.vx, this.remotePlayer.vy) > 195),
      );
      const followRemoteDog =
        this.dogTargetCharacterId !== null &&
        this.remotePlayer !== null &&
        this.remotePlayer.characterId === this.dogTargetCharacterId;
      const dogTargetX = followRemoteDog ? this.remotePlayer!.x : this.physics.state.x;
      const dogTargetY = followRemoteDog ? this.remotePlayer!.y : this.physics.state.y;
      const dogTargetFacing = followRemoteDog
        ? this.remotePlayer!.facing
        : this.physics.state.facing;
      updatePetDog(
        this.world.dog,
        dogTargetX,
        dogTargetY,
        dogTargetFacing,
        dt,
        (x, y, rx, ry) => isWorldBlocked(this.world, x, y, rx, ry),
        (x, y) => getWaterDepthAt(this.world, x, y),
        (dist, double) => {
          const t = Math.max(0, Math.min(1, 1 - (dist - 80) / 760));
          const volScale = 0.25 + 0.75 * t * t;
          this.sound.playDogBark(volScale, double);
        },
        followRemoteDog ? remoteRunning : localRunning,
      );
      updatePorchCat(this.world.cat, dt);
      if (updateGarden(this.world.garden, dt)) {
        saveGardenState(this.world.garden);
      }
      updateFlowerState(this.world.flowers, dt);
      this.renderer.updateOverheadPhrases(dt);

      if (this.giftActionTimer > 0) {
        this.giftActionTimer -= dt;
        if (this.giftActionTimer <= 0) {
          this.giftActionTimer = 0;
          if (this.animator.clearActionIf('gift_giving')) {
            this.callbacks.onActionChange?.(null);
            this.callbacks.onLocalWorldAction?.({ kind: 'player:action', action: null });
            this.pushLocalStateNow();
          }
        }
      }

      if (this.remoteActionOverride) {
        this.remoteActionOverride.elapsed += dt;
        if (
          this.remoteActionOverride.duration !== null &&
          this.remoteActionOverride.elapsed >= this.remoteActionOverride.duration
        ) {
          this.remoteActionOverride = null;
        }
      }

      if (this.remoteGiftBouquetOverride) {
        this.remoteGiftBouquetOverride.timer -= dt;
        if (this.remoteGiftBouquetOverride.timer <= 0) {
          this.remoteGiftBouquetOverride = null;
        }
      }

      const nearRemoteNow = this.isNearRemotePlayer(175);
      if (nearRemoteNow !== this.lastNearRemote) {
        this.lastNearRemote = nearRemoteNow;
        this.callbacks.onNearRemotePlayerChange?.(nearRemoteNow);
      }

      const snapshot = this.input.consumeSnapshot();

      // Se estiver no balanço: mover ou pular desce suavemente para a grama
      if (this.world.swing.occupied) {
        const moveMag = Math.hypot(snapshot.moveX, snapshot.moveY);
        if (moveMag > 0.25 || snapshot.jumpJustPressed) {
          dismountSwing(this.world.swing);
          this.physics.reset(TREE_SWING_META.dismountX, TREE_SWING_META.dismountY);
          this.physics.state.facing = 'down';
          this.emitTelemetry(true);
        } else {
          // Mantém o personagem posicionado suavemente no balanço
          this.physics.state.x = TREE_SWING_META.dismountX;
          this.physics.state.y = TREE_SWING_META.dismountY - 26;
          this.physics.state.vx = 0;
          this.physics.state.vy = 0;
          this.physics.state.z = 0;
          this.physics.state.grounded = true;

          this.particles.update(dt);
          const pose = this.animator.update(dt, this.physics.state, PLAYER_PHYSICS_CONFIG);
          this.lastPose = pose;
          this.renderer.updateCamera(
            dt,
            this.physics.state,
            this.viewportWidth,
            this.viewportHeight,
            ARENA_CONFIG,
          );
          this.renderer.render(
            this.ctx,
            this.viewportWidth,
            this.viewportHeight,
            ARENA_CONFIG,
            this.physics.state,
            pose,
            this.sprites,
            this.particles,
            this.world,
            this.smoke,
            this.worldTime,
            this.activeCharacterId,
            this.getRenderRemotePlayer(),
            this.radioPlaying,
            this.currentScene,
            this.lastHousePrompt,
            this.sceneTransition?.alpha ?? 0,
          );
          this.callbacks.onLocalStateSync?.(this.getLocalStateSnapshot());
          this.telemetryTimer += dt;
          if (this.telemetryTimer >= 0.065) {
            this.telemetryTimer = 0;
            this.emitTelemetry(false);
          }
          return;
        }
      }

      // Se estiver sentado na cadeira tomando chá: mover ou pular levanta suavemente
      if (this.world.breakfastChair.occupied !== null) {
        const moveMag = Math.hypot(snapshot.moveX, snapshot.moveY);
        if (moveMag > 0.25 || snapshot.jumpJustPressed) {
          this.toggleBreakfastChair();
        } else {
          const seat = getChairSeatWorldPos(this.world.breakfastChair.occupied);
          this.physics.state.x = seat.x;
          this.physics.state.y = seat.y + 34;
          this.physics.state.vx = 0;
          this.physics.state.vy = 0;
          this.physics.state.z = 0;
          this.physics.state.grounded = true;
          this.particles.update(dt);
          const pose = this.animator.update(dt, this.physics.state, PLAYER_PHYSICS_CONFIG);
          this.lastPose = pose;
          this.renderer.updateCamera(
            dt,
            this.physics.state,
            this.viewportWidth,
            this.viewportHeight,
            ARENA_CONFIG,
          );
          this.renderer.render(
            this.ctx,
            this.viewportWidth,
            this.viewportHeight,
            ARENA_CONFIG,
            this.physics.state,
            pose,
            this.sprites,
            this.particles,
            this.world,
            this.smoke,
            this.worldTime,
            this.activeCharacterId,
            this.getRenderRemotePlayer(),
            this.radioPlaying,
            this.currentScene,
            this.lastHousePrompt,
            this.sceneTransition?.alpha ?? 0,
          );
          this.callbacks.onLocalStateSync?.(this.getLocalStateSnapshot());
          this.telemetryTimer += dt;
          if (this.telemetryTimer >= 0.065) {
            this.telemetryTimer = 0;
            this.emitTelemetry(false);
          }
          return;
        }
      }

      const prevDepth = this.physics.state.waterDepth;
      const prevSwimming = this.physics.state.isSwimming;
      const speedMultiplier = prevSwimming
        ? 0.78
        : prevDepth > 0.02
          ? 1 - prevDepth * 0.36
          : 1;
      const disableJump = prevSwimming || prevDepth > 0.5;

      const player = this.physics.update(
        dt,
        snapshot,
        {
          onJump: () => {
            this.sound.playJump();
            this.particles.emitJump(this.physics.state.x, this.physics.state.y);
          },
          onLand: (impactSpeed) => {
            if (impactSpeed > 120) {
              if (this.physics.state.waterDepth > 0.06) {
                this.sound.playSplash(Math.min(0.85, impactSpeed / 420));
                this.particles.emitWaterSplash(
                  this.physics.state.x,
                  this.physics.state.y,
                  Math.min(0.9, impactSpeed / 420),
                );
              } else {
                this.sound.playLand(impactSpeed);
                this.particles.emitLand(this.physics.state.x, this.physics.state.y, impactSpeed);
              }
            }
          },
          onStep: (speedRatio) => {
            const speed = Math.hypot(this.physics.state.vx, this.physics.state.vy) || 1;
            const dirX = this.physics.state.vx / speed;
            const dirY = this.physics.state.vy / speed;
            if (this.physics.state.waterDepth > 0.08 || this.physics.state.isSwimming) {
              this.sound.playWaterStep(speedRatio, this.physics.state.isSwimming);
              this.particles.emitWaterWake(
                this.physics.state.x,
                this.physics.state.y,
                dirX,
                dirY,
                this.physics.state.isSwimming,
              );
            } else {
              this.sound.playStep(speedRatio);
              this.particles.emitStep(this.physics.state.x, this.physics.state.y, dirX, dirY);
            }
          },
        },
        (x, y, rx, ry) => isWorldBlocked(this.world, x, y, rx, ry),
        { speedMultiplier, disableJump },
      );

      // Profundidade progressiva do mar e ativação automática da animação de nadar
      const targetDepth = getWaterDepthAt(this.world, player.x, player.y);
      const blendRate = targetDepth > player.waterDepth ? 9 : 11;
      player.waterDepth += (targetDepth - player.waterDepth) * Math.min(1, dt * blendRate);
      if (Math.abs(targetDepth - player.waterDepth) < 0.004) {
        player.waterDepth = targetDepth;
      }

      if (!player.isSwimming && player.waterDepth >= 0.94 && targetDepth >= SWIM_ENTER_DEPTH && player.grounded) {
        player.isSwimming = true;
        this.animator.setForcedAction('swimming');
        this.sound.playSplash(0.85);
        this.particles.emitWaterSplash(player.x, player.y, 0.95);
        this.callbacks.onActionChange?.('swimming');
        this.emitTelemetry(true);
      } else if (player.isSwimming && targetDepth < SWIM_EXIT_DEPTH) {
        player.isSwimming = false;
        if (this.animator.clearActionIf('swimming')) {
          this.callbacks.onActionChange?.(null);
        }
        this.emitTelemetry(true);
      }

      // Atualiza ciclo da pescaria (tempo de espera, mordida com som e encerramento)
      updateFishing(this.world.fishing, dt, {
        onCastSplash: (bx, by) => {
          this.sound.playSplash(0.42);
          this.particles.emitWaterSplash(bx, by, 0.55);
        },
        onBite: (bx, by) => {
          this.sound.playFishBite();
          this.particles.emitWaterSplash(bx, by, 0.9);
          this.emitTelemetry(true);
        },
        onBiteRipple: (bx, by) => {
          this.sound.playSplash(0.32);
          this.particles.emitWaterSplash(bx, by, 0.45);
        },
        onEscape: (bx, by) => {
          this.sound.playFishEscape();
          this.particles.emitWaterSplash(bx, by, 0.5);
          showWorldPopup(this.world.garden, this.physics.state.x, this.physics.state.y - 84, 'O peixe escapou...', '#fca5a5');
          this.animator.clearActionIf('fishing');
          this.callbacks.onActionChange?.(null);
          this.emitTelemetry(true);
        },
        onCatchEnd: () => {
          this.animator.clearActionIf('fishing');
          this.callbacks.onActionChange?.(null);
          this.emitTelemetry(true);
        },
      });

      this.particles.update(dt);
      const isFishingActive = this.world.fishing.phase !== 'idle';
      const pose = this.animator.update(dt, player, PLAYER_PHYSICS_CONFIG, {
        onKnock: (knockIndex) => {
          this.sound.playDoorKnock(knockIndex);
        },
        onActionEnd: (ended) => {
          if (ended === 'fishing') {
            cancelFishing(this.world.fishing);
          }
          this.callbacks.onActionChange?.(null);
        },
        fishingFrameIndex: isFishingActive ? getFishingFrameIndex(this.world.fishing) : undefined,
        fishingBobOffsetY: isFishingActive ? getFishingBobOffsetY(this.world.fishing) : undefined,
      });
      this.lastPose = pose;
      this.renderer.updateCamera(
        dt,
        player,
        this.viewportWidth,
        this.viewportHeight,
        ARENA_CONFIG,
      );
      this.lastHousePrompt = getActiveHousePrompt(this.currentScene, player.x, player.y);
      this.renderer.render(
        this.ctx,
        this.viewportWidth,
        this.viewportHeight,
        ARENA_CONFIG,
        player,
        pose,
        this.sprites,
        this.particles,
        this.world,
        this.smoke,
        this.worldTime,
        this.activeCharacterId,
        this.getRenderRemotePlayer(),
        this.radioPlaying,
        this.currentScene,
        this.lastHousePrompt,
        this.sceneTransition?.alpha ?? 0,
      );
      this.callbacks.onLocalStateSync?.(this.getLocalStateSnapshot());

      this.telemetryTimer += dt;
      if (this.telemetryTimer >= 0.065) {
        this.telemetryTimer = 0;
        this.emitTelemetry(false);
        this.emitGarden(false);
        this.emitFlowers(false);
      }
    } else if (this.mode === 'TITLE_MENU') {
      this.worldTime += dt;
      this.smoke.update(dt);
      updateWorldCrabs(this.world, dt);
      updatePigpen(
        this.world.pigpen,
        this.physics.state.x,
        this.physics.state.y,
        PLAYER_PHYSICS_CONFIG.footRadiusX,
        PLAYER_PHYSICS_CONFIG.footRadiusY,
        dt,
      );
      updateChickens(this.world.chickens, dt);
      updateDuckPond(this.world.pond, dt);
      updateSeagull(this.world.seagull, this.physics.state.x, this.physics.state.y, dt);
      updateTreeSwing(this.world.swing, this.physics.state.x, this.physics.state.y, dt);
      updatePetDog(
        this.world.dog,
        this.physics.state.x,
        this.physics.state.y,
        this.physics.state.facing,
        dt,
      );
      updatePorchCat(this.world.cat, dt);

      const idlePose = this.animator.update(dt, this.physics.state, PLAYER_PHYSICS_CONFIG);
      this.lastPose = idlePose;
      this.renderer.updateCamera(
        dt,
        this.physics.state,
        this.viewportWidth,
        this.viewportHeight,
        ARENA_CONFIG,
      );
      this.renderer.render(
        this.ctx,
        this.viewportWidth,
        this.viewportHeight,
        ARENA_CONFIG,
        this.physics.state,
        idlePose,
        this.sprites,
        this.particles,
        this.world,
        this.smoke,
        this.worldTime,
        this.activeCharacterId,
        this.getRenderRemotePlayer(),
        this.radioPlaying,
      );
    } else {
      const frozenPose =
        this.lastPose ?? this.animator.update(0, this.physics.state, PLAYER_PHYSICS_CONFIG);
      this.lastPose = frozenPose;
      this.renderer.render(
        this.ctx,
        this.viewportWidth,
        this.viewportHeight,
        ARENA_CONFIG,
        this.physics.state,
        frozenPose,
        this.sprites,
        this.particles,
        this.world,
        this.smoke,
        this.worldTime,
        this.activeCharacterId,
        this.getRenderRemotePlayer(),
        this.radioPlaying,
        this.currentScene,
        this.lastHousePrompt,
        this.sceneTransition?.alpha ?? 0,
      );
    }
  }

  private emitTelemetry(force: boolean): void {
    if (!this.callbacks.onTelemetry) return;
    const p = this.physics.state;
    const animState = this.animator.getState();
    const activeAction = this.animator.getActiveAction();
    const xMeters = Math.round((p.x / ARENA_CONFIG.tileSize) * 10) / 10;
    const yMeters = Math.round((p.y / ARENA_CONFIG.tileSize) * 10) / 10;
    const zMeters = Math.round((p.z / 80) * 10) / 10;
    const speed = Math.round(Math.hypot(p.vx, p.vy));

    const depthPct = Math.round(p.waterDepth * 100);
    const swingState = getSwingInteractionState(this.world.swing);
    const dogState = getDogTelemetryState(this.world.dog);
    const canFish = canFishAt(this.world, p);
    const fishingPhase = this.world.fishing.phase;
    const chairState = getChairInteractionState(this.world.breakfastChair);
    const radioNear = this.currentScene === 'village' && isNearVillageRadio(p.x, p.y);
    const housePrompt = getActiveHousePrompt(this.currentScene, p.x, p.y);
    this.lastHousePrompt = housePrompt;
    const key = `${xMeters}|${yMeters}|${zMeters}|${speed}|${p.grounded}|${p.facing}|${animState}|${activeAction ?? ''}|${depthPct}|${p.isSwimming}|${swingState}|${dogState}|${canFish}|${fishingPhase}|${chairState}|${radioNear}|${this.currentScene}|${housePrompt ?? ''}`;
    if (!force && key === this.lastTelemetryKey) return;
    this.lastTelemetryKey = key;

    this.callbacks.onTelemetry({
      xMeters,
      yMeters,
      zMeters,
      speed,
      grounded: p.grounded,
      facing: p.facing,
      animState,
      activeAction,
      waterDepth: p.waterDepth,
      isSwimming: p.isSwimming,
      swingState,
      dogState,
      canFish,
      fishingPhase,
      chairState,
      radioNear,
      scene: this.currentScene,
      housePrompt,
    });
  }

  private emitGarden(force: boolean): void {
    if (!this.callbacks.onGardenChange) return;
    const snap = getGardenSnapshot(this.world.garden, this.physics.state.x, this.physics.state.y);
    const key = `${snap.revision}|${snap.nearGarden}|${snap.nearCrate}|${snap.targetPlot?.id ?? -1}|${snap.selectedSeed}`;
    if (!force && key === this.lastGardenKey) return;
    this.lastGardenKey = key;
    this.callbacks.onGardenChange(snap);
  }

  private emitFlowers(force: boolean): void {
    if (!this.callbacks.onFlowerChange) return;
    const snap = getFlowerSnapshot(
      this.world.flowers,
      this.world.bushes,
      this.physics.state.x,
      this.physics.state.y,
    );
    const key = `${snap.revision}|${snap.heldBouquet ?? ''}|${snap.nearBush?.id ?? ''}|${snap.nearBush?.cooldownSec ?? 0}|${snap.nearSpot?.id ?? ''}|${snap.nearSpot?.placedFlower ?? ''}`;
    if (!force && key === this.lastFlowerKey) return;
    this.lastFlowerKey = key;
    this.callbacks.onFlowerChange(snap);
  }
}
