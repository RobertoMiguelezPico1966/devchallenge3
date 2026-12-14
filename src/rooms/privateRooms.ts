import { matchMaker } from "colyseus";
import { GAME_MODE_CAREER, normalizeGameMode, type GameMode } from "../shared/gameModes.js";
import { MAP_IDS, MapId, validateMapId } from "../shared/maps.js";
import {
  isValidPrivateCode,
  normalizePrivateCode,
  type PrivateRoomError,
} from "../shared/privateRoom.js";

export type PrivateRoomLookup =
  | { ok: true; roomId: string; mode: GameMode; map: MapId; code: string }
  | { ok: false; error: PrivateRoomError };

/**
 * Resolve a shareable code to its private room. The endpoint never exposes the
 * room id unless the code is valid, and the room's `onAuth` checks the code
 * again before the seat is actually assigned.
 */
export async function findPrivateRoomByCode(
  rawCode: unknown,
): Promise<PrivateRoomLookup> {
  const code = normalizePrivateCode(rawCode);
  if (!isValidPrivateCode(code)) {
    return { ok: false, error: "invalid-code" };
  }

  const rooms = await matchMaker.query({
    name: "my_room",
    private: true,
    privateCode: code,
  } as any);

  const room = rooms[0];
  if (!room) {
    return { ok: false, error: "not-found" };
  }

  // A room that reached its capacity is both `locked` and full. Check the
  // capacity first so the player gets the accurate "sala llena" message.
  if (
    typeof room.clients === "number" &&
    typeof room.maxClients === "number" &&
    room.clients >= room.maxClients
  ) {
    return { ok: false, error: "full" };
  }

  if (room.locked) {
    return { ok: false, error: "in-progress" };
  }

  const resolvedMode = normalizeGameMode(room.metadata?.mode ?? GAME_MODE_CAREER);
  const resolvedMap = validateMapId(room.metadata?.map);
  return {
    ok: true,
    roomId: room.roomId,
    mode: resolvedMode,
    map: resolvedMap,
    code,
  };
}

/** HTTP status used by `/api/private-room` for every lookup failure. */
export function privateRoomErrorStatus(error: PrivateRoomError): number {
  switch (error) {
    case "full":
    case "in-progress":
      return 409;
    case "invalid-code":
    case "not-found":
    default:
      return 404;
  }
}
