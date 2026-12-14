import assert from "assert";
import {
  syncSushiSprites,
  type SushiSpriteLike,
  type SushiStateEntry,
} from "../src/client/net/sushiSprites.js";

class FakeSprite implements SushiSpriteLike {
  destroyed = false;

  constructor(
    readonly id: string,
    public x: number,
    public y: number,
  ) {}

  destroy(): void {
    this.destroyed = true;
  }
}

function makeState(
  entries: Array<[string, SushiStateEntry]>,
): Map<string, SushiStateEntry> {
  return new Map(entries);
}

describe("sushi sprite reconciliation", () => {
  it("creates exactly one sprite per server id and never duplicates it", () => {
    const sprites = new Map<string, FakeSprite>();
    const state = makeState([
      ["sushi-1", { x: 100, y: 200 }],
      ["sushi-2", { x: 300, y: 400 }],
      ["sushi-3", { x: 500, y: 600 }],
    ]);
    let created = 0;
    const create = (id: string, sushi: SushiStateEntry) => {
      created++;
      return new FakeSprite(id, sushi.x, sushi.y);
    };

    syncSushiSprites(sprites, state, create);
    syncSushiSprites(sprites, state, create);
    syncSushiSprites(sprites, state, create);

    assert.strictEqual(created, 3, "each id is created exactly once");
    assert.strictEqual(sprites.size, 3);
    assert.deepStrictEqual(
      new Set(sprites.keys()),
      new Set(["sushi-1", "sushi-2", "sushi-3"]),
    );
    assert.strictEqual(
      new Set([...sprites.values()].map((sprite) => sprite.id)).size,
      sprites.size,
      "no two ids share a sprite",
    );
  });

  it("reuses the existing sprite and copies the authoritative position", () => {
    const sprites = new Map<string, FakeSprite>();
    const create = (id: string, sushi: SushiStateEntry) =>
      new FakeSprite(id, sushi.x, sushi.y);

    syncSushiSprites(
      sprites,
      makeState([["sushi-1", { x: 10, y: 20 }]]),
      create,
    );
    const first = sprites.get("sushi-1")!;

    syncSushiSprites(
      sprites,
      makeState([["sushi-1", { x: 700, y: 300 }]]),
      create,
    );
    const second = sprites.get("sushi-1")!;

    assert.strictEqual(second, first, "the same sprite is reused");
    assert.strictEqual(second.x, 700);
    assert.strictEqual(second.y, 300);
    assert.strictEqual(first.destroyed, false);
  });

  it("destroys the sprite when the server piece disappears", () => {
    const sprites = new Map<string, FakeSprite>();
    const create = (id: string, sushi: SushiStateEntry) =>
      new FakeSprite(id, sushi.x, sushi.y);

    syncSushiSprites(
      sprites,
      makeState([
        ["sushi-1", { x: 10, y: 20 }],
        ["sushi-2", { x: 30, y: 40 }],
      ]),
      create,
    );
    const removed = sprites.get("sushi-1")!;

    syncSushiSprites(
      sprites,
      makeState([["sushi-2", { x: 30, y: 40 }]]),
      create,
    );

    assert.strictEqual(removed.destroyed, true, "the stale sprite is destroyed");
    assert.strictEqual(sprites.has("sushi-1"), false);
    assert.strictEqual(sprites.size, 1, "sprite count matches the server");
  });

  it("keeps the sprite count equal to the server state through adds and removes", () => {
    const sprites = new Map<string, FakeSprite>();
    const create = (id: string, sushi: SushiStateEntry) =>
      new FakeSprite(id, sushi.x, sushi.y);

    const frames: Array<Array<[string, SushiStateEntry]>> = [
      [
        ["sushi-1", { x: 0, y: 0 }],
        ["sushi-2", { x: 1, y: 1 }],
      ],
      [
        ["sushi-2", { x: 2, y: 2 }],
        ["sushi-3", { x: 3, y: 3 }],
      ],
      [["sushi-3", { x: 4, y: 4 }]],
      [
        ["sushi-3", { x: 5, y: 5 }],
        ["sushi-4", { x: 6, y: 6 }],
        ["sushi-5", { x: 7, y: 7 }],
      ],
    ];

    for (const frame of frames) {
      const state = makeState(frame);
      syncSushiSprites(sprites, state, create);

      assert.strictEqual(
        sprites.size,
        state.size,
        "the visible sprites match the server pieces",
      );
      assert.deepStrictEqual(new Set(sprites.keys()), new Set(state.keys()));
      for (const [id, sushi] of state) {
        const sprite = sprites.get(id)!;
        assert.strictEqual(sprite.destroyed, false);
        assert.strictEqual(sprite.x, sushi.x);
        assert.strictEqual(sprite.y, sushi.y);
      }
    }
  });
});
