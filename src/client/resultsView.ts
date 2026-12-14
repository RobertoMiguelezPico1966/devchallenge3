import { CAREER_TARGET_SUSHI } from "../shared/careerMode.js";
import {
  GAME_MODE_CAREER,
  GAME_MODE_LABEL,
  GAME_MODE_TIME,
  normalizeGameMode,
  type GameMode,
} from "../shared/gameModes.js";

/** Human-readable names for the replicated ninja colors. */
export const NINJA_DISPLAY_NAME: Record<string, string> = {
  blue: "AZUL",
  red: "ROJO",
  green: "VERDE",
  purple: "MORADO",
};

export interface StandingSource {
  sessionId: string;
  ninja: string;
  /** Player-chosen display name; older rows fall back to the ninja label. */
  name?: string;
  sushi: number;
  /** Authoritative 1-based position, when the server published one. */
  position?: number;
  /** True only for the single winner of a non-drawn match. */
  isWinner?: boolean;
}

export interface StandingRow extends StandingSource {
  name: string;
  isLocal: boolean;
}

export function ninjaDisplayName(ninja: string | undefined): string {
  if (!ninja) return "NINJA";
  return NINJA_DISPLAY_NAME[ninja] ?? ninja.toUpperCase();
}

/**
 * Label describing how the match ended. `winningSushi` comes from the
 * authoritative result; the mode only decides which objective was played.
 */
export function matchEndReason(
  mode: unknown,
  winningSushi: number,
  isDraw: boolean,
): string {
  const normalized = normalizeGameMode(mode);

  if (normalized === GAME_MODE_TIME) {
    return `TIEMPO AGOTADO · ${GAME_MODE_LABEL[GAME_MODE_TIME]}`;
  }

  if (isDraw) {
    return `EMPATE EN ${GAME_MODE_LABEL[GAME_MODE_CAREER]} · ${CAREER_TARGET_SUSHI} SUSHI`;
  }

  if (winningSushi >= CAREER_TARGET_SUSHI) {
    return `VICTORIA EN ${GAME_MODE_LABEL[GAME_MODE_CAREER]} · META ${CAREER_TARGET_SUSHI}`;
  }

  return `${GAME_MODE_LABEL[GAME_MODE_CAREER]} FINALIZADA`;
}

/** Winner/draw headline built from the replicated result. */
export function matchOutcome(
  mode: unknown,
  winnerNinja: string | undefined,
  winningSushi: number,
  isDraw: boolean,
  winnerName?: string,
): string {
  if (isDraw) {
    return `EMPATE · ${winningSushi} SUSHI`;
  }

  if (!winnerNinja) {
    return "SIN GANADOR";
  }

  const modeLabel = GAME_MODE_LABEL[normalizeGameMode(mode)];
  const champion = winnerName?.trim() || ninjaDisplayName(winnerNinja);
  return `GANADOR: ${champion} · ${winningSushi} SUSHI · ${modeLabel}`;
}

/**
 * Order the authoritative standings for display. The server already publishes
 * a position; the sushi sort is only a fallback for rooms that finished before
 * the classification field existed.
 */
export function buildStandingRows(
  sources: readonly StandingSource[],
  localSessionId: string | undefined,
): StandingRow[] {
  return [...sources]
    .sort((a, b) => {
      if (a.position != null && b.position != null) {
        return a.position - b.position;
      }

      const bySushi = (b.sushi ?? 0) - (a.sushi ?? 0);
      if (bySushi !== 0) return bySushi;

      // Mirror the server's deterministic tie-break so the fallback never
      // disagrees with a frozen classification.
      return a.sessionId.localeCompare(b.sessionId);
    })
    .map((source) => ({
      ...source,
      sushi: source.sushi ?? 0,
      name: source.name?.trim() || ninjaDisplayName(source.ninja),
      isLocal: source.sessionId === localSessionId,
    }));
}

/** Resolve a game mode for the end-of-match label without throwing. */
export function modeOf(value: unknown): GameMode {
  return normalizeGameMode(value);
}
