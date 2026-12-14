import assert from "assert";

import {
  buildStandingRows,
  matchEndReason,
  matchOutcome,
  ninjaDisplayName,
} from "../src/client/resultsView.js";
import { CAREER_TARGET_SUSHI } from "../src/shared/careerMode.js";
import {
  GAME_MODE_CAREER,
  GAME_MODE_TIME,
} from "../src/shared/gameModes.js";

describe("results view", () => {
  it("uses the authoritative position published by the server", () => {
    const rows = buildStandingRows(
      [
        {
          sessionId: "b",
          ninja: "red",
          sushi: 9,
          position: 2,
          isWinner: false,
        },
        {
          sessionId: "a",
          ninja: "blue",
          sushi: 4,
          position: 1,
          isWinner: true,
        },
      ],
      "b",
    );

    assert.deepStrictEqual(
      rows.map((row) => row.sessionId),
      ["a", "b"],
    );
    assert.strictEqual(rows[0].name, "AZUL");
    assert.strictEqual(rows[0].sushi, 4);
    assert.strictEqual(rows[0].isWinner, true);
    assert.strictEqual(rows[1].isLocal, true);
  });

  it("falls back to sushi order, then session id, without positions", () => {
    const rows = buildStandingRows(
      [
        { sessionId: "3", ninja: "purple", sushi: 4 },
        { sessionId: "1", ninja: "red", sushi: 9 },
        { sessionId: "2", ninja: "green", sushi: 4 },
      ],
      undefined,
    );

    assert.deepStrictEqual(
      rows.map((row) => row.sessionId),
      ["1", "2", "3"],
    );
  });

  it("labels the objective that ended the match", () => {
    const career = matchEndReason(
      GAME_MODE_CAREER,
      CAREER_TARGET_SUSHI,
      false,
    );
    assert.ok(career.includes("CARRERA"));
    assert.ok(career.includes(`META ${CAREER_TARGET_SUSHI}`));

    const time = matchEndReason(GAME_MODE_TIME, 5, false);
    assert.ok(time.includes("TIEMPO AGOTADO"));
    assert.ok(time.includes("CONTRARRELOJ"));
  });

  it("reports the winner, the draw and an undecided result", () => {
    assert.strictEqual(
      matchOutcome(GAME_MODE_CAREER, "red", CAREER_TARGET_SUSHI, false),
      `GANADOR: ROJO · ${CAREER_TARGET_SUSHI} SUSHI · CARRERA`,
    );
    assert.strictEqual(
      matchOutcome(GAME_MODE_TIME, "", 9, true),
      "EMPATE · 9 SUSHI",
    );
    assert.strictEqual(
      matchOutcome(GAME_MODE_TIME, undefined, 0, false),
      "SIN GANADOR",
    );
  });

  it("maps ninja colors to readable names", () => {
    assert.strictEqual(ninjaDisplayName("blue"), "AZUL");
    assert.strictEqual(ninjaDisplayName("unknown"), "UNKNOWN");
    assert.strictEqual(ninjaDisplayName(""), "NINJA");
  });
});
