import assert from "assert";

import {
  GRAVITY,
  JUMP_VELOCITY,
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  PLAYER_SPEED,
  TICK_RATE,
  type Platform,
} from "../src/shared/constants.js";
import {
  DRUM_BOUNCE_VELOCITY,
  DRUM_TARGET_CLEARANCE,
  MUSICA_DRUMS,
  MUSICA_DRUM_TARGETS,
  drumBounceVelocityForJump,
  drumPlatformsForMap,
  drumsForMap,
  movementPlatformsForMap,
  type DrumDefinition,
} from "../src/shared/drums.js";
import { MAP_IDS, getPlatformsForMap } from "../src/shared/maps.js";
import {
  stepEntity,
  type EntityState,
  type MoveInputLike,
} from "../src/shared/movement.js";
import { getNinjaAbilities } from "../src/shared/ninja.js";
import {
  SUPER_JUMP_HEIGHT_MULTIPLIER,
  SUPER_JUMP_VELOCITY_MULTIPLIER,
} from "../src/shared/superJump.js";
import { stepWorld } from "../src/shared/worldStep.js";

const DT = 1 / TICK_RATE;
const MUSICA_PLATFORMS = getPlatformsForMap(MAP_IDS.MUSICA);
const MUSICA_SOLIDS = movementPlatformsForMap(MAP_IDS.MUSICA);
const IDLE: MoveInputLike = { moveX: 0, jump: false, dash: false };

function makeEntity(overrides: Partial<EntityState> = {}): EntityState {
  return {
    x: 200,
    y: 648,
    vx: 0,
    vy: 0,
    grounded: true,
    jumpHeld: false,
    ...overrides,
  };
}

/** A player just above `drum`, already falling fast enough to land this tick. */
function makeFalling(
  drum: DrumDefinition,
  overrides: Partial<EntityState> = {},
): EntityState {
  return makeEntity({
    x: drum.x,
    y: drum.top - PLAYER_HALF_HEIGHT - 6,
    vx: 0,
    vy: 400,
    grounded: false,
    ...overrides,
  });
}

function platformTop(platform: Platform): number {
  return platform.y - platform.height / 2;
}

function platformBottom(platform: Platform): number {
  return platform.y + platform.height / 2;
}

function platformLeft(platform: Platform): number {
  return platform.x - platform.width / 2;
}

function platformRight(platform: Platform): number {
  return platform.x + platform.width / 2;
}

describe("MUSICA trampoline drums", () => {
  it("only exist in MUSICA", () => {
    assert.strictEqual(drumsForMap(MAP_IDS.MUSICA).length, MUSICA_DRUMS.length);
    for (const map of [MAP_IDS.TEMPLOS, MAP_IDS.SAKURA, MAP_IDS.MINA]) {
      assert.deepStrictEqual(
        drumsForMap(map),
        [],
        `${map} must not gain drums`,
      );
      assert.strictEqual(drumPlatformsForMap(map).length, 0);
      assert.deepStrictEqual(
        movementPlatformsForMap(map),
        getPlatformsForMap(map),
        `${map} movement geometry must stay untouched`,
      );
    }
  });

  it("keeps the MUSICA map geometry identical and only appends solids", () => {
    assert.strictEqual(getPlatformsForMap(MAP_IDS.MUSICA).length, 12);
    assert.strictEqual(
      MUSICA_SOLIDS.length,
      MUSICA_PLATFORMS.length + MUSICA_DRUMS.length,
    );
    assert.deepStrictEqual(
      MUSICA_SOLIDS.slice(0, MUSICA_PLATFORMS.length),
      MUSICA_PLATFORMS,
    );
    assert.deepStrictEqual(
      MUSICA_SOLIDS.slice(MUSICA_PLATFORMS.length),
      drumPlatformsForMap(MAP_IDS.MUSICA),
    );
  });

  it("places every drum in an open column and makes it reachable by a normal jump", () => {
    const jumpRise = (JUMP_VELOCITY * JUMP_VELOCITY) / (2 * GRAVITY);
    for (const drum of MUSICA_DRUMS) {
      // The body floats above a floor-standing ninja's head.
      const floorPlayerTop = 672 - PLAYER_HALF_HEIGHT * 2;
      assert.ok(
        drum.top + drum.height < floorPlayerTop,
        `${drum.id} must not block a ninja walking on the floor`,
      );

      // Reachable from floor or from some platform top by a normal jump.
      const reachableFromFloor = 672 - jumpRise < drum.top;
      const reachableFromPlatform = MUSICA_PLATFORMS.some((p) => {
        const top = platformTop(p);
        if (top <= drum.top) return false; // must jump up to it
        return top - jumpRise < drum.top;
      });
      assert.ok(
        reachableFromFloor || reachableFromPlatform,
        `${drum.id} must be reachable by a normal jump`,
      );

      // No solid platform sits anywhere above the drum in the player's column.
      const left = drum.x - PLAYER_HALF_WIDTH;
      const right = drum.x + PLAYER_HALF_WIDTH;
      for (const platform of MUSICA_PLATFORMS) {
        const overlapsX =
          right > platformLeft(platform) && left < platformRight(platform);
        const above = platformBottom(platform) < drum.top;
        assert.ok(
          !(overlapsX && above),
          `${drum.id} bounce would be blocked by a platform at y=${platform.y}`,
        );
      }
    }
  });

  it("has at least 5 drums spread across different horizontal zones", () => {
    assert.ok(MUSICA_DRUMS.length >= 5, "MUSICA must have at least 5 drums");
    const xs = MUSICA_DRUMS.map((d) => d.x).sort((a, b) => a - b);
    // Spread across the stage (not all clustered at extremes).
    assert.ok(xs[0] < 300, "a drum should cover the left zone");
    assert.ok(xs[xs.length - 1] > 1600, "a drum should cover the right zone");
    const middle = xs.filter((x) => x > 500 && x < 1400);
    assert.ok(middle.length >= 1, "at least one drum should be in the middle zone");
    // No two drums stacked on top of each other.
    for (let i = 1; i < xs.length; i++) {
      assert.ok(xs[i] - xs[i - 1] >= 60, "drums should not overlap horizontally");
    }
    // Height variety when geometry allows.
    const tops = new Set(MUSICA_DRUMS.map((d) => d.top));
    assert.ok(tops.size >= 2, "drums should use more than one height");
  });

  it("never overlaps a fixed spawn point or floor sushi", () => {
    for (const drum of MUSICA_DRUMS) {
      for (let index = 0; index < 8; index++) {
        const spawnX = 120 + (index % 8) * 200;
        assert.ok(
          Math.abs(spawnX - drum.x) >
            drum.width / 2 + PLAYER_HALF_WIDTH,
          `${drum.id} overlaps spawn ${spawnX}`,
        );
      }
      // Floor sushi rests on the floor top (672) and is 40 tall.
      assert.ok(
        drum.top + drum.height < 672 - 20,
        `${drum.id} would trap floor sushi inside its body`,
      );
    }
  });

  it("the bounce apex reaches every intended platform", () => {
    const rise = (DRUM_BOUNCE_VELOCITY * DRUM_BOUNCE_VELOCITY) / (2 * GRAVITY);
    for (const drum of MUSICA_DRUMS) {
      const targetIndex = MUSICA_DRUM_TARGETS[drum.id];
      assert.strictEqual(typeof targetIndex, "number");
      const target = MUSICA_PLATFORMS[targetIndex];
      assert.ok(target, `${drum.id} has a real target platform`);
      const apexFeet = drum.top - rise;
      assert.ok(
        apexFeet <= platformTop(target) - DRUM_TARGET_CLEARANCE,
        `${drum.id} cannot reach platform ${targetIndex}`,
      );
    }
  });

  it("launches a player that lands on the top surface", () => {
    for (const drum of MUSICA_DRUMS) {
      const player = makeFalling(drum);
      const bounce = stepEntity(player, IDLE, DT, MUSICA_SOLIDS, MUSICA_DRUMS);
      assert.ok(bounce, `${drum.id} did not activate`);
      assert.strictEqual(bounce.drum.id, drum.id);
      assert.strictEqual(bounce.velocity, DRUM_BOUNCE_VELOCITY);
      assert.strictEqual(player.y, drum.top - PLAYER_HALF_HEIGHT);
      assert.strictEqual(player.vy, -DRUM_BOUNCE_VELOCITY);
      assert.strictEqual(player.grounded, false);
      assert.strictEqual(player.drumContactId, drum.id);
    }
  });

  it("does not activate on a lateral contact", () => {
    for (const drum of MUSICA_DRUMS) {
      const player = makeEntity({
        x: drum.x - drum.width / 2 - PLAYER_HALF_WIDTH - 2,
        y: drum.top + drum.height / 2,
        vx: 0,
        vy: 0,
        grounded: false,
      });
      const bounce = stepEntity(
        player,
        { moveX: 1, jump: false },
        DT,
        MUSICA_SOLIDS,
        MUSICA_DRUMS,
      );
      assert.strictEqual(bounce, undefined, `${drum.id} bounced on a side hit`);
      assert.strictEqual(player.drumContactId, undefined);
      assert.strictEqual(player.vy >= 0, true);
    }
  });

  it("does not activate on an underside contact", () => {
    for (const drum of MUSICA_DRUMS) {
      const player = makeEntity({
        x: drum.x,
        y: drum.top + drum.height + PLAYER_HALF_HEIGHT + 4,
        vx: 0,
        vy: -400,
        grounded: false,
      });
      const bounce = stepEntity(player, IDLE, DT, MUSICA_SOLIDS, MUSICA_DRUMS);
      assert.strictEqual(bounce, undefined, `${drum.id} bounced on a head hit`);
      assert.strictEqual(player.drumContactId, undefined);
      assert.strictEqual(player.vy, 0);
      assert.strictEqual(
        player.y,
        drum.top + drum.height + PLAYER_HALF_HEIGHT,
      );
    }
  });

  it("activates once per contact and re-arms after leaving", () => {
    const drum = MUSICA_DRUMS[0];
    const player = makeFalling(drum);

    const first = stepEntity(player, IDLE, DT, MUSICA_SOLIDS, MUSICA_DRUMS);
    assert.ok(first);

    // Same contact on the next tick: still on the top, but the latch holds.
    player.y = drum.top - PLAYER_HALF_HEIGHT;
    player.prevY = player.y;
    player.vy = 0;
    player.grounded = true;
    const repeated = stepEntity(player, IDLE, DT, MUSICA_SOLIDS, MUSICA_DRUMS);
    assert.strictEqual(repeated, undefined);

    // Leave the drum: the latch is released, so a new landing activates again.
    player.y = drum.top - PLAYER_HALF_HEIGHT - 60;
    player.prevY = player.y;
    player.vy = -400;
    player.grounded = false;
    stepEntity(player, IDLE, DT, MUSICA_SOLIDS, MUSICA_DRUMS);
    assert.strictEqual(player.drumContactId, undefined);

    player.y = drum.top - PLAYER_HALF_HEIGHT - 6;
    player.prevY = player.y;
    player.vy = 400;
    player.grounded = false;
    const second = stepEntity(player, IDLE, DT, MUSICA_SOLIDS, MUSICA_DRUMS);
    assert.ok(second, "a second landing must activate the drum again");
    assert.strictEqual(second.drum.id, drum.id);
  });

  it("preserves horizontal velocity through the impulse", () => {
    const drum = MUSICA_DRUMS[0];
    const player = makeFalling(drum);
    const bounce = stepEntity(
      player,
      { moveX: 1, jump: false },
      DT,
      MUSICA_SOLIDS,
      MUSICA_DRUMS,
    );
    assert.ok(bounce);
    assert.strictEqual(player.vx, PLAYER_SPEED);
    assert.ok(player.vx > 0, "the drum must not zero horizontal speed");
  });

  it("keeps the red ninja and super-jump boosts", () => {
    const drum = MUSICA_DRUMS[0];
    const red = getNinjaAbilities("red");
    const redPlayer = makeFalling(drum, { ninja: "red" });
    const redBounce = stepEntity(
      redPlayer,
      IDLE,
      DT,
      MUSICA_SOLIDS,
      MUSICA_DRUMS,
    );
    assert.ok(redBounce);
    const redScale = Math.abs(red.jumpVelocity / JUMP_VELOCITY);
    assert.ok(redScale > 1);
    assert.ok(
      Math.abs(Math.abs(redPlayer.vy) - DRUM_BOUNCE_VELOCITY * redScale) < 1e-6,
    );

    const superVelocity = JUMP_VELOCITY * SUPER_JUMP_VELOCITY_MULTIPLIER;
    const superPlayer = makeFalling(drum, { jumpVelocity: superVelocity });
    const superBounce = stepEntity(
      superPlayer,
      IDLE,
      DT,
      MUSICA_SOLIDS,
      MUSICA_DRUMS,
    );
    assert.ok(superBounce);
    assert.ok(
      Math.abs(
        Math.abs(superPlayer.vy) -
          DRUM_BOUNCE_VELOCITY * SUPER_JUMP_HEIGHT_MULTIPLIER ** 0.5,
      ) < 1e-6,
    );
    assert.ok(Math.abs(superPlayer.vy) > DRUM_BOUNCE_VELOCITY);
  });

  it("scales the base impulse by the current jump velocity", () => {
    assert.strictEqual(
      drumBounceVelocityForJump(JUMP_VELOCITY),
      DRUM_BOUNCE_VELOCITY,
    );
    assert.strictEqual(
      drumBounceVelocityForJump(0),
      DRUM_BOUNCE_VELOCITY,
      "a missing jump velocity falls back to the base impulse",
    );
    assert.strictEqual(
      drumBounceVelocityForJump(JUMP_VELOCITY * 2),
      DRUM_BOUNCE_VELOCITY * 2,
    );
  });

  it("predicts exactly the same bounce as the authoritative step", () => {
    const drum = MUSICA_DRUMS[1];
    const input: MoveInputLike = { moveX: 1, jump: false, dash: false };
    const authoritative = makeFalling(drum);
    const predicted = makeFalling(drum);

    for (let tick = 0; tick < 40; tick++) {
      const bounce = stepEntity(
        authoritative,
        input,
        DT,
        MUSICA_SOLIDS,
        MUSICA_DRUMS,
      );
      if (bounce) {
        // The authoritative room records the activation; prediction only has to
        // reproduce the resulting motion.
      }
      stepWorld(
        [{ id: "player", entity: predicted, input }],
        DT,
        MUSICA_SOLIDS,
        MUSICA_DRUMS,
      );

      for (const key of ["x", "y", "prevY", "vx", "vy", "grounded"] as const) {
        assert.ok(
          Math.abs((authoritative[key] as number) - (predicted[key] as number)) <
            1e-9,
          `${key} diverged on tick ${tick}`,
        );
      }
      assert.strictEqual(
        authoritative.drumContactId,
        predicted.drumContactId,
      );
    }
  });
});
