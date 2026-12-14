import assert from "assert";

import {
  connectToGameRoom,
  PublicJoinTimeoutError,
  type PublicJoinClient,
} from "../src/client/net/connection.js";
import { GAME_MODE_TIME } from "../src/shared/gameModes.js";
import { MAP_IDS } from "../src/shared/maps.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function createFakeClient(
  join: (roomName: string, options: Record<string, unknown>) => Promise<any>,
) {
  const calls: { roomName: string; options: Record<string, unknown> }[] = [];
  const client: PublicJoinClient = {
    joinOrCreate(roomName, options) {
      calls.push({ roomName, options });
      return join(roomName, options);
    },
  };
  return { client, calls };
}

describe("public match connection", () => {
  it("joins my_room with the selected mode, map and normalized name", async () => {
    const room = { roomId: "abc", leave: async () => {} };
    const { client, calls } = createFakeClient(async () => room);

    const result = await connectToGameRoom(
      GAME_MODE_TIME,
      MAP_IDS.TEMPLOS,
      "   ",
      { client, timeoutMs: 100 },
    );

    assert.strictEqual(result.room, room);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].roomName, "my_room");
    assert.deepStrictEqual(calls[0].options, {
      mode: GAME_MODE_TIME,
      map: MAP_IDS.TEMPLOS,
      name: "Ninja",
    });
  });

  it("releases the menu with a clear timeout instead of waiting forever", async () => {
    // A stale handshake: the promise never settles, like a socket upgrade that
    // never completes or a JOIN_ROOM frame that never finishes dispatching.
    const { client } = createFakeClient(() => new Promise<any>(() => {}));

    const startedAt = Date.now();
    let error: unknown;
    try {
      await connectToGameRoom(undefined, undefined, "Ninja", {
        client,
        timeoutMs: 25,
      });
    } catch (caught) {
      error = caught;
    }

    assert.ok(error instanceof PublicJoinTimeoutError);
    assert.strictEqual((error as PublicJoinTimeoutError).timeoutMs, 25);
    assert.ok(
      Date.now() - startedAt < 2000,
      "the timeout must settle the join quickly, not hang",
    );
  });

  it("closes a room that arrives after the deadline", async () => {
    let joinedRoom: any;
    let left = 0;
    const { client } = createFakeClient(async () => {
      await sleep(40);
      joinedRoom = {
        roomId: "late",
        leave: async () => {
          left += 1;
        },
      };
      return joinedRoom;
    });

    await assert.rejects(
      connectToGameRoom(undefined, undefined, "Ninja", {
        client,
        timeoutMs: 10,
      }),
      PublicJoinTimeoutError,
    );

    await sleep(80);
    assert.ok(joinedRoom, "the late join did resolve");
    assert.strictEqual(left, 1, "the leaked room was closed");
  });

  it("keeps a room that arrives before the deadline", async () => {
    let left = 0;
    const room = {
      roomId: "on-time",
      leave: async () => {
        left += 1;
      },
    };
    const { client } = createFakeClient(async () => room);

    const result = await connectToGameRoom(undefined, undefined, "Ninja", {
      client,
      timeoutMs: 100,
    });

    assert.strictEqual(result.room, room);
    await sleep(120);
    assert.strictEqual(left, 0, "a used room is not closed by the timer");
  });

  it("propagates real matchmaking errors unchanged", async () => {
    const failure = new Error("the match has already started");
    const { client } = createFakeClient(async () => {
      throw failure;
    });

    await assert.rejects(
      connectToGameRoom(undefined, undefined, "Ninja", {
        client,
        timeoutMs: 100,
      }),
      (error: unknown) => error === failure,
    );
  });
});
