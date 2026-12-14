import { PLATFORMS, type Platform } from "./constants.js";
import {
  stepEntity,
  resolvePlayerCollisions,
  type EntityState,
  type MoveInputLike,
} from "./movement.js";
import type { DrumDefinition } from "./drums.js";

/**
 * One entity in a shared world tick. `id` is the stable session id used to
 * order the simulation exactly like `MyRoom` does.
 */
export interface WorldEntity extends EntityState {
  id: string;
  x: number;
  y: number;
  prevY: number;
  vx: number;
  vy: number;
  grounded: boolean;
  jumpHeld: boolean;
  stompCooldown: number;
}

/** A player plus the input applied to it during one world tick. */
export interface WorldStepEntry {
  id: string;
  entity: EntityState;
  /**
   * `null`/`undefined` means the server had no input for this player and
   * applied an idle command. A zeroed input object is a real command and must
   * still release a held jump, exactly like `MyRoom`.
   */
  input?: MoveInputLike | null;
}

/** Clone only the simulated scalars; never keep schema/listener references. */
export function cloneWorldEntity(id: string, source: EntityState): WorldEntity {
  const cloned: WorldEntity = {
    id,
    x: source.x,
    y: source.y,
    prevY: source.prevY ?? source.y,
    vx: source.vx,
    vy: source.vy,
    grounded: source.grounded,
    jumpHeld: source.jumpHeld,
    stompCooldown: source.stompCooldown ?? 0,
    ninja: source.ninja,
    moveSpeed: source.moveSpeed,
    jumpVelocity: source.jumpVelocity,
    knockbackTaken: source.knockbackTaken,
    facing: source.facing,
    dashTicks: source.dashTicks,
    dashCooldownTicks: source.dashCooldownTicks,
  };
  // Keep the optional key absent when the source has no stun state, so plain
  // test entities and schema-backed players keep identical object shapes.
  if (source.stunTicks !== undefined) cloned.stunTicks = source.stunTicks;
  if (source.frozenTicks !== undefined) cloned.frozenTicks = source.frozenTicks;
  if (source.drumContactId !== undefined) {
    cloned.drumContactId = source.drumContactId;
  }
  return cloned;
}

/** Copy the simulated scalars into an existing entity, preserving its identity. */
export function copyWorldEntity(target: EntityState, source: EntityState): void {
  target.x = source.x;
  target.y = source.y;
  target.prevY = source.prevY ?? source.y;
  target.vx = source.vx;
  target.vy = source.vy;
  target.grounded = source.grounded;
  target.jumpHeld = source.jumpHeld;
  target.stompCooldown = source.stompCooldown ?? 0;
  target.ninja = source.ninja;
  target.moveSpeed = source.moveSpeed;
  target.jumpVelocity = source.jumpVelocity;
  target.knockbackTaken = source.knockbackTaken;
  target.facing = source.facing;
  target.dashTicks = source.dashTicks;
  target.dashCooldownTicks = source.dashCooldownTicks;
  if (source.stunTicks === undefined) {
    delete target.stunTicks;
  } else {
    target.stunTicks = source.stunTicks;
  }
  if (source.frozenTicks === undefined) {
    delete target.frozenTicks;
  } else {
    target.frozenTicks = source.frozenTicks;
  }
  if (source.drumContactId === undefined) {
    delete target.drumContactId;
  } else {
    target.drumContactId = source.drumContactId;
  }
}

/**
 * Advance one whole world tick with the same functions and order as the
 * authoritative room:
 *
 *   1. sort players by session id,
 *   2. call `stepEntity()` once for every player,
 *   3. call `resolvePlayerCollisions()` exactly once over the complete set.
 *
 * An absent input keeps `jumpHeld` untouched so an idle tick cannot release a
 * jump the player is still holding. This is the single source of truth shared
 * by `MyRoom` and the client-side `WorldPrediction`.
 */
export function stepWorld(
  entries: Iterable<WorldStepEntry>,
  dt: number,
  platforms: readonly Platform[] = PLATFORMS,
  drums: readonly DrumDefinition[] = [],
): void {
  const sorted = [...entries].sort((a, b) => a.id.localeCompare(b.id));

  for (const { entity, input } of sorted) {
    const previousJumpHeld = entity.jumpHeld;
    stepEntity(
      entity,
      input ?? { moveX: 0, jump: false, dash: false },
      dt,
      platforms,
      drums,
    );
    if (!input) {
      entity.jumpHeld = previousJumpHeld;
    }
  }

  resolvePlayerCollisions(
    sorted.map(({ entity }) => entity),
    dt,
  );
}
