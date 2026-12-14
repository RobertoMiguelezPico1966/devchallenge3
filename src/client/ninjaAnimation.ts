import type { NinjaAnimation } from "./ninjaArt.js";

/** Below this speed a grounded player is considered idle, not running. */
export const NINJA_RUN_SPEED_THRESHOLD = 10;

/**
 * The subset of authoritative player state that chooses a visual animation.
 * This module is pure so the priority rules can be unit-tested without Phaser.
 */
export interface NinjaVisualState {
  vx?: number;
  vy?: number;
  grounded?: boolean;
  facing?: number;
  dashTicks?: number;
  hurtUntilTick?: number;
}

/**
 * Resolve the animation from replicated state only.
 *
 * Priority: hurt > dash > jump/fall > run > idle. The server decides every
 * value here; the client never invents damage or dash windows.
 */
export function resolveNinjaAnimation(
  state: NinjaVisualState,
  tick: number,
): NinjaAnimation {
  if (tick < (state.hurtUntilTick ?? 0)) return "hurt";
  if ((state.dashTicks ?? 0) > 0) return "dash";

  if (!state.grounded) {
    return (state.vy ?? 0) < 0 ? "jump" : "fall";
  }

  if (Math.abs(state.vx ?? 0) > NINJA_RUN_SPEED_THRESHOLD) return "run";
  return "idle";
}
