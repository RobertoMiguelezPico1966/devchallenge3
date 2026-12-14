import assert from "assert";

import {
  GAME_MODE_CAREER,
  GAME_MODE_TIME,
} from "../src/shared/gameModes.js";
import { MAP_IDS } from "../src/shared/maps.js";
import {
  joinPrivateRoomWith,
  PrivateJoinError,
  resolvePrivateRoom,
  type PrivateJoinLogEntry,
  type PrivateJoinTransport,
  type PrivateRoomResolution,
} from "../src/client/net/connection.js";

/**
 * Regression coverage for the intermittent private-room join failure.
 *
 * `matchMaker.joinById` does not retry a transient `SeatReservationError` (unlike
 * `join`/`joinOrCreate`). The client used to convert that one-off failure into a
 * definitive "network" error after re-checking that the room was still
 * available, so the player had to press "UNIRSE" again. These tests pin the
 * fixed behaviour: retry while the room is reachable, keep the real reason when
 * it is not, and never leave the menu waiting forever.
 */

const CODE = "ABC123";

function okResolution(roomId = "room-1"): PrivateRoomResolution {
  return { ok: true, roomId, mode: GAME_MODE_CAREER, map: MAP_IDS.SAKURA, code: CODE };
}

function jsonResponse(status: number, body: unknown): any {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

function fetchReturning(status: number, body: unknown): typeof fetch {
  return (async () => jsonResponse(status, body)) as any;
}

function collectLogs(): {
  entries: PrivateJoinLogEntry[];
  log: (entry: PrivateJoinLogEntry) => void;
} {
  const entries: PrivateJoinLogEntry[] = [];
  return { entries, log: (entry) => entries.push(entry) };
}

describe("private room lookup", () => {
  it("resolves a still-available room and normalizes look-alike characters", async () => {
    let requestedUrl = "";
    const fakeFetch = (async (url: string) => {
      requestedUrl = url;
      return jsonResponse(200, {
        roomId: "room-1",
        mode: GAME_MODE_TIME,
        code: "011234",
      });
    }) as any;

    const result = await resolvePrivateRoom("oil234", { fetch: fakeFetch });

    assert.ok(requestedUrl.includes("code=011234"), "the code is normalized");
    assert.deepStrictEqual(result, {
      ok: true,
      roomId: "room-1",
      mode: GAME_MODE_TIME,
      map: MAP_IDS.SAKURA,
      code: "011234",
    });
  });

  it("keeps the specific lookup reasons returned by the endpoint", async () => {
    const cases: Array<[number, string]> = [
      [404, "not-found"],
      [409, "full"],
      [409, "in-progress"],
      [404, "invalid-code"],
    ];

    for (const [status, error] of cases) {
      const logs = collectLogs();
      const result = await resolvePrivateRoom(CODE, {
        fetch: fetchReturning(status, { error }),
        log: logs.log,
      });

      assert.deepStrictEqual(result, { ok: false, error });
      assert.strictEqual(logs.entries[0]?.stage, "lookup");
      assert.strictEqual(logs.entries[0]?.event, "unavailable");
    }
  });

  it("rejects a malformed code without touching the network", async () => {
    let called = false;
    const fakeFetch = (async () => {
      called = true;
      return jsonResponse(200, { roomId: "unexpected" });
    }) as any;

    const result = await resolvePrivateRoom("SHORT", { fetch: fakeFetch });

    assert.deepStrictEqual(result, { ok: false, error: "invalid-code" });
    assert.strictEqual(called, false);
  });

  it("reports endpoint failures as network and logs them as endpoint errors", async () => {
    const logs = collectLogs();
    const result = await resolvePrivateRoom(CODE, {
      fetch: fetchReturning(500, { error: "unavailable" }),
      log: logs.log,
    });

    assert.deepStrictEqual(result, { ok: false, error: "network" });
    assert.strictEqual(logs.entries[0]?.stage, "endpoint");
    assert.strictEqual(logs.entries[0]?.event, "error");
    assert.strictEqual(logs.entries[0]?.detail.status, 500);
  });

  it("reports a non-JSON/missing payload as a network error", async () => {
    const result = await resolvePrivateRoom(CODE, {
      fetch: fetchReturning(200, { unexpected: true }),
      log: () => {},
    });

    assert.deepStrictEqual(result, { ok: false, error: "network" });
  });

  it("aborts a stalled lookup instead of leaving the menu waiting", async () => {
    const logs = collectLogs();
    const stalledFetch = ((_url: string, init: any) => {
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      });
    }) as any;

    const started = Date.now();
    const result = await resolvePrivateRoom(CODE, {
      fetch: stalledFetch,
      timeoutMs: 20,
      log: logs.log,
    });

    assert.deepStrictEqual(result, { ok: false, error: "network" });
    assert.ok(Date.now() - started < 1000, "the lookup did not hang");
    assert.strictEqual(logs.entries[0]?.stage, "endpoint");
    assert.strictEqual(logs.entries[0]?.event, "error");
  });
});

describe("private room join", () => {
  it("retries a transient joinById failure while the room is available", async () => {
    let lookups = 0;
    let joins = 0;
    let discarded = 0;

    const transport: PrivateJoinTransport = {
      lookup: async () => {
        lookups++;
        return okResolution();
      },
      join: async () => {
        joins++;
        if (joins === 1) {
          const error = new Error(
            "room-1 could not reserve a seat: no reply in 1000ms",
          );
          error.name = "SeatReservationError";
          throw error;
        }
        return { client: { id: "client-1" }, room: { roomId: "room-1" } };
      },
      discard: () => {
        discarded++;
      },
    };

    const logs = collectLogs();
    const result = await joinPrivateRoomWith(transport, CODE, {
      log: logs.log,
    });

    assert.strictEqual(joins, 2, "the join is attempted again");
    assert.strictEqual(lookups, 2, "availability is re-checked once");
    assert.strictEqual(discarded, 0, "no connection was abandoned");
    assert.strictEqual(result.room.roomId, "room-1");
    assert.strictEqual(result.mode, GAME_MODE_CAREER);
    assert.ok(
      logs.entries.some(
        (entry) => entry.stage === "join" && entry.event === "retry",
      ),
      "the retry is logged",
    );
  });

  it("keeps the real reason when the room fills between attempts", async () => {
    let lookups = 0;
    let joins = 0;

    const transport: PrivateJoinTransport = {
      lookup: async () => {
        lookups++;
        return lookups === 1
          ? okResolution()
          : { ok: false, error: "full" };
      },
      join: async () => {
        joins++;
        throw new Error("room-1 is already full.");
      },
    };

    await assert.rejects(
      joinPrivateRoomWith(transport, CODE, { log: () => {} }),
      (error: any) =>
        error instanceof PrivateJoinError && error.reason === "full",
    );
    assert.strictEqual(joins, 1, "a full room is not retried");
    assert.strictEqual(lookups, 2);
  });

  it("keeps the started-match message when the room locks between attempts", async () => {
    let lookups = 0;
    let joins = 0;

    const transport: PrivateJoinTransport = {
      lookup: async () => {
        lookups++;
        return lookups === 1
          ? okResolution()
          : { ok: false, error: "in-progress" };
      },
      join: async () => {
        joins++;
        throw new Error('room "room-1" is locked');
      },
    };

    await assert.rejects(
      joinPrivateRoomWith(transport, CODE, { log: () => {} }),
      (error: any) =>
        error instanceof PrivateJoinError && error.reason === "in-progress",
    );
    assert.strictEqual(joins, 1);
    assert.strictEqual(lookups, 2);
  });

  it("reports a started match even if the stale listing still looks available", async () => {
    // DevMode used to restore a playing room without its lock, so the lookup
    // kept returning 200 while `onJoin` rejected with "the match has already
    // started". The player must see "ESA PARTIDA YA HA COMENZADO", not a
    // generic "NO SE PUDO CONECTAR AL SERVIDOR".
    let lookups = 0;
    let joins = 0;

    const transport: PrivateJoinTransport = {
      lookup: async () => {
        lookups++;
        return okResolution();
      },
      join: async () => {
        joins++;
        throw new Error("the match has already started");
      },
    };

    await assert.rejects(
      joinPrivateRoomWith(transport, CODE, { log: () => {} }),
      (error: any) =>
        error instanceof PrivateJoinError && error.reason === "in-progress",
    );
    assert.strictEqual(joins, 1, "a started match is not retried");
    assert.strictEqual(lookups, 2);
  });

  it("keeps the wrong-code message and never retries it", async () => {
    let lookups = 0;
    let joins = 0;

    const transport: PrivateJoinTransport = {
      lookup: async () => {
        lookups++;
        return okResolution();
      },
      join: async () => {
        joins++;
        throw new Error("invalid private room code");
      },
    };

    await assert.rejects(
      joinPrivateRoomWith(transport, CODE, { log: () => {} }),
      (error: any) =>
        error instanceof PrivateJoinError && error.reason === "invalid-code",
    );
    assert.strictEqual(joins, 1);
    assert.strictEqual(lookups, 1, "a wrong code is not retried");
  });

  it("does not join at all when the code cannot be resolved", async () => {
    let joins = 0;
    const transport: PrivateJoinTransport = {
      lookup: async () => ({ ok: false, error: "not-found" }),
      join: async () => {
        joins++;
        return { client: {}, room: {} };
      },
    };

    await assert.rejects(
      joinPrivateRoomWith(transport, CODE, { log: () => {} }),
      (error: any) =>
        error instanceof PrivateJoinError && error.reason === "not-found",
    );
    assert.strictEqual(joins, 0);
  });

  it("gives up with a network error after the configured attempts", async () => {
    let lookups = 0;
    let joins = 0;
    const transport: PrivateJoinTransport = {
      lookup: async () => {
        lookups++;
        return okResolution();
      },
      join: async () => {
        joins++;
        throw new Error("connection reset");
      },
    };

    const logs = collectLogs();
    await assert.rejects(
      joinPrivateRoomWith(transport, CODE, {
        attempts: 3,
        log: logs.log,
      }),
      (error: any) =>
        error instanceof PrivateJoinError && error.reason === "network",
    );

    assert.strictEqual(joins, 3);
    assert.strictEqual(lookups, 4, "the reason is re-checked after each try");
    assert.ok(
      logs.entries.some((entry) => entry.detail.exhausted === true),
      "exhausting the attempts is logged",
    );
  });

  it("times out a hung join, releases the menu and closes the late connection", async () => {
    let release: (session: any) => void = () => {};
    const hanging = new Promise<any>((resolve) => {
      release = resolve;
    });

    let joins = 0;
    let lookups = 0;
    let discarded: any;
    const transport: PrivateJoinTransport = {
      lookup: async () => {
        lookups++;
        return okResolution();
      },
      join: () => {
        joins++;
        return hanging;
      },
      discard: (session) => {
        discarded = session;
      },
    };

    const logs = collectLogs();
    await assert.rejects(
      joinPrivateRoomWith(transport, CODE, {
        attempts: 3,
        timeoutMs: 20,
        log: logs.log,
      }),
      (error: any) =>
        error instanceof PrivateJoinError && error.reason === "network",
    );

    assert.strictEqual(joins, 1, "a hung join is not retried");
    assert.strictEqual(lookups, 2, "the reason is re-checked once");
    assert.ok(
      logs.entries.some((entry) => entry.event === "timeout"),
      "the timeout is logged as a join timeout",
    );

    // The socket finally joins after we gave up: it must be closed, not kept.
    const late = { client: { id: "late" }, room: { roomId: "room-1" } };
    release(late);
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.strictEqual(discarded, late);
  });
});
