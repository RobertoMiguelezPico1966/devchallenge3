import assert from "assert";

import {
  PLAYER_HALF_HEIGHT,
  floorPlatforms,
  type Platform,
} from "../src/shared/constants.js";
import { getPlatformsForMap, MAP_IDS } from "../src/shared/maps.js";
import {
  MINE_RAIL_EDGE_MARGIN,
  mineRailSpans,
} from "../src/shared/mineRails.js";
import {
  SUSHI_COUNT,
  SUSHI_HALF,
  SUSHI_MIN_SPACING,
  generateMineRailSushiPositions,
  generateSushiPositions,
  isSushiOnMineRail,
  isSushiPositionInBounds,
  isSushiPositionInsidePlatform,
  pickMineRailSushiPosition,
  playerTouchesSushi,
  type SushiPosition,
} from "../src/shared/sushi.js";

const MINA_PLATFORMS = getPlatformsForMap(MAP_IDS.MINA);
const MINA_FLOOR = floorPlatforms(MINA_PLATFORMS)[0];
const MINA_FLOOR_TOP = MINA_FLOOR.y - MINA_FLOOR.height / 2;
const MINA_FLOOR_SUSHI_Y = MINA_FLOOR_TOP - SUSHI_HALF;

/** Small deterministic LCG so the assertions never depend on luck. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function bottomOf(position: SushiPosition): number {
  return position.y + SUSHI_HALF;
}

function restsOnAnySurface(
  position: SushiPosition,
  platforms: readonly Platform[],
): boolean {
  return platforms.some(
    (platform) =>
      Math.abs(bottomOf(position) - (platform.y - platform.height / 2)) < 0.001 &&
      position.x - SUSHI_HALF >= platform.x - platform.width / 2 &&
      position.x + SUSHI_HALF <= platform.x + platform.width / 2,
  );
}

describe("MINA rail sushi", () => {
  it("spawns every normal piece resting exactly on the gold rails", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const positions = generateMineRailSushiPositions(
        SUSHI_COUNT,
        seeded(seed),
        [],
        MINA_PLATFORMS,
      );

      assert.strictEqual(positions.length, SUSHI_COUNT);

      for (const position of positions) {
        assert.strictEqual(
          isSushiOnMineRail(position, MINA_PLATFORMS),
          true,
          `seed ${seed}: piece at ${position.x},${position.y} is off the rails`,
        );
        assert.ok(
          !isSushiPositionInsidePlatform(position, SUSHI_HALF, MINA_PLATFORMS),
          "a piece can never be inside the terrain",
        );
        assert.ok(isSushiPositionInBounds(position), "pieces stay in bounds");
        assert.strictEqual(
          bottomOf(position),
          MINA_FLOOR_TOP,
          "pieces rest on the rail surface, not near it",
        );
      }
    }
  });

  it("covers the whole track, one piece per equal sector", () => {
    const positions = generateMineRailSushiPositions(
      SUSHI_COUNT,
      seeded(7),
      [],
      MINA_PLATFORMS,
    );
    const spans = mineRailSpans(MINA_PLATFORMS);
    assert.strictEqual(spans.length, 1, "MINA has one continuous rail stretch");

    const span = spans[0];
    const left = span.left + SUSHI_HALF + MINE_RAIL_EDGE_MARGIN;
    const right = span.right - SUSHI_HALF - MINE_RAIL_EDGE_MARGIN;
    const sectorWidth = (right - left) / SUSHI_COUNT;

    for (let sector = 0; sector < SUSHI_COUNT; sector++) {
      const sectorLeft = left + sector * sectorWidth - 1e-9;
      const sectorRight = left + (sector + 1) * sectorWidth + 1e-9;
      const inside = positions.filter(
        (position) =>
          position.x >= sectorLeft && position.x <= sectorRight,
      );
      assert.strictEqual(
        inside.length,
        1,
        `sector ${sector} must contain exactly one piece`,
      );
    }

    const xs = positions.map((position) => position.x).sort((a, b) => a - b);
    assert.ok(
      xs[0] < left + sectorWidth,
      "the left end of the track is used",
    );
    assert.ok(
      xs[xs.length - 1] > right - sectorWidth,
      "the right end of the track is used",
    );
  });

  it("recognises rail positions and rejects catwalks or floating pieces", () => {
    assert.strictEqual(
      isSushiOnMineRail(
        { x: 960, y: MINA_FLOOR_SUSHI_Y },
        MINA_PLATFORMS,
      ),
      true,
    );

    const catwalk = MINA_PLATFORMS[1];
    const catwalkTop = catwalk.y - catwalk.height / 2;
    assert.strictEqual(
      isSushiOnMineRail(
        { x: catwalk.x, y: catwalkTop - SUSHI_HALF },
        MINA_PLATFORMS,
      ),
      false,
      "a piece on a raised gallery is not on the rails",
    );

    assert.strictEqual(
      isSushiOnMineRail(
        { x: 960, y: MINA_FLOOR_SUSHI_Y - 8 },
        MINA_PLATFORMS,
      ),
      false,
      "a floating piece is not resting on the rails",
    );

    assert.strictEqual(
      isSushiOnMineRail(
        { x: 4, y: MINA_FLOOR_SUSHI_Y },
        MINA_PLATFORMS,
      ),
      false,
      "a piece hanging off the rail end is not on the rails",
    );
  });

  it("keeps every rail piece collectible by a standing player", () => {
    const positions = generateMineRailSushiPositions(
      SUSHI_COUNT,
      seeded(13),
      [],
      MINA_PLATFORMS,
    );

    for (const position of positions) {
      const player = {
        x: position.x,
        y: position.y + SUSHI_HALF - PLAYER_HALF_HEIGHT,
      };
      assert.strictEqual(
        playerTouchesSushi(player, position),
        true,
        "a player can reach and collect every rail piece",
      );
    }
  });

  it("refills on the rails with valid spacing and player clearance", () => {
    const existing: SushiPosition[] = [];
    const random = seeded(21);

    for (let index = 0; index < SUSHI_COUNT; index++) {
      const position = pickMineRailSushiPosition(
        existing,
        [],
        random,
        MINA_PLATFORMS,
      );
      assert.strictEqual(isSushiOnMineRail(position, MINA_PLATFORMS), true);

      for (const other of existing) {
        assert.ok(
          Math.hypot(position.x - other.x, position.y - other.y) >=
            SUSHI_MIN_SPACING - 1e-9,
          "refills keep the minimum spacing",
        );
      }

      existing.push(position);
    }

    // A crowded track still refills on the rails.
    const crowded = pickMineRailSushiPosition(
      existing,
      [],
      seeded(22),
      MINA_PLATFORMS,
    );
    assert.strictEqual(isSushiOnMineRail(crowded, MINA_PLATFORMS), true);

    // The replacement never pops on top of a player.
    const player = { x: 960, y: MINA_FLOOR_TOP - PLAYER_HALF_HEIGHT };
    const clear = pickMineRailSushiPosition(
      [],
      [player],
      seeded(23),
      MINA_PLATFORMS,
    );
    assert.ok(
      Math.abs(clear.x - player.x) >= 16 + SUSHI_HALF + 8,
      "the refill keeps the same player clearance as normal pieces",
    );
  });

  it("leaves the other maps on their original surface distribution", () => {
    for (const [map, seed] of [
      [MAP_IDS.TEMPLOS, 31],
      [MAP_IDS.SAKURA, 32],
      [MAP_IDS.MUSICA, 33],
    ] as const) {
      const platforms = getPlatformsForMap(map);
      const floor = floorPlatforms(platforms)[0];
      const floorTop = floor.y - floor.height / 2;
      const positions = generateSushiPositions(
        SUSHI_COUNT,
        seeded(seed),
        [],
        platforms,
      );

      assert.strictEqual(positions.length, SUSHI_COUNT);
      for (const position of positions) {
        assert.ok(isSushiPositionInBounds(position));
        assert.ok(
          !isSushiPositionInsidePlatform(position, SUSHI_HALF, platforms),
        );
        assert.ok(
          restsOnAnySurface(position, platforms),
          `${map} pieces still rest on a surface`,
        );
      }

      assert.ok(
        positions.some(
          (position) => bottomOf(position) < floorTop - 0.001,
        ),
        `${map} still uses raised platforms, not just the floor`,
      );
      assert.ok(
        positions.some(
          (position) => !isSushiOnMineRail(position, MINA_PLATFORMS),
        ),
        `${map} is not constrained to the MINA rails`,
      );
    }
  });
});
