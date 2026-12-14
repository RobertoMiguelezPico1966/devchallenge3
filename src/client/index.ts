import { ColyseusSDK, Callbacks } from "@colyseus/sdk";
import { Predict } from "@colyseus/sdk/predict";
import type { default as server } from "../app.config.js";
import type { MoveInput } from "../rooms/schema/MyRoomState.js";
import { SharedWorldSimulation } from "./net/worldSimulation.js";

const statusEl = document.getElementById("status")!;
const arenaEl = document.getElementById("arena")!;

const client = new ColyseusSDK<typeof server>(
  `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`
);

const held = new Set<string>();
addEventListener("keydown", (e) => held.add(e.key.toLowerCase()));
addEventListener("keyup", (e) => held.delete(e.key.toLowerCase()));

/** Opposite keys cancel out, so the axis is always exactly -1, 0 or 1. */
function axis(negative: string[], positive: string[]): -1 | 0 | 1 {
  const back = negative.some((k) => held.has(k));
  const forward = positive.some((k) => held.has(k));
  if (back === forward) { return 0; }
  return back ? -1 : 1;
}

async function main() {
  const room = await client.joinOrCreate("my_room");
  const predict = Predict.get(room);

  // Other players' inputs aren't ours to predict: interpolate them toward the
  // latest snapshot instead. `smoothMs` springs the interpolated output — ~65 ms
  // of extra display lag buys velocity that stays continuous even when the
  // snapshot stream is rough. Use 0 where draw == hit precision matters most.
  predict.attachAll("players", {
    x: { mode: "lerp", delay: 50, smoothMs: 20 },
    y: { mode: "lerp", delay: 50, smoothMs: 20 },
  });

  const input = room.input<MoveInput>({ mode: "reliable" });

  // The first patch is what creates our own Player.
  await new Promise<void>((resolve) => room.onStateChange.once(() => resolve()));

  // Etapa 1: one persistent world predicts every player with the same order as
  // the server. Remotes are kept across ticks, never re-created as clones.
  const simulation = new SharedWorldSimulation({
    room,
    input,
    predict,
    sessionId: room.sessionId,
  });
  simulation.start();

  statusEl.textContent = `Connected as ${room.sessionId}`;

  const nodes = new Map<string, HTMLElement>();
  const callbacks = Callbacks.get(room);

  callbacks.onAdd("players", (_player, sessionId) => {
    const node = document.createElement("div");
    node.className = sessionId === room.sessionId ? "player self" : "player";
    arenaEl.appendChild(node);
    nodes.set(sessionId, node);
  });

  callbacks.onRemove("players", (_player, sessionId) => {
    nodes.get(sessionId)?.remove();
    nodes.delete(sessionId);
  });

  room.onLeave(() => {
    statusEl.textContent = "Disconnected";
    nodes.forEach((node) => node.remove());
    nodes.clear();
  });

  function frame(now: number) {
    // Drives prediction, interpolation and the reconciler, and returns how many
    // fixed steps came due — so input rate follows the simulation rate, not the
    // monitor's refresh rate.
    const steps = predict.tick(now);

    for (let i = 0; i < steps; i++) {
      // Stage 0 protocol: the server dedupes by `seq`; `tick` is only a
      // provisional diagnostic label, never a scheduling instruction.
      input.data.seq = input.sentCount + 1;
      input.data.tick = room.state.tick;
      input.data.moveX = axis(["a", "arrowleft"], ["d", "arrowright"]);
      input.data.jump = held.has(" ") || held.has("arrowup") || held.has("w");
      input.send();
    }

    for (const [sessionId, player] of room.state.players) {
      const node = nodes.get(sessionId);
      if (!node) { continue; }
      // Predicted for us, interpolated for everyone else — one read either way.
      node.style.transform = `translate(${predict.value(player, "x")}px, ${predict.value(player, "y")}px)`;
    }

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

main().catch((e) => {
  console.error(e);
  statusEl.textContent = "Could not connect";
});
