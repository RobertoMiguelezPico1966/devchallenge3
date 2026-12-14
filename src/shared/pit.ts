import {
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  TICK_RATE,
  floorPlatforms,
  type Platform,
} from "./constants.js";

/** How long the player stays immobile after a pit respawn. */
export const PIT_RESPAWN_LOCK_SECONDS = 2;
export const PIT_RESPAWN_LOCK_TICKS = PIT_RESPAWN_LOCK_SECONDS * TICK_RATE;

/**
 * How far below the walkable floor surface the player centre has to fall
 * before the fall counts. The floor top is 672 and a standing player centre is
 * 648, so anything past 676 can only happen inside a real gap.
 */
export const PIT_TRIGGER_DEPTH = 4;

/** Horizontal clearance kept from a floor segment edge when respawning. */
export const PIT_RESPAWN_EDGE_MARGIN = PLAYER_HALF_WIDTH + 8;

export interface PitPlayerLike {
  x: number;
  y: number;
}

export interface PitRespawnPoint {
  x: number;
  y: number;
}

function platformTop(platform: Platform): number {
  return platform.y - platform.height / 2;
}

function platformLeft(platform: Platform): number {
  return platform.x - platform.width / 2;
}

function platformRight(platform: Platform): number {
  return platform.x + platform.width / 2;
}

/** Top surface of the first floor segment, or `null` when there is no floor. */
export function pitFloorTop(
  platforms: readonly Platform[],
): number | null {
  const floors = floorPlatforms(platforms);
  return floors.length > 0 ? platformTop(floors[0]) : null;
}

/** True when the player's body is horizontally over a solid floor segment. */
export function isOverSolidFloor(
  player: PitPlayerLike,
  platforms: readonly Platform[],
): boolean {
  return floorPlatforms(platforms).some(
    (floor) =>
      player.x + PLAYER_HALF_WIDTH > platformLeft(floor) &&
      player.x - PLAYER_HALF_WIDTH < platformRight(floor),
  );
}

/**
 * A fall only counts when the player is below the walkable surface and there is
 * no solid floor under its body. Standing, walking or landing on a segment can
 * therefore never trigger the pit logic.
 */
export function isPlayerInsidePit(
  player: PitPlayerLike,
  platforms: readonly Platform[],
): boolean {
  const floorTop = pitFloorTop(platforms);
  if (floorTop === null) return false;
  if (player.y <= floorTop + PIT_TRIGGER_DEPTH) return false;
  return !isOverSolidFloor(player, platforms);
}

/**
 * Closest safe point on a solid floor segment.
 *
 * The preferred X is the fall column clamped inside the closest segment. When
 * `occupied` positions are supplied, a segment centre is tried instead so a
 * respawn never materialises on top of another player. The final fallback still
 * returns a solid point: a respawn must always escape the pit.
 */
export function findSafeRespawnPoint(
  fallX: number,
  platforms: readonly Platform[],
  occupied: readonly PitPlayerLike[] = [],
): PitRespawnPoint | null {
  const floors = floorPlatforms(platforms);
  if (floors.length === 0) return null;

  const clampX = (floor: Platform): number => {
    const left = platformLeft(floor) + PIT_RESPAWN_EDGE_MARGIN;
    const right = platformRight(floor) - PIT_RESPAWN_EDGE_MARGIN;
    if (right < left) return floor.x;
    return Math.max(left, Math.min(right, fallX));
  };

  const ordered = [...floors].sort((a, b) => {
    const aDistance =
      fallX < platformLeft(a)
        ? platformLeft(a) - fallX
        : fallX > platformRight(a)
          ? fallX - platformRight(a)
          : 0;
    const bDistance =
      fallX < platformLeft(b)
        ? platformLeft(b) - fallX
        : fallX > platformRight(b)
          ? fallX - platformRight(b)
          : 0;
    return aDistance - bDistance || a.x - b.x;
  });

  const clear = (candidate: PitRespawnPoint): boolean =>
    occupied.every(
      (other) =>
        Math.abs(other.x - candidate.x) >= PLAYER_HALF_WIDTH * 2 + 4 ||
        Math.abs(other.y - candidate.y) >= PLAYER_HALF_HEIGHT * 2 + 4,
    );

  for (const floor of ordered) {
    const y = platformTop(floor) - PLAYER_HALF_HEIGHT;
    const preferred = { x: clampX(floor), y };
    if (clear(preferred)) return preferred;

    const center = { x: floor.x, y };
    if (clear(center)) return center;
  }

  const first = ordered[0];
  return { x: clampX(first), y: platformTop(first) - PLAYER_HALF_HEIGHT };
}
