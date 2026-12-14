import { TICK_RATE } from "./constants.js";

/** Collectible kind produced by an immunity box. */
export const POWER_UP_IMMUNITY = "immunity";

/**
 * Immunity is a timed, independent effect: it lasts exactly ten seconds and
 * never consumes a weapon or a single-use shield.
 */
export const IMMUNITY_SECONDS = 10;
export const IMMUNITY_TICKS = Math.round(IMMUNITY_SECONDS * TICK_RATE);

/** Short visual pulse replicated when the immunity window ends. */
export const IMMUNITY_END_FLASH_SECONDS = 0.4;
export const IMMUNITY_END_FLASH_TICKS = Math.max(
  1,
  Math.round(IMMUNITY_END_FLASH_SECONDS * TICK_RATE),
);

export interface ImmunityState {
  /** Absolute server tick until which the player is immune. */
  immuneUntilTick?: number;
}

/** True while `tick` is still inside the player's immunity window. */
export function isImmune(player: ImmunityState, tick: number): boolean {
  return tick < (player.immuneUntilTick ?? 0);
}

/** Remaining immunity time in whole ticks (never negative). */
export function remainingImmunityTicks(
  player: ImmunityState,
  tick: number,
): number {
  return Math.max(0, (player.immuneUntilTick ?? 0) - tick);
}
