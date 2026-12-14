/**
 * Shared lobby contract.
 *
 * The lobby is a real waiting room: players join, see each other and only the
 * host can start the match. The request is a client message, but every rule is
 * validated by the server, which owns `MyRoomState.hostId` and the match phase.
 */

/** Client -> server request to start the match from the lobby. */
export const START_MATCH_MESSAGE = "start-match";

/**
 * Server -> client reply when a start request is refused. The payload is a
 * {@link MatchStartDenial} string so the UI can explain why nothing happened.
 */
export const MATCH_START_DENIED_MESSAGE = "match-start-denied";

/** Why the server refused a start request. */
export type MatchStartDenial =
  | "not-host"
  | "not-waiting"
  | "not-enough-players";

/** Maximum number of players that fit in a lobby and in the arena. */
export const MAX_PLAYERS = 4;
