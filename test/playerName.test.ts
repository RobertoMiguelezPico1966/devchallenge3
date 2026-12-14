import assert from "assert";

import {
  DEFAULT_PLAYER_NAME,
  MAX_PLAYER_NAME_LENGTH,
  normalizePlayerName,
} from "../src/shared/playerName.js";
import { buildStandingRows, matchOutcome } from "../src/client/resultsView.js";
import { buildScoreboardLines } from "../src/client/scoreboardView.js";
import { CAREER_TARGET_SUSHI } from "../src/shared/careerMode.js";
import {
  GAME_MODE_CAREER,
  GAME_MODE_TIME,
} from "../src/shared/gameModes.js";

describe("player names", () => {
  it("trims surrounding spaces and falls back to the default name", () => {
    assert.strictEqual(normalizePlayerName("  Hana  "), "Hana");
    assert.strictEqual(normalizePlayerName(""), DEFAULT_PLAYER_NAME);
    assert.strictEqual(normalizePlayerName("    "), DEFAULT_PLAYER_NAME);
    assert.strictEqual(normalizePlayerName(undefined), DEFAULT_PLAYER_NAME);
    assert.strictEqual(normalizePlayerName(null), DEFAULT_PLAYER_NAME);
  });

  it("caps names at the shared maximum length", () => {
    const name = normalizePlayerName("  AbcdefghijklmnopQRST  ");

    assert.strictEqual(name, "Abcdefghijklmnop");
    assert.strictEqual(name.length, MAX_PLAYER_NAME_LENGTH);
  });

  it("drops control characters that cannot be shown in the HUD", () => {
    assert.strictEqual(normalizePlayerName("Ha\nna\t"), "Hana");
  });

  it("shows player names in the final classification and winner headline", () => {
    const rows = buildStandingRows(
      [
        {
          sessionId: "b",
          ninja: "red",
          name: "Rival",
          sushi: 4,
          position: 2,
        },
        {
          sessionId: "a",
          ninja: "blue",
          name: "Campeón",
          sushi: 9,
          position: 1,
          isWinner: true,
        },
      ],
      "b",
    );

    assert.strictEqual(rows[0].name, "Campeón");
    assert.strictEqual(rows[1].name, "Rival");
    assert.strictEqual(
      matchOutcome(
        GAME_MODE_CAREER,
        "blue",
        CAREER_TARGET_SUSHI,
        false,
        "Campeón",
      ),
      `GANADOR: Campeón · ${CAREER_TARGET_SUSHI} SUSHI · CARRERA`,
    );
  });

  it("shows player names in the in-match scoreboard", () => {
    const career = buildScoreboardLines(
      GAME_MODE_CAREER,
      [
        { sessionId: "b", name: "Rival", sushi: 3 },
        { sessionId: "a", name: "Hana", sushi: 6 },
      ],
      "a",
    );

    assert.deepStrictEqual(career, [
      `SUSHI: 6 / ${CAREER_TARGET_SUSHI}`,
      "Hana (TÚ)  6",
      "Rival  3",
    ]);

    const timed = buildScoreboardLines(
      GAME_MODE_TIME,
      [{ sessionId: "a", name: "Hana", sushi: 6 }],
      "a",
    );
    assert.deepStrictEqual(timed, ["SUSHI", "Hana (TÚ)  6"]);
  });
});
