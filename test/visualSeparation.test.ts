import assert from "assert";
import { separateRemoteVisual, rectsOverlap } from "../src/client/net/visualSeparation.js";
import { PLAYER_HALF_WIDTH, PLAYER_HALF_HEIGHT } from "../src/shared/constants.js";

describe("visual separation (render-only)", () => {
  const gapX = PLAYER_HALF_WIDTH * 2;
  const gapY = PLAYER_HALF_HEIGHT * 2;

  it("does not correct when players are physically and visually separated", () => {
    const res = separateRemoteVisual({
      localVisual: { x: 100, y: 648 },
      remoteVisual: { x: 200, y: 648 },
      localPhysical: { x: 100, y: 648 },
      remotePhysical: { x: 200, y: 648 },
    });
    assert.deepStrictEqual(res, { x: 200, y: 648, corrected: false });
  });

  it("corrects visual overlap caused by interpolation lag during physical contact (lateral)", () => {
    // Physical: in contact, separated by exactly 32px. Visual: remote lags behind local.
    const localPhysical = { x: 300, y: 648 };
    const remotePhysical = { x: 332, y: 648 };
    const localVisual = { x: 300, y: 648 };
    const remoteVisual = { x: 321, y: 648 }; // overlapping visually

    assert.ok(!rectsOverlap(localPhysical, remotePhysical), "physical must not overlap");
    assert.ok(rectsOverlap(localVisual, remoteVisual), "visual must overlap before correction");

    const res = separateRemoteVisual({ localVisual, remoteVisual, localPhysical, remotePhysical });
    assert.ok(res.corrected, "should correct");
    assert.ok(!rectsOverlap(localVisual, { x: res.x, y: res.y }), "visual must not overlap after correction");

    // Physical coordinates unchanged by contract (function does not mutate inputs)
    assert.deepStrictEqual(localPhysical, { x: 300, y: 648 });
    assert.deepStrictEqual(remotePhysical, { x: 332, y: 648 });
  });

  it("does not correct purely visual overlap when physical states are far apart", () => {
    const res = separateRemoteVisual({
      localVisual: { x: 300, y: 648 },
      remoteVisual: { x: 310, y: 648 }, // visually overlapping
      localPhysical: { x: 100, y: 648 },
      remotePhysical: { x: 500, y: 648 }, // physically far
    });
    assert.strictEqual(res.corrected, false);
    assert.deepStrictEqual({ x: res.x, y: res.y }, { x: 310, y: 648 });
  });

  it("does not invent separation when physics itself overlaps (authoritative should resolve)", () => {
    const res = separateRemoteVisual({
      localVisual: { x: 300, y: 648 },
      remoteVisual: { x: 310, y: 648 },
      localPhysical: { x: 300, y: 648 },
      remotePhysical: { x: 310, y: 648 },
    });
    assert.strictEqual(res.corrected, false);
  });

  it("is stable across frames for sustained contact (no jumps)", () => {
    const localPhysical = { x: 400, y: 648 };
    const remotePhysical = { x: 432, y: 648 };
    let prev: { x: number; y: number } | null = null;
    for (let frame = 0; frame < 120; frame++) {
      // local visual stays near physical; remote visual lags slightly with small noise
      const localVisual = { x: localPhysical.x, y: localPhysical.y };
      const remoteVisual = { x: remotePhysical.x - 10 + Math.sin(frame * 0.1) * 0.2, y: 648 };
      const res = separateRemoteVisual({ localVisual, remoteVisual, localPhysical, remotePhysical });
      assert.ok(res.corrected);
      const out = { x: res.x, y: res.y };
      assert.ok(!rectsOverlap(localVisual, out));
      if (prev) {
        const delta = Math.hypot(out.x - prev.x, out.y - prev.y);
        assert.ok(delta < 1.0, `visual jump too large: ${delta} at frame ${frame}`);
      }
      prev = out;
    }
  });

  it("handles vertical contact / stomp-like visual overlap using Y separation", () => {
    // Physical: attacker on top, just touching (48px vertical gap). Visual: remote lags upward.
    const localPhysical = { x: 200, y: 600 }; // attacker (local)
    const remotePhysical = { x: 200, y: 648 }; // victim below
    const localVisual = { x: 200, y: 600 };
    const remoteVisual = { x: 200, y: 638 }; // lagged upward into attacker

    assert.ok(!rectsOverlap(localPhysical, remotePhysical));
    assert.ok(rectsOverlap(localVisual, remoteVisual));

    const res = separateRemoteVisual({ localVisual, remoteVisual, localPhysical, remotePhysical });
    assert.ok(res.corrected);
    assert.ok(!rectsOverlap(localVisual, { x: res.x, y: res.y }));
    // For vertical case, correction should preserve x and push remote down (away from local above)
    assert.strictEqual(res.x, 200);
    assert.ok(res.y >= localVisual.y + gapY - 0.001);
  });

  it("does not apply when no visual overlap exists", () => {
    const res = separateRemoteVisual({
      localVisual: { x: 100, y: 648 },
      remoteVisual: { x: 132, y: 648 },
      localPhysical: { x: 100, y: 648 },
      remotePhysical: { x: 132, y: 648 },
    });
    assert.strictEqual(res.corrected, false);
  });
});
