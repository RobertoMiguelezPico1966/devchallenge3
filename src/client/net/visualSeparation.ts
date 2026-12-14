import { PLAYER_HALF_WIDTH, PLAYER_HALF_HEIGHT } from "../../shared/constants.js";

export interface VisualPos {
  x: number;
  y: number;
}

export interface PhysicalPos {
  x: number;
  y: number;
}

const MIN_GAP_X = PLAYER_HALF_WIDTH * 2;
const MIN_GAP_Y = PLAYER_HALF_HEIGHT * 2;
const EPS = 0.0001;

/**
 * Returns true when two AABBs (center x/y, fixed player size) overlap.
 */
export function rectsOverlap(a: VisualPos, b: VisualPos): boolean {
  return Math.abs(a.x - b.x) < MIN_GAP_X - EPS && Math.abs(a.y - b.y) < MIN_GAP_Y - EPS;
}

/**
 * Computes a visual-only correction for `remoteVisual` so that it does not
 * visually overlap `localVisual` when the physical states are not overlapping.
 *
 * - Does NOT mutate inputs.
 * - Returns the adjusted remote visual position and whether correction applied.
 * - Only corrects when physical contact/near-contact exists and visual overlaps;
 *   this avoids moving sprites that are simply far apart or merely crossing in
 *   interpolated space without physical contact.
 */
export function separateRemoteVisual(params: {
  localVisual: VisualPos;
  remoteVisual: VisualPos;
  localPhysical: PhysicalPos;
  remotePhysical: PhysicalPos;
  /** Max physical gap to consider as "in contact" (allows tiny float/tick boundary). */
  contactSlack?: number;
}): { x: number; y: number; corrected: boolean } {
  const { localVisual, remoteVisual, localPhysical, remotePhysical } = params;
  const contactSlack = params.contactSlack ?? 0.75;

  const visualDx = remoteVisual.x - localVisual.x;
  const visualDy = remoteVisual.y - localVisual.y;
  const visualOverlapX = MIN_GAP_X - Math.abs(visualDx);
  const visualOverlapY = MIN_GAP_Y - Math.abs(visualDy);
  const visuallyOverlapping = visualOverlapX > EPS && visualOverlapY > EPS;

  if (!visuallyOverlapping) {
    return { x: remoteVisual.x, y: remoteVisual.y, corrected: false };
  }

  const physDx = remotePhysical.x - localPhysical.x;
  const physDy = remotePhysical.y - localPhysical.y;
  const physOverlapX = MIN_GAP_X - Math.abs(physDx);
  const physOverlapY = MIN_GAP_Y - Math.abs(physDy);
  const physicallyOverlapping = physOverlapX > EPS && physOverlapY > EPS;

  // If physics is overlapping, do not invent a visual separation here; the
  // physical solver/authoritative state should resolve it.
  if (physicallyOverlapping) {
    return { x: remoteVisual.x, y: remoteVisual.y, corrected: false };
  }

  // Only correct when there is real physical proximity/contact. This prevents
  // separating players that merely pass through each other visually due to lag
  // but are physically far apart.
  const physicallyClose = physOverlapX > -contactSlack && physOverlapY > -contactSlack;
  if (!physicallyClose) {
    return { x: remoteVisual.x, y: remoteVisual.y, corrected: false };
  }

  // Separate along the axis of minimum visual penetration. Use physical relation
  // as a tie-breaker/direction hint to keep the correction stable.
  let outX = remoteVisual.x;
  let outY = remoteVisual.y;

  if (visualOverlapX <= visualOverlapY) {
    // Horizontal separation. Prefer physical side when clear, else visual side.
    const dir =
      Math.abs(physDx) > EPS ? Math.sign(physDx) :
      Math.abs(visualDx) > EPS ? Math.sign(visualDx) :
      1;
    outX = localVisual.x + dir * MIN_GAP_X;
  } else {
    // Vertical separation.
    const dir =
      Math.abs(physDy) > EPS ? Math.sign(physDy) :
      Math.abs(visualDy) > EPS ? Math.sign(visualDy) :
      1;
    outY = localVisual.y + dir * MIN_GAP_Y;
  }

  // Ensure we actually removed overlap; if numeric edge case remains, nudge on the other axis.
  const outDx = outX - localVisual.x;
  const outDy = outY - localVisual.y;
  if (Math.abs(outDx) < MIN_GAP_X - EPS && Math.abs(outDy) < MIN_GAP_Y - EPS) {
    if (visualOverlapX < visualOverlapY) {
      const dir = Math.abs(physDy) > EPS ? Math.sign(physDy) : (Math.sign(visualDy) || 1);
      outY = localVisual.y + dir * MIN_GAP_Y;
    } else {
      const dir = Math.abs(physDx) > EPS ? Math.sign(physDx) : (Math.sign(visualDx) || 1);
      outX = localVisual.x + dir * MIN_GAP_X;
    }
  }

  return { x: outX, y: outY, corrected: true };
}
