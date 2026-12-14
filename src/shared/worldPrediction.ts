import {
  CommandHistoryDesyncError,
  recoverCommandRecords,
  type CommandRingLike,
} from "./commandHistory.js";
import { PLATFORMS, TICK_RATE, type Platform } from "./constants.js";
import type { DrumDefinition } from "./drums.js";
import type { EntityState, MoveInputLike } from "./movement.js";
import {
  cloneWorldEntity,
  stepWorld,
  type WorldEntity,
} from "./worldStep.js";

/** Minimum command fields the world needs to replay one tick. */
export interface WorldCommandRecordLike {
  tick: number;
  idle?: boolean;
  moveX?: number;
  jump?: boolean;
  dash?: boolean;
  clientSeq?: number;
}

/** Command ring shape accepted by {@link WorldPrediction}. */
export interface WorldCommandRingLike {
  slots: {
    readonly length: number;
    readonly [index: number]: WorldCommandRecordLike | undefined;
  };
}

/**
 * The authoritative slice of a patch the client simulation needs. A live
 * `MyRoomState` satisfies this structurally (`players` and `commands` are
 * Colyseus maps, which are iterable), as does a plain `Map` in tests.
 */
export interface WorldSnapshot {
  tick: number;
  players: Iterable<readonly [string, EntityState]>;
  commands: Iterable<readonly [string, WorldCommandRingLike]>;
}

export type WorldSyncStatus = "advanced" | "resynced" | "noop" | "desync";

export interface WorldSyncResult {
  status: WorldSyncStatus;
  /** Tick the world was at before this call. */
  fromTick: number;
  /** Authoritative tick requested by the patch. */
  toTick: number;
  /** Number of whole ticks replayed from command history. */
  appliedTicks: number;
  /** True when the world was rebuilt from the authoritative snapshot. */
  resynced: boolean;
  /** True when the set of session ids changed (join / leave). */
  rosterChanged: boolean;
  /** Present when a command record was missing or the tick went backwards. */
  error?: CommandHistoryDesyncError;
}

interface SnapshotData {
  tick: number;
  players: Array<readonly [string, EntityState]>;
  commands: Array<readonly [string, WorldCommandRingLike]>;
}

interface ReplayOutcome {
  appliedTicks: number;
  error?: CommandHistoryDesyncError;
}

function readSnapshot(snapshot: WorldSnapshot): SnapshotData {
  const tick = snapshot.tick;
  if (!Number.isSafeInteger(tick) || tick < 0) {
    throw new RangeError(`Invalid authoritative tick: ${tick}`);
  }

  return {
    tick,
    players: [...snapshot.players],
    commands: [...snapshot.commands],
  };
}

function sameRoster(
  players: ReadonlyArray<readonly [string, EntityState]>,
  entities: ReadonlyMap<string, WorldEntity>,
): boolean {
  if (players.length !== entities.size) return false;
  for (const [sessionId] of players) {
    if (!entities.has(sessionId)) return false;
  }
  return true;
}

function cloneEntityMap(
  source: ReadonlyMap<string, WorldEntity>,
): Map<string, WorldEntity> {
  const copy = new Map<string, WorldEntity>();
  for (const [sessionId, entity] of source) {
    copy.set(sessionId, cloneWorldEntity(sessionId, entity));
  }
  return copy;
}

/**
 * Persistent client-side reproduction of the authoritative world.
 *
 * The same `stepWorld()` used by `MyRoom` advances every player and runs one
 * shared collision pass per tick, so the client never invents a parallel
 * collider or throws away remote displacement caused by a contact.
 *
 * Each patch is advanced from `lastTick + 1` through `state.tick`, reading the
 * real per-player command records from `state.commands`. A missing record (the
 * ring overwrote it, or a tick was skipped) is reported as a desync instead of
 * silently continuing: the caller must rebuild from the authoritative snapshot
 * with {@link resync} / {@link synchronize}.
 *
 * Player objects are persistent across normal patches. A join, leave, backward
 * tick or desync rebuilds the map and increments {@link generation}; consumers
 * bound to per-player instances (notably `SimReconciler`) must recreate their
 * bindings when that counter changes.
 */
export class WorldPrediction {
  /** Persistent simulation state, keyed by session id. */
  readonly entities = new Map<string, WorldEntity>();
  readonly dt: number;

  private rings = new Map<string, WorldCommandRingLike>();
  private restorePoint: Map<string, WorldEntity> | undefined;
  private predictedCommands = new Map<number, Map<string, MoveInputLike | null>>();
  /** Solid geometry of the selected map; defaults to the SAKURA layout. */
  private platforms: readonly Platform[] = PLATFORMS;
  /** Trampoline drums of the selected map; MUSICA-only. */
  private drums: readonly DrumDefinition[] = [];

  private _serverTick = 0;
  private _tick = 0;
  private _hasState = false;
  private _generation = 0;
  private _resyncCount = 0;
  private _desyncCount = 0;

  constructor(
    options: {
      dt?: number;
      platforms?: readonly Platform[];
      drums?: readonly DrumDefinition[];
    } = {},
  ) {
    this.dt = options.dt ?? 1 / TICK_RATE;
    this.platforms = options.platforms ?? PLATFORMS;
    this.drums = options.drums ?? [];
  }

  /** Select the solid geometry used by subsequent simulated ticks. */
  setPlatforms(platforms: readonly Platform[]): void {
    this.platforms = platforms;
  }

  /** Select the drums whose top surface bounces players during simulated ticks. */
  setDrums(drums: readonly DrumDefinition[]): void {
    this.drums = drums;
  }

  /** Last authoritative tick reproduced by this world. */
  get serverTick(): number {
    return this._serverTick;
  }

  /** Last tick currently represented by {@link entities} (may be predicted). */
  get tick(): number {
    return this._tick;
  }

  /** Alias used by callers that only reason about the authoritative timeline. */
  get lastTick(): number {
    return this._serverTick;
  }

  /** Increments on every full rebuild (join, leave, backward tick, desync). */
  get generation(): number {
    return this._generation;
  }

  /** Number of hard rebuilds performed. */
  get resyncCount(): number {
    return this._resyncCount;
  }

  /** Number of missing/invalid command records observed. */
  get desyncCount(): number {
    return this._desyncCount;
  }

  get hasState(): boolean {
    return this._hasState;
  }

  /** Read-only view of the persistent world. */
  get players(): ReadonlyMap<string, WorldEntity> {
    return this.entities;
  }

  get(sessionId: string): WorldEntity | undefined {
    return this.entities.get(sessionId);
  }

  /**
   * Advance the world to `snapshot.tick`, replaying every intermediate tick
   * from the authoritative command rings.
   *
   * - A join/leave (roster change) rebuilds from the snapshot.
   * - A desync rebuilds from the snapshot instead of replaying incomplete
   *   history.
   * - A backward tick is treated as an impossible jump and rebuilt.
   */
  synchronize(snapshot: WorldSnapshot): WorldSyncResult {
    const data = readSnapshot(snapshot);
    const fromTick = this._serverTick;

    if (!this._hasState) {
      return this.resyncSnapshot(data, true, false, fromTick);
    }

    const rosterChanged = !sameRoster(data.players, this.entities);
    if (rosterChanged || data.tick < this._serverTick) {
      return this.resyncSnapshot(data, rosterChanged, false, fromTick);
    }

    if (data.tick === this._serverTick) {
      this.rings = new Map(data.commands);
      return {
        status: "noop",
        fromTick,
        toTick: data.tick,
        appliedTicks: 0,
        resynced: false,
        rosterChanged: false,
      };
    }

    const outcome = this.replay(data);
    if (outcome.error) {
      // `resyncSnapshot` records the desync; counting here too would double it.
      return this.resyncSnapshot(data, false, true, fromTick, outcome.error);
    }

    return {
      status: "advanced",
      fromTick,
      toTick: data.tick,
      appliedTicks: outcome.appliedTicks,
      resynced: false,
      rosterChanged: false,
    };
  }

  /**
   * Replay authoritative history without a fallback. On a missing record the
   * world is left untouched and a `desync` result is returned; the caller is
   * expected to request a full resync. This is the strict building block used
   * by tests and by {@link synchronize}.
   */
  advance(snapshot: WorldSnapshot): WorldSyncResult {
    const data = readSnapshot(snapshot);
    const fromTick = this._serverTick;

    if (!this._hasState) {
      return this.resyncSnapshot(data, true, false, fromTick);
    }

    const rosterChanged = !sameRoster(data.players, this.entities);
    if (rosterChanged || data.tick < this._serverTick) {
      this._desyncCount++;
      const error = new CommandHistoryDesyncError(
        data.tick < this._serverTick ? data.tick + 1 : fromTick + 1,
        data.tick < this._serverTick ? this._serverTick : undefined,
      );
      return {
        status: "desync",
        fromTick,
        toTick: data.tick,
        appliedTicks: 0,
        resynced: false,
        rosterChanged,
        error,
      };
    }

    if (data.tick === this._serverTick) {
      this.rings = new Map(data.commands);
      return {
        status: "noop",
        fromTick,
        toTick: data.tick,
        appliedTicks: 0,
        resynced: false,
        rosterChanged: false,
      };
    }

    const outcome = this.replay(data);
    if (outcome.error) {
      this._desyncCount++;
      return {
        status: "desync",
        fromTick,
        toTick: data.tick,
        appliedTicks: 0,
        resynced: false,
        rosterChanged: false,
        error: outcome.error,
      };
    }

    return {
      status: "advanced",
      fromTick,
      toTick: data.tick,
      appliedTicks: outcome.appliedTicks,
      resynced: false,
      rosterChanged: false,
    };
  }

  /**
   * Hard rebuild from the authoritative snapshot. This is the "full resync"
   * path: no old command history is reused, and every entity is a fresh plain
   * object so stale references from a previous roster cannot leak.
   */
  resync(snapshot: WorldSnapshot): WorldSyncResult {
    return this.resyncSnapshot(
      readSnapshot(snapshot),
      true,
      false,
      this._serverTick,
    );
  }

  /**
   * Advance the persistent world by one predicted tick on top of the last
   * authoritative state. Commands omitted for a session are idle commands.
   *
   * The first predicted tick stores a restore point. When the next authoritative
   * patch arrives, {@link synchronize} rewinds there, replays the real command
   * history, and re-applies only the predicted ticks that are still in the
   * future. Nothing that the server has already resolved is kept twice.
   */
  simulatePredictedTick(
    commands: ReadonlyMap<string, MoveInputLike | null>,
  ): void {
    if (!this._hasState) {
      throw new Error("WorldPrediction has no authoritative state to predict from");
    }

    if (this._tick === this._serverTick && !this.restorePoint) {
      this.restorePoint = cloneEntityMap(this.entities);
    }

    const nextTick = this._tick + 1;
    this.applyTick(this.entities, commands);
    this._tick = nextTick;
    this.predictedCommands.set(nextTick, new Map(commands));
  }

  /** Drop predicted ticks and return to the last authoritative state. */
  rollbackPrediction(): void {
    if (!this.restorePoint) return;
    this.entities.clear();
    for (const [sessionId, entity] of this.restorePoint) {
      this.entities.set(sessionId, entity);
    }
    this.restorePoint = undefined;
    this.predictedCommands.clear();
    this._tick = this._serverTick;
  }

  /**
   * Real command applied to `sessionId` at `tick`, or `undefined` when that
   * tick is not retained. `null` is a valid idle command.
   */
  commandAt(
    sessionId: string,
    tick: number,
  ): MoveInputLike | null | undefined {
    const ring = this.rings.get(sessionId);
    if (!ring || ring.slots.length === 0) return undefined;
    const record = ring.slots[tick % ring.slots.length];
    if (!record || record.tick !== tick) return undefined;
    if (record.idle) return null;
    return {
      moveX: record.moveX ?? 0,
      jump: record.jump ?? false,
      dash: record.dash ?? false,
    };
  }

  /** Latest real command known for a session (repeatable remote prediction). */
  lastCommand(sessionId: string): MoveInputLike | null {
    const ring = this.rings.get(sessionId);
    if (!ring) return null;

    let latest: WorldCommandRecordLike | undefined;
    for (let index = 0; index < ring.slots.length; index++) {
      const record = ring.slots[index];
      if (!record || record.tick === 0) continue;
      if (!latest || record.tick > latest.tick) latest = record;
    }
    if (!latest) return null;
    if (latest.idle) return null;
    return {
      moveX: latest.moveX ?? 0,
      jump: latest.jump ?? false,
      dash: latest.dash ?? false,
    };
  }

  /**
   * Map a local input seq to the authoritative tick where it was applied.
   * If the server has not applied the seq yet, project forward from the newest
   * retained record. Used to look up the matching remote commands during a
   * rollback replay.
   */
  tickForLocalSeq(sessionId: string, seq: number): number {
    const ring = this.rings.get(sessionId);
    if (!ring) return this._serverTick;

    let exact: number | undefined;
    let newestTick = -1;
    let newestSeq = 0;
    for (let index = 0; index < ring.slots.length; index++) {
      const record = ring.slots[index];
      if (!record || record.tick === 0) continue;
      if (record.clientSeq === seq && record.tick > (exact ?? -1)) {
        exact = record.tick;
      }
      if (record.tick > newestTick) {
        newestTick = record.tick;
        newestSeq = record.clientSeq ?? 0;
      }
    }

    if (exact !== undefined) return exact;
    if (newestTick >= 0) {
      return newestTick + Math.max(0, seq - newestSeq);
    }
    return this._serverTick + Math.max(0, seq);
  }

  private replay(data: SnapshotData): ReplayOutcome {
    const fromTick = this._serverTick;
    const toTick = data.tick;

    if (toTick < fromTick) {
      return {
        appliedTicks: 0,
        error: new CommandHistoryDesyncError(toTick + 1, fromTick),
      };
    }

    const commandMap = new Map(data.commands);
    const recordsByPlayer: Array<
      readonly [string, WorldCommandRecordLike[]]
    > = [];

    for (const [sessionId] of data.players) {
      const ring = commandMap.get(sessionId);
      if (!ring) {
        return {
          appliedTicks: 0,
          error: new CommandHistoryDesyncError(fromTick + 1, undefined),
        };
      }

      try {
        recordsByPlayer.push([
          sessionId,
          recoverCommandRecords<WorldCommandRecordLike>(
            ring as CommandRingLike,
            fromTick,
            toTick,
          ),
        ]);
      } catch (error) {
        return {
          appliedTicks: 0,
          error:
            error instanceof CommandHistoryDesyncError
              ? error
              : new CommandHistoryDesyncError(fromTick + 1, undefined),
        };
      }
    }

    // Validation passed: only now may the world be mutated.
    const rollingBack = this._tick > this._serverTick && !!this.restorePoint;
    const target = rollingBack
      ? cloneEntityMap(this.restorePoint!)
      : this.entities;

    for (let index = 0; index < toTick - fromTick; index++) {
      const commands = new Map<string, MoveInputLike | null>();
      for (const [sessionId, records] of recordsByPlayer) {
        const record = records[index];
        commands.set(
          sessionId,
          record.idle
            ? null
            : {
                moveX: record.moveX ?? 0,
                jump: record.jump ?? false,
                dash: record.dash ?? false,
              },
        );
      }
      this.applyTick(target, commands);
    }

    if (rollingBack) {
      this.entities.clear();
      for (const [sessionId, entity] of target) {
        this.entities.set(sessionId, entity);
      }
    }

    this.restorePoint = undefined;
    this.rings = commandMap;
    this._serverTick = toTick;
    this._tick = toTick;

    // Re-apply local predicted ticks that are still ahead of the new truth.
    const future = [...this.predictedCommands.entries()]
      .filter(([tick]) => tick > toTick)
      .sort(([a], [b]) => a - b);
    this.predictedCommands.clear();

    let expected = toTick + 1;
    for (const [tick, commands] of future) {
      if (tick !== expected) break;
      this.simulatePredictedTick(commands);
      expected++;
    }

    return { appliedTicks: toTick - fromTick };
  }

  private resyncSnapshot(
    data: SnapshotData,
    rosterChanged: boolean,
    countDesync: boolean,
    fromTick: number,
    error?: CommandHistoryDesyncError,
  ): WorldSyncResult {
    this.entities.clear();
    for (const [sessionId, player] of data.players) {
      this.entities.set(sessionId, cloneWorldEntity(sessionId, player));
    }

    this.rings = new Map(data.commands);
    this.restorePoint = undefined;
    this.predictedCommands.clear();
    this._serverTick = data.tick;
    this._tick = data.tick;
    this._hasState = true;
    this._generation++;
    this._resyncCount++;
    if (countDesync) this._desyncCount++;

    return {
      status: "resynced",
      fromTick,
      toTick: data.tick,
      appliedTicks: 0,
      resynced: true,
      rosterChanged,
      error,
    };
  }

  private applyTick(
    target: ReadonlyMap<string, WorldEntity>,
    commands: ReadonlyMap<string, MoveInputLike | null>,
  ): void {
    const entries = [];
    for (const [sessionId, entity] of target) {
      entries.push({
        id: sessionId,
        entity,
        input: commands.get(sessionId) ?? null,
      });
    }
    stepWorld(entries, this.dt, this.platforms, this.drums);
  }
}
