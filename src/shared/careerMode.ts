import {
  resolveHighestScore,
  type MatchResult,
  type ScoreSnapshot,
} from "./matchResult.js";

/**
 * Carrera mode tuning and result resolution.
 *
 * The target is part of the shared rules so the server can enforce it and the
 * client can render the same objective without duplicating magic numbers.
 */
export const CAREER_TARGET_SUSHI = 35;

/** One player's score snapshot used when resolving the match result. */
export type CareerScore = ScoreSnapshot;

/** Replicated outcome of a Carrera match (empty winner fields on a draw). */
export type CareerResult = MatchResult;

/**
 * Resolve the winner once the current tick's score changes have been applied.
 *
 * Returns `null` while nobody has reached the target. Among every player at or
 * above the target, the highest sushi count wins; an exact tie is a draw.
 */
export function resolveCareerResult(
  scores: readonly CareerScore[],
  target: number = CAREER_TARGET_SUSHI,
): CareerResult | null {
  const contenders = scores.filter((score) => score.sushi >= target);
  if (contenders.length === 0) return null;
  return resolveHighestScore(contenders);
}
