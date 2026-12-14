import assert from "assert";

import {
  NINJA_ANIMATION_FRAMES,
  NINJA_ANIMATIONS,
  NINJA_FRAME_HEIGHT,
  NINJA_FRAME_WIDTH,
  bobUpperBody,
  buildNinjaPalette,
  mirrorFrame,
  shiftFrame,
  validateNinjaFrames,
} from "../src/client/ninjaArt.js";
import {
  NINJA_RUN_SPEED_THRESHOLD,
  resolveNinjaAnimation,
} from "../src/client/ninjaAnimation.js";
import { NINJA_COLORS, NINJA_COLOR_HEX } from "../src/shared/ninja.js";

const IDLE_STATE = {
  vx: 0,
  vy: 0,
  grounded: true,
  facing: 1,
  dashTicks: 0,
  hurtUntilTick: 0,
};

describe("ninja pixel art", () => {
  it("defines every required animation on a valid 16x24 grid", () => {
    assert.deepStrictEqual(NINJA_ANIMATIONS, [
      "idle",
      "run",
      "jump",
      "fall",
      "dash",
      "hurt",
    ]);
    assert.deepStrictEqual(validateNinjaFrames(), []);

    for (const animation of NINJA_ANIMATIONS) {
      assert.ok(
        NINJA_ANIMATION_FRAMES[animation].length > 0,
        `${animation} must have at least one frame`,
      );
    }
  });

  it("mirrors and shifts frames without leaving the grid", () => {
    const frame = NINJA_ANIMATION_FRAMES.run[0];

    const mirrored = mirrorFrame(frame);
    assert.deepStrictEqual(mirrorFrame(mirrored), frame);
    assert.deepStrictEqual(validateNinjaFrames({ run: [mirrored] }), []);

    const down = shiftFrame(frame, 1);
    const up = shiftFrame(frame, -1);
    assert.strictEqual(down[0], ".".repeat(NINJA_FRAME_WIDTH));
    assert.strictEqual(up[NINJA_FRAME_HEIGHT - 1], ".".repeat(NINJA_FRAME_WIDTH));
    assert.strictEqual(down[1], frame[0]);
    assert.strictEqual(up[NINJA_FRAME_HEIGHT - 2], frame[NINJA_FRAME_HEIGHT - 1]);
  });

  it("keeps the feet planted during the idle breathing bob", () => {
    const [standing, breathing] = NINJA_ANIMATION_FRAMES.idle;

    for (let y = 17; y < NINJA_FRAME_HEIGHT; y++) {
      assert.strictEqual(breathing[y], standing[y], `row ${y} must not move`);
    }
    assert.notDeepStrictEqual(breathing, standing);
    assert.deepStrictEqual(validateNinjaFrames({ idle: [breathing] }), []);
  });

  it("keeps the upper-body bob inside the torso and above the legs", () => {
    const frame = NINJA_ANIMATION_FRAMES.idle[0];
    const bobbed = bobUpperBody(frame, 1);

    assert.strictEqual(bobbed[0], ".".repeat(NINJA_FRAME_WIDTH));
    assert.strictEqual(bobbed[17], frame[17]);
    assert.strictEqual(bobbed[NINJA_FRAME_HEIGHT - 1], frame[NINJA_FRAME_HEIGHT - 1]);
  });

  it("builds a distinct palette for each ninja colour", () => {
    const bases = new Set<string>();

    for (const ninja of NINJA_COLORS) {
      const palette = buildNinjaPalette(ninja);
      assert.strictEqual(
        palette.b,
        `#${NINJA_COLOR_HEX[ninja].toString(16).padStart(6, "0")}`,
      );
      assert.strictEqual(Object.keys(palette).length, 10);
      bases.add(palette.b);
    }

    assert.strictEqual(bases.size, NINJA_COLORS.length);
  });
});

describe("ninja animation selection", () => {
  it("uses the authoritative hurt window first", () => {
    assert.strictEqual(
      resolveNinjaAnimation({ ...IDLE_STATE, hurtUntilTick: 30 }, 10),
      "hurt",
    );
    assert.strictEqual(
      resolveNinjaAnimation(
        { ...IDLE_STATE, hurtUntilTick: 30, dashTicks: 5 },
        10,
      ),
      "hurt",
      "damage outranks an active dash",
    );
    assert.strictEqual(
      resolveNinjaAnimation({ ...IDLE_STATE, hurtUntilTick: 30 }, 30),
      "idle",
      "the hurt pose ends exactly on the authoritative tick",
    );
  });

  it("plays the dash while the server reports active dash ticks", () => {
    assert.strictEqual(
      resolveNinjaAnimation({ ...IDLE_STATE, dashTicks: 1 }, 0),
      "dash",
    );
    assert.strictEqual(
      resolveNinjaAnimation(
        { ...IDLE_STATE, dashTicks: 1, grounded: false, vy: -100 },
        0,
      ),
      "dash",
      "the dash pose outranks jump/fall",
    );
  });

  it("distinguishes ascending from falling", () => {
    assert.strictEqual(
      resolveNinjaAnimation(
        { ...IDLE_STATE, grounded: false, vy: -120 },
        0,
      ),
      "jump",
    );
    assert.strictEqual(
      resolveNinjaAnimation({ ...IDLE_STATE, grounded: false, vy: 0 }, 0),
      "fall",
    );
    assert.strictEqual(
      resolveNinjaAnimation({ ...IDLE_STATE, grounded: false, vy: 120 }, 0),
      "fall",
    );
  });

  it("runs only when grounded and moving faster than the threshold", () => {
    assert.strictEqual(
      resolveNinjaAnimation(
        { ...IDLE_STATE, vx: NINJA_RUN_SPEED_THRESHOLD },
        0,
      ),
      "idle",
    );
    assert.strictEqual(
      resolveNinjaAnimation(
        { ...IDLE_STATE, vx: NINJA_RUN_SPEED_THRESHOLD + 1 },
        0,
      ),
      "run",
    );
    assert.strictEqual(
      resolveNinjaAnimation(
        { ...IDLE_STATE, vx: -NINJA_RUN_SPEED_THRESHOLD - 1 },
        0,
      ),
      "run",
      "run works in both directions",
    );
  });

  it("ignores movement speed while airborne", () => {
    assert.strictEqual(
      resolveNinjaAnimation(
        {
          ...IDLE_STATE,
          grounded: false,
          vy: -50,
          vx: NINJA_RUN_SPEED_THRESHOLD * 10,
        },
        0,
      ),
      "jump",
    );
  });
});
