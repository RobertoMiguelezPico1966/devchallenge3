import type { MyRoomState } from "../../rooms/schema/MyRoomState.js";
import { PLATFORMS, type Platform } from "../../shared/constants.js";
import {
  drumsForMap,
  movementPlatformsForMap,
  type DrumDefinition,
} from "../../shared/drums.js";
import { getPlatformsForMap, validateMapId, type MapId } from "../../shared/maps.js";
import type { MoveInputLike } from "../../shared/movement.js";
import {
  WorldPrediction,
  type WorldSyncResult,
} from "../../shared/worldPrediction.js";
import {
  cloneWorldEntity,
  copyWorldEntity,
  stepWorld,
  type WorldEntity,
  type WorldStepEntry,
} from "../../shared/worldStep.js";

/**
 * Plain, non-schema view of the predicted world. `local` is the mirror that
 * `SimReconciler` auto-binds from the decoded local Player; `remotes` is our own
 * persistent map, keyed by session id, so remotes are never recreated per tick.
 */
interface SimulatedWorld {
  local: WorldEntity;
  remotes: Map<string, WorldEntity>;
}

/** Stable handle returned to the render layer. It always targets the current controller. */
export interface WorldReconcilerView {
  /** Exact predicted local state (no interpolation, no smooth-correction offset). */
  readonly state: WorldEntity;
  /** Current `SimReconciler.world` (replaced when the roster changes). */
  readonly world: any;
  readonly pendingCount: number;
  readonly generation: number;
  dispose(): void;
}

export interface SharedWorldOptions {
  room: any;
  input: any;
  predict: any;
  sessionId: string;
}

const EMPTY_LOCAL: WorldEntity = {
  id: "",
  x: 0,
  y: 0,
  prevY: 0,
  vx: 0,
  vy: 0,
  grounded: false,
  jumpHeld: false,
  stompCooldown: 0,
  stunTicks: 0,
  frozenTicks: 0,
};

/**
 * Client-side reproduction of the complete authoritative world.
 *
 * Two layers cooperate:
 *
 * - `authoritative` (`WorldPrediction`) is a persistent server-truth world. Every
 *   patch is advanced tick by tick through `state.commands`, using the exact
 *   ordering the room uses (session id sort, `stepEntity()` for everyone, one
 *   `resolvePlayerCollisions()`). Missing/overwritten command records are
 *   detected and repaired from the patch instead of reusing incomplete history.
 * - `SimReconciler` owns the *predicted* world that runs ahead of the server.
 *   Its `step` advances every player together on each local input, reading the
 *   real command for a remote player at that tick (or its latest command while
 *   the tick is still in the future). Collision displacement on remotes is kept,
 *   not discarded.
 *
 * The controller is recreated whenever the roster or truth changes identity
 * (join, leave, hard resync). `SimReconciler` pins decoded schema instances at
 * construction, so keeping the old controller would bind stale players.
 */
export class SharedWorldSimulation {
  readonly authoritative: WorldPrediction;

  private readonly room: any;
  private readonly input: any;
  private readonly predict: any;
  private readonly sessionId: string;
  /** Solid geometry of the room's selected map, shared with the server. */
  private mapPlatforms: readonly Platform[] = PLATFORMS;
  /** MUSICA trampoline drums of the room (empty on every other map). */
  private drums: readonly DrumDefinition[] = [];
  /** `mapPlatforms` plus the drum solids used by the movement solver. */
  private solids: readonly Platform[] = PLATFORMS;

  private sim: any;
  private disposed = false;
  private stateEmitter?: any;
  private stateListener?: (state: MyRoomState) => void;
  private lastSync?: WorldSyncResult;
  private readonly _reconciler: WorldReconcilerView;

  constructor(options: SharedWorldOptions) {
    this.room = options.room;
    this.input = options.input;
    this.predict = options.predict;
    this.sessionId = options.sessionId;
    this.authoritative = new WorldPrediction();

    const self = this;
    this._reconciler = {
      get state() {
        return self.localState;
      },
      get world() {
        return self.sim?.world;
      },
      get pendingCount() {
        return self.sim?.pendingCount ?? 0;
      },
      get generation() {
        return self.authoritative.generation;
      },
      dispose: () => self.dispose(),
    };
  }

  /** Subscribe to patches and install the first controller. */
  start(): void {
    if (this.disposed) return;

    this.applyRoomMap();
    this.syncFromState(this.room.state);
    this.stateListener = (state: MyRoomState) => this.syncFromState(state);
    this.stateEmitter = this.room.onStateChange(this.stateListener);
  }

  /** Most recent authoritative synchronization result. */
  get syncResult(): WorldSyncResult | undefined {
    return this.lastSync;
  }

  /** Authoritative tick currently reproduced by the world. */
  get serverTick(): number {
    return this.authoritative.serverTick;
  }

  /** Stable facade for the render layer. */
  get reconciler(): WorldReconcilerView {
    return this._reconciler;
  }

  /** Exact predicted local player (raw simulation state). */
  get localState(): WorldEntity {
    const local = this.sim?.world?.local as WorldEntity | undefined;
    if (local) return local;

    const authoritative = this.authoritative.get(this.sessionId);
    return authoritative ?? EMPTY_LOCAL;
  }

  /** Read-only view of the persistent predicted world, keyed by session id. */
  get predictedPlayers(): ReadonlyMap<string, WorldEntity> {
    const remotes = this.sim?.world?.remotes as
      | ReadonlyMap<string, WorldEntity>
      | undefined;
    if (!remotes) return this.authoritative.players;

    const all = new Map<string, WorldEntity>(remotes);
    all.set(this.sessionId, this.localState);
    return all;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.stateEmitter && this.stateListener) {
      this.stateEmitter.remove(this.stateListener);
    }
    this.stateEmitter = undefined;
    this.stateListener = undefined;
    this.sim?.dispose();
    this.sim = undefined;
  }

  /**
   * Keep the predicted world on exactly the same solid geometry as the server.
   * The map is fixed per room, so this is a cheap identity check.
   */
  private applyRoomMap(): void {
    const map: MapId = validateMapId(this.room.state?.map);
    const mapPlatforms = getPlatformsForMap(map);
    const drums = drumsForMap(map);
    if (mapPlatforms === this.mapPlatforms && drums === this.drums) return;

    this.mapPlatforms = mapPlatforms;
    this.drums = drums;
    this.solids = movementPlatformsForMap(map);
    this.authoritative.setPlatforms(this.solids);
    this.authoritative.setDrums(drums);
  }

  private syncFromState(state: MyRoomState): void {
    if (this.disposed) return;
    this.applyRoomMap();

    const result = this.authoritative.synchronize({
      tick: state.tick,
      players: state.players,
      commands: state.commands,
    });
    this.lastSync = result;

    // A join/leave rewires which decoded instances must be bound. A resync (the
    // first patch, a backward jump, or a command-history gap) is also a hard
    // truth change: drop the old predicted world rather than keep stale refs.
    if (
      !this.sim ||
      result.rosterChanged ||
      result.resynced ||
      result.status === "desync"
    ) {
      this.rebuildSimulation();
      return;
    }

    // Patches can advance while the local player sends no input (so no input
    // ack triggers a reconcile). Keep the predicted remotes on the latest
    // authoritative truth instead of freezing them at the last ack.
    this.adoptRemoteTruth(this.sim.world as SimulatedWorld);
  }

  private rebuildSimulation(): void {
    this.sim?.dispose();
    this.sim = undefined;

    const self = this.room.state.players.get(this.sessionId);
    if (!self) return;

    const remotes = new Map<string, WorldEntity>();
    for (const [sessionId, entity] of this.authoritative.entities) {
      if (sessionId === this.sessionId) continue;
      remotes.set(sessionId, cloneWorldEntity(sessionId, entity));
    }

    const world: SimulatedWorld = {
      // Decoded schema instance => SimReconciler auto-binds it into a plain
      // mirror and re-seeds it from the authoritative scalars on every ack.
      local: self as unknown as WorldEntity,
      remotes,
    };

    this.sim = this.predict.sim({
      input: this.input,
      world,
      step: (ctx: any, predicted: SimulatedWorld, command: MoveInputLike) => {
        this.simulateTick(ctx, predicted, command);
      },
      adopt: (predicted: SimulatedWorld) => {
        this.adoptRemoteTruth(predicted);
      },
    });

    // `SimReconciler` materializes the decoded Player into a scalar mirror that
    // has no session id. The shared solver uses the id as its final tie-breaker,
    // exactly like `MyRoom`, so stamp it onto the mirror once.
    const local = this.sim?.world?.local as WorldEntity | undefined;
    if (local) local.id = this.sessionId;
  }

  /** Seed opaque remote entities from the authoritative world on every ack. */
  private adoptRemoteTruth(world: SimulatedWorld): void {
    const seen = new Set<string>();

    for (const [sessionId, source] of this.authoritative.entities) {
      if (sessionId === this.sessionId) continue;
      seen.add(sessionId);

      let target = world.remotes.get(sessionId);
      if (!target) {
        target = cloneWorldEntity(sessionId, source);
        world.remotes.set(sessionId, target);
      } else {
        copyWorldEntity(target, source);
      }
    }

    for (const sessionId of [...world.remotes.keys()]) {
      if (!seen.has(sessionId)) world.remotes.delete(sessionId);
    }
  }

  private simulateTick(
    ctx: any,
    world: SimulatedWorld,
    command: MoveInputLike,
  ): void {
    // `ctx.tick` is the client seq, not a global tick. The server consumes one
    // buffered input per tick, so the tick for this seq is the latest
    // authoritative tick plus its distance from the last acked seq. Both terms
    // reset together on reconnect, keeping the two timelines separate.
    const lastAcked = this.input.lastProcessed ?? 0;
    const tick =
      this.authoritative.serverTick + (ctx.tick as number) - lastAcked;
    const entries: WorldStepEntry[] = [];

    for (const [sessionId, entity] of world.remotes) {
      entries.push({
        id: sessionId,
        entity,
        input: this.remoteCommandAt(sessionId, tick),
      });
    }

    entries.push({
      id: this.sessionId,
      entity: world.local,
      input: command,
    });

    stepWorld(entries, ctx.dt, this.solids, this.drums);
  }

  /** Real command for a remote at `tick`, or its latest known command for the future. */
  private remoteCommandAt(
    sessionId: string,
    tick: number,
  ): MoveInputLike | null {
    const record = this.authoritative.commandAt(sessionId, tick);
    if (record !== undefined) return record;
    return this.authoritative.lastCommand(sessionId);
  }
}
