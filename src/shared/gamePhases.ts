import { TICK_RATE } from "./constants.js";

/** Waiting for enough players to begin the countdown. */
export const PHASE_WAITING = "waiting";
/** Pre-match countdown; gameplay inputs are ignored. */
export const PHASE_COUNTDOWN = "countdown";
/** Match in progress. */
export const PHASE_PLAYING = "playing";
/** Match finished; results are preserved and gameplay is frozen. */
export const PHASE_FINISHED = "finished";

export type GamePhase =
  | typeof PHASE_WAITING
  | typeof PHASE_COUNTDOWN
  | typeof PHASE_PLAYING
  | typeof PHASE_FINISHED;

/** Minimum number of connected players required to start a match. */
export const MIN_PLAYERS_TO_START = 2;

/** Length of the pre-match countdown. */
export const COUNTDOWN_SECONDS = 3;

/** Countdown length expressed in authoritative server ticks. */
export const COUNTDOWN_TICKS = COUNTDOWN_SECONDS * TICK_RATE;
