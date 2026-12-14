/**
 * The locally controlled player, once the authoritative state includes it.
 *
 * `room.state` is only a container: during the join handshake the SDK creates
 * an empty reflected state before the first `ROOM_STATE` snapshot is decoded,
 * so the map may still be empty even though `room.state` is truthy.
 */
export function getLocalPlayer(
  room: any,
  sessionId: string = room?.sessionId,
): any {
  return room?.state?.players?.get?.(sessionId);
}

export interface WaitForLocalPlayerOptions {
  /** Session to wait for; defaults to the room's own session. */
  sessionId?: string;
  /**
   * Optional upper bound. The first state snapshot normally arrives right
   * after the join handshake, so a room that never publishes the local player
   * is broken; without a bound the scene would stay on "Conectando…" forever.
   */
  timeoutMs?: number;
}

/** The room handshake completed but the local player never appeared. */
export class LocalPlayerTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`local player did not appear within ${timeoutMs}ms`);
    this.name = "LocalPlayerTimeoutError";
  }
}

const sessionIdOf = (
  room: any,
  options?: string | WaitForLocalPlayerOptions,
): string =>
  typeof options === "string"
    ? options
    : options?.sessionId ?? room?.sessionId;

/**
 * Resolve once `room.state.players` contains the local session.
 *
 * This must not depend on `room.state` being falsy/truthy: `joinById` resolves
 * as soon as the join handshake arrives, and the first state snapshot is
 * delivered afterwards. Waiting for the player entry closes that race and
 * avoids creating the scene with an empty state.
 *
 * Resolves with `undefined` if the room is left before the player appears, so
 * callers can distinguish "no longer relevant" from a missing player. When a
 * `timeoutMs` is supplied, a room that never delivers the player rejects with
 * {@link LocalPlayerTimeoutError} instead of waiting forever.
 */
export function waitForLocalPlayer(
  room: any,
  options?: string | WaitForLocalPlayerOptions,
): Promise<any> {
  const sessionId = sessionIdOf(room, options);
  const timeoutMs =
    typeof options === "string" ? undefined : options?.timeoutMs;

  const current = getLocalPlayer(room, sessionId);
  if (current) return Promise.resolve(current);

  return new Promise<any>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = () => {
      room.onStateChange.remove(onStateChange);
      room.onLeave.remove(onLeave);
      if (timer !== undefined) clearTimeout(timer);
    };

    const onStateChange = () => {
      const player = getLocalPlayer(room, sessionId);
      if (!player) return;
      finish();
      resolve(player);
    };

    const onLeave = () => {
      finish();
      resolve(undefined);
    };

    room.onStateChange(onStateChange);
    room.onLeave(onLeave);

    if (timeoutMs !== undefined) {
      timer = setTimeout(() => {
        finish();
        reject(new LocalPlayerTimeoutError(timeoutMs));
      }, timeoutMs);
    }

    // The state may have changed between the first read and the subscription.
    onStateChange();
  });
}
