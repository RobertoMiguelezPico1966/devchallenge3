import assert from "assert";

import { COMMAND_WINDOW } from "../src/rooms/schema/MyRoomState.js";
import { CommandHistoryDesyncError } from "../src/shared/commandHistory.js";
import {
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  PLAYER_SPEED,
  PLATFORMS,
  TICK_RATE,
  type Platform,
} from "../src/shared/constants.js";
import {
  DASH_DURATION_TICKS,
  DASH_SPEED_MULTIPLIER,
} from "../src/shared/dash.js";
import { resolvePlayerCollisions, stepEntity } from "../src/shared/movement.js";
import {
  WorldPrediction,
  type WorldSnapshot,
} from "../src/shared/worldPrediction.js";
import {
  cloneWorldEntity,
  stepWorld,
  type WorldEntity,
} from "../src/shared/worldStep.js";
import { SharedWorldSimulation } from "../src/client/net/worldSimulation.js";
import {
  MAP_IDS,
  getPlatformsForMap,
} from "../src/shared/maps.js";
import {
  NINJA_ABILITIES,
  getNinjaAbilities,
} from "../src/shared/ninja.js";

const DT = 1 / TICK_RATE;

type MoveX = -1 | 0 | 1;

interface ScriptCommand {
  moveX: MoveX;
  jump: boolean;
  /** One-shot dash request. */
  dash?: boolean;
  /** Client seq, only used by the seq <-> tick mapping tests. */
  seq?: number;
}

interface RecordedCommand {
  tick: number;
  clientSeq: number;
  idle: boolean;
  moveX: number;
  jump: boolean;
  dash?: boolean;
}

interface ServerRing {
  head: number;
  slots: Array<RecordedCommand | undefined>;
}

/**
 * Minimal authoritative server used by the tests. It reproduces `MyRoom.step`
 * exactly:
 *
 *   1. iterate players in map/insertion order and call `stepEntity()` once,
 *   2. sort those entries by session id and call `resolvePlayerCollisions()`
 *      exactly once over the complete set,
 *   3. publish the command that was applied to every player for that tick.
 */
class ServerWorld {
  tick = 0;
  readonly players = new Map<string, WorldEntity>();
  readonly rings = new Map<string, ServerRing>();
  readonly stepOrder: string[] = [];
  /** Solid geometry the authoritative room simulates against. */
  readonly platforms: readonly Platform[];

  constructor(
    initial: Array<[string, Partial<WorldEntity>]>,
    platforms: readonly Platform[] = PLATFORMS,
  ) {
    this.platforms = platforms;
    for (const [id, overrides] of initial) {
      this.add(id, overrides);
    }
  }

  add(id: string, overrides: Partial<WorldEntity> = {}): WorldEntity {
    const y = overrides.y ?? 648;
    const player: WorldEntity = {
      id,
      x: overrides.x ?? 600,
      y,
      prevY: overrides.prevY ?? y,
      vx: overrides.vx ?? 0,
      vy: overrides.vy ?? 0,
      grounded: overrides.grounded ?? true,
      jumpHeld: overrides.jumpHeld ?? false,
      stompCooldown: overrides.stompCooldown ?? 0,
      ninja: overrides.ninja,
      moveSpeed: overrides.moveSpeed,
      jumpVelocity: overrides.jumpVelocity,
      knockbackTaken: overrides.knockbackTaken,
      facing: overrides.facing ?? 1,
      dashTicks: overrides.dashTicks ?? 0,
      dashCooldownTicks: overrides.dashCooldownTicks ?? 0,
    };
    this.players.set(id, player);
    this.rings.set(id, {
      head: 0,
      slots: Array.from({ length: COMMAND_WINDOW }, () => ({
        tick: 0,
        clientSeq: 0,
        idle: true,
        moveX: 0,
        jump: false,
      })),
    });
    return player;
  }

  remove(id: string): void {
    this.players.delete(id);
    this.rings.delete(id);
  }

  /** Remove one history slot so the client is forced to detect a gap. */
  corrupt(id: string, tick: number): void {
    const ring = this.rings.get(id);
    assert.ok(ring, `no ring for ${id}`);
    ring.slots[tick % COMMAND_WINDOW] = undefined;
  }

  step(commands: Record<string, ScriptCommand | null> = {}): void {
    this.tick++;

    const entries: Array<[string, WorldEntity]> = [];
    for (const [id, player] of this.players) {
      const command = commands[id] ?? null;
      const ring = this.rings.get(id);
      assert.ok(ring, `no ring for ${id}`);

      const record = ring.slots[this.tick % COMMAND_WINDOW]!;
      record.tick = this.tick;
      record.clientSeq = command?.seq ?? 0;
      record.idle = command === null;
      record.moveX = command?.moveX ?? 0;
      record.jump = command?.jump ?? false;
      record.dash = command?.dash ?? false;
      ring.head = this.tick;

      this.stepOrder.push(id);

      const previousJumpHeld = player.jumpHeld;
      stepEntity(
        player,
        command ?? { moveX: 0, jump: false, dash: false },
        DT,
        this.platforms,
      );
      if (!command) player.jumpHeld = previousJumpHeld;

      entries.push([id, player]);
    }

    const sorted = entries
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, player]) => player);
    resolvePlayerCollisions(sorted, DT);
  }

  snapshot(): WorldSnapshot {
    return {
      tick: this.tick,
      players: [...this.players].map(
        ([id, player]) => [id, cloneWorldEntity(id, player)] as const,
      ),
      commands: [...this.rings].map(
        ([id, ring]) =>
          [
            id,
            {
              slots: ring.slots.map((record) =>
                record ? { ...record } : undefined,
              ),
            },
          ] as const,
      ),
    };
  }
}

function entities(
  map: ReadonlyMap<string, WorldEntity>,
): Record<string, WorldEntity> {
  return Object.fromEntries(
    [...map].map(([id, entity]) => [id, { ...entity }]),
  );
}

function assertSameWorld(
  prediction: WorldPrediction,
  server: ServerWorld,
  message?: string,
): void {
  assert.deepStrictEqual(
    entities(prediction.players),
    entities(server.players),
    message,
  );
}

function sync(world: WorldPrediction, server: ServerWorld) {
  return world.synchronize(server.snapshot());
}

describe("WorldPrediction shared predictive simulation", () => {
  it("advances every player inside one persistent simulation", () => {
    const server = new ServerWorld([
      ["p1", { x: 400 }],
      ["p2", { x: 900 }],
      ["p3", { x: 1400 }],
    ]);
    const world = new WorldPrediction();

    assert.strictEqual(sync(world, server).status, "resynced");

    const refs = new Map(world.entities);
    const commands = {
      p1: { moveX: 1, jump: false } as ScriptCommand,
      p2: { moveX: -1, jump: false } as ScriptCommand,
      p3: { moveX: 0, jump: false } as ScriptCommand,
    };

    for (let tick = 0; tick < 12; tick++) {
      server.step(commands);
      const result = sync(world, server);
      assert.strictEqual(result.status, "advanced");
      assert.strictEqual(result.appliedTicks, 1);
    }

    assert.strictEqual(world.entities.size, 3);
    for (const [id, reference] of refs) {
      assert.strictEqual(
        world.get(id),
        reference,
        "a normal patch must mutate the persistent entity, not replace it",
      );
    }
    assertSameWorld(world, server);
  });

  it("replays the room's map geometry instead of the SAKURA default", () => {
    const platforms = getPlatformsForMap(MAP_IDS.TEMPLOS);
    const server = new ServerWorld(
      [["p1", { x: 1000, y: 120, grounded: false }]],
      platforms,
    );
    const world = new WorldPrediction({ platforms });

    assert.strictEqual(sync(world, server).status, "resynced");

    for (let tick = 0; tick < 180; tick++) {
      server.step({ p1: { moveX: 0, jump: false } });
      const result = sync(world, server);
      assert.strictEqual(result.status, "advanced");
      assert.strictEqual(result.appliedTicks, 1);
    }

    const authoritative = server.players.get("p1")!;
    const predicted = world.get("p1")!;
    // TEMPLOS has a central pagoda roof at y=382 that SAKURA does not have.
    assert.strictEqual(authoritative.y, 358, "the server lands on TEMPLOS");
    assert.strictEqual(predicted.y, authoritative.y);
    assert.strictEqual(predicted.grounded, true);

    // The exact same drop over a gap between SAKURA branches reaches the floor.
    const sakura = new ServerWorld([
      ["p1", { x: 580, y: 120, grounded: false }],
    ]);
    for (let tick = 0; tick < 180; tick++) {
      sakura.step({ p1: { moveX: 0, jump: false } });
    }
    assert.strictEqual(
      sakura.players.get("p1")!.y,
      648,
      "SAKURA has no branch under x=580",
    );
  });

  it("collisions modify both the local and the remote player", () => {
    const server = new ServerWorld([
      ["a", { x: 500, y: 648 }],
      ["b", { x: 534, y: 648 }],
    ]);
    const world = new WorldPrediction();
    sync(world, server);

    const initialB = server.players.get("b")!.x;

    for (let tick = 0; tick < 60; tick++) {
      server.step({ a: { moveX: 1, jump: false }, b: null });
      sync(world, server);
    }

    const predictedA = world.get("a")!;
    const predictedB = world.get("b")!;
    assert.ok(
      predictedB.x > initialB,
      "the collided remote must keep the displacement produced by the shared solver",
    );
    assert.ok(
      Math.abs(predictedA.x - predictedB.x) >=
        PLAYER_HALF_WIDTH * 2 - 0.001,
      "players must not overlap after the shared collision pass",
    );
    assertSameWorld(world, server);
  });

  it("keeps remote position changes across ticks", () => {
    const server = new ServerWorld([["remote", { x: 300 }]]);
    const world = new WorldPrediction();
    sync(world, server);

    const reference = world.get("remote");
    assert.ok(reference);

    let previousX = reference.x;
    for (let tick = 0; tick < 15; tick++) {
      server.step({ remote: { moveX: 1, jump: false } });
      sync(world, server);

      assert.strictEqual(
        world.get("remote"),
        reference,
        "the remote entity must persist between patches",
      );
      assert.ok(
        reference.x > previousX,
        "each authoritative remote step must survive the next patch",
      );
      previousX = reference.x;
    }

    assertSameWorld(world, server);
  });

  it("uses the same simulation order as MyRoom", () => {
    const base: WorldEntity[] = [
      // Deliberately unsorted insertion order, with overlaps on the first tick.
      {
        id: "zeta",
        x: 600,
        y: 648,
        prevY: 648,
        vx: 0,
        vy: 0,
        grounded: true,
        jumpHeld: false,
        stompCooldown: 0,
      },
      {
        id: "alpha",
        x: 612,
        y: 648,
        prevY: 648,
        vx: 0,
        vy: 0,
        grounded: true,
        jumpHeld: false,
        stompCooldown: 0,
      },
      {
        id: "mike",
        x: 624,
        y: 648,
        prevY: 648,
        vx: 0,
        vy: 0,
        grounded: true,
        jumpHeld: false,
        stompCooldown: 0,
      },
    ];
    const commands: Record<string, ScriptCommand | null> = {
      zeta: { moveX: 1, jump: false },
      alpha: null,
      mike: { moveX: -1, jump: false },
    };

    // Manual MyRoom order: step in insertion order, then one sorted collision pass.
    const manual = base.map((player) => cloneWorldEntity(player.id, player));
    for (const player of manual) {
      const command = commands[player.id] ?? null;
      const previousJumpHeld = player.jumpHeld;
      stepEntity(player, command ?? { moveX: 0, jump: false }, DT);
      if (!command) player.jumpHeld = previousJumpHeld;
    }
    resolvePlayerCollisions(
      [...manual].sort((a, b) => a.id.localeCompare(b.id)),
      DT,
    );

    // Shared step receives the entries in the opposite order on purpose.
    const shared = base.map((player) => cloneWorldEntity(player.id, player));
    stepWorld(
      [...shared]
        .reverse()
        .map((entity) => ({
          id: entity.id,
          entity,
          input: commands[entity.id] ?? null,
        })),
      DT,
    );

    assert.deepStrictEqual(shared, manual);

    const server = new ServerWorld(
      base.map((player) => [player.id, { ...player }]),
    );
    const world = new WorldPrediction();
    sync(world, server);
    for (let tick = 0; tick < 20; tick++) {
      server.step(commands);
      sync(world, server);
    }
    assertSameWorld(world, server);
  });

  it("replays every intermediate tick received in one patch", () => {
    const server = new ServerWorld([
      ["a", { x: 400 }],
      ["b", { x: 1000 }],
    ]);
    const world = new WorldPrediction();
    sync(world, server);

    server.step({ a: { moveX: 1, jump: false }, b: { moveX: -1, jump: false } });
    server.step({ a: { moveX: 1, jump: true }, b: { moveX: 0, jump: false } });
    server.step({ a: { moveX: 0, jump: false }, b: { moveX: 1, jump: false } });
    server.step({ a: { moveX: -1, jump: false }, b: { moveX: 1, jump: true } });
    server.step({ a: { moveX: -1, jump: false }, b: { moveX: 0, jump: false } });

    const result = sync(world, server);
    assert.strictEqual(result.status, "advanced");
    assert.strictEqual(result.appliedTicks, 5);
    assert.strictEqual(result.fromTick, 0);
    assert.strictEqual(result.toTick, 5);
    assertSameWorld(world, server);
  });

  it("applies remote commands on their exact tick", () => {
    const server = new ServerWorld([["remote", { x: 700 }]]);
    const world = new WorldPrediction();
    sync(world, server);

    const script: ScriptCommand[] = [
      { moveX: 1, jump: false },
      { moveX: 1, jump: false },
      { moveX: 0, jump: false },
      { moveX: -1, jump: false },
      { moveX: -1, jump: false },
      { moveX: 0, jump: true },
      { moveX: 1, jump: false },
      { moveX: 0, jump: false },
    ];

    for (const command of script) {
      server.step({ remote: command });
      sync(world, server);

      const record = world.commandAt("remote", server.tick);
      assert.ok(record, `missing remote command for tick ${server.tick}`);
      assert.strictEqual(record.moveX, command.moveX);
      assert.strictEqual(record.jump, command.jump);
      assertSameWorld(world, server);
    }
  });

  it("incorporates a remote direction change from history", () => {
    const server = new ServerWorld([["remote", { x: 700 }]]);
    const world = new WorldPrediction();
    sync(world, server);

    for (let tick = 0; tick < 10; tick++) {
      server.step({ remote: { moveX: 1, jump: false } });
    }
    for (let tick = 0; tick < 10; tick++) {
      server.step({ remote: { moveX: -1, jump: false } });
    }

    const result = sync(world, server);
    assert.strictEqual(result.appliedTicks, 20);

    // The two halves really had opposite commands in the ring.
    assert.strictEqual(world.commandAt("remote", 5)?.moveX, 1);
    assert.strictEqual(world.commandAt("remote", 15)?.moveX, -1);

    // A "latest command for every replayed tick" shortcut would move far left
    // and disagree with the authoritative server.
    assertSameWorld(world, server);
  });

  it("incorporates a remote jump when its authoritative command arrives", () => {
    const groundY = 648;
    const server = new ServerWorld([["remote", { x: 700, y: groundY }]]);
    const world = new WorldPrediction();
    sync(world, server);

    for (let tick = 0; tick < 4; tick++) {
      server.step({ remote: { moveX: 0, jump: false } });
    }
    sync(world, server);
    assert.strictEqual(world.get("remote")!.y, groundY);

    server.step({ remote: { moveX: 0, jump: true } });
    for (let tick = 0; tick < 5; tick++) {
      server.step({ remote: { moveX: 0, jump: false } });
    }

    const result = sync(world, server);
    assert.strictEqual(result.appliedTicks, 6);
    assert.ok(
      world.get("remote")!.y < groundY,
      "the remote must leave the floor on the authoritative jump tick",
    );
    assertSameWorld(world, server);
  });

  it("detects a missing record as a desync", () => {
    const server = new ServerWorld([["p", { x: 600 }]]);
    const world = new WorldPrediction();
    sync(world, server);

    for (let tick = 0; tick < 6; tick++) {
      server.step({ p: { moveX: 1, jump: false } });
    }
    server.corrupt("p", 3);

    const before = entities(world.players);
    const generation = world.generation;
    const strict = world.advance(server.snapshot());

    assert.strictEqual(strict.status, "desync");
    assert.ok(strict.error instanceof CommandHistoryDesyncError);
    assert.strictEqual(strict.error.missingTick, 3);
    assert.strictEqual(world.desyncCount, 1);
    assert.strictEqual(world.generation, generation);
    assert.deepStrictEqual(
      entities(world.players),
      before,
      "strict advance must not mutate the world on a desync",
    );

    const repaired = sync(world, server);
    assert.strictEqual(repaired.status, "resynced");
    assert.strictEqual(repaired.resynced, true);
    assert.ok(repaired.error instanceof CommandHistoryDesyncError);
    assert.strictEqual(repaired.error.missingTick, 3);
    assert.strictEqual(world.desyncCount, 2);
    assert.ok(world.generation > generation);
    assertSameWorld(world, server);
  });

  it("resync reconstructs the complete world without incomplete history", () => {
    const server = new ServerWorld([
      ["a", { x: 400 }],
      ["b", { x: 900 }],
    ]);
    const world = new WorldPrediction();
    sync(world, server);

    for (let tick = 0; tick < 8; tick++) {
      server.step({
        a: { moveX: tick < 4 ? 1 : -1, jump: tick === 5 },
        b: { moveX: tick < 4 ? -1 : 1, jump: tick === 2 },
      });
    }
    for (let tick = 1; tick <= 8; tick++) {
      server.corrupt("a", tick);
      server.corrupt("b", tick);
    }

    const generation = world.generation;
    const snapshot = server.snapshot();
    const result = world.resync(snapshot);

    assert.strictEqual(result.status, "resynced");
    assert.strictEqual(result.appliedTicks, 0);
    assert.strictEqual(result.resynced, true);
    assert.ok(world.generation > generation);
    assertSameWorld(world, server);

    // The broken records were not kept as a usable history.
    assert.strictEqual(world.commandAt("a", 8), undefined);

    // Future, complete records are applied from the rebuilt tick.
    server.step({ a: { moveX: 1, jump: false }, b: null });
    server.step({ a: { moveX: 1, jump: false }, b: { moveX: -1, jump: false } });
    const next = sync(world, server);
    assert.strictEqual(next.status, "advanced");
    assert.strictEqual(next.appliedTicks, 2);
    assertSameWorld(world, server);
  });

  it("rebuilds the world on joins and leaves without stale references", () => {
    const server = new ServerWorld([
      ["p1", { x: 400 }],
      ["p2", { x: 800 }],
    ]);
    const world = new WorldPrediction();
    sync(world, server);

    const oldP1 = world.get("p1");
    const oldP2 = world.get("p2");
    const generation = world.generation;

    server.remove("p2");
    server.add("p3", { x: 1200 });
    const left = sync(world, server);

    assert.strictEqual(left.status, "resynced");
    assert.strictEqual(left.resynced, true);
    assert.strictEqual(left.rosterChanged, true);
    assert.ok(world.generation > generation);
    assert.strictEqual(world.get("p2"), undefined);
    assert.notStrictEqual(
      world.get("p1"),
      oldP1,
      "a roster rebuild must not keep an entity from the old generation",
    );
    assert.notStrictEqual(world.get("p1"), oldP2);
    assert.ok(world.get("p3"));
    assertSameWorld(world, server);

    server.add("p4", { x: 1500 });
    const joined = sync(world, server);
    assert.strictEqual(joined.rosterChanged, true);
    assert.strictEqual(joined.resynced, true);
    assert.ok(world.get("p4"));
    assertSameWorld(world, server);

    server.remove("p1");
    const lastLeave = sync(world, server);
    assert.strictEqual(lastLeave.rosterChanged, true);
    assert.strictEqual(lastLeave.resynced, true);
    assert.strictEqual(world.get("p1"), undefined);
    assertSameWorld(world, server);
  });

  it("replicates ninja abilities and predicts with per-color stats", () => {
    const server = new ServerWorld([
      [
        "blue",
        {
          x: 400,
          ninja: "blue",
          ...NINJA_ABILITIES.blue,
        },
      ],
      [
        "red",
        {
          x: 1400,
          ninja: "red",
          ...NINJA_ABILITIES.red,
        },
      ],
      [
        "base",
        {
          x: 900,
          ...getNinjaAbilities(undefined),
        },
      ],
    ]);
    const world = new WorldPrediction();
    sync(world, server);

    const startBlueX = 400;
    const startBaseX = 900;

    for (let tick = 0; tick < 12; tick++) {
      server.step({
        blue: { moveX: 1, jump: false },
        red: { moveX: 0, jump: tick === 0 },
        base: { moveX: 1, jump: false },
      });
      const result = sync(world, server);
      assert.strictEqual(result.status, "advanced");
    }

    const predictedBlue = world.get("blue")!;
    const predictedRed = world.get("red")!;
    const predictedBase = world.get("base")!;

    assert.strictEqual(predictedBlue.ninja, "blue");
    assert.strictEqual(predictedBlue.moveSpeed, NINJA_ABILITIES.blue.moveSpeed);
    assert.strictEqual(
      predictedRed.jumpVelocity,
      NINJA_ABILITIES.red.jumpVelocity,
    );
    assert.strictEqual(
      predictedBase.knockbackTaken,
      getNinjaAbilities(undefined).knockbackTaken,
    );
    assert.strictEqual(
      predictedRed.facing,
      server.players.get("red")!.facing,
      "the predicted world must replicate the authoritative facing",
    );

    assert.ok(
      predictedBlue.x - startBlueX > predictedBase.x - startBaseX,
      "the predicted blue ninja must cover more ground than the base ninja",
    );
    assert.ok(
      predictedRed.y < 648,
      "the predicted red ninja must jump with its replicated jump velocity",
    );
    assertSameWorld(world, server);
  });

  it("predicts and replays a dash with the same timers and speed as the server", () => {
    const server = new ServerWorld([["runner", { x: 300 }]]);
    const world = new WorldPrediction();
    sync(world, server);

    const dashCommand = { moveX: 1 as MoveX, jump: false, dash: true };

    // A predicted activation uses the same shared step as the server.
    world.simulatePredictedTick(new Map([["runner", dashCommand]]));
    const predicted = world.get("runner")!;
    assert.strictEqual(predicted.dashTicks, DASH_DURATION_TICKS - 1);
    assert.strictEqual(predicted.dashCooldownTicks, 0);
    assert.strictEqual(predicted.vx, PLAYER_SPEED * DASH_SPEED_MULTIPLIER);

    // Drop the guess, let the server apply the same command, and reconcile.
    world.rollbackPrediction();
    server.step({ runner: dashCommand });
    const result = sync(world, server);
    assert.strictEqual(result.status, "advanced");

    const serverRunner = server.players.get("runner")!;
    assertSameWorld(world, server);
    assert.strictEqual(serverRunner.dashTicks, DASH_DURATION_TICKS - 1);
    assert.strictEqual(
      serverRunner.vx,
      PLAYER_SPEED * DASH_SPEED_MULTIPLIER,
    );

    // Replay the whole active window from the authoritative command rings.
    for (let tick = 1; tick < DASH_DURATION_TICKS; tick++) {
      server.step({ runner: { moveX: 1, jump: false } });
      assert.strictEqual(sync(world, server).status, "advanced");
      assertSameWorld(world, server);
    }

    assert.strictEqual(serverRunner.dashTicks, 0);

    // Cooldown start and decrement are replayed identically too.
    for (let tick = 0; tick < 5; tick++) {
      server.step({ runner: { moveX: 1, jump: false } });
      assert.strictEqual(sync(world, server).status, "advanced");
      assertSameWorld(world, server);
    }
    assert.strictEqual(
      world.get("runner")!.dashCooldownTicks,
      serverRunner.dashCooldownTicks,
    );
  });

  it("keeps client seq separate from the global server tick", () => {
    const server = new ServerWorld([["p", { x: 600 }]]);
    const world = new WorldPrediction();
    sync(world, server);

    server.step({ p: { moveX: 1, jump: false, seq: 1 } });
    sync(world, server);
    const firstTick = server.tick;
    assert.strictEqual(world.tickForLocalSeq("p", 1), firstTick);

    // Server idle ticks advance the global timeline but not the client seq.
    server.step({});
    server.step({});
    sync(world, server);
    assert.strictEqual(world.tickForLocalSeq("p", 1), firstTick);
    assert.ok(server.tick > firstTick);

    server.step({ p: { moveX: 1, jump: false, seq: 2 } });
    const secondTick = server.tick;
    sync(world, server);
    assert.strictEqual(world.tickForLocalSeq("p", 2), secondTick);
    assert.notStrictEqual(secondTick, 2);
  });
});

describe("SharedWorldSimulation controller lifecycle", () => {
  function player(id: string) {
    return {
      x: id.charCodeAt(0) * 10,
      y: 648,
      prevY: 648,
      vx: 0,
      vy: 0,
      grounded: true,
      jumpHeld: false,
      stompCooldown: 0,
    };
  }

  function makeRoom(sessionId: string) {
    const state: any = {
      tick: 0,
      players: new Map<string, any>([[sessionId, player(sessionId)]]),
      commands: new Map(),
    };
    const listeners: Array<(next: any) => void> = [];
    const room = {
      sessionId,
      state,
      onStateChange(callback: (next: any) => void) {
        listeners.push(callback);
        return {
          remove() {
            const index = listeners.indexOf(callback);
            if (index >= 0) listeners.splice(index, 1);
          },
        };
      },
      emitState() {
        for (const listener of [...listeners]) listener(state);
      },
    };
    return { room, state };
  }

  it("recreates the SimReconciler on roster changes and disposes the old one", () => {
    const { room, state } = makeRoom("a");
    const sims: any[] = [];
    const predict = {
      sim(options: any) {
        // Emulate SimReconciler's auto-binding of decoded schema entries.
        options.world.local = { ...options.world.local };
        const sim = {
          world: options.world,
          pendingCount: 0,
          disposed: false,
          dispose() {
            this.disposed = true;
          },
        };
        sims.push(sim);
        return sim;
      },
    };

    const simulation = new SharedWorldSimulation({
      room,
      input: {},
      predict,
      sessionId: "a",
    });
    simulation.start();

    assert.strictEqual(sims.length, 1);
    assert.strictEqual(sims[0].world.remotes.size, 0);

    state.tick = 1;
    state.players.set("b", player("b"));
    state.tick = 2;
    state.players.delete("a"); // leave happens after the local player joined
    state.players.set("a", player("a"));
    room.emitState();

    assert.strictEqual(sims.length, 2, "roster change must rebuild the sim");
    assert.strictEqual(sims[0].disposed, true, "old controller must be disposed");
    assert.strictEqual(sims[1].world.remotes.has("b"), true);
    assert.strictEqual(sims[1].world.remotes.has("c"), false);

    state.tick = 3;
    state.players.set("c", player("c"));
    room.emitState();

    assert.strictEqual(sims.length, 3, "each join must rebuild the sim");
    assert.strictEqual(sims[1].disposed, true);
    assert.deepStrictEqual(
      [...sims[2].world.remotes.keys()].sort(),
      ["b", "c"],
    );

    state.tick = 4;
    state.players.delete("b");
    room.emitState();

    assert.strictEqual(sims.length, 4, "each leave must rebuild the sim");
    assert.strictEqual(sims[2].disposed, true);
    assert.deepStrictEqual([...sims[3].world.remotes.keys()], ["c"]);

    simulation.dispose();
    assert.strictEqual(sims[3].disposed, true);
  });
});
