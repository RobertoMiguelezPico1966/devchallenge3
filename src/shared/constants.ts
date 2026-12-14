/** Simulation rate in Hz. One input advances exactly one step at this rate. */
export const TICK_RATE = 30;

export const ARENA_WIDTH = 1920;
export const ARENA_HEIGHT = 720;

/** Half-extents of the player rectangle. */
export const PLAYER_HALF_WIDTH = 16;
export const PLAYER_HALF_HEIGHT = 24;

/** Units per second at full stick. */
export const PLAYER_SPEED = 220;

/** Gravity in units per second squared. */
export const GRAVITY = 900;

/** Initial upward velocity when jumping. */
export const JUMP_VELOCITY = -460;

/** Maximum downward speed. */
export const MAX_FALL_SPEED = 900;

export const STOMP_VERTICAL_TOLERANCE = 6;
export const STOMP_BOUNCE = -300;
export const STOMP_PUSH_DOWN = 120;
export const PLAYER_COLLISION_ITERATIONS = 12;

export interface Platform {
  x: number;
  y: number;
  width: number;
  height: number;
  /**
   * Marks a floor segment. Most maps have a single full-width floor at index 0
   * and leave this unset; TEMPLOS splits its floor into several solid
   * segments separated by real pits, so every segment carries the flag.
   */
  floor?: boolean;
}

/**
 * True when a platform is part of the walkable floor rather than a raised
 * surface. Index 0 is the legacy single-floor entry used by the other maps.
 */
export function isFloorPlatform(platform: Platform, index = -1): boolean {
  return platform.floor === true || index === 0;
}

/** All floor segments of a platform list, in list order. */
export function floorPlatforms(
  platforms: readonly Platform[],
): Platform[] {
  return platforms.filter((platform, index) =>
    isFloorPlatform(platform, index),
  );
}

/** Every platform that is not part of the floor (roofs, branches, stages). */
export function raisedPlatforms(
  platforms: readonly Platform[],
): Platform[] {
  return platforms.filter(
    (platform, index) => !isFloorPlatform(platform, index),
  );
}

/**
 * Collidable platforms in world coordinates.
 * The first entry is the floor. This is also the SAKURA geometry: every
 * platform is a thick cherry branch, so the layout climbs, dips and climbs
 * again without any hop above the normal jump height.
 */
export const PLATFORMS: Platform[] = [
  { x: 960, y: 696, width: 1920, height: 48 },
  { x: 240, y: 600, width: 170, height: 18 },
  { x: 470, y: 520, width: 150, height: 18 },
  { x: 700, y: 450, width: 160, height: 18 },
  { x: 950, y: 520, width: 180, height: 18 },
  { x: 1200, y: 430, width: 160, height: 18 },
  { x: 1450, y: 530, width: 190, height: 18 },
  { x: 1700, y: 610, width: 180, height: 18 },
];
