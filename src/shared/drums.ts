import { JUMP_VELOCITY, type Platform } from "./constants.js";
import { MAP_IDS, getPlatformsForMap, type MapId } from "./maps.js";

export interface DrumDefinition {
  id: string;
  x: number;
  top: number;
  width: number;
  height: number;
}

export const DRUM_BOUNCE_VELOCITY = 720;
export const DRUM_TARGET_CLEARANCE = 12;

const FLOOR_TOP = 672;
const DRUM_HEIGHT = 24;
// Floating above the floor: players can walk under and can land on top from a jump.
const DRUM_TOP_LOW = FLOOR_TOP - 92; // 580
// Mid-height drum: reachable by a normal jump from platform 1 (top 602).
const DRUM_TOP_MID = 500;

function drum(
  id: string,
  x: number,
  top = DRUM_TOP_LOW,
  width = 56,
): DrumDefinition {
  return { id, x, top, width, height: DRUM_HEIGHT };
}

/**
 * Five drums spread across MUSICA (left to right), with height variety.
 * Every drum sits in a column free of platform undersides above its top, so
 * the bounce arc is never cut short. Narrow edge gaps use slimmer bodies so
 * solids never overlap adjacent platforms.
 */
export const MUSICA_DRUMS: readonly DrumDefinition[] = [
  drum("musica-drum-left", 72, DRUM_TOP_LOW, 56),
  drum("musica-drum-left-mid", 220, DRUM_TOP_LOW, 56),
  drum("musica-drum-center", 790, DRUM_TOP_MID, 56),
  drum("musica-drum-right-mid", 1425, DRUM_TOP_LOW, 40),
  drum("musica-drum-right", 1890, DRUM_TOP_LOW, 40),
];

/** Platform index (in getPlatformsForMap(MUSICA)) each drum helps reach. */
export const MUSICA_DRUM_TARGETS: Readonly<Record<string, number>> = {
  "musica-drum-left": 3,
  "musica-drum-left-mid": 4,
  "musica-drum-center": 6,
  "musica-drum-right-mid": 9,
  "musica-drum-right": 10,
};

const EMPTY_DRUMS: readonly DrumDefinition[] = [];
const EMPTY_PLATFORMS: readonly Platform[] = [];

export function drumsForMap(map: MapId): readonly DrumDefinition[] {
  return map === MAP_IDS.MUSICA ? MUSICA_DRUMS : EMPTY_DRUMS;
}

export function drumToPlatform(drum: DrumDefinition): Platform {
  return {
    x: drum.x,
    y: drum.top + drum.height / 2,
    width: drum.width,
    height: drum.height,
  };
}

function drumPlatforms(drums: readonly DrumDefinition[]): readonly Platform[] {
  if (drums.length === 0) return EMPTY_PLATFORMS;
  return drums.map(drumToPlatform);
}

export function drumPlatformsForMap(map: MapId): readonly Platform[] {
  return drumPlatforms(drumsForMap(map));
}

const MUSICA_MOVEMENT_PLATFORMS: readonly Platform[] = [
  ...getPlatformsForMap(MAP_IDS.MUSICA),
  ...drumPlatforms(MUSICA_DRUMS),
];

export function movementPlatformsForMap(map: MapId): readonly Platform[] {
  return map === MAP_IDS.MUSICA
    ? MUSICA_MOVEMENT_PLATFORMS
    : getPlatformsForMap(map);
}

export function drumBounceVelocityForJump(jumpVelocity: number): number {
  const base = Math.abs(JUMP_VELOCITY);
  const current = Math.abs(jumpVelocity);
  const scale = current > 0 ? current / base : 1;
  return DRUM_BOUNCE_VELOCITY * scale;
}
