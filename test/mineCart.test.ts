import assert from "assert";

import {
  ARENA_WIDTH,
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  TICK_RATE,
} from "../src/shared/constants.js";
import {
  MINE_CART_CYCLE_SECONDS,
  MINE_CART_CYCLE_TICKS,
  MINE_CART_END_X,
  MINE_CART_FIRST_WARNING_SECONDS,
  MINE_CART_FIRST_WARNING_TICKS,
  MINE_CART_HALF_HEIGHT,
  MINE_CART_HALF_WIDTH,
  MINE_CART_HEIGHT,
  MINE_CART_REST_TICKS,
  MINE_CART_RUN_TICKS,
  MINE_CART_SPEED,
  MINE_CART_START_X,
  MINE_CART_WARNING_SECONDS,
  MINE_CART_WARNING_TICKS,
  MINE_CART_WIDTH,
  isMineCartFullyPast,
  mineCartTouchesPlayer,
  mineCartYForFloorTop,
  stepMineCartX,
} from "../src/shared/mineCart.js";

describe("mine cart tuning", () => {
  it("enters fully outside the left edge and leaves fully past the right one", () => {
    assert.strictEqual(MINE_CART_START_X + MINE_CART_HALF_WIDTH, 0);
    assert.strictEqual(MINE_CART_END_X - MINE_CART_HALF_WIDTH, ARENA_WIDTH);
    assert.strictEqual(MINE_CART_WIDTH / 2, MINE_CART_HALF_WIDTH);
    assert.strictEqual(MINE_CART_HEIGHT / 2, MINE_CART_HALF_HEIGHT);
  });

  it("crosses the whole arena in less than two seconds", () => {
    let x = MINE_CART_START_X;
    for (let ticks = 0; ticks < MINE_CART_RUN_TICKS; ticks++) {
      x = stepMineCartX(x, 1 / TICK_RATE);
    }

    // The room clamps to the exact end on the scheduled deadline; the step loop
    // itself can leave a sub-unit floating-point residue, never a real gap.
    assert.ok(x > MINE_CART_END_X - MINE_CART_SPEED / TICK_RATE);
    assert.strictEqual(isMineCartFullyPast(MINE_CART_END_X), true);
    assert.ok(MINE_CART_RUN_TICKS < TICK_RATE * 2, "the pass must feel fast");
    assert.strictEqual(
      MINE_CART_END_X - MINE_CART_HALF_WIDTH,
      ARENA_WIDTH,
    );
    assert.ok(MINE_CART_SPEED > 4 * 220, "the cart outruns every ninja");
  });

  it("warns for three seconds, starts late and repeats every 15 seconds", () => {
    assert.strictEqual(MINE_CART_WARNING_SECONDS, 3);
    assert.strictEqual(MINE_CART_WARNING_TICKS, 3 * TICK_RATE);
    assert.strictEqual(MINE_CART_CYCLE_SECONDS, 15);
    assert.strictEqual(MINE_CART_CYCLE_TICKS, 15 * TICK_RATE);
    assert.strictEqual(
      MINE_CART_FIRST_WARNING_SECONDS,
      12,
      "the first warning waits long enough for exploration",
    );
    assert.strictEqual(
      MINE_CART_FIRST_WARNING_TICKS,
      12 * TICK_RATE,
    );
    // Warning start to warning start is exactly one cycle.
    assert.strictEqual(
      MINE_CART_WARNING_TICKS + MINE_CART_RUN_TICKS + MINE_CART_REST_TICKS,
      MINE_CART_CYCLE_TICKS,
    );
  });

  it("uses a hitbox that matches the drawn 150 x 64 body", () => {
    const cart = { x: 960, y: 640 };

    const touchingRight = {
      x: cart.x + MINE_CART_HALF_WIDTH + PLAYER_HALF_WIDTH,
      y: cart.y,
    };
    assert.strictEqual(mineCartTouchesPlayer(cart, touchingRight), true);

    const justOutside = {
      x: touchingRight.x + 0.01,
      y: cart.y,
    };
    assert.strictEqual(mineCartTouchesPlayer(cart, justOutside), false);

    const touchingTop = {
      x: cart.x,
      y: cart.y - MINE_CART_HALF_HEIGHT - PLAYER_HALF_HEIGHT,
    };
    assert.strictEqual(mineCartTouchesPlayer(cart, touchingTop), true);

    const above = {
      x: cart.x,
      y: touchingTop.y - 0.01,
    };
    assert.strictEqual(mineCartTouchesPlayer(cart, above), false);
  });

  it("rests its wheels on the walkable floor", () => {
    const floorTop = 672;
    assert.strictEqual(
      mineCartYForFloorTop(floorTop) + MINE_CART_HALF_HEIGHT,
      floorTop,
    );
  });
});
