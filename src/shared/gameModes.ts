/**
 * Game modes supported by a room.
 *
 * A room selects its mode when it is created (`createRoom(..., { mode })`) or
 * joined for the first time (`joinOrCreate(..., { mode })`). The default is
 * Carrera so the existing client keeps working unchanged.
 */
export const GAME_MODE_CAREER = "career";
export const GAME_MODE_TIME = "time";

export type GameMode = typeof GAME_MODE_CAREER | typeof GAME_MODE_TIME;

/** Human-readable mode names shared by the menu and the in-game HUD. */
export const GAME_MODE_LABEL: Record<GameMode, string> = {
  [GAME_MODE_CAREER]: "CARRERA",
  [GAME_MODE_TIME]: "CONTRARRELOJ",
};

/** Coerce an untrusted room option into a supported mode. */
export function normalizeGameMode(value: unknown): GameMode {
  return value === GAME_MODE_TIME ? GAME_MODE_TIME : GAME_MODE_CAREER;
}
