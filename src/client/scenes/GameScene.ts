import Phaser from "phaser";
import { Player } from "../entities/Player";
import { resolveNinjaAnimation } from "../ninjaAnimation";
import { connectToGameRoom } from "../net/connection";
import { waitForLocalPlayer } from "../net/localPlayer";
import { setupPrediction } from "../net/prediction";
import { Callbacks } from "@colyseus/sdk";
import type { Room } from "@colyseus/sdk";
import type { MyRoomState, Player as PlayerState } from "../../rooms/schema/MyRoomState.js";
import {
  DEFAULT_MAP_ID,
  getPlatformsForMap,
  validateMapId,
  type MapId,
} from "../../shared/maps.js";
import { SUSHI_SIZE } from "../../shared/sushi.js";
import { drawMapScenery } from "../mapScenery.js";
import {
  BOX_HEIGHT,
  BOX_ITEM_SIZE,
  BOX_WIDTH,
} from "../../shared/boxes.js";
import {
  FIRE_MAX_AMMO,
  FIRE_PROJECTILE_HEIGHT,
  FIRE_PROJECTILE_WIDTH,
} from "../../shared/fire.js";
import {
  ICE_MAX_AMMO,
  ICE_PROJECTILE_HEIGHT,
  ICE_PROJECTILE_WIDTH,
} from "../../shared/ice.js";
import { POWER_UP_SHIELD } from "../../shared/protection.js";
import {
  POWER_UP_IMMUNITY,
  isImmune,
  remainingImmunityTicks,
} from "../../shared/immunity.js";
import {
  POWER_UP_SUPER_JUMP,
  isSuperJumpActive,
  remainingSuperJumpTicks,
} from "../../shared/superJump.js";
import { NINJA_COLOR_HEX, isNinjaColor } from "../../shared/ninja.js";
import { SHURIKEN_SIZE } from "../../shared/shuriken.js";
import { MUSIC_NOTE_SIZE } from "../../shared/musicNotes.js";
import {
  MINE_CART_HEIGHT,
  MINE_CART_WIDTH,
} from "../../shared/mineCart.js";
import {
  MIN_PLAYERS_TO_START,
  PHASE_COUNTDOWN,
  PHASE_FINISHED,
  PHASE_PLAYING,
  PHASE_WAITING,
} from "../../shared/gamePhases.js";
import {
  MATCH_START_DENIED_MESSAGE,
  MAX_PLAYERS,
  START_MATCH_MESSAGE,
  type MatchStartDenial,
} from "../../shared/lobby.js";
import {
  DASH_DURATION_TICKS,
  getDashCooldownTicks,
} from "../../shared/dash.js";
import { TICK_RATE } from "../../shared/constants.js";
import {
  GAME_MODE_CAREER,
  GAME_MODE_LABEL,
  GAME_MODE_TIME,
  normalizeGameMode,
  type GameMode,
} from "../../shared/gameModes.js";
import {
  TIME_MODE_DURATION_TICKS,
  formatRemainingTime,
} from "../../shared/timeMode.js";
import { separateRemoteVisual } from "../net/visualSeparation.js";
import { syncSushiSprites as reconcileSushiSprites } from "../net/sushiSprites.js";
import {
  buildStandingRows,
  matchEndReason,
  matchOutcome,
  type StandingRow,
  type StandingSource,
} from "../resultsView.js";
import { buildScoreboardLines } from "../scoreboardView.js";
import { getSessionPlayerName } from "../playerName.js";

interface BoxVisual {
  container: Phaser.GameObjects.Container;
  body: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
}

/** One replicated MUSICA drum and the last activation it rendered. */
interface DrumVisual {
  container: Phaser.GameObjects.Container;
  lastActivationCount: number;
}

/** Player-facing explanation for each server-side lobby refusal. */
const LOBBY_DENIAL_TEXT: Record<MatchStartDenial, string> = {
  "not-host": "Solo el anfitrión puede iniciar la partida.",
  "not-waiting": "La partida ya está en marcha.",
  "not-enough-players": "Necesitas al menos 2 jugadores para iniciar.",
};

/**
 * How long the room may take to publish the local player after the join
 * handshake. The first snapshot normally arrives within one patch interval; a
 * room that never sends it must not leave the scene on "Conectando…" forever.
 */
const ROOM_STATE_TIMEOUT_MS = 10000;

export class GameScene extends Phaser.Scene {
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
    private scoreText?: Phaser.GameObjects.Text;
  private phaseText?: Phaser.GameObjects.Text;
  private timerText?: Phaser.GameObjects.Text;
  private scoreboardValue = "";
  private timerValue = "";

  /** End-of-match results screen: authoritative classification and menu button. */
  private resultsScreen?: Phaser.GameObjects.Container;
  private resultsReasonText?: Phaser.GameObjects.Text;
  private resultsOutcomeText?: Phaser.GameObjects.Text;
  private resultsRows?: Phaser.GameObjects.Container;
  /** Signature of the rendered result; avoids rebuilding it on every frame. */
  private resultsSignature = "";

  private readonly worldWidth = 1920;
  private readonly worldHeight = 720;

  private room?: any;
  private self?: any;
  private predict?: any;
  private netInput?: any;
  private reconciler?: any;
  private sharedWorld?: any;
  private connected = false;
  private connectionError?: string;
  /** Visible failure message, shown when the room handshake does not complete. */
  private connectionErrorText?: Phaser.GameObjects.Text;
  /** Room connected by the menu; when present, this scene must not reconnect. */
  private pendingRoom?: any;
  /** Mode chosen in the menu; it decides the room option used to connect. */
  private mode: GameMode = GAME_MODE_CAREER;
  /** Map chosen in the menu, resolved before the room arrives. */
  private stageMap: MapId = DEFAULT_MAP_ID;
  /** Every object owned by the current stage scenery, for a clean rebuild. */
  private scenery: Phaser.GameObjects.GameObject[] = [];
  /** True while this scene is leaving the room (menu button or shutdown). */
  private leaving = false;
  private roomInfoText?: Phaser.GameObjects.Text;
  private roomInfoValue = "";
  private menuButton?: Phaser.GameObjects.Text;

  /** Real waiting room shown while the authoritative phase is `waiting`. */
  private lobbyScreen?: Phaser.GameObjects.Container;
  private lobbyModeText?: Phaser.GameObjects.Text;
  private lobbyCountText?: Phaser.GameObjects.Text;
  private lobbyCodeText?: Phaser.GameObjects.Text;
  private lobbyRows?: Phaser.GameObjects.Container;
  private lobbyStartButton?: Phaser.GameObjects.Rectangle;
  private lobbyStartLabel?: Phaser.GameObjects.Text;
  private lobbyGuestText?: Phaser.GameObjects.Text;
  private lobbyStatusText?: Phaser.GameObjects.Text;
  /** Signature of the rendered lobby rows; avoids rebuilding them every frame. */
  private lobbySignature = "";
  /** Last enabled state applied to the start button; avoids per-frame churn. */
  private lobbyStartReady?: boolean;
  /** Temporary feedback for the host or a refused start request. */
  private lobbyStatusUntil = 0;

  private jumpQueued = false;
  /** One-shot dash request, consumed by the next predicted input. */
  private dashQueued = false;
  /** One-shot fire request, consumed by the next predicted input. */
  private shootQueued = false;
  /** Last time a dash after-image was spawned, per player. */
  private readonly dashTrailAt = new Map<string, number>();
  /** Players whose shield break flash is already being rendered. */
  private readonly shieldFlashing = new Set<string>();
  /** Players whose immunity-end flash is already being rendered. */
  private readonly immunityFlashing = new Set<string>();
  private dashText?: Phaser.GameObjects.Text;
  private dashBar?: Phaser.GameObjects.Graphics;
  /** Small, discrete active-effects indicator (replaces large power cards). */
  private powerStatusText?: Phaser.GameObjects.Text;
          /** TEMPLOS shuriken warning/rain banner, driven by replicated server ticks. */
  private shurikenWarningText?: Phaser.GameObjects.Text;
  /** MINA mine cart body, mirrored from the replicated position. */
  private cartContainer?: Phaser.GameObjects.Container;
  /** Wheel groups spun from the replicated X (purely cosmetic). */
  private readonly cartWheels: Phaser.GameObjects.Container[] = [];
  /** MINA cart warning banner, driven by replicated server ticks. */
  private cartWarningText?: Phaser.GameObjects.Text;

  /** Smoothed render position for the local player (absorbs server corrections). */
  private localVisualX?: number;
  private localVisualY?: number;
  /**
   * Near-immediate exponential smoothing window, in milliseconds. Kept tiny so
   * the local sprite shows almost the whole fixed step on the frame it is
   * applied; it still eases the rare server correction instead of hard-snapping.
   */
  private readonly localSmoothingMs = 5;

  private readonly sprites = new Map<string, Player>();
  private readonly sushiSprites = new Map<string, Phaser.GameObjects.Container>();
  private readonly boxSprites = new Map<string, BoxVisual>();
  private readonly boxItemSprites = new Map<string, Phaser.GameObjects.Container>();
  private readonly fireballSprites = new Map<string, Phaser.GameObjects.Container>();
  private readonly iceballSprites = new Map<string, Phaser.GameObjects.Container>();
  private readonly shurikenSprites = new Map<string, Phaser.GameObjects.Container>();
  /** MUSICA flying music notes, keyed by their server id. */
  private readonly musicNoteSprites = new Map<string, Phaser.GameObjects.Container>();
  private readonly drumSprites = new Map<string, DrumVisual>();

  constructor() {
    super("GameScene");
  }

  /**
   * Receive the mode picked in the menu and, when the menu already connected,
   * the live room. Direct starts without a room fall back to connecting here.
   */
  init(data?: { mode?: unknown; room?: any; map?: unknown }): void {
    this.mode = normalizeGameMode(data?.mode);
    this.pendingRoom = data?.room;
    // Resolve the map now: `create()` draws the scenery before the room is
    // attached, so waiting for `this.room` would always fall back to SAKURA.
    this.stageMap = validateMapId(data?.map ?? data?.room?.state?.map);
    this.scenery = [];
    this.room = undefined;
    this.self = undefined;
    this.predict = undefined;
    this.netInput = undefined;
    this.reconciler = undefined;
    this.sharedWorld = undefined;
    this.connected = false;
    this.connectionError = undefined;
    this.connectionErrorText = undefined;
    this.leaving = false;
    this.roomInfoValue = "";

    this.jumpQueued = false;
    this.dashQueued = false;
    this.shootQueued = false;
    this.dashTrailAt.clear();
    this.shieldFlashing.clear();
    this.immunityFlashing.clear();
    this.sprites.clear();
    this.sushiSprites.clear();
    this.boxSprites.clear();
    this.boxItemSprites.clear();
    this.fireballSprites.clear();
    this.iceballSprites.clear();
    this.shurikenSprites.clear();
    this.musicNoteSprites.clear();
    this.drumSprites.clear();

    this.scoreboardValue = "";
    this.timerValue = "";
    this.resultsScreen = undefined;
    this.resultsReasonText = undefined;
    this.resultsOutcomeText = undefined;
    this.resultsRows = undefined;
    this.resultsSignature = "";
    this.localVisualX = undefined;
    this.localVisualY = undefined;
  }

  create(): void {
    const camera = this.cameras.main;
    camera.setBounds(0, 0, this.worldWidth, this.worldHeight);

    // Resolve the exact map once, before any scenery is drawn. The menu passes
    // it in the scene data, but the live room remains the source of truth.
    this.stageMap = validateMapId(
      this.room?.state?.map ??
        this.pendingRoom?.state?.map ??
        this.stageMap,
    );
    this.renderStage(this.stageMap);

    this.cursors = this.input.keyboard!.createCursorKeys();
    this.keys = this.input.keyboard!.addKeys("A,D") as Record<
      string,
      Phaser.Input.Keyboard.Key
    >;

    this.input.keyboard!.on("keydown-SPACE", () => {
      this.jumpQueued = true;
    });
    this.input.keyboard!.on("keydown-UP", () => {
      this.jumpQueued = true;
    });
    this.input.keyboard!.on("keydown-SHIFT", (event: KeyboardEvent) => {
      // Ignore the auto-repeat events fired while Shift is held: one press is
      // one dash request.
      if (!event.repeat) this.dashQueued = true;
    });
    this.input.keyboard!.on("keydown-F", (event: KeyboardEvent) => {
      // One press is one fire request; holding F never queues extra shots.
      if (!event.repeat) this.shootQueued = true;
    });

    // Permanent way back to the menu. Also bound to ESC below.
    this.menuButton = this.add
      .text(16, 16, "◀ MENÚ (ESC)", {
        color: "#fff8e7",
        backgroundColor: "#1b3a24",
        padding: { x: 10, y: 6 },
        fontSize: "13px",
      })
      .setScrollFactor(0)
      .setDepth(1002)
      .setInteractive({ useHandCursor: true });
    this.menuButton.on("pointerdown", () => this.returnToMenu());
    this.input.keyboard!.on("keydown-ESC", () => this.returnToMenu());

    // Private-room badge. Populated from the replicated state once the room
    // handshake completes, so every player can read and share the code.
    this.roomInfoText = this.add
      .text(16, 52, "", {
        color: "#1b3a24",
        backgroundColor: "#fff8e7",
        padding: { x: 10, y: 8 },
        fontSize: "14px",
        lineSpacing: 4,
      })
      .setScrollFactor(0)
      .setDepth(1000)
      .setVisible(false);

    this.scoreText = this.add
      .text(944, 16, "", {
        color: "#1b3a24",
        backgroundColor: "#fff8e7",
        padding: { x: 10, y: 8 },
        fontSize: "14px",
        align: "right",
      })
      .setOrigin(1, 0)
      .setScrollFactor(0)
      .setDepth(1000);

    // Match-phase banner: waiting, countdown, in progress or finished. Kept
    // separate from the existing scoreboard and power-up HUD.
    this.phaseText = this.add
      .text(this.scale.width / 2, 16, "", {
        color: "#1b3a24",
        backgroundColor: "#fff8e7",
        padding: { x: 12, y: 6 },
        fontSize: "16px",
        align: "center",
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(1000);

    // Contrarreloj clock. Hidden in Carrera rooms; it stays pinned at 00:00
    // once the match has finished.
    this.timerText = this.add
      .text(this.scale.width / 2, 52, "03:00", {
        color: "#ffffff",
        backgroundColor: "#1b3a24",
        padding: { x: 18, y: 8 },
        fontSize: "26px",
        align: "center",
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(1000)
      .setVisible(false);

    // The end-of-match results screen is created below, after the rest of the
    // HUD, so it can be drawn on top and block interaction with the match.

    // Dash HUD (bottom-right): compact progress bar driven by authoritative state.
    // Full = ready, drains on use (active), refills during cooldown.
    this.dashText = this.add
      .text(this.scale.width - 16, this.scale.height - 34, "DASH", {
        color: "#ffffff",
        backgroundColor: "#1b3a24",
        padding: { x: 6, y: 3 },
        fontSize: "11px",
        align: "right",
      })
      .setOrigin(1, 1)
      .setScrollFactor(0)
      .setDepth(1000);
    this.dashBar = this.add
      .graphics()
      .setScrollFactor(0)
      .setDepth(1000);

    // Small discrete active-effects indicator (no large cards/counters).
    this.powerStatusText = this.add
      .text(this.scale.width - 16, this.scale.height - 54, "", {
        color: "#fff8e7",
        fontSize: "11px",
        align: "right",
        lineSpacing: 2,
      })
      .setOrigin(1, 1)
      .setScrollFactor(0)
      .setDepth(1000)
      .setVisible(false);

    // TEMPLOS hazard banner: the warning is replicated first, then the rain.
    this.shurikenWarningText = this.add
      .text(this.scale.width / 2, 92, "", {
        color: "#fff3f3",
        backgroundColor: "#7a1515",
        padding: { x: 14, y: 7 },
        fontSize: "16px",
        align: "center",
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(1005)
      .setVisible(false);

    // MINA hazard: one replicated cart and its warning banner. Both stay hidden
    // until the authoritative state says they are active.
    this.cartContainer = this.createMineCartSprite();
    this.cartWarningText = this.add
      .text(this.scale.width / 2, 92, "", {
        color: "#fff8e1",
        backgroundColor: "#7a4a12",
        padding: { x: 14, y: 7 },
        fontSize: "16px",
        align: "center",
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(1005)
      .setVisible(false);

    this.events.once("shutdown", () => this.handleShutdown());
    this.createLobbyScreen();
    this.createResultsScreen();
    void this.connect();
  }

  /** Draw the stage for `map`, replacing any previously drawn scenery. */
  private renderStage(map: MapId): void {
    this.clearStage();
    this.stageMap = map;
    this.scenery = drawMapScenery(this, map, getPlatformsForMap(map));
  }

  /** Destroy the current scenery objects and their ambient tweens. */
  private clearStage(): void {
    for (const object of this.scenery) {
      this.tweens.killTweensOf(object);
      object.destroy();
    }
    this.scenery = [];
  }

  private async connect(): Promise<void> {
    // Keep the selected mode visible until the room handshake completes.
    this.connected = true;
    this.updateRoomInfoHud();
try {
      // The menu normally connects first, so entering this scene never repeats
      // the handshake. A direct start still works for hot reloads/tests.
      let room = this.pendingRoom;
      this.pendingRoom = undefined;
      if (!room) {
        const connected = await connectToGameRoom(
          this.mode,
          this.stageMap,
          getSessionPlayerName(),
        );
        room = connected.room;
      }

      // The player can leave (ESC) while the handshake is still in flight.
      // Never leak that socket: the scene will not attach it anymore.
      if (this.leaving) {
        this.discardRoom(room);
        return;
      }

      await this.attachRoom(room);
    } catch (error) {
      if (this.leaving) return;
      this.connectionError = String(error);
      // Connection errors are surfaced by the menu flow; no debug HUD.
      console.warn("could not attach the game room", error);
      // Release the seat and tell the player how to get back instead of
      // leaving a frozen "Conectando…" stage on screen.
      this.discardRoom(this.room);
      this.showConnectionError();
    }
  }

  /** Close a room that this scene will never use again. */
  private discardRoom(room: any): void {
    if (this.room === room) this.room = undefined;
    this.connected = false;
    if (!room) return;
    try {
      room.removeAllListeners();
    } catch {
      // The room may already be closed.
    }
    try {
      void Promise.resolve(room.leave?.()).catch(() => {});
    } catch {
      // Leaving an already-closed room is harmless.
    }
  }

  /** Permanent, visible failure message over the stage. */
  private showConnectionError(): void {
    if (this.leaving) return;
    this.connectionErrorText?.destroy();
    this.connectionErrorText = this.add
      .text(
        this.scale.width / 2,
        this.scale.height / 2,
        "NO SE PUDO CONECTAR CON LA PARTIDA.\nPULSA ESC PARA VOLVER AL MENÚ.",
        {
          color: "#fff3f3",
          backgroundColor: "#7a1515",
          padding: { x: 18, y: 12 },
          fontSize: "17px",
          align: "center",
        },
      )
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(2000);
  }

  private async attachRoom(room: any): Promise<void> {
    if (this.leaving) return;
    this.room = room;

    // The server answers a refused start request with the precise reason. The
    // button state is only a convenience; this is the authoritative feedback.
    room.onMessage?.(MATCH_START_DENIED_MESSAGE, (reason: MatchStartDenial) => {
      const text = LOBBY_DENIAL_TEXT[reason] ?? "No se pudo iniciar la partida.";
      this.showLobbyStatus(text, 2500);
    });

    const earlyCallbacks: any = Callbacks.get(room);
    earlyCallbacks.onAdd("players", (player: any, sessionId: any) => {
      if (!this.sprites.has(sessionId)) {
        const ninja = isNinjaColor(player?.ninja) ? player.ninja : "blue";
        this.sprites.set(sessionId, new Player(this, 0, 0, ninja));
      }
    });

    earlyCallbacks.onRemove("players", (_player: any, sessionId: any) => {
      const sprite = this.sprites.get(sessionId);
      if (sprite) {
        sprite.destroy();
        this.sprites.delete(sessionId);
      }
    });

    earlyCallbacks.onAdd("sushi", (sushi: any, sushiId: string) => {
      this.addSushiSprite(sushiId, sushi);
    });

    earlyCallbacks.onRemove("sushi", (_sushi: any, sushiId: string) => {
      this.removeSushiSprite(sushiId);
    });

    // The room handshake resolves before the first authoritative snapshot, and
    // the SDK exposes an empty reflected state in the meantime. Wait for the
    // local player entry itself instead of trusting `room.state` to be truthy.
    // The wait is bounded: a room that never publishes the snapshot must fail
    // visibly instead of freezing the scene on "Conectando…".
    this.self = await waitForLocalPlayer(room, {
      timeoutMs: ROOM_STATE_TIMEOUT_MS,
    });
    if (this.leaving || this.room !== room) return;

    this.mode = normalizeGameMode(room.state?.mode ?? this.mode);
    // The joined room is authoritative about its map. Join-by-code can resolve
    // a room whose map differs from the menu preview, so rebuild the stage when
    // the first real snapshot reveals the true map.
    const roomMap = validateMapId(room.state?.map);
    if (roomMap !== this.stageMap) this.renderStage(roomMap);
    if (!this.self) {
      const players = room.state?.players
        ? [...room.state.players.keys()].join(",")
        : "no-state";
      throw new Error(
        `Local player was not created (sessionId=${room.sessionId}, players=[${players}])`,
      );
    }

    // If the first patch arrived before these callbacks were registered, build
    // the sprites from the current replicated state.
    this.ensureInitialSprites();

    const setup = setupPrediction(room);
    this.predict = setup.predict;
    this.netInput = setup.input;
    this.reconciler = setup.reconciler;
    this.sharedWorld = setup.simulation;

    this.connected = true;
    this.updateRoomInfoHud();
  }

  private ensureInitialSprites(): void {
    if (!this.room) return;

    for (const [sessionId, player] of this.room.state.players) {
      if (!this.sprites.has(sessionId)) {
        const ninja = isNinjaColor(player?.ninja) ? player.ninja : "blue";
        this.sprites.set(sessionId, new Player(this, 0, 0, ninja));
      }
    }

    for (const [sushiId, sushi] of this.room.state.sushi) {
      this.addSushiSprite(sushiId, sushi);
    }
  }

  /** Leave the room and go back to the mode picker. */
  private returnToMenu(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.connected = false;

    const room = this.room;
    this.room = undefined;
    if (room) {
      try {
        room.removeAllListeners();
      } catch {
        // The room may already be closed.
      }
      try {
        void Promise.resolve(room.leave()).catch(() => {});
      } catch {
        // Leaving an already-closed room is harmless.
      }
    }

    this.scene.start("MenuScene");
  }

  private handleShutdown(): void {
    // Scene shutdown must never leave a room open: drop the connection unless
    // returnToMenu()/an earlier shutdown already did it.
    this.leaving = true;
    this.connected = false;

    const room = this.room;
    this.room = undefined;
    if (room) {
      try {
        room.removeAllListeners();
      } catch {
        // The room may already be closed.
      }
      try {
        void Promise.resolve(room.leave()).catch(() => {});
      } catch {
        // Leaving an already-closed room is harmless.
      }
    }
  }

  private addSushiSprite(sushiId: string, sushi: any): void {
    if (this.sushiSprites.has(sushiId)) return;
    this.sushiSprites.set(sushiId, this.createSushiSprite(sushi));
  }

  private createSushiSprite(sushi: any): Phaser.GameObjects.Container {
    // Pixel-art nigiri. The artwork fits inside SUSHI_SIZE, the same area used
    // by the server for pick-up, so the visual and the hitbox stay coherent.
    const riceWidth = SUSHI_SIZE * 0.9;
    const riceHeight = SUSHI_SIZE * 0.5;
    const toppingWidth = SUSHI_SIZE;
    const toppingHeight = SUSHI_SIZE * 0.35;
    const noriWidth = Math.max(6, SUSHI_SIZE * 0.24);
    const noriHeight = SUSHI_SIZE * 0.8;

    const container = this.add
      .container(sushi.x, sushi.y)
      .setDepth(20);
    const rice = this.add
      .rectangle(0, SUSHI_SIZE * 0.2, riceWidth, riceHeight, 0xfdf6e3)
      .setStrokeStyle(2, 0x8d6e63);
    const topping = this.add
      .rectangle(0, -SUSHI_SIZE * 0.1, toppingWidth, toppingHeight, 0xf28e2b)
      .setStrokeStyle(2, 0xc75a00);
    const nori = this.add.rectangle(
      0,
      SUSHI_SIZE * 0.06,
      noriWidth,
      noriHeight,
      0x1b3a24,
    );
    const stripeA = this.add.rectangle(
      -SUSHI_SIZE * 0.18,
      -SUSHI_SIZE * 0.16,
      toppingWidth * 0.18,
      3,
      0xffc46b,
    );
    const stripeB = this.add.rectangle(
      SUSHI_SIZE * 0.16,
      -SUSHI_SIZE * 0.04,
      toppingWidth * 0.18,
      3,
      0xffc46b,
    );

    container.add([rice, topping, nori, stripeA, stripeB]);
    return container;
  }

  /**
   * Mirror the authoritative piece positions; no local simulation.
   *
   * The reconciliation also guarantees a one-to-one mapping between server
   * ids and sprites: missing sprites are created, stale ones destroyed, and
   * existing ones reused.
   */
  private syncSushiSprites(): void {
    if (!this.room) return;

    reconcileSushiSprites(
      this.sushiSprites,
      this.room.state.sushi,
      (_sushiId, sushi) => this.createSushiSprite(sushi),
    );
  }

  private removeSushiSprite(sushiId: string): void {
    const container = this.sushiSprites.get(sushiId);
    if (!container) return;
    container.destroy(true);
    this.sushiSprites.delete(sushiId);
  }

  private createBoxSprite(box: any): BoxVisual {
    const container = this.add.container(box.x, box.y).setDepth(18);
    const body = this.add
      .rectangle(0, 0, BOX_WIDTH, BOX_HEIGHT, 0xc98b3a)
      .setStrokeStyle(3, 0x7a4f1d);
    const horizontalBand = this.add
      .rectangle(0, 0, BOX_WIDTH, 8, 0xe0a94a)
      .setAlpha(0.85);
    const verticalBand = this.add
      .rectangle(0, 0, 8, BOX_HEIGHT, 0x8a5a2b)
      .setAlpha(0.85);
    const rivetA = this.add.circle(-BOX_WIDTH / 2 + 8, -BOX_HEIGHT / 2 + 8, 3, 0xffe3a3);
    const rivetB = this.add.circle(BOX_WIDTH / 2 - 8, -BOX_HEIGHT / 2 + 8, 3, 0xffe3a3);
    const rivetC = this.add.circle(-BOX_WIDTH / 2 + 8, BOX_HEIGHT / 2 - 8, 3, 0xffe3a3);
    const rivetD = this.add.circle(BOX_WIDTH / 2 - 8, BOX_HEIGHT / 2 - 8, 3, 0xffe3a3);
    const label = this.add
      .text(0, -2, "?", {
        color: "#fff4d6",
        fontFamily: "monospace",
        fontSize: "24px",
        fontStyle: "bold",
      })
      .setOrigin(0.5);

    container.add([
      body,
      horizontalBand,
      verticalBand,
      rivetA,
      rivetB,
      rivetC,
      rivetD,
      label,
    ]);
    return { container, body, label };
  }

  /**
   * Render a box from the replicated state. The bounce uses `hitTicks`, which
   * the server decrements every tick, so every client plays the same animation
   * and the empty/available look never depends on local timing.
   */
  private updateBoxSprite(visual: BoxVisual, box: any): void {
    const available = box.available !== false;
    const hitTicks = box.hitTicks ?? 0;
    const bounce =
      hitTicks > 0 ? Math.abs(Math.sin(hitTicks * 1.25)) * 5 : 0;

    visual.container.x = box.x;
    visual.container.y = box.y - bounce;
    visual.container.rotation = hitTicks > 0 ? Math.sin(hitTicks * 1.9) * 0.04 : 0;
    visual.body.setFillStyle(available ? 0xc98b3a : 0x777777);
    visual.body.setStrokeStyle(3, available ? 0x7a4f1d : 0x555555);
    visual.label.setVisible(available);
  }

  private syncBoxSprites(): void {
    if (!this.room) return;

    for (const [boxId, box] of this.room.state.boxes) {
      let visual = this.boxSprites.get(boxId);
      if (!visual) {
        visual = this.createBoxSprite(box);
        this.boxSprites.set(boxId, visual);
      }
      this.updateBoxSprite(visual, box);
    }

    for (const boxId of [...this.boxSprites.keys()]) {
      if (this.room.state.boxes.has(boxId)) continue;
      this.boxSprites.get(boxId)!.container.destroy(true);
      this.boxSprites.delete(boxId);
    }
  }

  private createBoxItemSprite(item: any): Phaser.GameObjects.Container {
    const container = this.add.container(item.x, item.y).setDepth(19);
    const isFire = item.kind === "fire";
    const isShield = item.kind === POWER_UP_SHIELD;
    const isImmune = item.kind === POWER_UP_IMMUNITY;
    const isSuperJump = item.kind === POWER_UP_SUPER_JUMP;
    const glowColor = isFire
      ? 0xff7a00
      : isShield
        ? 0x39d98a
        : isImmune
          ? 0xffd54a
          : isSuperJump
            ? 0xb6ff4d
            : 0x8fe8ff;
    const outerColor = isFire
      ? 0xff4d00
      : isShield
        ? 0x2ecc71
        : isImmune
          ? 0xf5b700
          : isSuperJump
            ? 0x7ed321
            : 0xffdd66;
    const midColor = isFire
      ? 0xffb000
      : isShield
        ? 0x9df7c4
        : isImmune
          ? 0xfff0a8
          : isSuperJump
            ? 0xd9ff8a
            : 0xfff6c9;
    const coreColor = isFire ? 0xfff3b0 : 0xffffff;
    const strokeColor = isFire
      ? 0xffd23f
      : isShield
        ? 0x0f9b5a
        : isImmune
          ? 0xb07800
          : isSuperJump
            ? 0x4f8f00
            : 0x1ec8ff;

    const halo = this.add.circle(
      0,
      0,
      BOX_ITEM_SIZE * 0.75,
      glowColor,
      0.3,
    );
    const outer = this.add
      .circle(0, BOX_ITEM_SIZE * 0.08, BOX_ITEM_SIZE * 0.46, outerColor)
      .setStrokeStyle(2, strokeColor);
    const mid = this.add.circle(
      0,
      -BOX_ITEM_SIZE * 0.04,
      BOX_ITEM_SIZE * 0.3,
      midColor,
    );
    const core = this.add.circle(
      0,
      -BOX_ITEM_SIZE * 0.16,
      BOX_ITEM_SIZE * 0.15,
      coreColor,
    );

    container.add([halo, outer, mid, core]);
    if (isSuperJump) {
      // A pair of upward chevrons makes the super-jump item unmistakable.
      const left = this.add.triangle(
        -BOX_ITEM_SIZE * 0.24,
        BOX_ITEM_SIZE * 0.16,
        0,
        -6,
        5,
        5,
        -5,
        5,
        0x2f5c00,
        0.9,
      );
      const right = this.add.triangle(
        BOX_ITEM_SIZE * 0.24,
        BOX_ITEM_SIZE * 0.16,
        0,
        -6,
        5,
        5,
        -5,
        5,
        0x2f5c00,
        0.9,
      );
      container.add([left, right]);
    }
    return container;
  }

  /** Mirror generated items; the client never simulates their motion. */
  private syncBoxItemSprites(): void {
    if (!this.room) return;

    for (const [itemId, item] of this.room.state.boxItems) {
      let container = this.boxItemSprites.get(itemId);
      if (!container) {
        container = this.createBoxItemSprite(item);
        this.boxItemSprites.set(itemId, container);
      }
      container.x = item.x;
      container.y = item.y;
      container.angle = (this.time.now * 0.08) % 360;
    }

    for (const itemId of [...this.boxItemSprites.keys()]) {
      if (this.room.state.boxItems.has(itemId)) continue;
      this.boxItemSprites.get(itemId)!.destroy(true);
      this.boxItemSprites.delete(itemId);
    }
  }

  private createFireballSprite(fireball: any): Phaser.GameObjects.Container {
    const container = this.add.container(fireball.x, fireball.y).setDepth(24);
    const glow = this.add.circle(
      0,
      0,
      FIRE_PROJECTILE_HEIGHT,
      0xff7a00,
      0.35,
    );
    const body = this.add
      .ellipse(
        0,
        0,
        FIRE_PROJECTILE_WIDTH,
        FIRE_PROJECTILE_HEIGHT,
        0xff4d00,
      )
      .setStrokeStyle(2, 0xffd23f);
    const core = this.add.circle(
      0,
      0,
      FIRE_PROJECTILE_HEIGHT * 0.3,
      0xfff3b0,
    );

    container.add([glow, body, core]);
    return container;
  }

  /** Mirror server-owned fireballs; the client never simulates their motion. */
  private syncFireballSprites(): void {
    if (!this.room) return;

    for (const [fireballId, fireball] of this.room.state.fireballs) {
      let container = this.fireballSprites.get(fireballId);
      if (!container) {
        container = this.createFireballSprite(fireball);
        this.fireballSprites.set(fireballId, container);
      }
      container.x = fireball.x;
      container.y = fireball.y;
      container.rotation = fireball.vx < 0 ? Math.PI : 0;
    }

    for (const fireballId of [...this.fireballSprites.keys()]) {
      if (this.room.state.fireballs.has(fireballId)) continue;
      this.fireballSprites.get(fireballId)!.destroy(true);
      this.fireballSprites.delete(fireballId);
    }
  }

  private createIceballSprite(iceball: any): Phaser.GameObjects.Container {
    const container = this.add.container(iceball.x, iceball.y).setDepth(24);
    const glow = this.add.circle(
      0,
      0,
      ICE_PROJECTILE_HEIGHT,
      0x57c8ff,
      0.35,
    );
    // A diamond-shaped shard reads clearly as ice instead of fire.
    const body = this.add
      .rectangle(
        0,
        0,
        ICE_PROJECTILE_WIDTH,
        ICE_PROJECTILE_HEIGHT,
        0x8fe8ff,
      )
      .setStrokeStyle(2, 0xffffff);
    body.setAngle(45);
    const core = this.add.circle(0, 0, ICE_PROJECTILE_HEIGHT * 0.28, 0xffffff);

    container.add([glow, body, core]);
    return container;
  }

  /** Mirror server-owned iceballs; the client never simulates their motion. */
  private syncIceballSprites(): void {
    if (!this.room) return;

    for (const [iceballId, iceball] of this.room.state.iceballs) {
      let container = this.iceballSprites.get(iceballId);
      if (!container) {
        container = this.createIceballSprite(iceball);
        this.iceballSprites.set(iceballId, container);
      }
      container.x = iceball.x;
      container.y = iceball.y;
      container.rotation = iceball.vx < 0 ? Math.PI : 0;
    }

    for (const iceballId of [...this.iceballSprites.keys()]) {
      if (this.room.state.iceballs.has(iceballId)) continue;
      this.iceballSprites.get(iceballId)!.destroy(true);
      this.iceballSprites.delete(iceballId);
    }
  }

  private createShurikenSprite(shuriken: any): Phaser.GameObjects.Container {
    const container = this.add.container(shuriken.x, shuriken.y).setDepth(25);
    const glow = this.add.circle(0, 0, SHURIKEN_SIZE * 0.8, 0x9fe7ff, 0.22);
    const horizontal = this.add.rectangle(
      0,
      0,
      SHURIKEN_SIZE,
      4,
      0xc8d4e8,
    );
    const vertical = this.add.rectangle(0, 0, 4, SHURIKEN_SIZE, 0xc8d4e8);
    const core = this.add.circle(0, 0, 3.5, 0x2c3a52);
    horizontal.setStrokeStyle(1, 0x7f93ad);
    vertical.setStrokeStyle(1, 0x7f93ad);
    container.add([glow, horizontal, vertical, core]);
    return container;
  }

  private createMusicNoteSprite(note: any): Phaser.GameObjects.Container {
    const container = this.add.container(note.x, note.y).setDepth(24);
    const palette = [0xff7ad9, 0x7df9ff, 0xfff176, 0xa7ff83];
    const color = palette[Math.abs(note.kind ?? 0) % palette.length];
    const glow = this.add.circle(0, 0, MUSIC_NOTE_SIZE * 0.85, color, 0.18);
    // Pixel-art note: head + stem + flag.
    const head = this.add.ellipse(-4, 6, 14, 10, color).setStrokeStyle(2, 0x2a1430);
    const stem = this.add.rectangle(3, -4, 3, 22, 0xf7f2ff).setStrokeStyle(1, 0x2a1430);
    const flagA = this.add.rectangle(10, -12, 12, 3, 0xf7f2ff);
    const flagB = this.add.rectangle(12, -7, 10, 3, 0xf7f2ff);
    const sparkle = this.add.circle(8, 6, 2, 0xffffff, 0.9);
    container.add([glow, head, stem, flagA, flagB, sparkle]);
    container.setData("baseY", note.y);
    return container;
  }

  /** Mirror server-owned MUSICA notes; position/impact are authoritative. */
  private syncMusicNoteSprites(): void {
    if (!this.room) return;

    for (const [noteId, note] of this.room.state.musicNotes) {
      let container = this.musicNoteSprites.get(noteId);
      if (!container) {
        container = this.createMusicNoteSprite(note);
        this.musicNoteSprites.set(noteId, container);
      }
      container.x = note.x;
      container.y = note.y;
      // Cosmetic bob/tilt only; collision uses replicated position.
      const bob = Math.sin((this.time.now + note.x) * 0.01) * 2.5;
      container.y = note.y + bob;
      container.rotation = Math.sin((this.time.now + note.y) * 0.008) * 0.18;
      container.setScale(note.dir < 0 ? -1 : 1, 1);
    }

    for (const noteId of [...this.musicNoteSprites.keys()]) {
      if (this.room.state.musicNotes.has(noteId)) continue;
      this.musicNoteSprites.get(noteId)!.destroy(true);
      this.musicNoteSprites.delete(noteId);
    }
  }

  /** Mirror the server-owned TEMPLOS shurikens; motion is never local. */
  private syncShurikenSprites(): void {
    if (!this.room) return;

    for (const [shurikenId, shuriken] of this.room.state.shurikens) {
      let container = this.shurikenSprites.get(shurikenId);
      if (!container) {
        container = this.createShurikenSprite(shuriken);
        this.shurikenSprites.set(shurikenId, container);
      }
      container.x = shuriken.x;
      container.y = shuriken.y;
      // The spin is purely cosmetic; the replicated vertical speed is what
      // communicates the real trajectory.
      container.rotation = (this.time.now * 0.018) % (Math.PI * 2);
    }

    for (const shurikenId of [...this.shurikenSprites.keys()]) {
      if (this.room.state.shurikens.has(shurikenId)) continue;
      this.shurikenSprites.get(shurikenId)!.destroy(true);
      this.shurikenSprites.delete(shurikenId);
    }
  }

  /** Show the replicated warning before the rain and the rain window itself. */
  private updateShurikenHud(): void {
    if (!this.room || !this.shurikenWarningText) return;

    const state = this.room.state;
    const tick = state.tick ?? 0;
    const warningUntil = state.shurikenWarningUntilTick ?? 0;
    const rainEnds = state.shurikenRainEndsAtTick ?? 0;

    if (warningUntil > tick) {
      const seconds = ((warningUntil - tick) / TICK_RATE).toFixed(1);
      this.shurikenWarningText
        .setText(`¡SHURIKENS EN ${seconds}s! Busca refugio`)
        .setBackgroundColor("#a11d1d")
        .setVisible(true);
      return;
    }

    if (rainEnds > tick) {
      const seconds = ((rainEnds - tick) / TICK_RATE).toFixed(1);
      this.shurikenWarningText
        .setText(`LLUVIA DE SHURIKENS ${seconds}s`)
        .setBackgroundColor("#5c0d0d")
        .setVisible(true);
      return;
    }

    this.shurikenWarningText.setVisible(false);
  }

  /**
   * Build one pixel-art drum. The container is anchored on the playable top
   * surface, so a vertical scale reads as a compression of the body while the
   * landing surface stays visually fixed.
   */
  private createDrumSprite(drum: any): DrumVisual {
    const width = drum.width;
    const height = drum.height;
    const container = this.add
      .container(drum.x, drum.y - height / 2)
      .setDepth(15);

    const shadow = this.add.ellipse(2, 6, width * 0.94, 10, 0x120a1c, 0.45);
    const body = this.add
      .rectangle(0, height / 2, width, height, 0x9e2436)
      .setStrokeStyle(2, 0x4a0d18);
    const highlight = this.add.rectangle(
      -width * 0.28,
      height / 2,
      width * 0.16,
      height - 6,
      0xff6b7a,
      0.55,
    );
    const lowerBand = this.add.rectangle(
      0,
      height - 3,
      width,
      6,
      0x5c101d,
    );
    const topSkin = this.add
      .ellipse(0, 1, width, 13, 0xffe3ad)
      .setStrokeStyle(2, 0xd79a45);
    const rim = this.add.ellipse(0, 1, width - 10, 7, 0xfff2d0, 0.85);
    const note = this.add
      .text(0, -13, "♪", {
        color: "#ffd75e",
        fontSize: "17px",
        fontStyle: "bold",
      })
      .setOrigin(0.5);

    container.add([shadow, body, highlight, lowerBand, topSkin, rim, note]);
    return {
      container,
      lastActivationCount: drum.activationCount ?? 0,
    };
  }

  /** Replay the compressed/expanded drum plus a small burst of musical sparks. */
  private playDrumBounce(visual: DrumVisual, drum: any): void {
    const container = visual.container;
    this.tweens.killTweensOf(container);
    container.setScale(1, 1);
    this.tweens.add({
      targets: container,
      scaleX: 1.14,
      scaleY: 0.52,
      duration: 70,
      yoyo: true,
      ease: "Quad.easeOut",
    });

    const colors = [0xffd75e, 0x6df0ff, 0xff8bd8, 0xb6ff7a];
    const topY = drum.y - drum.height / 2;
    for (let index = 0; index < 8; index++) {
      const spark = this.add
        .text(
          drum.x + Phaser.Math.Between(-18, 18),
          topY - 2,
          index % 2 === 0 ? "♪" : "•",
          {
            color: `#${colors[index % colors.length]
              .toString(16)
              .padStart(6, "0")}`,
            fontSize: `${Phaser.Math.Between(10, 16)}px`,
            fontStyle: "bold",
          },
        )
        .setOrigin(0.5)
        .setDepth(16);
      this.tweens.add({
        targets: spark,
        x: spark.x + Phaser.Math.Between(-34, 34),
        y: topY - Phaser.Math.Between(30, 64),
        alpha: { from: 1, to: 0 },
        scale: { from: 1, to: 0.6 },
        duration: Phaser.Math.Between(360, 620),
        ease: "Quad.easeOut",
        onComplete: () => spark.destroy(),
      });
    }
  }

  /**
   * Mirror the replicated MUSICA drums. Their geometry comes from the server
   * (which builds it from the shared definitions), and every activation is
   * triggered by a monotonic counter, so all clients see the same bounce even
   * when they join in the middle of a match.
   */
  private syncDrumSprites(): void {
    if (!this.room) return;

    for (const [drumId, drum] of this.room.state.drums) {
      let visual = this.drumSprites.get(drumId);
      if (!visual) {
        visual = this.createDrumSprite(drum);
        this.drumSprites.set(drumId, visual);
      } else {
        visual.container.x = drum.x;
        visual.container.y = drum.y - drum.height / 2;
      }

      const count = drum.activationCount ?? 0;
      if (count > visual.lastActivationCount) {
        visual.lastActivationCount = count;
        this.playDrumBounce(visual, drum);
      }
    }

    for (const drumId of [...this.drumSprites.keys()]) {
      if (this.room.state.drums.has(drumId)) continue;
      this.drumSprites.get(drumId)!.container.destroy(true);
      this.drumSprites.delete(drumId);
    }
  }

  /**
   * Pixel-art gold cart. The artwork spans exactly `MINE_CART_WIDTH` x
   * `MINE_CART_HEIGHT`, so the replicated hitbox matches what players see.
   */
  private createMineCartSprite(): Phaser.GameObjects.Container {
    const container = this.add.container(0, 0).setDepth(26).setVisible(false);
    // A restarted scene constructs a fresh cart; never keep stale wheel refs.
    this.cartWheels.length = 0;

    // Wooden body: exactly the full hitbox width, with the top rim at -32.
    const body = this.add
      .rectangle(0, -10, MINE_CART_WIDTH, 44, 0x8a5a2b)
      .setStrokeStyle(3, 0x3a2414);
    const rim = this.add.rectangle(0, -30, MINE_CART_WIDTH, 5, 0xb07a3c);
    const lowerBand = this.add.rectangle(0, 7, MINE_CART_WIDTH, 10, 0x5e3a1e);
    const inner = this.add
      .rectangle(0, -14, 116, 20, 0x2a1a10)
      .setStrokeStyle(2, 0x1a100a);

    // Gold load, kept inside the upper half of the box.
    const gold = [
      this.add.circle(-36, -14, 9, 0xffd34d),
      this.add.circle(-6, -16, 10, 0xffc21f),
      this.add.circle(26, -13, 8, 0xffe680),
      this.add.circle(6, -9, 6, 0xffb300),
    ];
    const rivets = [-58, 58].map((x) =>
      this.add.circle(x, -22, 3, 0xffe1a3, 0.9),
    );

    // Front lamp: the soft glow stays inside the cart bounds.
    const lampGlow = this.add.circle(62, -14, 12, 0xffe08a, 0.28);
    const lamp = this.add.circle(62, -14, 6, 0xfff3b0);

    // Wheels reach the exact bottom of the hitbox (y = +32).
    const wheels = [-46, 46].map((x) => {
      const wheel = this.add.container(x, 20);
      wheel.add(this.add.circle(0, 0, 12, 0x2a2025).setStrokeStyle(2, 0x111014));
      wheel.add(this.add.circle(0, 0, 5, 0x7a6a55));
      wheel.add(this.add.rectangle(0, 0, 20, 3, 0x4a4038));
      wheel.add(this.add.rectangle(0, 0, 3, 20, 0x4a4038));
      this.cartWheels.push(wheel);
      return wheel;
    });

    container.add([
      body,
      rim,
      lowerBand,
      inner,
      ...gold,
      ...rivets,
      lampGlow,
      lamp,
      ...wheels,
    ]);
    return container;
  }

  /** Mirror the server-owned MINA cart; the client never moves it on its own. */
  private syncMineCartSprite(): void {
    if (!this.room || !this.cartContainer) return;

    const state = this.room.state;
    const active = state.cartActive === true;
    this.cartContainer.setVisible(active);
    if (!active) return;

    this.cartContainer.x = state.cartX ?? 0;
    this.cartContainer.y = state.cartY ?? 0;
    // The spin is cosmetic and derived from the replicated X, so it is
    // identical on every client and freezes naturally when the cart stops.
    const spin = -(state.cartX ?? 0) * 0.06;
    for (const wheel of this.cartWheels) wheel.rotation = spin;
  }

  /** Show the replicated cart warning before each run. */
  private updateMineCartHud(): void {
    if (!this.room || !this.cartWarningText) return;

    const state = this.room.state;
    const tick = state.tick ?? 0;
    const warningUntil = state.cartWarningUntilTick ?? 0;

    if (state.cartActive !== true && warningUntil > tick) {
      const seconds = ((warningUntil - tick) / TICK_RATE).toFixed(1);
      this.cartWarningText
        .setText(`¡CARRITO DE MINA EN ${seconds}s! Salta`)
        .setVisible(true);
      return;
    }

    this.cartWarningText.setVisible(false);
  }

  /** Map the replicated ninja id to the visual color. */
  private resolveNinjaColor(ninja: unknown): number {
    return isNinjaColor(ninja) ? NINJA_COLOR_HEX[ninja] : NINJA_COLOR_HEX.blue;
  }

  /**
   * Paint the damage flash, the immunity/fire/stun indicators from server
   * state only. The client never decides when a player is protected or stunned.
   */
  private applyPlayerStatus(sessionId: string, state: any): void {
    const sprite = this.sprites.get(sessionId);
    if (!sprite || !this.room) return;

    const tick = this.room.state.tick ?? 0;
    const invulnerable = tick < (state.invulnerableUntilTick ?? 0);
    const hurt = tick < (state.hurtUntilTick ?? 0);
    const dashing = (state.dashTicks ?? 0) > 0;
    const stunned = (state.stunTicks ?? 0) > 0;
    const frozen = (state.frozenTicks ?? 0) > 0;
    const hasFire = state.hasFire === true;
    const hasIce = state.hasIce === true;
    const shielded = state.hasShield === true;
    const shieldFlashing = tick < (state.shieldFlashUntilTick ?? 0);
    const immune = isImmune(state, tick);
    const immunityFlashing = tick < (state.immunityFlashUntilTick ?? 0);
    const superJump = isSuperJumpActive(state, tick);
    // The server picks the animation from replicated state; the client only
    // maps it to the pre-rendered pixel-art strip.
    const facing = state.facing === -1 ? -1 : 1;
    sprite.playNinja(resolveNinjaAnimation(state, tick), facing);
    sprite.setStatusTint(
      hurt ? 0xff5a5a : frozen ? 0x7fdcff : stunned ? 0x9ec9ff : undefined,
    );
    sprite.sprite.setAlpha(invulnerable ? 0.5 : 1);

    // The flame/crystal above the head is the shared "this player holds a
    // power-up" marker. At most one is visible because only one can be held.
    // Protection, immunity and super jump are independent and can coexist.
    sprite.setFire(hasFire);
    sprite.setIce(hasIce);
    sprite.setShield(shielded);
    sprite.setImmunity(immune);
    sprite.setSuperJump(superJump);
    if (immune) sprite.spinImmunity((this.time.now * 0.12) % 360);
    if (superJump) sprite.animateSuperJump(this.time.now);

    // Play the expanding break ring once per authoritative flash window.
    if (shieldFlashing && !this.shieldFlashing.has(sessionId)) {
      this.shieldFlashing.add(sessionId);
      sprite.playShieldBreak();
    } else if (!shieldFlashing) {
      this.shieldFlashing.delete(sessionId);
    }

    // The immunity end burst is driven by the replicated end-flash tick.
    if (immunityFlashing && !this.immunityFlashing.has(sessionId)) {
      this.immunityFlashing.add(sessionId);
      sprite.playImmunityEnd();
    } else if (!immunityFlashing) {
      this.immunityFlashing.delete(sessionId);
    }

    // Status outlines keep the old rectangle's coloured stroke readable now
    // that the body itself is a detailed sprite.
    let outlineColor: number | undefined;
    let outlineWidth = 0;
    if (dashing) {
      // White outline plus a fading after-image marks the active dash.
      outlineColor = 0xffffff;
      outlineWidth = 3;
      this.spawnDashTrail(sessionId);
    } else if (superJump) {
      outlineColor = 0xb6ff4d;
      outlineWidth = 2;
    } else if (immune) {
      outlineColor = 0xffe066;
      outlineWidth = 3;
    } else if (shielded) {
      outlineColor = 0x39d98a;
      outlineWidth = 2;
    } else if (invulnerable) {
      outlineColor = 0x8ef6ff;
      outlineWidth = 2;
    } else if (frozen) {
      outlineColor = 0x1ec8ff;
      outlineWidth = 2;
    } else if (stunned) {
      outlineColor = 0x3a6df0;
      outlineWidth = 2;
    }
    sprite.setOutline(outlineColor, outlineWidth);

    // Auras and the status outline follow the animated sprite every frame.
    sprite.syncAura();
    if (!dashing) this.dashTrailAt.delete(sessionId);
  }

  /** Spawn a short-lived after-image behind a dashing player (throttled). */
  private spawnDashTrail(sessionId: string): void {
    const sprite = this.sprites.get(sessionId);
    if (!sprite) return;

    const now = this.time.now;
    const last = this.dashTrailAt.get(sessionId) ?? -Infinity;
    if (now - last < 55) return;
    this.dashTrailAt.set(sessionId, now);

    sprite.spawnAfterImage();
  }

  /**
   * Compact dash HUD (bottom-right). No numeric seconds: a horizontal bar
   * shows the state. Full = ready. During active dash the bar drains over the
   * 5s duration. During cooldown it refills over the ninja's cooldown
   * (10s normal, 6s purple). Driven only by replicated authoritative state.
   */
  private updateDashHud(): void {
    if (!this.room || !this.dashText || !this.dashBar) return;

    const state = this.room.state.players.get(this.room.sessionId);
    if (!state) return;

    const activeTicks = state.dashTicks ?? 0;
    const cooldownTicks = state.dashCooldownTicks ?? 0;
    const cooldownMax = Math.max(1, getDashCooldownTicks(state.ninja));

    let label: string;
    let fraction: number;
    let color: number;

    if (activeTicks > 0) {
      label = "DASH ACTIVO";
      fraction = activeTicks / DASH_DURATION_TICKS; // drains while active
      color = 0x4ea1ff;
    } else if (cooldownTicks > 0) {
      label = "DASH";
      fraction = 1 - cooldownTicks / cooldownMax; // refills during cooldown
      color = 0xffb347;
    } else {
      label = "DASH";
      fraction = 1;
      color = 0x57c84d;
    }

    this.dashText.setText(label);
    this.dashText.setColor(activeTicks > 0 ? "#9fd4ff" : cooldownTicks > 0 ? "#ffd28a" : "#b8f0a8");

    const width = 96;
    const height = 7;
    const x = this.scale.width - 16 - width;
    const y = this.scale.height - 18 - height;
    this.dashBar.clear();
    this.dashBar.fillStyle(0x1b3a24, 0.9);
    this.dashBar.fillRoundedRect(x, y, width, height, 3);
    this.dashBar.lineStyle(1, 0x6f8f62, 0.9);
    this.dashBar.strokeRoundedRect(x, y, width, height, 3);
    this.dashBar.fillStyle(color, 1);
    this.dashBar.fillRoundedRect(
      x + 1,
      y + 1,
      Math.max(0, Math.min(1, fraction)) * (width - 2),
      height - 2,
      2,
    );
  }

  /**
   * Small discrete indicators for active temporal states/powers.
   * No large cards, no big second counters. Only shows what is active now.
   * Driven by replicated authoritative state; disappears when effect ends.
   */
  private updatePowerStatusHud(): void {
    if (!this.room || !this.powerStatusText) return;

    const state = this.room.state.players.get(this.room.sessionId);
    if (!state) {
      this.powerStatusText.setVisible(false);
      return;
    }

    const tick = this.room.state.tick ?? 0;
    const tags: string[] = [];

    if (state.hasFire) {
      const ammo = Math.max(0, state.fireAmmo ?? 0);
      tags.push((state.fireReloadTicks ?? 0) > 0 ? "FUEGO ..." : `FUEGO x${ammo}`);
    }
    if (state.hasIce) {
      const ammo = Math.max(0, state.iceAmmo ?? 0);
      tags.push((state.iceReloadTicks ?? 0) > 0 ? "HIELO ..." : `HIELO x${ammo}`);
    }
    if (isImmune(state, tick)) tags.push("INMUNIDAD");
    if (isSuperJumpActive(state, tick)) tags.push("SUPER SALTO");

    if (tags.length === 0) {
      this.powerStatusText.setVisible(false);
      return;
    }

    this.powerStatusText.setVisible(true);
    this.powerStatusText.setText(tags.join("  |  "));
  }

  private updateScoreboard(): void {
    if (!this.scoreText || !this.room) return;

    const players = [...this.room.state.players.entries()].map(
      ([sessionId, player]) => ({
        sessionId,
        name: player.name,
        sushi: player.sushi ?? 0,
      }),
    );
    const value = buildScoreboardLines(
      this.room.state.mode,
      players,
      this.room.sessionId,
    ).join("\n");

    if (value === this.scoreboardValue) return;
    this.scoreboardValue = value;
    this.scoreText.setText(value);
  }

  /**
   * Render the private-room badge with the shareable code. Public rooms keep
   * it hidden, exactly as before private rooms existed.
   */
  private updateRoomInfoHud(): void {
    if (!this.roomInfoText || !this.room) return;

    const state = this.room.state;
    if (!state?.isPrivate || !state.privateCode) {
      this.roomInfoText.setVisible(false);
      this.roomInfoValue = "";
      return;
    }

    const value =
      `PARTIDA PRIVADA · ${GAME_MODE_LABEL[normalizeGameMode(state.mode)]}\n` +
      `CÓDIGO: ${state.privateCode}`;
    if (value !== this.roomInfoValue) {
      this.roomInfoValue = value;
      this.roomInfoText.setText(value);
    }
    this.roomInfoText.setVisible(true);
  }

  /**
   * Render the authoritative Contrarreloj clock. It is hidden in Carrera
   * rooms and clamps to 00:00 after the match finishes, so it can never keep
   * counting down once the result is fixed.
   */
  private updateTimerHud(): void {
    if (!this.timerText || !this.room) return;

    const state = this.room.state;
    if (state.mode !== GAME_MODE_TIME) {
      this.timerText.setVisible(false);
      this.timerValue = "";
      return;
    }

    let remainingTicks: number;
    if (state.phase === PHASE_FINISHED) {
      remainingTicks = 0;
    } else if (state.phase === PHASE_PLAYING && state.matchEndsAtTick > 0) {
      remainingTicks = state.matchEndsAtTick - state.tick;
    } else {
      // Waiting and countdown keep the clock frozen at the full duration.
      remainingTicks = TIME_MODE_DURATION_TICKS;
    }

    const value = formatRemainingTime(remainingTicks);
    this.timerText.setVisible(true);
    if (value === this.timerValue) return;
    this.timerValue = value;
    this.timerText.setText(value);
  }

  /**
   * Build the waiting-room screen once. It is shown only while the
   * authoritative phase is `waiting` and every value is read from the
   * replicated state, so all players see the same lobby.
   */
  private createLobbyScreen(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    const centerX = width / 2;

    const screen = this.add
      .container(0, 0)
      .setScrollFactor(0)
      .setDepth(2500)
      .setVisible(false);
    this.lobbyScreen = screen;

    // Dim and swallow pointer events while the lobby is open.
    const dim = this.add
      .rectangle(centerX, height / 2, width, height, 0x06120a, 0.55)
      .setInteractive();
    screen.add(dim);

    const panel = this.add
      .rectangle(centerX, height / 2, 680, 470, 0x14281a, 0.98)
      .setStrokeStyle(3, 0xffd54a);
    screen.add(panel);

    const title = this.add
      .text(centerX, 52, "SALA DE ESPERA", {
        color: "#ffd54a",
        fontSize: "32px",
        fontStyle: "bold",
      })
      .setOrigin(0.5, 0);
    screen.add(title);

    this.lobbyModeText = this.add
      .text(centerX, 94, "", {
        color: "#9ccf9c",
        fontSize: "16px",
        fontStyle: "bold",
      })
      .setOrigin(0.5, 0);
    screen.add(this.lobbyModeText);

    this.lobbyCountText = this.add
      .text(centerX + 310, 54, "", {
        color: "#fff8e7",
        fontSize: "18px",
        fontStyle: "bold",
      })
      .setOrigin(1, 0);
    screen.add(this.lobbyCountText);

    this.lobbyCodeText = this.add
      .text(centerX, 120, "", {
        color: "#fff8e7",
        fontSize: "15px",
      })
      .setOrigin(0.5, 0)
      .setVisible(false);
    screen.add(this.lobbyCodeText);

    const separator = this.add.rectangle(centerX, 152, 620, 2, 0xffd54a, 0.4);
    screen.add(separator);

    this.lobbyRows = this.add.container(0, 0);
    screen.add(this.lobbyRows);

    this.lobbyGuestText = this.add
      .text(centerX, 356, "Esperando a que el anfitrión inicie la partida", {
        color: "#9ccf9c",
        fontSize: "15px",
        align: "center",
        wordWrap: { width: 620 },
      })
      .setOrigin(0.5, 0)
      .setVisible(false);
    screen.add(this.lobbyGuestText);

    this.lobbyStartButton = this.add
      .rectangle(centerX, 426, 300, 56, 0x2e7d32)
      .setStrokeStyle(3, 0xffd54a)
      .setInteractive({ useHandCursor: true });
    this.lobbyStartButton.on("pointerover", () =>
      this.lobbyStartButton?.setFillStyle(0x3f9c45),
    );
    this.lobbyStartButton.on("pointerout", () =>
      this.lobbyStartButton?.setFillStyle(0x2e7d32),
    );
    this.lobbyStartButton.on("pointerdown", () => this.requestStartMatch());
    screen.add(this.lobbyStartButton);

    this.lobbyStartLabel = this.add
      .text(centerX, 426, "INICIAR PARTIDA", {
        color: "#fff8e7",
        fontSize: "19px",
        fontStyle: "bold",
      })
      .setOrigin(0.5);
    screen.add(this.lobbyStartLabel);

    this.lobbyStatusText = this.add
      .text(centerX, 468, "", {
        color: "#ffd54a",
        fontSize: "13px",
        align: "center",
        wordWrap: { width: 620 },
      })
      .setOrigin(0.5, 0);
    screen.add(this.lobbyStatusText);

    // Keep rendering and pointer hit-testing anchored to the camera (Phaser 4
    // does not propagate the container's scroll factor to its children).
    screen.setScrollFactor(0);
    for (const child of screen.list) {
      (child as any).setScrollFactor?.(0);
    }
  }

  /** Ask the server to start the match. The server validates every rule. */
  private requestStartMatch(): void {
    if (!this.room) return;

    const state = this.room.state;
    if (state.phase !== PHASE_WAITING) return;

    if (state.hostId !== this.room.sessionId) {
      this.showLobbyStatus(LOBBY_DENIAL_TEXT["not-host"], 2500);
      return;
    }
    if (state.players.size < MIN_PLAYERS_TO_START) {
      this.showLobbyStatus(LOBBY_DENIAL_TEXT["not-enough-players"], 2500);
      return;
    }

    this.room.send(START_MATCH_MESSAGE);
    this.showLobbyStatus("Iniciando partida…", 3000);
  }

  /** Show temporary lobby feedback and clear it automatically. */
  private showLobbyStatus(text: string, durationMs: number): void {
    this.lobbyStatusText?.setText(text);
    this.lobbyStatusUntil = Date.now() + durationMs;
  }

  /**
   * Render the waiting room from the replicated state: title, mode, roster with
   * ninja colours, host badge, capacity, private code and the host-only start
   * button. Guests always read, never decide.
   */
  private updateLobbyHud(): void {
    if (!this.lobbyScreen || !this.room) return;

    const state = this.room.state;
    const waiting = state.phase === PHASE_WAITING;
    this.lobbyScreen.setVisible(waiting);
    if (!waiting) {
      this.lobbySignature = "";
      this.lobbyStartReady = undefined;
      this.lobbyStartButton?.disableInteractive();
      this.lobbyStatusUntil = 0;
      this.lobbyStatusText?.setText("");
      return;
    }

    const isHost = state.hostId === this.room.sessionId;
    const playerCount = state.players.size;
    const canStart = isHost && playerCount >= MIN_PLAYERS_TO_START;

    this.lobbyModeText?.setText(
      `MODO: ${GAME_MODE_LABEL[normalizeGameMode(state.mode)]}`,
    );
    this.lobbyCountText?.setText(`JUGADORES ${playerCount}/${MAX_PLAYERS}`);

    const showCode = !!state.isPrivate && !!state.privateCode;
    this.lobbyCodeText
      ?.setVisible(showCode)
      .setText(showCode ? `CÓDIGO DE SALA: ${state.privateCode}` : "");

    const entries = [...state.players.entries()].sort(
      ([idA], [idB]) => {
        if (idA === state.hostId) return -1;
        if (idB === state.hostId) return 1;
        return idA.localeCompare(idB);
      },
    );
    const signature =
      `${state.hostId}|${this.room.sessionId}|` +
      entries
        .map(
          ([sessionId, player]) =>
            `${sessionId}:${player?.name ?? ""}:${player?.ninja ?? ""}`,
        )
        .join("|");
    if (signature !== this.lobbySignature) {
      this.lobbySignature = signature;
      this.renderLobbyRows(entries, state.hostId);
    }

    this.lobbyGuestText?.setVisible(!isHost);
    this.lobbyStartButton?.setVisible(isHost);
    this.lobbyStartLabel?.setVisible(isHost);
    if (this.lobbyStartButton && this.lobbyStartReady !== canStart) {
      this.lobbyStartReady = canStart;
      if (canStart) {
        this.lobbyStartButton.setInteractive({ useHandCursor: true });
        this.lobbyStartButton.setAlpha(1);
      } else {
        this.lobbyStartButton.disableInteractive();
        this.lobbyStartButton.setAlpha(0.45);
        this.lobbyStartButton.setFillStyle(0x2e7d32);
      }
    }

    if (this.lobbyStatusUntil > 0 && Date.now() >= this.lobbyStatusUntil) {
      this.lobbyStatusUntil = 0;
      this.lobbyStatusText?.setText("");
    }
  }

  /** Rebuild the lobby roster only when its contents change. */
  private renderLobbyRows(
    entries: [string, PlayerState][],
    hostId: string,
  ): void {
    this.lobbyRows?.removeAll(true);
    if (!this.lobbyRows || !this.room) return;

    const centerX = this.scale.width / 2;
    const firstY = 190;
    const rowHeight = 42;

    entries.forEach(([sessionId, player], index) => {
      const y = firstY + index * rowHeight;

      const isHost = sessionId === hostId;
      const isLocal = sessionId === this.room.sessionId;
      const color = isNinjaColor(player?.ninja)
        ? NINJA_COLOR_HEX[player.ninja]
        : 0x9ccf9c;

      const background = this.add
        .rectangle(
          centerX,
          y,
          620,
          34,
          isLocal ? 0xffd54a : 0xffffff,
          isLocal ? 0.12 : 0.05,
        )
        .setScrollFactor(0);
      if (isHost) background.setStrokeStyle(1, 0xffd54a, 0.6);

      const swatch = this.add
        .rectangle(centerX - 290, y, 22, 22, color)
        .setStrokeStyle(2, 0x06120a)
        .setScrollFactor(0);

      const displayName = player?.name?.trim() || "Ninja";
      const label = this.add
        .text(
          centerX - 266,
          y,
          `${displayName}${isLocal ? " (TÚ)" : ""} · ${
            player?.ninja?.toUpperCase() ?? "NINJA"
          }`,
          {
            color: "#fff8e7",
            fontSize: "14px",
          },
        )
        .setOrigin(0, 0.5)
        .setScrollFactor(0);

      this.lobbyRows?.add([background, swatch, label]);

      if (isHost) {
        const tag = this.add
          .text(centerX + 300, y, "★ ANFITRIÓN", {
            color: "#ffd54a",
            fontSize: "13px",
            fontStyle: "bold",
          })
          .setOrigin(1, 0.5)
          .setScrollFactor(0);
        this.lobbyRows?.add(tag);
      }
    });
  }

  /**
   * Build the end-of-match results screen once. It stays hidden until the
   * authoritative phase becomes `finished`.
   */
  private createResultsScreen(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    const centerX = width / 2;

    const screen = this.add
      .container(0, 0)
      .setScrollFactor(0)
      .setDepth(3000)
      .setVisible(false);
    this.resultsScreen = screen;

    // Full-screen interactive dimmer: while the result is visible it swallows
    // every pointer event, so the arena and the top-left menu button cannot be
    // used. The results button is added afterwards and therefore stays on top.
    const dim = this.add
      .rectangle(centerX, height / 2, width, height, 0x06120a, 0.82)
      .setInteractive();
    screen.add(dim);

    const panel = this.add
      .rectangle(centerX, height / 2, 700, 460, 0x14281a, 0.98)
      .setStrokeStyle(3, 0xffd54a);
    screen.add(panel);

    const title = this.add
      .text(centerX, 62, "RESULTADOS", {
        color: "#ffd54a",
        fontSize: "34px",
        fontStyle: "bold",
      })
      .setOrigin(0.5, 0);
    screen.add(title);

    this.resultsReasonText = this.add
      .text(centerX, 112, "", {
        color: "#fff8e7",
        fontSize: "15px",
        align: "center",
        wordWrap: { width: 620 },
      })
      .setOrigin(0.5, 0);
    screen.add(this.resultsReasonText);

    this.resultsOutcomeText = this.add
      .text(centerX, 138, "", {
        color: "#ffffff",
        fontSize: "22px",
        fontStyle: "bold",
        align: "center",
        wordWrap: { width: 620 },
      })
      .setOrigin(0.5, 0);
    screen.add(this.resultsOutcomeText);

    const separator = this.add.rectangle(centerX, 190, 620, 2, 0xffd54a, 0.5);
    screen.add(separator);

    const headerStyle = { color: "#9ccf9c", fontSize: "13px" };
    const headerPosition = this.add
      .text(180, 202, "POS", headerStyle)
      .setOrigin(0.5, 0);
    const headerName = this.add
      .text(232, 202, "NINJA", headerStyle)
      .setOrigin(0, 0);
    const headerSushi = this.add
      .text(780, 202, "SUSHI", headerStyle)
      .setOrigin(1, 0);
    screen.add([headerPosition, headerName, headerSushi]);

    this.resultsRows = this.add.container(0, 0);
    screen.add(this.resultsRows);

    const button = this.add
      .text(centerX, 462, "VOLVER AL MENÚ", {
        color: "#fff8e7",
        backgroundColor: "#2e7d32",
        padding: { x: 28, y: 12 },
        fontSize: "18px",
        fontStyle: "bold",
      })
      .setOrigin(0.5, 0.5)
      .setInteractive({ useHandCursor: true });
    button.on("pointerover", () => button.setBackgroundColor("#3f9c45"));
    button.on("pointerout", () => button.setBackgroundColor("#2e7d32"));
    button.on("pointerdown", () => this.returnToMenu());
    screen.add(button);

    // The container sits in screen space. Phaser 4's Container.setScrollFactor
    // does not propagate to children (SetAll skips prototype properties), and
    // pointer hit-testing reads each child's own scrollFactor. Without this
    // explicit loop the button renders fixed but its hit area is offset by the
    // camera scroll, so clicking it does nothing. Apply it to every direct
    // child (including the dynamic rows container) to keep rendering and input
    // anchored to the camera.
    screen.setScrollFactor(0);
    for (const child of screen.list) {
      (child as any).setScrollFactor?.(0);
    }
  }

  /** Fill the results screen with the authoritative classification. */
  private renderResults(
    reason: string,
    outcome: string,
    rows: StandingRow[],
  ): void {
    this.resultsReasonText?.setText(reason);
    this.resultsOutcomeText?.setText(outcome);
    this.resultsRows?.removeAll(true);

    const firstRowY = 232;
    const rowHeight = 40;

    rows.forEach((row, index) => {
      const y = firstRowY + index * rowHeight;

      const highlight = this.add.rectangle(
        480,
        y,
        620,
        34,
        0xffd54a,
        row.isLocal ? 0.16 : 0.06,
      );
      const position = this.add
        .text(180, y, `${row.position ?? index + 1}`, {
          color: row.isWinner ? "#ffd54a" : "#fff8e7",
          fontSize: "18px",
          fontStyle: "bold",
        })
        .setOrigin(0.5);
      const swatch = this.add.rectangle(
        216,
        y,
        16,
        16,
        this.resolveNinjaColor(row.ninja),
      );
      const name = this.add
        .text(
          236,
          y,
          `${row.isWinner ? "★ " : ""}${row.name}${row.isLocal ? " (TÚ)" : ""}`,
          {
            color: "#fff8e7",
            fontSize: "18px",
          },
        )
        .setOrigin(0, 0.5);
      const sushi = this.add
        .text(780, y, `${row.sushi}`, {
          color: "#fff8e7",
          fontSize: "18px",
          fontStyle: "bold",
        })
        .setOrigin(1, 0.5);

      this.resultsRows?.add([highlight, position, swatch, name, sushi]);
    });
  }

  /**
   * Render the result screen once the authoritative phase is `finished`.
   *
   * The classification comes from the frozen `results` map written by the
   * server, so a player leaving after the match cannot erase their row. Rooms
   * that finished before that field existed fall back to the live roster.
   */
  private updateResultHud(): void {
    if (!this.room) return;

    const state = this.room.state;
    if (state.phase !== PHASE_FINISHED) {
      this.resultsSignature = "";
      this.resultsScreen?.setVisible(false);
      this.menuButton?.setVisible(true);
      return;
    }

    const sources: StandingSource[] = [];
    if (state.results?.size) {
      for (const [sessionId, result] of state.results) {
        sources.push({
          sessionId,
          ninja: result.ninja,
          name: result.name,
          sushi: result.sushi,
          position: result.position,
          isWinner: result.isWinner,
        });
      }
    } else {
      for (const [sessionId, player] of state.players) {
        sources.push({
          sessionId,
          ninja: player.ninja,
          name: player.name,
          sushi: player.sushi,
        });
      }
    }

    const rows = buildStandingRows(sources, this.room.sessionId);
    const winningSushi = state.winningSushi ?? 0;
    const isDraw = !!state.isDraw;
    const reason = matchEndReason(state.mode, winningSushi, isDraw);
    const winnerName =
      state.results?.get(state.winnerId)?.name ??
      state.players.get(state.winnerId)?.name;
    const outcome = matchOutcome(
      state.mode,
      state.winnerNinja,
      winningSushi,
      isDraw,
      winnerName,
    );

    const signature = `${reason}|${outcome}|${rows
      .map(
        (row) =>
          `${row.position ?? ""}:${row.name}:${row.ninja}:${row.sushi}:${
            row.isWinner ? 1 : 0
          }:${row.isLocal ? 1 : 0}`,
      )
      .join(";")}`;

    if (signature !== this.resultsSignature) {
      this.resultsSignature = signature;
      this.renderResults(reason, outcome, rows);
    }

    this.resultsScreen?.setVisible(true);
    this.menuButton?.setVisible(false);
  }

  /** Render the replicated match phase, including the countdown seconds. */
  private updatePhaseHud(): void {
    if (!this.phaseText || !this.room) return;

    const state = this.room.state;
    switch (state.phase) {
      case PHASE_WAITING:
        this.phaseText.setText(
          `Esperando jugadores (${state.players.size}/${MIN_PLAYERS_TO_START})`,
        );
        break;
      case PHASE_COUNTDOWN: {
        const remaining = Math.max(0, state.countdownEndsAtTick - state.tick);
        const seconds = Math.ceil(remaining / TICK_RATE);
        this.phaseText.setText(`Comienza en ${seconds}s`);
        break;
      }
      case PHASE_PLAYING:
        this.phaseText.setText("Partida en curso");
        break;
      case PHASE_FINISHED:
        this.phaseText.setText("Partida finalizada");
        break;
      default:
        this.phaseText.setText("");
        break;
    }
  }

  update(time: number, delta: number): void {
    if (
      !this.connected ||
      !this.room ||
      !this.self ||
      !this.predict ||
      !this.netInput ||
      !this.reconciler
    ) {
      return;
    }

    const steps = this.predict.tick(time);
    const left = this.cursors.left.isDown || this.keys.A.isDown;
    const right = this.cursors.right.isDown || this.keys.D.isDown;
    const jump = this.cursors.up.isDown || this.cursors.space.isDown || this.keys.W?.isDown || false;
    // Gameplay input is only meaningful while the authoritative phase says the
    // match is running. Before the countdown ends and after it finishes, a
    // neutral input is sent so prediction stays aligned with the server.
    const canPlay = this.room.state.phase === PHASE_PLAYING;
    if (!canPlay) {
      this.jumpQueued = false;
      this.dashQueued = false;
      this.shootQueued = false;
    }

    for (let i = 0; i < steps; i++) {
      // Stage 0 protocol: the server dedupes by `seq`; `tick` is only a
      // provisional diagnostic label, never a scheduling instruction.
      this.netInput.data.seq = this.netInput.sentCount + 1;
      this.netInput.data.tick = this.room.state.tick;
      this.netInput.data.moveX = canPlay ? (left ? -1 : right ? 1 : 0) : 0;
      this.netInput.data.jump = canPlay && (jump || this.jumpQueued);
      this.netInput.data.dash = canPlay && this.dashQueued;
      this.netInput.data.shoot = canPlay && this.shootQueued;
      this.netInput.send();
      if (this.jumpQueued) {
        this.jumpQueued = false;
      }
      if (this.dashQueued) {
        this.dashQueued = false;
      }
      if (this.shootQueued) {
        this.shootQueued = false;
      }
    }

    const localSprite = this.sprites.get(this.room.sessionId);
    let localPhysicalX = 0;
    let localPhysicalY = 0;
    if (localSprite) {
      // Local player: draw the exact predicted state (no one-step interpolation
      // lag), eased by a short exponential smoother so server corrections never
      // pop. `delta` is frame time in ms.
      const state = this.reconciler.state;
      localPhysicalX = state.x;
      localPhysicalY = state.y;
      if (this.localVisualX === undefined || this.localVisualY === undefined) {
        this.localVisualX = state.x;
        this.localVisualY = state.y;
      } else {
        const alpha = Phaser.Math.Clamp(1 - Math.exp(-delta / this.localSmoothingMs), 0, 1);
        this.localVisualX += (state.x - this.localVisualX) * alpha;
        this.localVisualY += (state.y - this.localVisualY) * alpha;
      }
      localSprite.sprite.x = this.localVisualX;
      localSprite.sprite.y = this.localVisualY;
      const localState = this.room.state.players.get(this.room.sessionId);
      if (localState) this.applyPlayerStatus(this.room.sessionId, localState);
    }

    for (const [sessionId, player] of this.room.state.players) {
      if (sessionId === this.room.sessionId) {
        continue;
      }
      const sprite = this.sprites.get(sessionId);
      if (sprite) {
        const remoteVisualX = this.predict.value(player, "x");
        const remoteVisualY = this.predict.value(player, "y");

        // Visual-only correction: if remote interpolation lags behind during real
        // physical contact, keep sprites from overlapping. Physical state is untouched.
        if (localSprite && this.localVisualX !== undefined && this.localVisualY !== undefined) {
          const corrected = separateRemoteVisual({
            localVisual: { x: this.localVisualX, y: this.localVisualY },
            remoteVisual: { x: remoteVisualX, y: remoteVisualY },
            localPhysical: { x: localPhysicalX, y: localPhysicalY },
            remotePhysical: { x: player.x, y: player.y },
          });
          sprite.sprite.x = corrected.x;
          sprite.sprite.y = corrected.y;
        } else {
          sprite.sprite.x = remoteVisualX;
          sprite.sprite.y = remoteVisualY;
        }
        this.applyPlayerStatus(sessionId, player);
      }
    }

    if (localSprite) {
      const cam = this.cameras.main;
      const targetX = localSprite.sprite.x - cam.width / 2;
      const targetY = localSprite.sprite.y - cam.height / 2;
      cam.scrollX = Phaser.Math.Linear(cam.scrollX, targetX, 0.12);
      cam.scrollY = Phaser.Math.Linear(cam.scrollY, targetY, 0.12);
      cam.scrollX = Phaser.Math.Clamp(cam.scrollX, 0, this.worldWidth - cam.width);
      cam.scrollY = Phaser.Math.Clamp(cam.scrollY, 0, this.worldHeight - cam.height);
    }

    this.syncSushiSprites();
    this.syncBoxSprites();
    this.syncBoxItemSprites();
    this.syncFireballSprites();
    this.syncIceballSprites();
    this.syncShurikenSprites();
    this.syncMusicNoteSprites();
    this.syncDrumSprites();
    this.syncMineCartSprite();

    this.updateScoreboard();
    this.updatePhaseHud();
    this.updateLobbyHud();
    this.updateRoomInfoHud();
    this.updateTimerHud();
    this.updateResultHud();
    this.updateDashHud();
    this.updatePowerStatusHud();
    this.updateShurikenHud();
    this.updateMineCartHud();
  }
}
