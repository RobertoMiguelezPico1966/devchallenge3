import {
  ARENA_WIDTH,
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  TICK_RATE,
} from "./constants.js";

export const MUSIC_NOTE_SIZE = 28;
export const MUSIC_NOTE_HALF = MUSIC_NOTE_SIZE / 2;

export const MUSIC_NOTE_SPEED = 130; // slow, readable
export const MUSIC_NOTE_MIN_X = -MUSIC_NOTE_SIZE;
export const MUSIC_NOTE_MAX_X = ARENA_WIDTH + MUSIC_NOTE_SIZE;

export const MUSIC_NOTE_FIRST_SPAWN_TICKS = 5 * TICK_RATE;
export const MUSIC_NOTE_MIN_INTERVAL_TICKS = Math.round(2.2 * TICK_RATE);
export const MUSIC_NOTE_MAX_INTERVAL_TICKS = Math.round(3.8 * TICK_RATE);
export const MUSIC_NOTE_BURST_GAP_TICKS = Math.round(0.9 * TICK_RATE);
export const MUSIC_NOTE_REST_TICKS = Math.round(2.5 * TICK_RATE);
export const MUSIC_NOTE_MAX_ACTIVE = 4;

export interface MusicNoteLane {
  id: string;
  y: number;
  dir: 1 | -1;
}

/**
 * Upper-platform lanes only. Y is the note center. These stay above the floor
 * play area and cross elevated platform routes without sweeping the ground.
 */
export const MUSIC_NOTE_LANES: readonly MusicNoteLane[] = [
  { id: "lane-top-left", y: 286, dir: 1 },
  { id: "lane-mid-right", y: 346, dir: -1 },
  { id: "lane-center", y: 378, dir: 1 },
  { id: "lane-right", y: 294, dir: -1 },
];

export interface MusicNoteBody {
  x: number;
  y: number;
  vx: number;
}

export interface MusicNotePlayerLike {
  x: number;
  y: number;
}

export function musicNoteSpawnX(dir: 1 | -1): number {
  return dir === 1 ? MUSIC_NOTE_MIN_X : MUSIC_NOTE_MAX_X;
}

export function stepMusicNote(note: MusicNoteBody, dt: number): boolean {
  note.x += note.vx * dt;
  return note.x >= MUSIC_NOTE_MIN_X && note.x <= MUSIC_NOTE_MAX_X;
}

export function musicNoteTouchesPlayer(
  note: MusicNoteBody,
  player: MusicNotePlayerLike,
): boolean {
  return (
    Math.abs(player.x - note.x) <= PLAYER_HALF_WIDTH + MUSIC_NOTE_HALF &&
    Math.abs(player.y - note.y) <= PLAYER_HALF_HEIGHT + MUSIC_NOTE_HALF
  );
}

export function nextMusicNoteSpawnDelay(
  random: () => number,
  burstRemaining: number,
): number {
  if (burstRemaining > 0) return MUSIC_NOTE_BURST_GAP_TICKS;
  const span = MUSIC_NOTE_MAX_INTERVAL_TICKS - MUSIC_NOTE_MIN_INTERVAL_TICKS + 1;
  const roll = Math.floor(clamp01(random()) * span);
  return MUSIC_NOTE_MIN_INTERVAL_TICKS + Math.min(span - 1, roll);
}

export function pickMusicNoteLane(
  random: () => number,
  previousLaneId?: string,
): MusicNoteLane {
  const pool = MUSIC_NOTE_LANES.filter((lane) => lane.id !== previousLaneId);
  const source = pool.length > 0 ? pool : MUSIC_NOTE_LANES;
  const index = Math.floor(clamp01(random()) * source.length);
  return source[Math.min(source.length - 1, index)];
}

export function shouldSpawnMusicNoteBurst(random: () => number): boolean {
  return clamp01(random()) < 0.35;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}
