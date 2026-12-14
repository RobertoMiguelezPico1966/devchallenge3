import assert from "assert";

import {
  JUMP_VELOCITY,
  PLAYER_SPEED,
  TICK_RATE,
} from "../src/shared/constants.js";
import { getNinjaAbilities } from "../src/shared/ninja.js";
import { stepEntity } from "../src/shared/movement.js";
import { DASH_SPEED_MULTIPLIER } from "../src/shared/dash.js";
import { cloneWorldEntity } from "../src/shared/worldStep.js";
import {
  POWER_UP_SUPER_JUMP,
  SUPER_JUMP_SECONDS,
  SUPER_JUMP_TICKS,
  SUPER_JUMP_VELOCITY_MULTIPLIER,
  getSuperJumpVelocity,
  isSuperJumpActive,
  remainingSuperJumpTicks,
} from "../src/shared/superJump.js";

const DT = 1 / TICK_RATE;

function makeJumpEntity(jumpVelocity: number, ninja = "blue") {
  return {
    id: "jumper",
    x: 100,
    y: 648,
    prevY: 648,
    vx: 0,
    vy: 0,
    grounded: true,
    jumpHeld: false,
    stompCooldown: 0,
    ninja,
    moveSpeed: PLAYER_SPEED,
    jumpVelocity,
    knockbackTaken: 1,
    facing: 1,
    dashTicks: 0,
    dashCooldownTicks: 0,
  };
}

/** Run one full jump from the floor and return the apex height in units. */
function measureJumpHeight(jumpVelocity: number, ninja = "blue"): number {
  const entity = makeJumpEntity(jumpVelocity, ninja);
  const startY = entity.y;

  stepEntity(entity, { moveX: 0, jump: true, dash: false }, DT);
  let apex = entity.y;
  let guard = 0;
  while (entity.vy < 0 && guard++ < 180) {
    stepEntity(entity, { moveX: 0, jump: false, dash: false }, DT);
    apex = Math.min(apex, entity.y);
  }
  return startY - apex;
}

describe("super jump power-up", () => {
  it("lasts exactly ten seconds and exposes its own collectible kind", () => {
    assert.strictEqual(SUPER_JUMP_SECONDS, 10);
    assert.strictEqual(SUPER_JUMP_TICKS, 10 * TICK_RATE);
    assert.strictEqual(POWER_UP_SUPER_JUMP, "super-jump");
  });

  it("is active strictly before the absolute end tick", () => {
    const player = { superJumpUntilTick: 100 };
    assert.strictEqual(isSuperJumpActive(player, 0), true);
    assert.strictEqual(isSuperJumpActive(player, 99), true);
    assert.strictEqual(isSuperJumpActive(player, 100), false);
    assert.strictEqual(isSuperJumpActive(player, 101), false);
    assert.strictEqual(isSuperJumpActive({}, 0), false);
    assert.strictEqual(remainingSuperJumpTicks(player, 0), 100);
    assert.strictEqual(remainingSuperJumpTicks(player, 40), 60);
    assert.strictEqual(remainingSuperJumpTicks(player, 100), 0);
    assert.strictEqual(remainingSuperJumpTicks(player, 250), 0);
  });

  it("raises the jump apex by exactly fifty percent", () => {
    const baseHeight = measureJumpHeight(JUMP_VELOCITY);
    const boostedVelocity = getSuperJumpVelocity(JUMP_VELOCITY);
    const boostedHeight = measureJumpHeight(boostedVelocity);

    assert.ok(baseHeight > 0);
    assert.ok(
      boostedVelocity < JUMP_VELOCITY,
      "the launch velocity must be more negative",
    );
    assert.strictEqual(SUPER_JUMP_VELOCITY_MULTIPLIER, Math.sqrt(1.5));
    assert.ok(
      Math.abs(boostedHeight / baseHeight - 1.5) < 0.03,
      `expected a 50% height gain, got ${(boostedHeight / baseHeight).toFixed(3)}x`,
    );
  });

  it("keeps the red ninja's passive on top of the boost", () => {
    const redBase = getNinjaAbilities("red").jumpVelocity;
    const blueBase = getNinjaAbilities("blue").jumpVelocity;
    const redBaseHeight = measureJumpHeight(redBase, "red");
    const redBoostedHeight = measureJumpHeight(
      getSuperJumpVelocity(redBase),
      "red",
    );
    const blueBoostedHeight = measureJumpHeight(
      getSuperJumpVelocity(blueBase),
      "blue",
    );

    assert.ok(redBase < blueBase, "red already jumps higher by default");
    assert.ok(
      Math.abs(redBoostedHeight / redBaseHeight - 1.5) < 0.03,
      "the boost must scale the red passive rather than replace it",
    );
    assert.ok(
      redBoostedHeight > blueBoostedHeight,
      "boosted red must still jump higher than boosted blue",
    );
  });

  it("survives prediction cloning and leaves the dash untouched", () => {
    const boostedVelocity = getSuperJumpVelocity(JUMP_VELOCITY);
    const entity = makeJumpEntity(boostedVelocity);
    const cloned = cloneWorldEntity("jumper", entity);

    assert.strictEqual(cloned.jumpVelocity, boostedVelocity);

    // A boosted player can still dash, at the normal dash speed, and jump on
    // the same tick with the boosted launch velocity.
    stepEntity(entity, { moveX: 1, jump: true, dash: true }, DT);
    assert.strictEqual((entity.dashTicks ?? 0) > 0, true);
    assert.strictEqual(entity.vx, PLAYER_SPEED * DASH_SPEED_MULTIPLIER);
    assert.ok(
      entity.vy > boostedVelocity,
      "gravity must still be applied on the launch tick",
    );
    assert.ok(
      entity.vy <= boostedVelocity + 30,
      "the boosted launch velocity is preserved on the dash tick",
    );
  });
});
