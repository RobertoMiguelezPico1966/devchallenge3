/**
 * Player display names.
 *
 * The client offers a free-text field, but the server normalizes every name
 * again before storing it in the replicated state. That keeps a modified
 * client from publishing empty, oversized or control-character names.
 */

/** Maximum number of characters kept from a player-chosen name. */
export const MAX_PLAYER_NAME_LENGTH = 16;

/** Name used when the player leaves the field empty or only writes spaces. */
export const DEFAULT_PLAYER_NAME = "Ninja";

/**
 * Trim, drop control characters, cap the length and fall back to the default
 * name. Safe to call with any value that arrives from a client option.
 */
export function normalizePlayerName(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_PLAYER_NAME;

  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, MAX_PLAYER_NAME_LENGTH)
    .trim();

  return cleaned.length > 0 ? cleaned : DEFAULT_PLAYER_NAME;
}
