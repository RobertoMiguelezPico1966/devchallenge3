import assert from "assert";

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  TICK_RATE,
} from "../src/shared/constants.js";
import {
  ICE_FREEZE_SECONDS,
  ICE_FREEZE_TICKS,
  ICE_MAX_AMMO,
  ICE_PROJECTILE_HALF_HEIGHT,
  ICE_PROJECTILE_HALF_WIDTH,
  ICE_PROJECTILE_SPEED,
  ICE_RELOAD_SECONDS,
  ICE_RELOAD_TICKS,
  canPlayerShootIce,
  iceProjectileHitsPlayer,
  isIceProjectileOutsideArena,
  isPlayerFrozen,
  stepIceProjectile,
} from "../src/shared/ice.js";

const DT = 1 / TICK_RATE;

describe("ice power-up", () => {
  it("uses three shots, a two-second reload and a two-second freeze", () => {
    assert.strictEqual(ICE_MAX_AMMO, 3);
    assert.strictEqual(ICE_RELOAD_SECONDS, 2);
    assert.strictEqual(ICE_RELOAD_TICKS, 2 * TICK_RATE);
    assert.strictEqual(ICE_FREEZE_SECONDS, 2);
    assert.strictEqual(ICE_FREEZE_TICKS, 2 * TICK_RATE);
  });

  it("only allows shots with ice, ammo, no reload and no stun or freeze", () => {
    const ready = {
      hasIce: true,
      iceAmmo: 1,
      iceReloadTicks: 0,
      stunTicks: 0,
      frozenTicks: 0,
    };
    assert.strictEqual(canPlayerShootIce(ready), true);
    assert.strictEqual(canPlayerShootIce({ ...ready, hasIce: false }), false);
    assert.strictEqual(canPlayerShootIce({ ...ready, iceAmmo: 0 }), false);
    assert.strictEqual(canPlayerShootIce({ ...ready, iceReloadTicks: 1 }), false);
    assert.strictEqual(canPlayerShootIce({ ...ready, stunTicks: 1 }), false);
    assert.strictEqual(canPlayerShootIce({ ...ready, frozenTicks: 1 }), false);
    assert.strictEqual(isPlayerFrozen({ frozenTicks: 1 }), true);
    assert.strictEqual(isPlayerFrozen({ frozenTicks: 0 }), false);
    assert.strictEqual(isPlayerFrozen({}), false);
  });

  it("moves a projectile at the configured speed", () => {
    const iceball = { x: 100, y: 200, vx: ICE_PROJECTILE_SPEED, vy: 0 };
    stepIceProjectile(iceball, DT);
    assert.strictEqual(iceball.x, 100 + ICE_PROJECTILE_SPEED / TICK_RATE);
    assert.strictEqual(iceball.y, 200);
  });

  it("hits only when the projectile rectangle overlaps the player", () => {
    const player = { x: 500, y: 300 };
    assert.strictEqual(
      iceProjectileHitsPlayer({ x: 500, y: 300, vx: 0, vy: 0 }, player),
      true,
    );
    assert.strictEqual(
      iceProjectileHitsPlayer(
        {
          x: 500 + PLAYER_HALF_WIDTH + ICE_PROJECTILE_HALF_WIDTH + 1,
          y: 300,
          vx: 0,
          vy: 0,
        },
        player,
      ),
      false,
    );
    assert.strictEqual(
      iceProjectileHitsPlayer(
        {
          x: 500,
          y: 300 + PLAYER_HALF_HEIGHT + ICE_PROJECTILE_HALF_HEIGHT + 1,
          vx: 0,
          vy: 0,
        },
        player,
      ),
      false,
    );
  });

  it("retires projectiles once they leave the arena", () => {
    assert.strictEqual(
      isIceProjectileOutsideArena({
        x: ARENA_WIDTH / 2,
        y: ARENA_HEIGHT / 2,
        vx: 0,
        vy: 0,
      }),
      false,
    );
    assert.strictEqual(
      isIceProjectileOutsideArena({ x: -1000, y: 100, vx: 0, vy: 0 }),
      true,
    );
    assert.strictEqual(
      isIceProjectileOutsideArena({ x: ARENA_WIDTH + 1000, y: 100, vx: 0, vy: 0 }),
      true,
    );
    assert.strictEqual(
      isIceProjectileOutsideArena({ x: 100, y: ARENA_HEIGHT + 1000, vx: 0, vy: 0 }),
      true,
    );
  });
});
