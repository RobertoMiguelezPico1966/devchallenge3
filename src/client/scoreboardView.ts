import { CAREER_TARGET_SUSHI } from "../shared/careerMode.js";
import { GAME_MODE_TIME } from "../shared/gameModes.js";
import { normalizePlayerName } from "../shared/playerName.js";

export interface ScoreboardPlayer {
  sessionId: string;
  name: string;
  sushi: number;
}

/**
 * Build the small in-match scoreboard. Session ids stay internal: players see
 * their chosen names and the local one is marked as `TÚ`.
 */
export function buildScoreboardLines(
  mode: unknown,
  players: readonly ScoreboardPlayer[],
  localSessionId: string | undefined,
): string[] {
  const ordered = [...players].sort((left, right) =>
    left.sessionId.localeCompare(right.sessionId),
  );
  const ownSushi =
    ordered.find((player) => player.sessionId === localSessionId)?.sushi ?? 0;

  // Carrera shows the shared target next to the local score; Contrarreloj only
  // needs the individual scores (the clock carries the objective).
  const lines =
    mode === GAME_MODE_TIME
      ? ["SUSHI"]
      : [`SUSHI: ${ownSushi} / ${CAREER_TARGET_SUSHI}`];

  for (const player of ordered) {
    const name = normalizePlayerName(player.name);
    const label =
      player.sessionId === localSessionId ? `${name} (TÚ)` : name;
    lines.push(`${label}  ${player.sushi ?? 0}`);
  }

  return lines;
}
