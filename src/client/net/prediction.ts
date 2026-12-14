import { Predict } from "@colyseus/sdk/predict";
import { Callbacks } from "@colyseus/sdk";
import { SharedWorldSimulation } from "./worldSimulation.js";

export interface PredictionSetup {
  predict: any;
  input: any;
  reconciler: any;
  callbacks: any;
  simulation: SharedWorldSimulation;
}

/**
 * Etapa 1: shared world prediction.
 *
 * The local player is predicted inside a single persistent world that also
 * simulates every remote with the same step order as `MyRoom`:
 * sort by session id -> stepEntity() for all -> one resolvePlayerCollisions().
 *
 * Remotes are NOT recreated as disposable clones per tick and remote collision
 * displacement is kept. Remote commands come from `state.commands` (real command
 * at the predicted tick, latest known command when predicting into the future).
 */
export function setupPrediction(room: any): PredictionSetup {
  const predict = Predict.get(room);

  predict.attachAll("players", {
    x: { mode: "lerp", delay: 50, smoothMs: 20 },
    y: { mode: "lerp", delay: 50, smoothMs: 20 },
  });

  const input = room.input({ mode: "reliable" });
  const simulation = new SharedWorldSimulation({
    room,
    input,
    predict,
    sessionId: room.sessionId,
  });
  simulation.start();

  const callbacks = Callbacks.get(room);

  return {
    predict,
    input,
    reconciler: simulation.reconciler,
    callbacks,
    simulation,
  };
}
