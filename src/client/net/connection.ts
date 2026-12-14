import { ColyseusSDK } from "@colyseus/sdk";
import type { default as server } from "../../app.config.js";
import {
  GAME_MODE_CAREER,
  normalizeGameMode,
  type GameMode,
} from "../../shared/gameModes.js";
import {
  generateCreatorToken,
  isValidPrivateCode,
  normalizePrivateCode,
  type PrivateRoomError,
} from "../../shared/privateRoom.js";
import {
  DEFAULT_PLAYER_NAME,
  normalizePlayerName,
} from "../../shared/playerName.js";
import { MapId, DEFAULT_MAP_ID } from "../../shared/maps.js";

/** Failures that the menu can translate into a clear player-facing message. */
export type PrivateJoinFailure = PrivateRoomError | "network";

export class PrivateJoinError extends Error {
  constructor(readonly reason: PrivateJoinFailure) {
    super(reason);
    this.name = "PrivateJoinError";
  }
}

/**
 * Stages of the private-room join flow. Logging them separately makes it
 * possible to tell an unreachable HTTP endpoint apart from a room that is
 * genuinely missing/full/started and from a failed `joinById` call.
 */
export type PrivateJoinStage = "endpoint" | "lookup" | "join";
export type PrivateJoinEvent = "error" | "unavailable" | "timeout" | "retry";

export interface PrivateJoinLogEntry {
  stage: PrivateJoinStage;
  event: PrivateJoinEvent;
  detail: Record<string, unknown>;
}

export type PrivateJoinLogger = (entry: PrivateJoinLogEntry) => void;

const defaultPrivateJoinLogger: PrivateJoinLogger = (entry) => {
  const message = `[private-join:${entry.stage}] ${entry.event}`;
  if (entry.event === "unavailable") {
    console.info(message, entry.detail);
  } else {
    console.warn(message, entry.detail);
  }
};

/** How long a lookup is allowed to take before being treated as a network error. */
const PRIVATE_LOOKUP_TIMEOUT_MS = 5000;
/** How long `joinById` may stay pending before the menu is released again. */
const PRIVATE_JOIN_TIMEOUT_MS = 10000;
/** Total join attempts while the room is still reported as reachable. */
const PRIVATE_JOIN_ATTEMPTS = 2;
/**
 * How long the public `joinOrCreate` call may stay pending.
 *
 * The SDK only settles it when the room handshake (`JOIN_ROOM`) arrives or the
 * socket reports an error. A stalled matchmaking request, a socket upgrade
 * that never completes or a handshake frame that never finishes dispatch
 * leaves the promise pending forever, which used to freeze the menu on
 * "CONECTANDO PARTIDA PÚBLICA…" with no way back.
 */
const PUBLIC_JOIN_TIMEOUT_MS = 10000;

function describeError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      code: (error as any).code,
    };
  }
  return { message: String(error) };
}

function isPrivateRoomError(value: unknown): value is PrivateRoomError {
  return (
    value === "invalid-code" ||
    value === "not-found" ||
    value === "full" ||
    value === "in-progress"
  );
}

type ServerEndpoint = { httpBase: string; wsEndpoint: string };

function readConfiguredServerUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
  const raw = typeof env?.VITE_SERVER_URL === "string" ? env.VITE_SERVER_URL : "";
  return raw.trim();
}

/**
 * Resolve the backend endpoints used by the client.
 *
 * When VITE_SERVER_URL is undefined/empty (default), keep same-origin behavior:
 * HTTP uses relative URLs and WS uses the current page host/protocol.
 * When defined, both HTTP and WS point at that external server.
 */
export function resolveServerEndpoint(
  configuredUrl: string = readConfiguredServerUrl(),
  pageLocation: Pick<Location, "protocol" | "host"> | undefined = (globalThis as any).location,
): ServerEndpoint {
  const raw = configuredUrl.trim();
  if (raw) {
    try {
      const url = new URL(raw);
      const wsProtocol =
        url.protocol === "https:" || url.protocol === "wss:" ? "wss:" : "ws:";
      const httpProtocol =
        url.protocol === "https:" || url.protocol === "wss:" ? "https:" : "http:";
      const httpBase = `${httpProtocol}//${url.host}`;
      return {
        // no trailing slash; use it so /api/... joins cleanly.
        httpBase,
        wsEndpoint: `${wsProtocol}//${url.host}`,
      };
    } catch {
      // Invalid explicit config: fall back to same-origin default behavior.
    }
  }

  const protocol = pageLocation?.protocol === "https:" ? "wss" : "ws";
  const host = pageLocation?.host ?? "";
  return {
    httpBase: "",
    wsEndpoint: `${protocol}://${host}`,
  };
}

function createClient() {
  return new ColyseusSDK<typeof server>(resolveServerEndpoint().wsEndpoint);
}

/**
 * A public match cannot be left pending forever: the menu must always report a
 * result so the player can retry.
 */
export class PublicJoinTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`joinOrCreate timed out after ${timeoutMs}ms`);
    this.name = "PublicJoinTimeoutError";
  }
}

/** Minimal surface of the SDK client used by the public join, injectable for tests. */
export interface PublicJoinClient {
  joinOrCreate(
    roomName: string,
    options: Record<string, unknown>,
  ): Promise<any>;
}

export interface PublicJoinOptions {
  /** Upper bound for matchmaking + the room handshake. */
  timeoutMs?: number;
  /** Injectable client; defaults to a real one pointed at the page origin. */
  client?: PublicJoinClient;
}

/**
 * Join (or create) the shared room for the chosen mode and map. The `mode`
 * and `map` options are part of the matchmaking filter, so players who pick
 * different modes or maps never end up in the same room.
 *
 * The whole call is bounded. Without that bound a stalled handshake (socket
 * upgrade, seat reservation or `JOIN_ROOM` frame) left the public flow on
 * "CONECTANDO PARTIDA PÚBLICA…" indefinitely, while the private flow already
 * had timeouts. A room that arrives after the deadline is closed so it cannot
 * keep a second socket and seat alive.
 */
export async function connectToGameRoom(
  mode: GameMode = GAME_MODE_CAREER,
  map: MapId = DEFAULT_MAP_ID,
  name: string = DEFAULT_PLAYER_NAME,
  options: PublicJoinOptions = {},
) {
  const client = options.client ?? createClient();
  const timeoutMs = options.timeoutMs ?? PUBLIC_JOIN_TIMEOUT_MS;

  const room = await withTimeout(
    client.joinOrCreate("my_room", {
      mode,
      map,
      name: normalizePlayerName(name),
    }),
    timeoutMs,
    (lateRoom) => {
      void Promise.resolve(lateRoom?.leave?.()).catch(() => {});
    },
    (expiredMs) => new PublicJoinTimeoutError(expiredMs),
  );
  return { client, room };
}

/**
 * Create a fresh room that is excluded from public matchmaking. The server
 * returns the short code through the replicated state; the creator token is
 * sent only here so the creator can enter without typing the code.
 */
export async function createPrivateGameRoom(
  mode: GameMode = GAME_MODE_CAREER,
  map: MapId = DEFAULT_MAP_ID,
  name: string = DEFAULT_PLAYER_NAME,
) {
  const client = createClient();
  const creatorToken = generateCreatorToken();
  const room = await client.create("my_room", {
    mode,
    private: true,
    map,
    creatorToken,
    name: normalizePlayerName(name),
  });
  return { client, room };
}

export type PrivateRoomResolution =
  | { ok: true; roomId: string; mode: GameMode; map: MapId; code: string }
  | { ok: false; error: PrivateJoinFailure };

export interface PrivateRoomLookupOptions {
  /** Injectable for tests; defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Abort the lookup after this many milliseconds. */
  timeoutMs?: number;
  log?: PrivateJoinLogger;
}

/**
 * Ask the server which room a code belongs to, without joining it yet.
 *
 * The request is bounded by a timeout: a stalled HTTP request must never keep
 * the menu in its "BUSCANDO PARTIDA…" state forever.
 */
export async function resolvePrivateRoom(
  rawCode: unknown,
  options: PrivateRoomLookupOptions = {},
): Promise<PrivateRoomResolution> {
  const code = normalizePrivateCode(rawCode);
  if (!isValidPrivateCode(code)) {
    return { ok: false, error: "invalid-code" };
  }

  const log = options.log ?? defaultPrivateJoinLogger;
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? PRIVATE_LOOKUP_TIMEOUT_MS;

  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : undefined;
  const timer = setTimeout(() => controller?.abort(), timeoutMs);

  let response: Response;
  try {
    const endpoint = resolveServerEndpoint();
    const privateRoomUrl = endpoint.httpBase
      ? new URL(`/api/private-room?code=${encodeURIComponent(code)}`, `${endpoint.httpBase}/`).toString()
      : `/api/private-room?code=${encodeURIComponent(code)}`;
    response = await fetchImpl(
      privateRoomUrl,
      {
        headers: { Accept: "application/json" },
        signal: controller?.signal,
      },
    );
  } catch (error) {
    clearTimeout(timer);
    log({
      stage: "endpoint",
      event: "error",
      detail: { code, ...describeError(error) },
    });
    return { ok: false, error: "network" };
  }

  // Keep the abort timer alive while the body is read: a response whose body
  // never arrives must not keep the menu waiting either.
  let payload: any;
  try {
    payload = await response.json();
  } catch {
    payload = undefined;
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const error = payload?.error;
    if (isPrivateRoomError(error)) {
      log({
        stage: "lookup",
        event: "unavailable",
        detail: { code, status: response.status, error },
      });
      return { ok: false, error };
    }

    log({
      stage: "endpoint",
      event: "error",
      detail: { code, status: response.status, error },
    });
    return { ok: false, error: "network" };
  }

  if (typeof payload?.roomId !== "string" || payload.roomId.length === 0) {
    log({
      stage: "endpoint",
      event: "error",
      detail: { code, status: response.status, reason: "invalid-payload" },
    });
    return { ok: false, error: "network" };
  }

  return {
    ok: true,
    roomId: payload.roomId,
    mode: normalizeGameMode(payload.mode),
    map: payload.map ?? DEFAULT_MAP_ID,
    code,
  };
}

/** A successfully connected private room and the SDK client that owns it. */
export interface PrivateJoinSession {
  client: any;
  room: any;
}

export interface PrivateJoinTransport {
  lookup(rawCode: string): Promise<PrivateRoomResolution>;
  join(roomId: string, code: string): Promise<PrivateJoinSession>;
  /** Close a connection that completed after the join was abandoned. */
  discard?(session: PrivateJoinSession): void | Promise<void>;
}

export interface PrivateJoinOptions {
  /** Total join attempts while the room keeps being reported as reachable. */
  attempts?: number;
  /** Timeout for each `joinById` call. */
  timeoutMs?: number;
  log?: PrivateJoinLogger;
}

class PrivateJoinTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`joinById timed out after ${timeoutMs}ms`);
    this.name = "PrivateJoinTimeoutError";
  }
}

/**
 * Wait for `promise`, but give up after `timeoutMs`. When the promise resolves
 * after the timeout, `onLate` receives the value so the caller can close the
 * connection instead of leaving a duplicate socket behind.
 */
function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onLate: (value: T) => void,
  createError: (timeoutMs: number) => Error = (expiredMs) =>
    new PrivateJoinTimeoutError(expiredMs),
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(createError(timeoutMs));
    }, timeoutMs);

    promise.then(
      (value) => {
        if (settled) {
          onLate(value);
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Join a private room by code.
 *
 * A lookup reports missing/full/started rooms before reserving a seat. When
 * `joinById` fails transiently while the room is still reachable, the join is
 * retried instead of being reported as a definitive network failure. A
 * timeout releases the menu even if a socket never opens or closes, and any
 * connection that completes after the timeout is closed to avoid duplicates.
 */
export async function joinPrivateRoomWith(
  transport: PrivateJoinTransport,
  rawCode: string,
  options: PrivateJoinOptions = {},
): Promise<{ client: any; room: any; mode: GameMode; map: MapId }> {
  const log = options.log ?? defaultPrivateJoinLogger;
  const attempts = Math.max(1, options.attempts ?? PRIVATE_JOIN_ATTEMPTS);
  const timeoutMs = options.timeoutMs ?? PRIVATE_JOIN_TIMEOUT_MS;
  const discard = (session: PrivateJoinSession) => {
    try {
      void Promise.resolve(transport.discard?.(session)).catch(() => {});
    } catch {
      // Closing an already-closed room is harmless.
    }
  };

  let resolution = await transport.lookup(rawCode);

  for (let attempt = 1; ; attempt++) {
    if ("error" in resolution) {
      throw new PrivateJoinError(resolution.error);
    }

    try {
      const session = await withTimeout(
        transport.join(resolution.roomId, resolution.code),
        timeoutMs,
        discard,
      );
      return {
        client: session.client,
        room: session.room,
        mode: resolution.mode,
        map: resolution.map,
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message.toLowerCase() : "";
      if (message.includes("private room code")) {
        throw new PrivateJoinError("invalid-code");
      }

      const timedOut = error instanceof PrivateJoinTimeoutError;
      log({
        stage: "join",
        event: timedOut ? "timeout" : "error",
        detail: { attempt, roomId: resolution.roomId, ...describeError(error) },
      });

      // The join failed. Re-check the room so the player gets the real reason
      // (missing/full/started) even when the transport itself failed.
      resolution = await transport.lookup(rawCode);
      if ("error" in resolution) {
        throw new PrivateJoinError(resolution.error);
      }

      // The room refused the seat because the match started. Retrying is
      // pointless, and the player must see the real reason even when the
      // listing still advertises the room as available (a DevMode restore that
      // lost the lock used to produce exactly that stale 200).
      if (
        message.includes("already started") ||
        message.includes("is locked")
      ) {
        throw new PrivateJoinError("in-progress");
      }

      // A join that never finished means the socket is not usable: release the
      // menu immediately instead of burning another full timeout on a retry.
      // Only fast, transient failures (e.g. a lost seat reservation) retry.
      if (timedOut || attempt >= attempts) {
        log({
          stage: "join",
          event: "error",
          detail: { exhausted: true, attempts, timedOut },
        });
        throw new PrivateJoinError("network");
      }
    }

    log({
      stage: "join",
      event: "retry",
      detail: { attempt, nextAttempt: attempt + 1, roomId: resolution.roomId },
    });
  }
}

/**
 * Join an existing private room by its shareable code using the real browser
 * transport. Kept as a thin wrapper so the retry logic can be unit-tested.
 */
export async function joinPrivateGameRoom(
  rawCode: string,
  name: string = DEFAULT_PLAYER_NAME,
) {
  const client = createClient();
  const playerName = normalizePlayerName(name);
  const transport: PrivateJoinTransport = {
    lookup: (code) => resolvePrivateRoom(code),
    join: async (roomId, code) => {
      const room = await client.joinById(roomId, {
        privateCode: code,
        name: playerName,
      });
      return { client, room };
    },
    discard: async ({ room }) => {
      // A join that completed after the timeout must not keep a second socket
      // (and a second seat) alive.
      await Promise.resolve(room?.leave?.()).catch(() => {});
    },
  };

  return await joinPrivateRoomWith(transport, rawCode);
}
