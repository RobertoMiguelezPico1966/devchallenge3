import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  PLATFORMS,
  type Platform,
} from "./constants.js";
import { getPlatformsForMap, MAP_IDS } from "./maps.js";
import {
  MINE_RAIL_EDGE_MARGIN,
  isPositionOnMineRail,
  mineRailSpans,
} from "./mineRails.js";

/**
 * Maximum number of pieces alive at once. It counts both normal map pieces and
 * the temporary pieces dropped by a stomp, so the total can never exceed it.
 */
export const SUSHI_COUNT = 10;

/**
 * Full width/height of one piece, in world units. This is both the visual size
 * used by the client and the pickup size, so what the player sees is what they
 * can collect.
 */
export const SUSHI_SIZE = 40;
export const SUSHI_HALF = SUSHI_SIZE / 2;

/** Minimum distance between the centres of two pieces. */
export const SUSHI_MIN_SPACING = 64;

/** Keep pieces slightly away from the arena edges. */
const SUSHI_EDGE_MARGIN = 4;

/** Extra clearance used when respawning so a piece never pops onto a player. */
const SUSHI_PLAYER_CLEARANCE = 8;

/** Server-side physics for dropped pieces. */
export const SUSHI_GRAVITY = 1100;
export const SUSHI_MAX_FALL_SPEED = 900;
export const SUSHI_BOUNCE = 0.45;
export const SUSHI_MIN_BOUNCE_SPEED = 70;
export const SUSHI_GROUND_FRICTION = 4;
export const SUSHI_WALL_BOUNCE = 0.35;
export const SUSHI_DROP_HORIZONTAL_SPEED = 190;
export const SUSHI_DROP_VERTICAL_SPEED = -330;
const SUSHI_PHYSICS_EPS = 0.0001;

export interface SushiPosition {
  x: number;
  y: number;
}

export interface SushiBody extends SushiPosition {
  vx: number;
  vy: number;
  grounded: boolean;
}

export interface SushiPlayerLike {
  x: number;
  y: number;
}

function platformLeft(platform: Platform): number {
  return platform.x - platform.width / 2;
}

function platformRight(platform: Platform): number {
  return platform.x + platform.width / 2;
}

function platformTop(platform: Platform): number {
  return platform.y - platform.height / 2;
}

function platformBottom(platform: Platform): number {
  return platform.y + platform.height / 2;
}

/** True when the piece rectangle penetrates a platform rectangle. */
export function isSushiPositionInsidePlatform(
  position: SushiPosition,
  margin = SUSHI_HALF,
  platforms: readonly Platform[] = PLATFORMS,
): boolean {
  for (const platform of platforms) {
    const overlapsX =
      position.x + margin > platformLeft(platform) &&
      position.x - margin < platformRight(platform);
    const overlapsY =
      position.y + margin > platformTop(platform) &&
      position.y - margin < platformBottom(platform);
    if (overlapsX && overlapsY) return true;
  }
  return false;
}

/** True when the whole piece is inside the playable arena. */
export function isSushiPositionInBounds(position: SushiPosition): boolean {
  return (
    position.x >= SUSHI_HALF &&
    position.x <= ARENA_WIDTH - SUSHI_HALF &&
    position.y >= SUSHI_HALF &&
    position.y <= ARENA_HEIGHT - SUSHI_HALF
  );
}

/** True when a player rectangle touches a piece rectangle. */
export function playerTouchesSushi(
  player: SushiPlayerLike,
  sushi: SushiPosition,
): boolean {
  return (
    Math.abs(player.x - sushi.x) <= PLAYER_HALF_WIDTH + SUSHI_HALF &&
    Math.abs(player.y - sushi.y) <= PLAYER_HALF_HEIGHT + SUSHI_HALF
  );
}

function touchesPlayer(
  position: SushiPosition,
  player: SushiPlayerLike,
): boolean {
  return (
    Math.abs(player.x - position.x) <
      PLAYER_HALF_WIDTH + SUSHI_HALF + SUSHI_PLAYER_CLEARANCE &&
    Math.abs(player.y - position.y) <
      PLAYER_HALF_HEIGHT + SUSHI_HALF + SUSHI_PLAYER_CLEARANCE
  );
}

function hasMinimumSpacing(
  position: SushiPosition,
  others: readonly SushiPosition[],
  minSpacing: number,
): boolean {
  return others.every(
    (other) =>
      Math.hypot(position.x - other.x, position.y - other.y) >= minSpacing,
  );
}

export function isValidSushiPosition(
  position: SushiPosition,
  existing: readonly SushiPosition[] = [],
  players: readonly SushiPlayerLike[] = [],
  minSpacing = SUSHI_MIN_SPACING,
  platforms: readonly Platform[] = PLATFORMS,
): boolean {
  if (!isSushiPositionInBounds(position)) return false;
  if (isSushiPositionInsidePlatform(position, SUSHI_HALF, platforms)) return false;
  if (!hasMinimumSpacing(position, existing, minSpacing)) return false;
  return players.every((player) => !touchesPlayer(position, player));
}

/** A random resting position on top of one of the existing surfaces. */
function randomSurfacePosition(
  random: () => number,
  platforms: readonly Platform[] = PLATFORMS,
): SushiPosition {
  const index = Math.min(
    platforms.length - 1,
    Math.floor(random() * platforms.length),
  );
  const platform = platforms[Math.max(0, index)];
  const left =
    platformLeft(platform) + SUSHI_HALF + SUSHI_EDGE_MARGIN;
  const right =
    platformRight(platform) - SUSHI_HALF - SUSHI_EDGE_MARGIN;
  const usable = Math.max(0, right - left);
  return {
    x: left + random() * usable,
    y: platformTop(platform) - SUSHI_HALF,
  };
}

/** Deterministic grid of valid resting positions, used as a fallback. */
function surfaceSlots(
  platforms: readonly Platform[] = PLATFORMS,
): SushiPosition[] {
  const slots: SushiPosition[] = [];

  for (const platform of platforms) {
    const left =
      platformLeft(platform) + SUSHI_HALF + SUSHI_EDGE_MARGIN;
    const right =
      platformRight(platform) - SUSHI_HALF - SUSHI_EDGE_MARGIN;
    const usable = right - left;
    if (usable < 0) continue;

    const columns = Math.max(1, Math.floor(usable / SUSHI_MIN_SPACING) + 1);
    const y = platformTop(platform) - SUSHI_HALF;

    for (let index = 0; index < columns; index++) {
      const x =
        columns === 1
          ? (left + right) / 2
          : left + (usable * index) / (columns - 1);
      slots.push({ x, y });
    }
  }

  return slots;
}

function shuffle<T>(values: readonly T[], random: () => number): T[] {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    const value = copy[index];
    copy[index] = copy[swap];
    copy[swap] = value;
  }
  return copy;
}

/**
 * Generate `count` distinct, reachable pieces. Random resting surfaces are
 * preferred; a deterministic grid guarantees the full count if the sampler
 * cannot satisfy the spacing constraints.
 */
export function generateSushiPositions(
  count = SUSHI_COUNT,
  random: () => number = Math.random,
  avoid: readonly SushiPlayerLike[] = [],
  platforms: readonly Platform[] = PLATFORMS,
): SushiPosition[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`Invalid sushi count: ${count}`);
  }

  const positions: SushiPosition[] = [];
  const maxAttempts = Math.max(200, count * 200);

  for (let attempt = 0; attempt < maxAttempts && positions.length < count; attempt++) {
    const candidate = randomSurfacePosition(random, platforms);
    if (isValidSushiPosition(candidate, positions, avoid, SUSHI_MIN_SPACING, platforms)) {
      positions.push(candidate);
    }
  }

  if (positions.length < count) {
    for (const slot of shuffle(surfaceSlots(platforms), random)) {
      if (positions.length >= count) break;
      if (isValidSushiPosition(slot, positions, avoid, SUSHI_MIN_SPACING, platforms)) {
        positions.push(slot);
      }
    }
  }

  if (positions.length < count) {
    // Last resort: fill from the deterministic grid, still inside the arena and
    // outside platforms, without repeating an existing exact position.
    for (const slot of surfaceSlots(platforms)) {
      if (positions.length >= count) break;
      const duplicate = positions.some(
        (position) => position.x === slot.x && position.y === slot.y,
      );
      if (!duplicate) positions.push(slot);
    }
  }

  return positions.slice(0, count);
}

interface RailSector {
  left: number;
  right: number;
  y: number;
}

/**
 * Divide the mine rails into `count` consecutive sectors, proportional to each
 * rail stretch. Every sector gets exactly one piece, so the whole track is
 * covered instead of clustering near a single point.
 */
function railSectors(
  count: number,
  platforms: readonly Platform[] = PLATFORMS,
): RailSector[] {
  const spans = mineRailSpans(platforms)
    .map((span) => ({
      left: span.left + SUSHI_HALF + MINE_RAIL_EDGE_MARGIN,
      right: span.right - SUSHI_HALF - MINE_RAIL_EDGE_MARGIN,
      y: span.surfaceY - SUSHI_HALF,
    }))
    .filter((span) => span.right >= span.left);

  if (spans.length === 0 || count <= 0) return [];

  const totalWidth = spans.reduce(
    (sum, span) => sum + (span.right - span.left),
    0,
  );
  if (totalWidth <= 0) return [];

  const sectors: RailSector[] = [];
  let remaining = count;

  for (let index = 0; index < spans.length && remaining > 0; index++) {
    const span = spans[index];
    const width = span.right - span.left;
    const share =
      index === spans.length - 1
        ? remaining
        : Math.max(1, Math.round((count * width) / totalWidth));
    const pieces = Math.min(remaining, share);

    for (let piece = 0; piece < pieces; piece++) {
      sectors.push({
        left: span.left + (width * piece) / pieces,
        right: span.left + (width * (piece + 1)) / pieces,
        y: span.y,
      });
    }

    remaining -= pieces;
  }

  return sectors;
}

/**
 * Pick a spot inside one sector, keeping half the minimum spacing away from the
 * sector borders. If the random samples land on a shielded position (a player
 * spawn), a deterministic sweep still finds a free slot.
 */
function pickInRailSector(
  sector: RailSector,
  random: () => number,
  avoid: readonly SushiPlayerLike[],
): SushiPosition {
  const halfSpacing = Math.min(
    SUSHI_MIN_SPACING / 2,
    (sector.right - sector.left) / 2,
  );
  const left = sector.left + halfSpacing;
  const right = sector.right - halfSpacing;
  const center = (sector.left + sector.right) / 2;

  if (right <= left) return { x: center, y: sector.y };

  for (let attempt = 0; attempt < 32; attempt++) {
    const candidate = {
      x: left + random() * (right - left),
      y: sector.y,
    };
    if (avoid.every((player) => !touchesPlayer(candidate, player))) {
      return candidate;
    }
  }

  for (let step = 0; step < 32; step++) {
    const candidate = {
      x: left + ((right - left) * step) / 31,
      y: sector.y,
    };
    if (avoid.every((player) => !touchesPlayer(candidate, player))) {
      return candidate;
    }
  }

  return { x: center, y: sector.y };
}

/**
 * Normal MINA pieces rest on the gold rails only. The track is split into one
 * sector per piece, so every stretch receives a piece and no piece can land on
 * a catwalk or on the bare floor away from the rails.
 */
export function generateMineRailSushiPositions(
  count = SUSHI_COUNT,
  random: () => number = Math.random,
  avoid: readonly SushiPlayerLike[] = [],
  platforms: readonly Platform[] = PLATFORMS,
): SushiPosition[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`Invalid sushi count: ${count}`);
  }

  return railSectors(count, platforms).map((sector) =>
    pickInRailSector(sector, random, avoid),
  );
}

/** Evenly spaced resting positions along every mine rail stretch. */
function mineRailSlots(
  platforms: readonly Platform[] = PLATFORMS,
): SushiPosition[] {
  const slots: SushiPosition[] = [];

  for (const span of mineRailSpans(platforms)) {
    const left = span.left + SUSHI_HALF + MINE_RAIL_EDGE_MARGIN;
    const right = span.right - SUSHI_HALF - MINE_RAIL_EDGE_MARGIN;
    if (right < left) continue;

    const y = span.surfaceY - SUSHI_HALF;
    const columns = Math.max(
      1,
      Math.floor((right - left) / SUSHI_MIN_SPACING) + 1,
    );

    for (let index = 0; index < columns; index++) {
      slots.push({
        x:
          columns === 1
            ? (left + right) / 2
            : left + ((right - left) * index) / (columns - 1),
        y,
      });
    }
  }

  return slots;
}

/**
 * Replacement position for a collected MINA piece. The candidate pool is the
 * rail itself, so refills can never appear on the platforms or on the side
 * floor. Spacing and player clearance are respected, and the rail constraint is
 * never relaxed: even the crowded fallback stays on the track.
 */
export function pickMineRailSushiPosition(
  existing: readonly SushiPosition[] = [],
  players: readonly SushiPlayerLike[] = [],
  random: () => number = Math.random,
  platforms: readonly Platform[] = PLATFORMS,
): SushiPosition {
  const slots = shuffle(mineRailSlots(platforms), random);
  if (slots.length === 0) return { x: ARENA_WIDTH / 2, y: 0 };

  for (const slot of slots) {
    if (isValidSushiPosition(slot, existing, players, SUSHI_MIN_SPACING, platforms)) {
      return slot;
    }
  }

  // Relax only the spacing constraint; the piece must still rest on a rail and
  // stay clear of players.
  for (const slot of slots) {
    if (players.some((player) => touchesPlayer(slot, player))) continue;
    if (
      existing.some(
        (position) =>
          position.x === slot.x && position.y === slot.y,
      )
    ) {
      continue;
    }
    return slot;
  }

  return slots[0];
}

/** True when a piece of size `SUSHI_SIZE` is resting on the MINA rails. */
export function isSushiOnMineRail(
  position: SushiPosition,
  platforms: readonly Platform[] = PLATFORMS,
): boolean {
  return isPositionOnMineRail(position, SUSHI_HALF, platforms);
}

/**
 * Where a lost piece leaves the stomped player. It appears beside the victim,
 * slightly above the surface, moving away from the attacker and upwards.
 *
 * The spawn is deterministic (no random source) so every client observes the
 * same result and the room remains reproducible.
 */
export function getDroppedSushiSpawn(
  victim: SushiPlayerLike,
  attacker: SushiPlayerLike = victim,
): { position: SushiPosition; vx: number; vy: number } {
  // Always pop away from the attacker. When both share an X, use the right side.
  let direction = attacker.x <= victim.x ? 1 : -1;
  const offset = PLAYER_HALF_WIDTH + SUSHI_HALF + 6;
  const maxX = ARENA_WIDTH - SUSHI_HALF;
  const minX = SUSHI_HALF;

  // Near a wall, flip to the side that actually has room so the piece does not
  // spawn on top of the victim and get collected again immediately.
  if (victim.x + direction * offset > maxX) direction = -1;
  else if (victim.x + direction * offset < minX) direction = 1;

  const x = Math.min(maxX, Math.max(minX, victim.x + direction * offset));
  const y = Math.max(SUSHI_HALF, victim.y - 6);

  return {
    position: { x, y },
    vx: direction * SUSHI_DROP_HORIZONTAL_SPEED,
    vy: SUSHI_DROP_VERTICAL_SPEED,
  };
}

/**
 * Advance one dropped piece against the same static platforms players use.
 * The piece falls under gravity, bounces with a small restitution and settles
 * once its bounce is too weak. This runs only on the server; clients render the
 * replicated position without simulating anything locally.
 *
 * @param platforms Platforms to use for collision detection. Defaults to PLATFORMS.
 */
export function stepSushi(body: SushiBody, dt: number, platforms: readonly Platform[] = PLATFORMS): void {
  // A resting piece is already in contact with a surface.
  if (body.grounded && body.vx === 0 && body.vy === 0) return;

  const previousX = body.x;
  const previousY = body.y;

  body.vy = Math.min(body.vy + SUSHI_GRAVITY * dt, SUSHI_MAX_FALL_SPEED);
  body.x += body.vx * dt;

  // Arena walls are solid: reverse the horizontal impulse instead of leaving
  // the playable area.
  if (body.x < SUSHI_HALF) {
    body.x = SUSHI_HALF;
    if (body.vx < 0) body.vx = -body.vx * SUSHI_WALL_BOUNCE;
  } else if (body.x > ARENA_WIDTH - SUSHI_HALF) {
    body.x = ARENA_WIDTH - SUSHI_HALF;
    if (body.vx > 0) body.vx = -body.vx * SUSHI_WALL_BOUNCE;
  }

  // Horizontal collisions against platform sides (the Y position is still the
  // previous one at this point).
  for (const platform of platforms) {
    const top = platformTop(platform);
    const bottom = platformBottom(platform);
    const overlapsY =
      body.y + SUSHI_HALF > top && body.y - SUSHI_HALF < bottom;
    if (!overlapsY) continue;

    const left = platformLeft(platform);
    const right = platformRight(platform);
    if (
      body.vx > 0 &&
      previousX + SUSHI_HALF <= left + SUSHI_PHYSICS_EPS &&
      body.x + SUSHI_HALF > left
    ) {
      body.x = left - SUSHI_HALF;
      body.vx = -body.vx * SUSHI_WALL_BOUNCE;
    } else if (
      body.vx < 0 &&
      previousX - SUSHI_HALF >= right - SUSHI_PHYSICS_EPS &&
      body.x - SUSHI_HALF < right
    ) {
      body.x = right + SUSHI_HALF;
      body.vx = -body.vx * SUSHI_WALL_BOUNCE;
    }
  }

  body.y += body.vy * dt;

  let landed = false;
  for (const platform of platforms) {
    if (
      body.x + SUSHI_HALF <= platformLeft(platform) ||
      body.x - SUSHI_HALF >= platformRight(platform)
    ) {
      continue;
    }

    const top = platformTop(platform);
    const bottom = platformBottom(platform);

    if (
      body.vy >= 0 &&
      previousY + SUSHI_HALF <= top + SUSHI_PHYSICS_EPS &&
      body.y + SUSHI_HALF >= top
    ) {
      body.y = top - SUSHI_HALF;
      if (body.vy > SUSHI_MIN_BOUNCE_SPEED) {
        body.vy = -body.vy * SUSHI_BOUNCE;
        body.grounded = false;
      } else {
        body.vy = 0;
        body.grounded = true;
      }
      landed = true;
      break;
    }

    if (
      body.vy < 0 &&
      previousY - SUSHI_HALF >= bottom - SUSHI_PHYSICS_EPS &&
      body.y - SUSHI_HALF <= bottom
    ) {
      body.y = bottom + SUSHI_HALF;
      body.vy = 0;
    }
  }

  if (!landed) body.grounded = false;

  if (body.grounded) {
    // Ground friction slows the slide until the piece comes to rest.
    body.vx *= Math.exp(-SUSHI_GROUND_FRICTION * dt);
    if (Math.abs(body.vx) < 2) body.vx = 0;
  }

  // Keep the piece inside the arena even if it is knocked against an edge.
  if (body.y < SUSHI_HALF) {
    body.y = SUSHI_HALF;
    if (body.vy < 0) body.vy = 0;
  } else if (body.y > ARENA_HEIGHT - SUSHI_HALF) {
    body.y = ARENA_HEIGHT - SUSHI_HALF;
    if (body.vy > 0) body.vy = 0;
    body.grounded = true;
  }
}

/**
 * Pick one replacement position that does not overlap the remaining pieces or
 * any current player.
 */
export function pickSushiPosition(
  existing: readonly SushiPosition[] = [],
  players: readonly SushiPlayerLike[] = [],
  random: () => number = Math.random,
  platforms: readonly Platform[] = PLATFORMS,
): SushiPosition {
  for (let attempt = 0; attempt < 500; attempt++) {
    const candidate = randomSurfacePosition(random, platforms);
    if (isValidSushiPosition(candidate, existing, players, SUSHI_MIN_SPACING, platforms)) {
      return candidate;
    }
  }

  for (const slot of shuffle(surfaceSlots(platforms), random)) {
    if (isValidSushiPosition(slot, existing, players, SUSHI_MIN_SPACING, platforms)) return slot;
  }

  // Relax only the spacing constraint; never spawn inside a platform or on a
  // player, so a replacement can still be made in a crowded world.
  for (const slot of shuffle(surfaceSlots(platforms), random)) {
    if (!isSushiPositionInBounds(slot)) continue;
    if (isSushiPositionInsidePlatform(slot, SUSHI_HALF, platforms)) continue;
    if (players.some((player) => touchesPlayer(slot, player))) continue;
    if (
      existing.some(
        (position) => position.x === slot.x && position.y === slot.y,
      )
    ) {
      continue;
    }
    return slot;
  }

  return surfaceSlots(platforms)[0];
}
