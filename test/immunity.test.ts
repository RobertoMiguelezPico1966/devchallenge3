import assert from "assert";

import { TICK_RATE } from "../src/shared/constants.js";
import {
  IMMUNITY_END_FLASH_TICKS,
  IMMUNITY_SECONDS,
  IMMUNITY_TICKS,
  POWER_UP_IMMUNITY,
  isImmune,
  remainingImmunityTicks,
} from "../src/shared/immunity.js";

describe("immunity power-up", () => {
  it("lasts exactly ten seconds of authoritative server ticks", () => {
    assert.strictEqual(IMMUNITY_SECONDS, 10);
    assert.strictEqual(IMMUNITY_TICKS, 10 * TICK_RATE);
    assert.ok(IMMUNITY_END_FLASH_TICKS > 0);
    assert.strictEqual(POWER_UP_IMMUNITY, "immunity");
  });

  it("is active strictly before the absolute end tick", () => {
    const player = { immuneUntilTick: 100 };
    assert.strictEqual(isImmune(player, 0), true);
    assert.strictEqual(isImmune(player, 99), true);
    assert.strictEqual(isImmune(player, 100), false);
    assert.strictEqual(isImmune(player, 101), false);
    assert.strictEqual(isImmune({}, 0), false);
    assert.strictEqual(isImmune({ immuneUntilTick: 0 }, 0), false);
  });

  it("reports the remaining time without going negative", () => {
    const player = { immuneUntilTick: 100 };
    assert.strictEqual(remainingImmunityTicks(player, 0), 100);
    assert.strictEqual(remainingImmunityTicks(player, 40), 60);
    assert.strictEqual(remainingImmunityTicks(player, 100), 0);
    assert.strictEqual(remainingImmunityTicks(player, 250), 0);
    assert.strictEqual(remainingImmunityTicks({}, 10), 0);
  });
});
