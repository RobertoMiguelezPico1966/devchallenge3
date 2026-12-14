import assert from "assert";

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  TICK_RATE,
} from "../src/shared/constants.js";
import {
  FIRE_MAX_AMMO,
  FIRE_PROJECTILE_HALF_HEIGHT,
  FIRE_PROJECTILE_HALF_WIDTH,
  FIRE_PROJECTILE_SPEED,
  FIRE_RELOAD_SECONDS,
  FIRE_RELOAD_TICKS,
  FIRE_STUN_SECONDS,
  FIRE_STUN_TICKS,
  canPlayerShoot,
  fireProjectileHitsPlayer,
  isFireProjectileOutsideArena,
  isPlayerStunned,
  stepFireProjectile,
} from "../src/shared/fire.js";

const DT = 1 / TICK_RATE;

describe("fire power-up", () => {
  it("uses three shots, a two-second reload and a temporary stun", () => {
    assert.strictEqual(FIRE_MAX_AMMO, 3);
    assert.strictEqual(FIRE_RELOAD_SECONDS, 2);
    assert.strictEqual(FIRE_RELOAD_TICKS, 2 * TICK_RATE);
    assert.strictEqual(FIRE_STUN_SECONDS, 1);
    assert.strictEqual(FIRE_STUN_TICKS, TICK_RATE);
  });

  it("only allows shots with fire, ammo, no reload and no stun", () => {
    const ready = {
      hasFire: true,
      fireAmmo: 1,
      fireReloadTicks: 0,
      stunTicks: 0,
    };
    assert.strictEqual(canPlayerShoot(ready), true);
    assert.strictEqual(canPlayerShoot({ ...ready, hasFire: false }), false);
    assert.strictEqual(canPlayerShoot({ ...ready, fireAmmo: 0 }), false);
    assert.strictEqual(canPlayerShoot({ ...ready, fireReloadTicks: 1 }), false);
    assert.strictEqual(canPlayerShoot({ ...ready, stunTicks: 1 }), false);
    assert.strictEqual(isPlayerStunned({ stunTicks: 1 }), true);
    assert.strictEqual(isPlayerStunned({ stunTicks: 0 }), false);
    assert.strictEqual(isPlayerStunned({}), false);
  });

  it("moves a projectile at the configured speed", () => {
    const fireball = { x: 100, y: 200, vx: FIRE_PROJECTILE_SPEED, vy: 0 };
    stepFireProjectile(fireball, DT);
    assert.strictEqual(fireball.x, 100 + FIRE_PROJECTILE_SPEED / TICK_RATE);
    assert.strictEqual(fireball.y, 200);
  });

  it("hits only when the projectile rectangle overlaps the player", () => {
    const player = { x: 500, y: 300 };
    assert.strictEqual(
      fireProjectileHitsPlayer({ x: 500, y: 300, vx: 0, vy: 0 }, player),
      true,
    );
    assert.strictEqual(
      fireProjectileHitsPlayer(
        {
          x: 500 + PLAYER_HALF_WIDTH + FIRE_PROJECTILE_HALF_WIDTH + 1,
          y: 300,
          vx: 0,
          vy: 0,
        },
        player,
      ),
      false,
    );
    assert.strictEqual(
      fireProjectileHitsPlayer(
        {
          x: 500,
          y: 300 + PLAYER_HALF_HEIGHT + FIRE_PROJECTILE_HALF_HEIGHT + 1,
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
      isFireProjectileOutsideArena({ x: ARENA_WIDTH / 2, y: ARENA_HEIGHT / 2, vx: 0, vy: 0 }),
      false,
    );
    assert.strictEqual(
      isFireProjectileOutsideArena({ x: -1000, y: 100, vx: 0, vy: 0 }),
      true,
    );
    assert.strictEqual(
      isFireProjectileOutsideArena({ x: ARENA_WIDTH + 1000, y: 100, vx: 0, vy: 0 }),
      true,
    );
    assert.strictEqual(
      isFireProjectileOutsideArena({ x: 100, y: ARENA_HEIGHT + 1000, vx: 0, vy: 0 }),
      true,
    );
  });
});
