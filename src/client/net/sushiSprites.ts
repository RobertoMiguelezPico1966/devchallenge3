/**
 * Minimal view of a sushi sprite. Phaser containers satisfy this shape; the
 * small interface keeps the reconciliation logic testable without Phaser.
 */
export interface SushiSpriteLike {
  x: number;
  y: number;
  destroy(): void;
}

export interface SushiStateEntry {
  x: number;
  y: number;
}

/** The parts of a Colyseus MapSchema that the reconciliation needs. */
export interface SushiStateLike {
  entries(): IterableIterator<[string, SushiStateEntry]>;
  has(id: string): boolean;
}

/**
 * Reconcile the client's sprite map with the authoritative sushi state.
 *
 * - Every server id owns exactly one sprite; existing sprites are reused, so
 *   an update never creates a second copy.
 * - Pieces missing a sprite get one (defensive: a patch may arrive before the
 *   add callback is wired).
 * - Sprites whose piece no longer exists on the server are destroyed.
 * - Positions are copied from the server only; the client never simulates the
 *   sushi locally.
 */
export function syncSushiSprites<T extends SushiSpriteLike>(
  sprites: Map<string, T>,
  state: SushiStateLike,
  create: (id: string, sushi: SushiStateEntry) => T,
): void {
  for (const [id, sushi] of state.entries()) {
    let sprite = sprites.get(id);
    if (!sprite) {
      sprite = create(id, sushi);
      sprites.set(id, sprite);
    }
    sprite.x = sushi.x;
    sprite.y = sushi.y;
  }

  // Remove every sprite that no longer has a matching server piece.
  for (const id of [...sprites.keys()]) {
    if (state.has(id)) continue;
    sprites.get(id)!.destroy();
    sprites.delete(id);
  }
}
