import assert from "assert";

import {
  ARENA_WIDTH,
  PLAYER_HALF_HEIGHT,
  PLATFORMS,
  TICK_RATE,
  floorPlatforms,
  isFloorPlatform,
  raisedPlatforms,
  type Platform,
} from "../src/shared/constants.js";
import {
  DEFAULT_MAP_ID,
  MAP_IDS,
  MAP_LABELS,
  getPlatformsForMap,
  validateMapId,
  type MapId,
} from "../src/shared/maps.js";
import { stepEntity } from "../src/shared/movement.js";
import { SUSHI_HALF, stepSushi } from "../src/shared/sushi.js";

const DT = 1 / TICK_RATE;

const MAPS: readonly MapId[] = [
  MAP_IDS.TEMPLOS,
  MAP_IDS.SAKURA,
  MAP_IDS.MINA,
  MAP_IDS.MUSICA,
];

/** Highest (smallest `y`) raised platform of a map, ignoring the floor. */
function highestPlatform(map: MapId): Platform {
  return raisedPlatforms(getPlatformsForMap(map)).reduce((best, platform) =>
    platform.y < best.y ? platform : best,
  );
}

function platformTop(platform: Platform): number {
  return platform.y - platform.height / 2;
}

/**
 * Comfortable hop budget for the reviewed layouts. A normal ninja jumps about
 * 117 units high, so 100 keeps every mandatory hop below the ceiling; 160
 * horizontal units is well inside the ~200 unit air control at full speed.
 */
const MAX_HOP_RISE = 100;
const MAX_HOP_GAP = 160;

function horizontalGap(a: Platform, b: Platform): number {
  const aLeft = a.x - a.width / 2;
  const aRight = a.x + a.width / 2;
  const bLeft = b.x - b.width / 2;
  const bRight = b.x + b.width / 2;
  if (aRight < bLeft) return bLeft - aRight;
  if (bRight < aLeft) return aLeft - bRight;
  return 0;
}

/** Indices reachable from the floor by chaining normal jumps. */
function reachablePlatforms(platforms: readonly Platform[]): Set<number> {
  // Every solid floor segment is a valid starting surface. TEMPLOS has several
  // of them separated by pits, while the other maps keep a single floor.
  const reachable = new Set<number>();
  platforms.forEach((platform, index) => {
    if (isFloorPlatform(platform, index)) reachable.add(index);
  });

  let changed = true;

  while (changed) {
    changed = false;
    for (const from of reachable) {
      for (let to = 0; to < platforms.length; to++) {
        if (reachable.has(to)) continue;
        if (isFloorPlatform(platforms[to], to)) continue;
        const rise = platformTop(platforms[from]) - platformTop(platforms[to]);
        if (
          rise <= MAX_HOP_RISE &&
          horizontalGap(platforms[from], platforms[to]) <= MAX_HOP_GAP
        ) {
          reachable.add(to);
          changed = true;
        }
      }
    }
  }

  return reachable;
}

describe("per-map platform geometry", () => {
  it("validates map ids and falls back to the default map", () => {
    assert.strictEqual(DEFAULT_MAP_ID, MAP_IDS.SAKURA);
    for (const map of MAPS) {
      assert.strictEqual(validateMapId(map), map);
      assert.ok(MAP_LABELS[map].length > 0);
    }
    assert.strictEqual(validateMapId("unknown-map"), DEFAULT_MAP_ID);
    assert.strictEqual(validateMapId(undefined), DEFAULT_MAP_ID);
    assert.strictEqual(validateMapId(42), DEFAULT_MAP_ID);
  });

  it("keeps SAKURA as the shared default geometry", () => {
    assert.strictEqual(getPlatformsForMap(MAP_IDS.SAKURA), PLATFORMS);
    assert.deepStrictEqual(getPlatformsForMap(MAP_IDS.SAKURA), PLATFORMS);
  });

  it("gives every map its own raised platforms", () => {
    const signatures = new Map<MapId, string>();

    for (const map of MAPS) {
      const platforms = getPlatformsForMap(map);
      const floors = floorPlatforms(platforms);
      const raised = raisedPlatforms(platforms);
      assert.ok(
        platforms.length > 1,
        `${map} must define a floor plus raised platforms`,
      );
      assert.ok(floors.length > 0, `${map} must define at least one floor`);
      assert.ok(raised.length > 0, `${map} must define raised platforms`);

      const floorTop = platformTop(floors[0]);
      for (const floor of floors) {
        assert.strictEqual(
          platformTop(floor),
          floorTop,
          `${map} floor segments share one surface`,
        );
        assert.ok(
          floor.x - floor.width / 2 >= 0 &&
            floor.x + floor.width / 2 <= ARENA_WIDTH,
          `${map} floor segment stays inside the arena`,
        );
      }

      signatures.set(map, JSON.stringify(raised));
    }

    // Only TEMPLOS splits its floor into multiple solid segments; the other
    // maps keep exactly one full-width floor as before.
    assert.ok(
      floorPlatforms(getPlatformsForMap(MAP_IDS.TEMPLOS)).length > 1,
      "TEMPLOS must expose several floor segments separated by pits",
    );
    for (const map of MAPS.filter(
      (candidate) => candidate !== MAP_IDS.TEMPLOS,
    )) {
      const floors = floorPlatforms(getPlatformsForMap(map));
      assert.strictEqual(floors.length, 1, `${map} keeps a single floor`);
      assert.strictEqual(floors[0].x, ARENA_WIDTH / 2, `${map} floor is centered`);
      assert.strictEqual(
        floors[0].width,
        ARENA_WIDTH,
        `${map} floor spans the arena`,
      );
    }

    // Non-SAKURA maps must not silently reuse the default layout.
    for (const map of MAPS.filter((candidate) => candidate !== MAP_IDS.SAKURA)) {
      assert.notStrictEqual(
        getPlatformsForMap(map),
        PLATFORMS,
        `${map} must not share the default list by reference`,
      );
      assert.notStrictEqual(
        signatures.get(map),
        signatures.get(MAP_IDS.SAKURA),
        `${map} must not duplicate the SAKURA layout`,
      );
    }

    const unique = new Set(signatures.values());
    assert.strictEqual(
      unique.size,
      MAPS.length,
      "each map must expose a distinct platform distribution",
    );
  });

  it("matches the reviewed platform counts for each scenario", () => {
    const expected: Record<MapId, number> = {
      [MAP_IDS.TEMPLOS]: 12,
      [MAP_IDS.SAKURA]: 8,
      [MAP_IDS.MINA]: 11,
      [MAP_IDS.MUSICA]: 12,
    };

    for (const map of MAPS) {
      assert.strictEqual(
        getPlatformsForMap(map).length,
        expected[map],
        `${map} must keep its reviewed platform count`,
      );
    }
  });

  it("keeps real pits between the TEMPLOS floor segments", () => {
    const floors = floorPlatforms(getPlatformsForMap(MAP_IDS.TEMPLOS)).sort(
      (a, b) => a.x - b.x,
    );

    let previousRight: number | null = null;
    for (const floor of floors) {
      const left = floor.x - floor.width / 2;
      if (previousRight !== null) {
        assert.ok(
          left - previousRight >= 80,
          "every TEMPLOS gap must be wide enough to fall through",
        );
      }
      assert.ok(
        left >= 0 && floor.x + floor.width / 2 <= ARENA_WIDTH,
        "every TEMPLOS floor segment stays inside the arena",
      );
      previousRight = floor.x + floor.width / 2;
    }
    assert.ok(
      previousRight !== null && ARENA_WIDTH - previousRight >= 0,
      "the last floor segment stays inside the arena",
    );
  });

  it("leaves the SAKURA, MINA and MUSICA geometry untouched", () => {
    assert.strictEqual(getPlatformsForMap(MAP_IDS.SAKURA), PLATFORMS);
    assert.deepStrictEqual(getPlatformsForMap(MAP_IDS.SAKURA), [
      { x: 960, y: 696, width: 1920, height: 48 },
      { x: 240, y: 600, width: 170, height: 18 },
      { x: 470, y: 520, width: 150, height: 18 },
      { x: 700, y: 450, width: 160, height: 18 },
      { x: 950, y: 520, width: 180, height: 18 },
      { x: 1200, y: 430, width: 160, height: 18 },
      { x: 1450, y: 530, width: 190, height: 18 },
      { x: 1700, y: 610, width: 180, height: 18 },
    ]);
    assert.deepStrictEqual(getPlatformsForMap(MAP_IDS.MINA), [
      { x: 960, y: 696, width: 1920, height: 48 },
      { x: 200, y: 610, width: 170, height: 16 },
      { x: 430, y: 540, width: 150, height: 16 },
      { x: 640, y: 600, width: 170, height: 16 },
      { x: 860, y: 520, width: 150, height: 16 },
      { x: 1080, y: 590, width: 160, height: 16 },
      { x: 1300, y: 500, width: 150, height: 16 },
      { x: 1530, y: 580, width: 160, height: 16 },
      { x: 1740, y: 620, width: 150, height: 16 },
      { x: 1030, y: 460, width: 160, height: 16 },
      { x: 800, y: 380, width: 160, height: 16 },
    ]);
    assert.deepStrictEqual(getPlatformsForMap(MAP_IDS.MUSICA), [
      { x: 960, y: 696, width: 1920, height: 48 },
      { x: 800, y: 610, width: 150, height: 16 },
      { x: 640, y: 520, width: 140, height: 16 },
      { x: 480, y: 430, width: 130, height: 16 },
      { x: 320, y: 340, width: 140, height: 16 },
      { x: 600, y: 360, width: 160, height: 16 },
      { x: 960, y: 400, width: 250, height: 16 },
      { x: 1180, y: 470, width: 160, height: 16 },
      { x: 1340, y: 390, width: 120, height: 16 },
      { x: 1520, y: 320, width: 140, height: 16 },
      { x: 1660, y: 410, width: 130, height: 16 },
      { x: 1800, y: 500, width: 120, height: 16 },
    ]);
  });

  it("keeps every raised platform inside the arena and non-overlapping", () => {
    for (const map of MAPS) {
      const platforms = getPlatformsForMap(map);
      const floors = floorPlatforms(platforms);
      const floorTop = platformTop(floors[0]);
      const raised = raisedPlatforms(platforms);

      for (let index = 0; index < raised.length; index++) {
        const platform = raised[index];
        const left = platform.x - platform.width / 2;
        const right = platform.x + platform.width / 2;
        const top = platformTop(platform);
        const bottom = platform.y + platform.height / 2;

        assert.ok(platform.width > 0 && platform.height > 0, `${map} has a degenerate platform`);
        assert.ok(left >= 0 && right <= ARENA_WIDTH, `${map} platform ${index} leaves the arena`);
        assert.ok(top > 0 && bottom < floorTop, `${map} platform ${index} is below the floor`);

        for (let otherIndex = index + 1; otherIndex < raised.length; otherIndex++) {
          const other = raised[otherIndex];
          const otherLeft = other.x - other.width / 2;
          const otherRight = other.x + other.width / 2;
          const otherTop = platformTop(other);
          const otherBottom = other.y + other.height / 2;
          const overlaps =
            left < otherRight &&
            right > otherLeft &&
            top < otherBottom &&
            bottom > otherTop;
          assert.ok(
            !overlaps,
            `${map} platform ${index} intersects platform ${otherIndex}`,
          );
        }
      }
    }
  });

  it("connects every traversal platform with normal jumps", () => {
    for (const map of MAPS) {
      const platforms = getPlatformsForMap(map);
      const reachable = reachablePlatforms(platforms);
      const unreachable = platforms
        .map((platform, index) => ({ platform, index }))
        .filter(({ platform, index }) => !isFloorPlatform(platform, index))
        .filter(({ index }) => !reachable.has(index))
        .map(({ platform }) => platform.x);

      assert.deepStrictEqual(
        unreachable,
        [],
        `${map} must be fully traversable with normal jumps`,
      );
    }
  });

  for (const map of MAPS) {
    it(`${map}: a falling player lands on its highest platform`, () => {
      const platforms = getPlatformsForMap(map);
      const target = highestPlatform(map);
      const targetTop = target.y - target.height / 2;

      const player = {
        x: target.x,
        y: targetTop - PLAYER_HALF_HEIGHT - 160,
        vx: 0,
        vy: 0,
        grounded: false,
        jumpHeld: false,
      };

      let ticks = 0;
      while (!player.grounded && ticks < 400) {
        stepEntity(player, { moveX: 0, jump: false }, DT, platforms);
        ticks++;
      }

      assert.strictEqual(player.grounded, true, `${map} player must land`);
      assert.strictEqual(
        player.y,
        targetTop - PLAYER_HALF_HEIGHT,
        `${map} player must rest on the map-specific platform`,
      );
    });

    it(`${map}: a falling sushi piece settles on its highest platform`, () => {
      const platforms = getPlatformsForMap(map);
      const target = highestPlatform(map);
      const targetTop = target.y - target.height / 2;

      const body = {
        x: target.x,
        y: targetTop - SUSHI_HALF - 160,
        vx: 0,
        vy: 0,
        grounded: false,
      };

      let ticks = 0;
      while (!body.grounded && ticks < 400) {
        stepSushi(body, DT, platforms);
        ticks++;
      }

      assert.strictEqual(body.grounded, true, `${map} sushi must settle`);
      assert.strictEqual(
        body.y,
        targetTop - SUSHI_HALF,
        `${map} sushi must rest on the map-specific platform`,
      );
    });
  }
});
