import { TICK_RATE } from "./constants.js";

/** Collectible kind produced by a super-jump box. */
export const POWER_UP_SUPER_JUMP = "super-jump";

/**
 * Super jump raises the apex of a jump by 50 %. Jump height grows with the
 * square of the launch velocity, so the velocity multiplier is sqrt(1.5).
 * Keeping the two values separate makes the gameplay contract explicit.
 */
export const SUPER_JUMP_HEIGHT_MULTIPLIER = 1.5;
export const SUPER_JUMP_VELOCITY_MULTIPLIER = Math.sqrt(
  SUPER_JUMP_HEIGHT_MULTIPLIER,
);

/** The effect lasts exactly ten seconds of authoritative server ticks. */
export const SUPER_JUMP_SECONDS = 10;
export const SUPER_JUMP_TICKS = Math.round(SUPER_JUMP_SECONDS * TICK_RATE);

export interface SuperJumpState {
  /** Absolute server tick until which the super jump is active. */
  superJumpUntilTick?: number;
}

/** Reply `true` while `tick` is still inside the super-jump window. */
export function isSuperJumpActive(
  player: SuperJumpState,
  tick: number,
): boolean {
  return tick < (player.superJumpUntilTick ?? 0);
}

/** Remaining super-jump time in whole ticks (never negative). */
export function remainingSuperJumpTicks(
  player: SuperJumpState,
  tick: number,
): number {
  return Math.max(0, (player.superJumpUntilTick ?? 0) - tick);
}

/** Effective launch velocity for a super jump built on `baseVelocity`. */
export function getSuperJumpVelocity(baseVelocity: number): number {
  return baseVelocity * SUPER_JUMP_VELOCITY_MULTIPLIER;
}
