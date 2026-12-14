import assert from "assert";

import {
  JUMP_VELOCITY,
  PLAYER_SPEED,
  TICK_RATE,
} from "../src/shared/constants.js";
import {
  resolvePlayerCollisions,
  stepEntity,
  type EntityState,
} from "../src/shared/movement.js";
import {
  NINJA_ABILITIES,
  NINJA_COLORS,
  NINJA_COLOR_HEX,
  getNinjaAbilities,
  isNinjaColor,
  pickNinjaColor,
  type NinjaColor,
} from "../src/shared/ninja.js";

const DT = 1 / TICK_RATE;

function entity(
  overrides: Partial<EntityState> & { id: string },
): EntityState {
  const y = overrides.y ?? 648;
  return {
    x: 300,
    y,
    prevY: overrides.prevY ?? y,
    vx: 0,
    vy: 0,
    grounded: true,
    jumpHeld: false,
    stompCooldown: 0,
    ...overrides,
  };
}

/** Minimum (highest) y reached during a standing jump, under open sky. */
function jumpApex(ninja?: NinjaColor): number {
  // x=580 has no SAKURA branch overhead, so the jump is not clipped by a
  // ceiling and the passive ability can be measured on its own.
  const player = entity({ id: "jumper", x: 580, y: 648, ninja });
  let highest = player.y;
  for (let tick = 0; tick < 60; tick++) {
    stepEntity(player, { moveX: 0, jump: tick === 0 }, DT);
    highest = Math.min(highest, player.y);
  }
  return highest;
}

/** Lateral displacement received by a victim while being pushed. */
function pushedDisplacement(victim: Partial<EntityState>): number {
  const pusher = entity({ id: "a", x: 600, y: 648 });
  const target = entity({ id: "b", x: 620, y: 648, ...victim });

  stepEntity(pusher, { moveX: 1, jump: false }, DT);
  stepEntity(target, { moveX: 0, jump: false }, DT);

  const before = target.x;
  resolvePlayerCollisions([pusher, target], DT);
  return target.x - before;
}

describe("ninja passive abilities", () => {
  it("exposes the four colors and a visual color for each", () => {
    assert.deepStrictEqual(
      [...NINJA_COLORS],
      ["blue", "red", "green", "purple"],
    );
    for (const color of NINJA_COLORS) {
      assert.ok(isNinjaColor(color), `${color} must be a ninja color`);
      assert.strictEqual(
        typeof NINJA_COLOR_HEX[color],
        "number",
        `${color} must have a render color`,
      );
    }
    assert.strictEqual(isNinjaColor("orange"), false);
    assert.strictEqual(isNinjaColor(undefined), false);
  });

  it("keeps the base values for entities without a ninja color", () => {
    assert.deepStrictEqual(getNinjaAbilities(undefined), {
      moveSpeed: PLAYER_SPEED,
      jumpVelocity: JUMP_VELOCITY,
      knockbackTaken: 1,
    });
    assert.deepStrictEqual(getNinjaAbilities("unknown"), {
      moveSpeed: PLAYER_SPEED,
      jumpVelocity: JUMP_VELOCITY,
      knockbackTaken: 1,
    });
  });

  it("keeps exactly one improved stat on the three passive ninjas", () => {
    const base = getNinjaAbilities(undefined);

    assert.ok(NINJA_ABILITIES.blue.moveSpeed > base.moveSpeed);
    assert.strictEqual(NINJA_ABILITIES.blue.jumpVelocity, base.jumpVelocity);
    assert.strictEqual(NINJA_ABILITIES.blue.knockbackTaken, base.knockbackTaken);

    assert.strictEqual(NINJA_ABILITIES.red.moveSpeed, base.moveSpeed);
    assert.ok(NINJA_ABILITIES.red.jumpVelocity < base.jumpVelocity);
    assert.strictEqual(NINJA_ABILITIES.red.knockbackTaken, base.knockbackTaken);

    assert.strictEqual(NINJA_ABILITIES.green.moveSpeed, base.moveSpeed);
    assert.strictEqual(NINJA_ABILITIES.green.jumpVelocity, base.jumpVelocity);
    assert.ok(NINJA_ABILITIES.green.knockbackTaken < base.knockbackTaken);

    // Purple's only perk now lives in the dash cooldown (see dash.test.ts).
    assert.deepStrictEqual(NINJA_ABILITIES.purple, base);
  });

  it("picks random colors from the palette and avoids colors already in use", () => {
    assert.strictEqual(pickNinjaColor(() => 0), "blue");
    assert.strictEqual(pickNinjaColor(() => 0.999999), "purple");

    assert.strictEqual(pickNinjaColor(() => 0, ["blue"]), "red");
    assert.strictEqual(
      pickNinjaColor(() => 0.999999, ["blue", "red"]),
      "purple",
    );
    assert.strictEqual(
      pickNinjaColor(() => 0.999999, ["blue", "red", "green"]),
      "purple",
    );

    const seen = new Set<NinjaColor>();
    for (let step = 0; step < 100; step++) {
      seen.add(pickNinjaColor(() => step / 100));
    }
    assert.deepStrictEqual([...seen].sort(), [...NINJA_COLORS].sort());

    // More picks than colors: still returns a valid color instead of failing.
    assert.ok(isNinjaColor(pickNinjaColor(() => 0, NINJA_COLORS)));
  });

  it("blue moves farther than a base ninja in the same tick", () => {
    const base = entity({ id: "base", x: 300, y: 648 });
    const blue = entity({ id: "blue", x: 300, y: 648, ninja: "blue" });

    stepEntity(base, { moveX: 1, jump: false }, DT);
    stepEntity(blue, { moveX: 1, jump: false }, DT);

    assert.strictEqual(base.vx, PLAYER_SPEED);
    assert.strictEqual(blue.vx, NINJA_ABILITIES.blue.moveSpeed);
    assert.ok(blue.x > base.x, "blue must travel farther");

    const explicit = entity({
      id: "explicit",
      x: 300,
      y: 648,
      moveSpeed: NINJA_ABILITIES.blue.moveSpeed,
    });
    stepEntity(explicit, { moveX: 1, jump: false }, DT);
    assert.strictEqual(
      explicit.x,
      blue.x,
      "the replicated per-player value must override the color fallback",
    );
  });

  it("red jumps higher than a base ninja", () => {
    const baseApex = jumpApex(undefined);
    const redApex = jumpApex("red");

    assert.ok(redApex < baseApex, "a smaller y is a higher jump");
  });

  it("green receives less lateral displacement from a push", () => {
    const baseDisplacement = pushedDisplacement({});
    const greenDisplacement = pushedDisplacement({ ninja: "green" });

    assert.ok(baseDisplacement > 0);
    assert.ok(
      greenDisplacement < baseDisplacement,
      "green must move less when pushed",
    );

    const explicit = pushedDisplacement({
      knockbackTaken: NINJA_ABILITIES.green.knockbackTaken,
    });
    assert.strictEqual(
      explicit,
      greenDisplacement,
      "the replicated knockback value must override the color fallback",
    );
  });
});
