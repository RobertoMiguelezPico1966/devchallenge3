import {
  PLAYER_SPEED,
  JUMP_VELOCITY,
} from "./constants.js";

export const NINJA_COLORS = ["blue", "red", "green", "purple"] as const;

export type NinjaColor = (typeof NINJA_COLORS)[number];

/** Display colors used by the client. */
export const NINJA_COLOR_HEX: Record<NinjaColor, number> = {
  blue: 0x4ea1ff,
  red: 0xff5a5a,
  green: 0x57c84d,
  purple: 0xb06cff,
};

export interface NinjaAbilities {
  moveSpeed: number;
  jumpVelocity: number;
  /** Multiplier applied to lateral pushing/knockback received (lower = sturdier). */
  knockbackTaken: number;
}

/**
 * Passive abilities per ninja color. Values are centralized here so gameplay
 * tuning never duplicates numbers across server, client and shared physics.
 *
 * Only the relevant stat differs per color; everything else uses the same
 * base constants as the rest of the game.
 */
export const NINJA_ABILITIES: Record<NinjaColor, NinjaAbilities> = {
  blue: {
    moveSpeed: PLAYER_SPEED * 1.25,
    jumpVelocity: JUMP_VELOCITY,
    knockbackTaken: 1,
  },
  red: {
    moveSpeed: PLAYER_SPEED,
    jumpVelocity: JUMP_VELOCITY * 1.15,
    knockbackTaken: 1,
  },
  green: {
    moveSpeed: PLAYER_SPEED,
    jumpVelocity: JUMP_VELOCITY,
    knockbackTaken: 0.45,
  },
  purple: {
    moveSpeed: PLAYER_SPEED,
    jumpVelocity: JUMP_VELOCITY,
    knockbackTaken: 1,
  },
};

// Purple's unique ability is a shorter dash cooldown; it lives in dash.ts so
// the dash tuning stays in one place.

const BASE_ABILITIES: NinjaAbilities = {
  moveSpeed: PLAYER_SPEED,
  jumpVelocity: JUMP_VELOCITY,
  knockbackTaken: 1,
};

export function getNinjaAbilities(color: string | undefined): NinjaAbilities {
  if (color && color in NINJA_ABILITIES) {
    return NINJA_ABILITIES[color as NinjaColor];
  }
  return BASE_ABILITIES;
}

/**
 * Pick a random ninja color. Colors already in use are avoided while possible,
 * so the four players are visually distinct. With more players than colors
 * (which cannot happen with the current four-player cap) it falls back to the
 * full palette.
 */
export function pickNinjaColor(
  random: () => number = Math.random,
  used: Iterable<string> = [],
): NinjaColor {
  const taken = new Set(used);
  const available = NINJA_COLORS.filter((color) => !taken.has(color));
  const pool = available.length > 0 ? available : NINJA_COLORS;
  const index = Math.min(
    pool.length - 1,
    Math.floor(random() * pool.length),
  );
  return pool[Math.max(0, index)];
}

export function isNinjaColor(value: unknown): value is NinjaColor {
  return (
    typeof value === "string" &&
    (NINJA_COLORS as readonly string[]).includes(value)
  );
}
