import { TICK_RATE } from "./constants.js";

/** Collectible kind produced by a protection box. */
export const POWER_UP_SHIELD = "shield";

/**
 * The shield is single-use: it absorbs exactly one valid attack and is then
 * consumed. It never expires on its own.
 */
export const SHIELD_MAX_CHARGES = 1;

/**
 * Short visual pulse replicated while the shield break is shown. It only drives
 * rendering; the authoritative consumption already happened on the server.
 */
export const SHIELD_BREAK_SECONDS = 0.35;
export const SHIELD_BREAK_TICKS = Math.max(
  1,
  Math.round(SHIELD_BREAK_SECONDS * TICK_RATE),
);

export interface ShieldState {
  hasShield?: boolean;
}

/** True while the player still owns its single-use shield. */
export function hasActiveShield(player: ShieldState): boolean {
  return player.hasShield === true;
}
