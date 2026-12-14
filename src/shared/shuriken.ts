import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  TICK_RATE,
} from "./constants.js";

/** Visual and collision size of one projectile. */
export const SHURIKEN_SIZE = 24;
export const SHURIKEN_HALF = SHURIKEN_SIZE / 2;

/** Constant downward speed, replicated so every client sees the same fall. */
export const SHURIKEN_FALL_SPEED = 520;

/** Spawn above the top edge and disappear past the bottom edge. */
export const SHURIKEN_SPAWN_Y = -SHURIKEN_HALF;
export const SHURIKEN_DESPAWN_Y = ARENA_HEIGHT + SHURIKEN_SIZE;

/** Clear warning before the first shuriken appears. */
export const SHURIKEN_WARNING_SECONDS = 3;
export const SHURIKEN_WARNING_TICKS = SHURIKEN_WARNING_SECONDS * TICK_RATE;

/** How long one rain keeps spawning projectiles. */
export const SHURIKEN_RAIN_SECONDS = 5;
export const SHURIKEN_RAIN_TICKS = SHURIKEN_RAIN_SECONDS * TICK_RATE;

/** Calm gap between the end of a rain and the next warning. */
export const SHURIKEN_REST_SECONDS = 15;
export const SHURIKEN_REST_TICKS = SHURIKEN_REST_SECONDS * TICK_RATE;

/** Delay from the first playing tick to the first warning. */
export const SHURIKEN_FIRST_RAIN_SECONDS = 18;
export const SHURIKEN_FIRST_RAIN_TICKS =
  SHURIKEN_FIRST_RAIN_SECONDS * TICK_RATE;

/** One projectile every 0.3 s while the rain is active. */
export const SHURIKEN_SPAWN_INTERVAL_TICKS = 9;

/** Hard cap so the replicated map can never grow without bound. */
export const SHURIKEN_MAX_ACTIVE = 20;

export interface ShurikenBody {
  x: number;
  y: number;
  vy: number;
}

export interface ShurikenPlayerLike {
  x: number;
  y: number;
}

/**
 * Deterministic spread across the arena. Using the server sequence instead of a
 * random source keeps tests reproducible while still covering the whole stage.
 */
export function shurikenXForOrder(order: number): number {
  const span = ARENA_WIDTH - 2 * SHURIKEN_HALF - 160;
  return 80 + SHURIKEN_HALF + ((order * 227) % span);
}

/** True while the projectile rectangle touches the player rectangle. */
export function shurikenTouchesPlayer(
  shuriken: ShurikenBody,
  player: ShurikenPlayerLike,
): boolean {
  return (
    Math.abs(player.x - shuriken.x) <=
      PLAYER_HALF_WIDTH + SHURIKEN_HALF &&
    Math.abs(player.y - shuriken.y) <=
      PLAYER_HALF_HEIGHT + SHURIKEN_HALF
  );
}

/** Advance one projectile. Returns false when it has left the arena. */
export function stepShuriken(shuriken: ShurikenBody, dt: number): boolean {
  shuriken.y += shuriken.vy * dt;
  return shuriken.y <= SHURIKEN_DESPAWN_Y;
}
