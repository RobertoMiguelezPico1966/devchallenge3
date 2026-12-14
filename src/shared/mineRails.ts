import {
  floorPlatforms,
  type Platform,
} from "./constants.js";

/**
 * MINA's gold rails.
 *
 * The client paints the sleepers and the two steel rails across the walkable
 * floor of the tunnel. Their top surface is the floor top, so a piece resting
 * on the floor (bottom touching it) is visually sitting on the rails. This
 * module exposes that geometry so the server can constrain normal MINA sushi to
 * the track instead of duplicating magic numbers.
 */
export interface MineRailSpan {
  left: number;
  right: number;
  /** Y of the rail surface where the bottom of a piece rests. */
  surfaceY: number;
}

/** Keep pieces slightly away from the rail ends so they never clip the wall. */
export const MINE_RAIL_EDGE_MARGIN = 4;

/** Every floor segment is a stretch of rail (MINA currently has a single one). */
export function mineRailSpans(
  platforms: readonly Platform[],
): MineRailSpan[] {
  return floorPlatforms(platforms).map((floor) => ({
    left: floor.x - floor.width / 2,
    right: floor.x + floor.width / 2,
    surfaceY: floor.y - floor.height / 2,
  }));
}

/**
 * True when the rectangle of a piece of half size `half` is resting on a rail:
 * fully between its ends and with its bottom exactly on the rail surface.
 */
export function isPositionOnMineRail(
  position: { x: number; y: number },
  half: number,
  platforms: readonly Platform[],
  tolerance = 0.001,
): boolean {
  return mineRailSpans(platforms).some(
    (span) =>
      position.x - half >= span.left - tolerance &&
      position.x + half <= span.right + tolerance &&
      Math.abs(position.y + half - span.surfaceY) <= tolerance,
  );
}
