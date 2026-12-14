import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  PLATFORMS,
  TICK_RATE,
  isFloorPlatform,
  type Platform,
} from "./constants.js";

/** Full visual/hit size of one item box, in world units. */
export const BOX_WIDTH = 56;
export const BOX_HEIGHT = 44;
export const BOX_HALF_WIDTH = BOX_WIDTH / 2;
export const BOX_HALF_HEIGHT = BOX_HEIGHT / 2;

/** Distance from the platform surface to the centre of its suspended box. */
export const BOX_HEIGHT_ABOVE_PLATFORM = 86;

/** A box delivers one item, then stays empty for exactly fifteen seconds. */
export const BOX_EMPTY_SECONDS = 15;
export const BOX_EMPTY_TICKS = BOX_EMPTY_SECONDS * TICK_RATE;

/** Small activation bounce, replicated so every client plays it together. */
export const BOX_HIT_ANIM_SECONDS = 0.4;
export const BOX_HIT_ANIM_TICKS = Math.round(BOX_HIT_ANIM_SECONDS * TICK_RATE);

/** Vertical tolerance used by the swept "head crosses the bottom edge" test. */
export const BOX_HIT_TOLERANCE = 2;

/** Generated item tuning: pop upwards, fall slightly and hover. */
export const BOX_ITEM_SIZE = 26;
export const BOX_ITEM_HALF = BOX_ITEM_SIZE / 2;
export const BOX_ITEM_POP_VELOCITY = -300;
export const BOX_ITEM_GRAVITY = 900;
/**
 * Hover position as a signed offset from the box centre. It is negative, so
 * the item rises above the box, falls a few units and floats there.
 */
export const BOX_ITEM_FLOAT_OFFSET = -(BOX_HALF_HEIGHT + BOX_ITEM_HALF + 8);

export interface BoxPosition {
  x: number;
  y: number;
}

export interface BoxDefinition extends BoxPosition {
  /** Stable server id; also used as the key of the replicated `boxes` map. */
  id: string;
}

export interface BoxPlayerLike {
  x: number;
  y: number;
  prevY?: number;
  vy: number;
}

export interface BoxLike extends BoxPosition {}

export interface BoxItemBody extends BoxPosition {
  vy: number;
  floatY: number;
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

/**
 * One box suspended over each raised platform. They are deliberately NOT part
 * of the platform list: boxes are decorative, non-solid and can never block a
 * jump or a walk-through.
 */
export function boxDefinitionsForPlatforms(
  platforms: readonly Platform[] = PLATFORMS,
): readonly BoxDefinition[] {
  return platforms
    .filter((platform, index) => !isFloorPlatform(platform, index))
    .map((platform, index) => ({
      id: `box-${index + 1}`,
      x: platform.x,
      y: platformTop(platform) - BOX_HEIGHT_ABOVE_PLATFORM,
    }));
}

export const BOX_DEFINITIONS: readonly BoxDefinition[] =
  boxDefinitionsForPlatforms(PLATFORMS);

export function boxDefinitionById(id: string): BoxDefinition | undefined {
  return BOX_DEFINITIONS.find((box) => box.id === id);
}

/** True when the whole box rectangle is inside the playable arena. */
export function isBoxPositionInBounds(position: BoxPosition): boolean {
  return (
    position.x >= BOX_HALF_WIDTH &&
    position.x <= ARENA_WIDTH - BOX_HALF_WIDTH &&
    position.y >= BOX_HALF_HEIGHT &&
    position.y <= ARENA_HEIGHT - BOX_HALF_HEIGHT
  );
}

/** True when the box rectangle penetrates a platform rectangle. */
export function isBoxInsidePlatform(
  position: BoxPosition,
  platforms: readonly Platform[] = PLATFORMS,
): boolean {
  for (const platform of platforms) {
    const overlapsX =
      position.x + BOX_HALF_WIDTH > platformLeft(platform) &&
      position.x - BOX_HALF_WIDTH < platformRight(platform);
    const overlapsY =
      position.y + BOX_HALF_HEIGHT > platformTop(platform) &&
      position.y - BOX_HALF_HEIGHT < platformBottom(platform);
    if (overlapsX && overlapsY) return true;
  }
  return false;
}

/** A valid box is inside the arena and does not intersect a solid platform. */
export function isBoxPositionValid(
  position: BoxPosition,
  platforms: readonly Platform[] = PLATFORMS,
): boolean {
  return (
    isBoxPositionInBounds(position) &&
    !isBoxInsidePlatform(position, platforms)
  );
}

/**
 * Detect a hit from below using the same swept movement data as the stomp
 * solver.
 *
 * The player's head must start at or below the bottom edge of the box and end
 * at or above it during the current tick, while moving upwards and overlapping
 * the box horizontally. A lateral contact never crosses the bottom edge and a
 * contact from above moves downwards, so neither can activate the box.
 */
export function playerHitsBoxFromBelow(
  player: BoxPlayerLike,
  box: BoxLike,
): boolean {
  if (!(player.vy < 0)) return false;

  const previousY = player.prevY ?? player.y;
  const previousHead = previousY - PLAYER_HALF_HEIGHT;
  const head = player.y - PLAYER_HALF_HEIGHT;
  const boxBottom = box.y + BOX_HALF_HEIGHT;

  const overlapsHorizontally =
    Math.abs(player.x - box.x) <=
    PLAYER_HALF_WIDTH + BOX_HALF_WIDTH - 0.5;
  if (!overlapsHorizontally) return false;

  return (
    previousHead >= boxBottom - BOX_HIT_TOLERANCE &&
    head <= boxBottom + BOX_HIT_TOLERANCE
  );
}

/** True when a player rectangle touches an item rectangle. */
export function playerTouchesBoxItem(
  player: BoxPlayerLike,
  item: BoxPosition,
): boolean {
  return (
    Math.abs(player.x - item.x) <= PLAYER_HALF_WIDTH + BOX_ITEM_HALF &&
    Math.abs(player.y - item.y) <= PLAYER_HALF_HEIGHT + BOX_ITEM_HALF
  );
}

/**
 * Advance the generated item. It is launched upwards with
 * `BOX_ITEM_POP_VELOCITY`, falls under gravity and stops at `floatY`, where it
 * hovers until a player collects it.
 */
export function stepBoxItem(item: BoxItemBody, dt: number): void {
  if (item.vy === 0 && item.y === item.floatY) return;

  item.vy += BOX_ITEM_GRAVITY * dt;
  item.y += item.vy * dt;

  if (item.vy >= 0 && item.y >= item.floatY) {
    item.y = item.floatY;
    item.vy = 0;
  }
}
