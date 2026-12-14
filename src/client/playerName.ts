import {
  DEFAULT_PLAYER_NAME,
  normalizePlayerName,
} from "../shared/playerName.js";

const STORAGE_KEY = "devchallenge3.playerName";

/**
 * Name chosen in the menu. It lives for the browser session, so going back to
 * the menu or joining another room keeps the same name. `sessionStorage` also
 * survives a reload in the same tab without turning the choice into a new
 * default for future sessions.
 */
let sessionName: string | undefined;

export function getSessionPlayerName(): string {
  if (sessionName !== undefined) return sessionName;

  try {
    const stored = globalThis.sessionStorage?.getItem(STORAGE_KEY);
    sessionName =
      stored == null ? DEFAULT_PLAYER_NAME : normalizePlayerName(stored);
  } catch {
    sessionName = DEFAULT_PLAYER_NAME;
  }

  return sessionName;
}

/** Normalize, remember and return the active name. */
export function setSessionPlayerName(value: unknown): string {
  const name = normalizePlayerName(value);
  sessionName = name;

  try {
    globalThis.sessionStorage?.setItem(STORAGE_KEY, name);
  } catch {
    // Private browsing modes can reject storage; the in-memory value still
    // keeps the name for the rest of the session.
  }

  return name;
}
