import assert from "assert";

import {
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  PLATFORMS,
  TICK_RATE,
} from "../src/shared/constants.js";
import {
  BOX_DEFINITIONS,
  BOX_EMPTY_SECONDS,
  BOX_EMPTY_TICKS,
  BOX_HALF_HEIGHT,
  BOX_HIT_ANIM_SECONDS,
  BOX_HIT_ANIM_TICKS,
  BOX_ITEM_FLOAT_OFFSET,
  BOX_ITEM_POP_VELOCITY,
  BOX_ITEM_SIZE,
  boxDefinitionById,
  isBoxInsidePlatform,
  isBoxPositionInBounds,
  isBoxPositionValid,
  playerHitsBoxFromBelow,
  playerTouchesBoxItem,
  stepBoxItem,
} from "../src/shared/boxes.js";

const DT = 1 / TICK_RATE;

function boxPlayer(
  overrides: Partial<{ x: number; y: number; prevY: number; vy: number }> = {},
) {
  return {
    x: 700,
    y: 400,
    prevY: 400,
    vy: 0,
    ...overrides,
  };
}

const SAMPLE_BOX = { x: 700, y: 400 };

describe("item boxes", () => {
  it("places uniquely identified, valid boxes above the raised platforms", () => {
    assert.strictEqual(BOX_DEFINITIONS.length, PLATFORMS.length - 1);
    assert.strictEqual(
      new Set(BOX_DEFINITIONS.map((box) => box.id)).size,
      BOX_DEFINITIONS.length,
      "box ids must be unique",
    );

    for (const [index, box] of BOX_DEFINITIONS.entries()) {
      const platform = PLATFORMS[index + 1];
      assert.strictEqual(box.x, platform.x);
      assert.ok(
        box.y < platform.y - platform.height / 2,
        `${box.id} must hang above its platform`,
      );
      assert.ok(isBoxPositionInBounds(box), `${box.id} is outside the arena`);
      assert.ok(
        !isBoxInsidePlatform(box),
        `${box.id} intersects a solid platform`,
      );
      assert.ok(isBoxPositionValid(box), `${box.id} must be a valid position`);
      assert.strictEqual(boxDefinitionById(box.id), box);
    }
  });

  it("uses a 15 s empty window and a short replicated bounce", () => {
    assert.strictEqual(BOX_EMPTY_SECONDS, 15);
    assert.strictEqual(BOX_EMPTY_TICKS, 15 * TICK_RATE);
    assert.strictEqual(
      BOX_HIT_ANIM_TICKS,
      Math.round(BOX_HIT_ANIM_SECONDS * TICK_RATE),
    );
  });

  it("detects a hit from below when the head crosses the bottom edge", () => {
    const boxBottom = SAMPLE_BOX.y + BOX_HALF_HEIGHT;
    const startY = boxBottom + PLAYER_HALF_HEIGHT + 4;
    const player = boxPlayer({
      x: SAMPLE_BOX.x,
      y: startY - 12,
      prevY: startY,
      vy: -300,
    });

    assert.strictEqual(playerHitsBoxFromBelow(player, SAMPLE_BOX), true);
  });

  it("does not activate on lateral contact", () => {
    const player = boxPlayer({
      x: SAMPLE_BOX.x,
      y: SAMPLE_BOX.y,
      prevY: SAMPLE_BOX.y,
      vy: -300,
    });

    // The player vertically overlaps the box, but its head is already above
    // the bottom edge, so it never crosses it from below.
    assert.strictEqual(playerHitsBoxFromBelow(player, SAMPLE_BOX), false);

    const side = boxPlayer({
      x: SAMPLE_BOX.x + PLAYER_HALF_WIDTH + 40,
      y: SAMPLE_BOX.y + BOX_HALF_HEIGHT + PLAYER_HALF_HEIGHT + 4,
      prevY: SAMPLE_BOX.y + BOX_HALF_HEIGHT + PLAYER_HALF_HEIGHT + 4,
      vy: -300,
    });
    assert.strictEqual(playerHitsBoxFromBelow(side, SAMPLE_BOX), false);
  });

  it("does not activate on contact from above", () => {
    const top = SAMPLE_BOX.y - BOX_HALF_HEIGHT;
    const player = boxPlayer({
      x: SAMPLE_BOX.x,
      y: top - PLAYER_HALF_HEIGHT - 4,
      prevY: top - PLAYER_HALF_HEIGHT - 20,
      vy: 300,
    });

    assert.strictEqual(playerHitsBoxFromBelow(player, SAMPLE_BOX), false);
  });

  it("needs an upward sweep: a head crossing downwards is not a hit", () => {
    const boxBottom = SAMPLE_BOX.y + BOX_HALF_HEIGHT;
    const player = boxPlayer({
      x: SAMPLE_BOX.x,
      y: boxBottom + PLAYER_HALF_HEIGHT + 4,
      prevY: boxBottom + PLAYER_HALF_HEIGHT - 12,
      vy: 300,
    });

    assert.strictEqual(playerHitsBoxFromBelow(player, SAMPLE_BOX), false);
  });

  it("pops the item upwards, lets it fall and leaves it hovering", () => {
    const item = {
      x: 700,
      y: 400,
      vy: BOX_ITEM_POP_VELOCITY,
      floatY: 400 + BOX_ITEM_FLOAT_OFFSET,
    };

    let highest = item.y;
    stepBoxItem(item, DT);
    assert.ok(item.y < 400, "the item must move upwards on its first tick");

    for (let tick = 0; tick < 300; tick++) {
      stepBoxItem(item, DT);
      highest = Math.min(highest, item.y);
    }

    assert.ok(
      highest < 400 - 20,
      "the item must visibly rise before falling slightly",
    );
    assert.strictEqual(item.y, item.floatY);
    assert.strictEqual(item.vy, 0);
  });

  it("lets a player collect an item by touching its rectangle", () => {
    const item = { x: 700, y: 400 };

    assert.strictEqual(
      playerTouchesBoxItem(
        boxPlayer({
          x: 700,
          y: 400,
        }),
        item,
      ),
      true,
    );
    assert.strictEqual(
      playerTouchesBoxItem(
        boxPlayer({
          x: 700 + PLAYER_HALF_WIDTH + BOX_ITEM_SIZE,
          y: 400,
        }),
        item,
      ),
      false,
    );
  });
});
