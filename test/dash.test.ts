import assert from "assert";

import {
  PLAYER_SPEED,
  STOMP_PUSH_DOWN,
  TICK_RATE,
} from "../src/shared/constants.js";
import {
  DASH_COOLDOWN_SECONDS,
  DASH_COOLDOWN_TICKS,
  DASH_DURATION_SECONDS,
  DASH_DURATION_TICKS,
  DASH_SPEED_MULTIPLIER,
  PURPLE_DASH_COOLDOWN_SECONDS,
  PURPLE_DASH_COOLDOWN_TICKS,
  getDashCooldownTicks,
} from "../src/shared/dash.js";
import {
  resolvePlayerCollisions,
  stepEntity,
  type EntityState,
} from "../src/shared/movement.js";
import { NINJA_ABILITIES } from "../src/shared/ninja.js";

const DT = 1 / TICK_RATE;
const EPSILON = 1e-9;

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
    facing: 1,
    dashTicks: 0,
    dashCooldownTicks: 0,
    ...overrides,
  };
}

function tick(
  player: EntityState,
  input: { moveX: -1 | 0 | 1; jump?: boolean; dash?: boolean },
): void {
  stepEntity(
    player,
    { moveX: input.moveX, jump: input.jump ?? false, dash: input.dash ?? false },
    DT,
  );
}

/** Activate a dash and spend its whole 5 s duration. */
function runFullDash(ninja?: string): { player: EntityState; activeTicks: number } {
  const player = entity({ id: "dash", ninja });
  let activeTicks = 0;

  for (let elapsed = 0; elapsed < DASH_DURATION_TICKS; elapsed++) {
    const active = elapsed === 0 || (player.dashTicks ?? 0) > 0;
    tick(player, { moveX: 1, dash: elapsed === 0 });
    if (active) activeTicks++;
  }

  return { player, activeTicks };
}

/** Count ticks until a dash in cooldown becomes available again. */
function cooldownTicksUntilReady(player: EntityState, limit = 1000): number {
  let ticks = 0;
  while ((player.dashCooldownTicks ?? 0) > 0 && ticks < limit) {
    tick(player, { moveX: 0 });
    ticks++;
  }
  return ticks;
}

describe("dash", () => {
  it("keeps the tuning centralized: 5 s, 10 s, 1.5x and purple 6 s", () => {
    assert.strictEqual(DASH_DURATION_SECONDS, 5);
    assert.strictEqual(DASH_COOLDOWN_SECONDS, 10);
    assert.strictEqual(PURPLE_DASH_COOLDOWN_SECONDS, 6);
    assert.strictEqual(DASH_SPEED_MULTIPLIER, 1.5);
    assert.strictEqual(DASH_DURATION_TICKS, DASH_DURATION_SECONDS * TICK_RATE);
    assert.strictEqual(DASH_COOLDOWN_TICKS, DASH_COOLDOWN_SECONDS * TICK_RATE);
    assert.strictEqual(
      PURPLE_DASH_COOLDOWN_TICKS,
      PURPLE_DASH_COOLDOWN_SECONDS * TICK_RATE,
    );
    assert.strictEqual(getDashCooldownTicks("purple"), PURPLE_DASH_COOLDOWN_TICKS);
    assert.strictEqual(getDashCooldownTicks("blue"), DASH_COOLDOWN_TICKS);
    assert.strictEqual(getDashCooldownTicks(undefined), DASH_COOLDOWN_TICKS);
  });

  it("activates on request and lasts exactly 5 seconds", () => {
    const { player, activeTicks } = runFullDash(undefined);

    assert.strictEqual(activeTicks, DASH_DURATION_TICKS);
    assert.strictEqual(player.dashTicks, 0);
    assert.strictEqual(player.dashCooldownTicks, DASH_COOLDOWN_TICKS);
  });

  it("adds exactly 50% speed and preserves each ninja's base speed", () => {
    const base = entity({ id: "base", x: 300 });
    const dashed = entity({ id: "dashed", x: 300 });
    const blue = entity({ id: "blue", x: 300, ninja: "blue" });

    tick(base, { moveX: 1 });
    tick(dashed, { moveX: 1, dash: true });
    tick(blue, { moveX: 1, dash: true });

    assert.strictEqual(base.vx, PLAYER_SPEED);
    assert.strictEqual(dashed.vx, PLAYER_SPEED * DASH_SPEED_MULTIPLIER);
    assert.strictEqual(
      blue.vx,
      NINJA_ABILITIES.blue.moveSpeed * DASH_SPEED_MULTIPLIER,
    );
    assert.ok(
      Math.abs(
        dashed.x - 300 - (base.x - 300) * DASH_SPEED_MULTIPLIER,
      ) < EPSILON,
      "the dashed player must travel exactly 1.5 times farther",
    );
  });

  it("keeps the last facing direction when no direction is held", () => {
    const player = entity({ id: "facing", x: 600 });

    tick(player, { moveX: -1 });
    assert.strictEqual(player.facing, -1);

    const beforeDash = player.x;
    tick(player, { moveX: 0, dash: true });

    assert.strictEqual(player.facing, -1);
    assert.strictEqual(player.vx, -PLAYER_SPEED * DASH_SPEED_MULTIPLIER);
    assert.ok(player.x < beforeDash, "an idle dash keeps moving left");
  });

  it("cannot be reactivated while active", () => {
    const player = entity({ id: "active" });

    tick(player, { moveX: 1, dash: true });
    const remaining = player.dashTicks!;
    assert.strictEqual(remaining, DASH_DURATION_TICKS - 1);

    // A new request during the dash must not refresh the duration.
    tick(player, { moveX: 1, dash: true });
    assert.strictEqual(player.dashTicks, remaining - 1);
    assert.strictEqual(player.dashCooldownTicks, 0);
  });

  it("cannot be activated during the normal 10 s cooldown", () => {
    const { player } = runFullDash(undefined);

    tick(player, { moveX: 1, dash: true });
    assert.strictEqual(player.dashTicks, 0, "the dash must stay inactive");

    // The failed request consumed one cooldown tick; the rest still lasts 10 s.
    assert.strictEqual(
      cooldownTicksUntilReady(player) + 1,
      DASH_COOLDOWN_TICKS,
    );
    assert.strictEqual(player.dashCooldownTicks, 0);

    // Once ready, a fresh request is accepted.
    tick(player, { moveX: 1, dash: true });
    assert.strictEqual(player.dashTicks, DASH_DURATION_TICKS - 1);
  });

  it("shortens the purple cooldown to 6 seconds without changing anything else", () => {
    const { player, activeTicks } = runFullDash("purple");

    assert.strictEqual(activeTicks, DASH_DURATION_TICKS);
    assert.strictEqual(player.dashTicks, 0);
    assert.strictEqual(player.dashCooldownTicks, PURPLE_DASH_COOLDOWN_TICKS);

    assert.strictEqual(
      cooldownTicksUntilReady(player),
      PURPLE_DASH_COOLDOWN_TICKS,
    );
  });

  it("no longer reduces purple's stomp impulse", () => {
    const attacker = entity({
      id: "attacker",
      x: 600,
      y: 600,
      vy: 400,
      grounded: false,
    });
    const victim = entity({ id: "victim", x: 600, y: 648, ninja: "purple" });

    resolvePlayerCollisions([attacker, victim], DT);

    assert.strictEqual(victim.vy, Math.max(0, STOMP_PUSH_DOWN));
  });
});
