/**
 * Shared result resolution for the supported game modes.
 *
 * Both modes need the same replicated shape and the same "highest score wins,
 * exact tie is a draw" rule; they only differ in which scores are eligible.
 */

/** One player's score snapshot used when resolving a match result. */
export interface ScoreSnapshot {
  id: string;
  sushi: number;
  ninja: string;
}

/**
 * Replicated outcome of a match. `winnerId`/`winnerNinja` are empty on a draw;
 * `isDraw` distinguishes a draw from a still-undecided match.
 */
export interface MatchResult {
  winnerId: string;
  winnerNinja: string;
  winningSushi: number;
  isDraw: boolean;
}

/**
 * Pick the highest score among `scores`. Returns `null` when there is nobody to
 * rank. An exact tie for the highest score is a draw.
 */
export function resolveHighestScore(
  scores: readonly ScoreSnapshot[],
): MatchResult | null {
  if (scores.length === 0) return null;

  const winningSushi = Math.max(...scores.map((score) => score.sushi));
  const leaders = scores.filter((score) => score.sushi === winningSushi);
  const isDraw = leaders.length > 1;
  const winner = leaders[0];

  return {
    winnerId: isDraw ? "" : winner.id,
    winnerNinja: isDraw ? "" : winner.ninja,
    winningSushi,
    isDraw,
  };
}
