import {
  ARENA_WIDTH,
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  TICK_RATE,
} from "./constants.js";

/**
 * MINA environmental hazard: a gold mine cart that crosses the whole tunnel.
 *
 * The room owns every value in this file's scheduling contract: when the
 * warning starts, when the cart enters, where it is on every tick and when it
 * leaves. Clients only render the replicated position.
 */

/** Visual and collision size of the cart. Kept in sync with the artwork. */
export const MINE_CART_WIDTH = 150;
export const MINE_CART_HEIGHT = 64;
export const MINE_CART_HALF_WIDTH = MINE_CART_WIDTH / 2;
export const MINE_CART_HALF_HEIGHT = MINE_CART_HEIGHT / 2;

/**
 * Fast, readable crossing speed. At 30 Hz one tick advances 38.33 units, so the
 * 2070-unit journey (full arena plus the cart itself) lasts exactly 54 ticks
 * (~1.8 s): fast enough to feel dangerous, slow enough that a normal jump can
 * clear it after the replicated warning.
 */
export const MINE_CART_SPEED = 1150;

/** The cart enters fully outside the left edge and leaves past the right one. */
export const MINE_CART_START_X = -MINE_CART_HALF_WIDTH;
export const MINE_CART_END_X = ARENA_WIDTH + MINE_CART_HALF_WIDTH;
export const MINE_CART_TRAVEL_DISTANCE =
  MINE_CART_END_X - MINE_CART_START_X;

/** Ticks needed to cross the whole stage. */
export const MINE_CART_RUN_TICKS = Math.ceil(
  (MINE_CART_TRAVEL_DISTANCE / MINE_CART_SPEED) * TICK_RATE,
);

/**
 * Clear warning before the cart enters. Three seconds match the TEMPLOS
 * shuriken warning: long enough to jump or reach a catwalk, short enough to
 * stay tense.
 */
export const MINE_CART_WARNING_SECONDS = 3;
export const MINE_CART_WARNING_TICKS =
  MINE_CART_WARNING_SECONDS * TICK_RATE;

/** A full cart passes every 15 seconds, measured from warning to warning. */
export const MINE_CART_CYCLE_SECONDS = 15;
export const MINE_CART_CYCLE_TICKS = MINE_CART_CYCLE_SECONDS * TICK_RATE;

/**
 * Delay from the first playable tick to the first warning. Players keep the
 * original exploration window (the cart itself arrives 15 s after the match
 * starts) before the tunnel becomes hostile.
 */
export const MINE_CART_FIRST_WARNING_SECONDS = 12;
export const MINE_CART_FIRST_WARNING_TICKS =
  MINE_CART_FIRST_WARNING_SECONDS * TICK_RATE;

/**
 * Rest between the cart leaving and the next warning. The cycle is measured
 * warning-start to warning-start, exactly 15 s.
 */
export const MINE_CART_REST_TICKS =
  MINE_CART_CYCLE_TICKS - MINE_CART_WARNING_TICKS - MINE_CART_RUN_TICKS;

/** Vertical centre of the cart so its wheels rest on the floor surface. */
export function mineCartYForFloorTop(floorTop: number): number {
  return floorTop - MINE_CART_HALF_HEIGHT;
}

export interface MineCartBody {
  x: number;
  y: number;
}

export interface MineCartPlayerLike {
  x: number;
  y: number;
}

/**
 * True while the cart rectangle overlaps the player rectangle. The box matches
 * the drawn body (including the wheels), so contact reads exactly as it looks.
 */
export function mineCartTouchesPlayer(
  cart: MineCartBody,
  player: MineCartPlayerLike,
): boolean {
  return (
    Math.abs(player.x - cart.x) <=
      MINE_CART_HALF_WIDTH + PLAYER_HALF_WIDTH &&
    Math.abs(player.y - cart.y) <=
      MINE_CART_HALF_HEIGHT + PLAYER_HALF_HEIGHT
  );
}

/** Advance the cart horizontally by one server step. */
export function stepMineCartX(x: number, dt: number): number {
  return x + MINE_CART_SPEED * dt;
}

/** True once the cart body is completely past the right edge. */
export function isMineCartFullyPast(x: number): boolean {
  return x >= MINE_CART_END_X;
}
