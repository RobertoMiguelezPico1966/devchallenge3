import { TICK_RATE } from "./constants.js";

/**
 * Damage immunity granted after a valid stomp. Kept in server ticks so every
 * client observes the same window independently of its own frame rate.
 */
export const INVULNERABILITY_SECONDS = 1.5;
export const INVULNERABILITY_TICKS = Math.round(
  INVULNERABILITY_SECONDS * TICK_RATE,
);

/** Short red flash shown when a player is hit. */
export const DAMAGE_FLASH_SECONDS = 0.3;
export const DAMAGE_FLASH_TICKS = Math.max(
  1,
  Math.round(DAMAGE_FLASH_SECONDS * TICK_RATE),
);

/** True while `tick` is still inside the player's immunity window. */
export function isInvulnerable(
  invulnerableUntilTick: number,
  tick: number,
): boolean {
  return tick < invulnerableUntilTick;
}
