import { TICK_RATE } from "./constants.js";

/**
 * Dash tuning. The server and the predicted client simulation both read these
 * values, so a dash has exactly the same duration, cooldown and speed in both
 * places.
 */
export const DASH_SPEED_MULTIPLIER = 1.5;

export const DASH_DURATION_SECONDS = 5;
export const DASH_COOLDOWN_SECONDS = 10;
/** Purple's only current passive: a shorter dash cooldown. */
export const PURPLE_DASH_COOLDOWN_SECONDS = 6;

export const DASH_DURATION_TICKS = Math.round(DASH_DURATION_SECONDS * TICK_RATE);
export const DASH_COOLDOWN_TICKS = Math.round(DASH_COOLDOWN_SECONDS * TICK_RATE);
export const PURPLE_DASH_COOLDOWN_TICKS = Math.round(
  PURPLE_DASH_COOLDOWN_SECONDS * TICK_RATE,
);

/** Cooldown applied when a dash ends, before the ninja color modifier. */
export function getDashCooldownTicks(ninja: string | undefined): number {
  return ninja === "purple"
    ? PURPLE_DASH_COOLDOWN_TICKS
    : DASH_COOLDOWN_TICKS;
}

export function isDashing(dashTicks: number | undefined): boolean {
  return (dashTicks ?? 0) > 0;
}
