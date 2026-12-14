import assert from "assert";

import {
  getLocalPlayer,
  LocalPlayerTimeoutError,
  waitForLocalPlayer,
} from "../src/client/net/localPlayer.js";

type Listener = (...args: any[]) => void;

/**
 * Minimal stand-in for the SDK signals (`room.onStateChange` / `room.onLeave`),
 * which are callable functions with `once`/`remove` helpers.
 */
function createSignal() {
  const handlers = new Set<Listener>();
  const signal: any = (callback: Listener) => {
    handlers.add(callback);
  };
  signal.once = (callback: Listener) => {
    const wrapper = (...args: any[]) => {
      handlers.delete(wrapper);
      callback(...args);
    };
    handlers.add(wrapper);
  };
  signal.remove = (callback: Listener) => {
    handlers.delete(callback);
  };
  signal.invoke = (...args: any[]) => {
    for (const handler of [...handlers]) handler(...args);
  };
  signal.size = () => handlers.size;
  return signal;
}

function createRoom() {
  const onStateChange = createSignal();
  const onLeave = createSignal();
  const room: any = {
    sessionId: "local-session",
    // The SDK creates this reflected container during the join handshake, before
    // the first ROOM_STATE snapshot has been decoded into it.
    state: { players: new Map<string, any>() },
    onStateChange,
    onLeave,
  };
  return { room, onStateChange, onLeave };
}

describe("local player bootstrap", () => {
  it("waits for ROOM_STATE instead of trusting a truthy but empty room.state", async () => {
    const { room, onStateChange } = createRoom();
    assert.ok(room.state, "the handshake already exposes a state container");

    let settled = false;
    const pending = waitForLocalPlayer(room).then((player) => {
      settled = true;
      return player;
    });

    await Promise.resolve();
    assert.strictEqual(settled, false, "must not accept the empty state");
    assert.strictEqual(getLocalPlayer(room), undefined);

    // Another player's entry is not enough.
    room.state.players.set("other-session", { ninja: "red" });
    onStateChange.invoke(room.state);
    await Promise.resolve();
    assert.strictEqual(settled, false, "must wait for the local session");

    const localPlayer = { ninja: "blue" };
    room.state.players.set(room.sessionId, localPlayer);
    onStateChange.invoke(room.state);

    assert.strictEqual(await pending, localPlayer);
    assert.strictEqual(onStateChange.size(), 0, "state listener was removed");
  });

  it("returns an already present local player without subscribing", async () => {
    const { room, onStateChange, onLeave } = createRoom();
    const localPlayer = { ninja: "green" };
    room.state.players.set(room.sessionId, localPlayer);

    assert.strictEqual(await waitForLocalPlayer(room), localPlayer);
    assert.strictEqual(onStateChange.size(), 0);
    assert.strictEqual(onLeave.size(), 0);
  });

  it("stops waiting when the room is left before the first snapshot", async () => {
    const { room, onStateChange, onLeave } = createRoom();

    const pending = waitForLocalPlayer(room);
    onLeave.invoke();

    assert.strictEqual(await pending, undefined);
    assert.strictEqual(onStateChange.size(), 0);
    assert.strictEqual(onLeave.size(), 0);
  });

  it("fails instead of waiting forever when the snapshot never arrives", async () => {
    const { room, onStateChange, onLeave } = createRoom();

    let error: unknown;
    try {
      await waitForLocalPlayer(room, { timeoutMs: 20 });
    } catch (caught) {
      error = caught;
    }

    assert.ok(error instanceof LocalPlayerTimeoutError);
    assert.strictEqual((error as LocalPlayerTimeoutError).timeoutMs, 20);
    assert.strictEqual(onStateChange.size(), 0, "state listener was removed");
    assert.strictEqual(onLeave.size(), 0, "leave listener was removed");
  });

  it("clears the timeout once the local player is published", async () => {
    const { room, onStateChange } = createRoom();

    const pending = waitForLocalPlayer(room, { timeoutMs: 30 });
    const localPlayer = { ninja: "purple" };
    room.state.players.set(room.sessionId, localPlayer);
    onStateChange.invoke(room.state);

    assert.strictEqual(await pending, localPlayer);
    // A late timer would reject an already resolved promise only if it were
    // left armed; resolving also proves the listeners were unsubscribed.
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.strictEqual(onStateChange.size(), 0);
  });
});
