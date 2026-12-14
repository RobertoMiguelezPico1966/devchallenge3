import {
  ARENA_WIDTH,
  ARENA_HEIGHT,
  PLAYER_HALF_WIDTH,
  PLAYER_HALF_HEIGHT,
  PLAYER_SPEED,
  GRAVITY,
  JUMP_VELOCITY,
  MAX_FALL_SPEED,
  PLATFORMS,
  STOMP_VERTICAL_TOLERANCE,
  STOMP_BOUNCE,
  STOMP_PUSH_DOWN,
  PLAYER_COLLISION_ITERATIONS,
  type Platform,
} from "./constants.js";
import { getNinjaAbilities } from "./ninja.js";
import {
  DASH_DURATION_TICKS,
  DASH_SPEED_MULTIPLIER,
  getDashCooldownTicks,
} from "./dash.js";
import {
  drumBounceVelocityForJump,
  type DrumDefinition,
} from "./drums.js";

/** One drum activation produced by a movement step. */
export interface DrumBounceEvent {
  drum: DrumDefinition;
  /** Upward speed applied to the player on this tick. */
  velocity: number;
}

export interface EntityState {
  x: number;
  y: number;
  /** Y position before the current movement integration (used for stomp sweep). */
  prevY?: number;
  vx: number;
  vy: number;
  grounded: boolean;
  jumpHeld: boolean;
  stompCooldown?: number;
  /** Optional stable id for deterministic ordering when present. */
  id?: string;
  /** Ninja color id; determines passive abilities. */
  ninja?: string;
  /** Per-player passive ability overrides (authoritative, replicated). */
  moveSpeed?: number;
  jumpVelocity?: number;
  knockbackTaken?: number;
  /** Last horizontal direction the player faced: -1 left, 1 right. */
  facing?: number;
  /** Remaining active dash ticks (0 when not dashing). */
  dashTicks?: number;
  /** Remaining dash cooldown ticks (0 when ready). */
  dashCooldownTicks?: number;
  /**
   * Remaining stun ticks. While positive the player keeps normal physics but
   * cannot move, jump, dash or shoot. The countdown is advanced by the shared
   * step, so the server and the predictive client stay in lockstep.
   */
  stunTicks?: number;
  /**
   * Remaining freeze ticks from an ice hit. Behaves like the stun for movement
   * purposes but lasts independently, so both timers can coexist.
   */
  frozenTicks?: number;
  /**
   * Drum the player is currently standing on. It latches the bounce so a single
   * contact produces exactly one activation, even if the body is still touching
   * the drum on the following tick.
   */
  drumContactId?: string;
}

export interface MoveInputLike {
  moveX: number;
  jump: boolean;
  /** One-shot dash request. Ignored while dashing or cooling down. */
  dash?: boolean;
}

const clamp = (value: number, min: number, max: number) =>
  value < min ? min : value > max ? max : value;

const MIN_GAP = PLAYER_HALF_WIDTH * 2;
const MIN_VERTICAL_GAP = PLAYER_HALF_HEIGHT * 2;
const EPS = 0.0001;

function platformLeft(platform: Platform): number {
  return platform.x - platform.width / 2;
}

function platformRight(platform: Platform): number {
  return platform.x + platform.width / 2;
}

function platformTop(platform: Platform): number {
  return platform.y - platform.height / 2;
}

function platformBottom(platform: Platform): number {
  return platform.y + platform.height / 2;
}

function overlapsX(x: number, platform: Platform): boolean {
  return x + PLAYER_HALF_WIDTH > platformLeft(platform) && x - PLAYER_HALF_WIDTH < platformRight(platform);
}

function overlapsY(y: number, platform: Platform): boolean {
  return y + PLAYER_HALF_HEIGHT > platformTop(platform) && y - PLAYER_HALF_HEIGHT < platformBottom(platform);
}

function entityOrder(a: EntityState, b: EntityState): number {
  if (a.x !== b.x) return a.x - b.x;
  if (a.y !== b.y) return a.y - b.y;
  return (a.id ?? "").localeCompare(b.id ?? "");
}

function clampToArena(entity: EntityState): void {
  const clampedX = clamp(entity.x, PLAYER_HALF_WIDTH, ARENA_WIDTH - PLAYER_HALF_WIDTH);
  if (clampedX !== entity.x) entity.vx = 0;
  const clampedY = clamp(entity.y, PLAYER_HALF_HEIGHT, ARENA_HEIGHT - PLAYER_HALF_HEIGHT);
  if (clampedY !== entity.y) {
    if (entity.vy > 0) entity.grounded = clampedY >= ARENA_HEIGHT - PLAYER_HALF_HEIGHT - EPS;
    entity.vy = 0;
  }
  entity.x = clampedX;
  entity.y = clampedY;
}

function resolvePlatformCollisionsX(
  entity: EntityState,
  previousX: number,
  platforms: readonly Platform[],
): void {
  for (const platform of platforms) {
    if (!overlapsY(entity.y, platform)) continue;
    const pLeft = platformLeft(platform);
    const pRight = platformRight(platform);

    if (entity.vx > 0 && previousX + PLAYER_HALF_WIDTH <= pLeft + EPS && entity.x + PLAYER_HALF_WIDTH > pLeft) {
      entity.x = pLeft - PLAYER_HALF_WIDTH;
      entity.vx = 0;
    } else if (entity.vx < 0 && previousX - PLAYER_HALF_WIDTH >= pRight - EPS && entity.x - PLAYER_HALF_WIDTH < pRight) {
      entity.x = pRight + PLAYER_HALF_WIDTH;
      entity.vx = 0;
    }
  }
}

function resolvePlatformCollisionsY(
  entity: EntityState,
  previousY: number,
  platforms: readonly Platform[],
): void {
  let grounded = false;
  for (const platform of platforms) {
    if (!overlapsX(entity.x, platform)) continue;
    const pTop = platformTop(platform);
    const pBottom = platformBottom(platform);

    if (entity.vy >= 0 && previousY + PLAYER_HALF_HEIGHT <= pTop + EPS && entity.y + PLAYER_HALF_HEIGHT >= pTop) {
      entity.y = pTop - PLAYER_HALF_HEIGHT;
      entity.vy = 0;
      grounded = true;
    } else if (entity.vy < 0 && previousY - PLAYER_HALF_HEIGHT >= pBottom - EPS && entity.y - PLAYER_HALF_HEIGHT < pBottom) {
      entity.y = pBottom + PLAYER_HALF_HEIGHT;
      entity.vy = 0;
    }
  }

  if (!grounded && Math.abs(entity.vy) < EPS) {
    for (const platform of platforms) {
      if (!overlapsX(entity.x, platform)) continue;
      const pTop = platformTop(platform);
      if (Math.abs(entity.y + PLAYER_HALF_HEIGHT - pTop) < 0.5) {
        grounded = true;
        break;
      }
    }
  }

  entity.grounded = grounded;
}

/**
 * Integrates a single entity against world/platform constraints only.
 * Player-vs-player collisions are resolved in a separate phase.
 */
function getMoveSpeed(entity: EntityState): number {
  return typeof entity.moveSpeed === "number" && entity.moveSpeed > 0
    ? entity.moveSpeed
    : getNinjaAbilities(entity.ninja).moveSpeed;
}

function getJumpVelocity(entity: EntityState): number {
  return typeof entity.jumpVelocity === "number" && entity.jumpVelocity < 0
    ? entity.jumpVelocity
    : getNinjaAbilities(entity.ninja).jumpVelocity;
}

function getKnockbackTaken(entity: EntityState): number {
  const value =
    typeof entity.knockbackTaken === "number" && entity.knockbackTaken >= 0
      ? entity.knockbackTaken
      : getNinjaAbilities(entity.ninja).knockbackTaken;
  return value;
}

/**
 * The drum whose top surface currently supports the entity, if any.
 *
 * Only a grounded body whose feet sit on the drum top qualifies, so side and
 * underside contacts can never be mistaken for a landing.
 */
function drumSupportingEntity(
  entity: EntityState,
  drums: readonly DrumDefinition[],
): DrumDefinition | null {
  if (!entity.grounded) return null;
  const bottom = entity.y + PLAYER_HALF_HEIGHT;

  for (const drum of drums) {
    if (entity.x + PLAYER_HALF_WIDTH <= drum.x - drum.width / 2) continue;
    if (entity.x - PLAYER_HALF_WIDTH >= drum.x + drum.width / 2) continue;
    if (Math.abs(bottom - drum.top) > 0.5) continue;
    return drum;
  }

  return null;
}

export function stepEntity(
  entity: EntityState,
  input: MoveInputLike,
  dt: number,
  platforms: readonly Platform[] = PLATFORMS,
  drums: readonly DrumDefinition[] = [],
): DrumBounceEvent | undefined {
  entity.prevY = entity.y;

  // A stunned or frozen player keeps gravity/collisions but every action is
  // neutralized. Both timers are owned by the shared simulation so server and
  // prediction consume exactly the same ticks.
  const stunned = (entity.stunTicks ?? 0) > 0;
  const frozen = (entity.frozenTicks ?? 0) > 0;
  const disabled = stunned || frozen;
  const requestedMoveX = disabled ? 0 : clamp(input.moveX, -1, 1);
  if (!disabled && requestedMoveX !== 0) {
    entity.facing = requestedMoveX > 0 ? 1 : -1;
  }
  const facing = entity.facing === -1 ? -1 : 1;

  // A dash can only start while inactive, off cooldown and not disabled. The
  // request is intentionally one-shot: holding dash does not queue another
  // activation.
  const wasDashing = (entity.dashTicks ?? 0) > 0;
  if (
    !disabled &&
    input.dash &&
    !wasDashing &&
    (entity.dashCooldownTicks ?? 0) <= 0
  ) {
    entity.dashTicks = DASH_DURATION_TICKS;
  }

  const dashing = !disabled && (entity.dashTicks ?? 0) > 0;
  // If there is no direction held, keep moving toward the last facing side.
  const moveX = dashing && requestedMoveX === 0 ? facing : requestedMoveX;
  const speed =
    getMoveSpeed(entity) * (dashing ? DASH_SPEED_MULTIPLIER : 1);
  entity.vx = moveX * speed;

  if (!disabled && input.jump && entity.grounded && !entity.jumpHeld) {
    entity.vy = getJumpVelocity(entity);
    entity.grounded = false;
    entity.jumpHeld = true;
  }
  if (!input.jump) {
    entity.jumpHeld = false;
  }

  entity.vy += GRAVITY * dt;
  if (entity.vy > MAX_FALL_SPEED) entity.vy = MAX_FALL_SPEED;

  const previousX = entity.x;
  entity.x = entity.x + entity.vx * dt;
  resolvePlatformCollisionsX(entity, previousX, platforms);

  const previousY = entity.y;
  entity.y = entity.y + entity.vy * dt;
  entity.grounded = false;
  resolvePlatformCollisionsY(entity, previousY, platforms);

  clampToArena(entity);

  // Trampoline drums: a landing on the upper surface launches the player
  // automatically. The contact latch guarantees one impulse per landing, while
  // a later landing after leaving the drum activates it again. Horizontal
  // velocity is deliberately untouched.
  let bounce: DrumBounceEvent | undefined;
  if (drums.length > 0) {
    const contact = drumSupportingEntity(entity, drums);
    if (contact) {
      const alreadyTouching = entity.drumContactId === contact.id;
      const previousBottom =
        (entity.prevY ?? entity.y) + PLAYER_HALF_HEIGHT;
      entity.drumContactId = contact.id;

      if (!alreadyTouching && previousBottom <= contact.top + 0.5) {
        const velocity = drumBounceVelocityForJump(getJumpVelocity(entity));
        entity.y = contact.top - PLAYER_HALF_HEIGHT;
        entity.vy = -velocity;
        entity.grounded = false;
        bounce = { drum: contact, velocity };
      }
    } else if (entity.drumContactId !== undefined) {
      delete entity.drumContactId;
    }
  }

  // Advance dash timers after this tick's movement. A dash started now counts
  // its first active tick immediately, and the cooldown starts on the tick the
  // dash ends.
  const activeTicks = entity.dashTicks ?? 0;
  if (activeTicks > 0) {
    const remaining = activeTicks - 1;
    entity.dashTicks = remaining;
    if (remaining === 0) {
      entity.dashCooldownTicks = getDashCooldownTicks(entity.ninja);
    }
  } else {
    const cooldownTicks = entity.dashCooldownTicks ?? 0;
    if (cooldownTicks > 0) {
      entity.dashCooldownTicks = cooldownTicks - 1;
    }
  }

  // Consume one stun tick after the physics step, so exactly the configured
  // number of ticks suppress the player's actions.
  if (stunned) {
    entity.stunTicks = Math.max(0, (entity.stunTicks ?? 1) - 1);
  }

  // The freeze timer is independent: a player can be stunned and frozen at
  // once, and each state expires on its own schedule.
  if (frozen) {
    entity.frozenTicks = Math.max(0, (entity.frozenTicks ?? 1) - 1);
  }

  return bounce;
}

type StompEvent = {
  attacker: EntityState;
  victim: EntityState;
  crossTime: number;
  attackerX: number;
};

function getStompEvent(a: EntityState, b: EntityState, dt: number): StompEvent | null {
  const aPrevY = a.prevY ?? a.y;
  const bPrevY = b.prevY ?? b.y;
  const aPrevBottom = aPrevY + PLAYER_HALF_HEIGHT;
  const bPrevBottom = bPrevY + PLAYER_HALF_HEIGHT;
  const aBottom = a.y + PLAYER_HALF_HEIGHT;
  const bBottom = b.y + PLAYER_HALF_HEIGHT;
  const bTopPrev = bPrevY - PLAYER_HALF_HEIGHT;
  const bTopNow = b.y - PLAYER_HALF_HEIGHT;
  const aTopPrev = aPrevY - PLAYER_HALF_HEIGHT;
  const aTopNow = a.y - PLAYER_HALF_HEIGHT;

  // Relative bottom crossing: attacker bottom crosses victim top from above.
  const aRelPrev = aPrevBottom - bTopPrev;
  const aRelNow = aBottom - bTopNow;
  const bRelPrev = bPrevBottom - aTopPrev;
  const bRelNow = bBottom - aTopNow;

  const aCrosses = a.vy > 0 && aRelPrev <= STOMP_VERTICAL_TOLERANCE && aRelNow >= -STOMP_VERTICAL_TOLERANCE;
  const bCrosses = b.vy > 0 && bRelPrev <= STOMP_VERTICAL_TOLERANCE && bRelNow >= -STOMP_VERTICAL_TOLERANCE;

  const candidateA = aCrosses ? getCrossCandidate(a, b, aPrevY, bPrevY, aRelPrev, aRelNow, dt) : null;
  const candidateB = bCrosses ? getCrossCandidate(b, a, bPrevY, aPrevY, bRelPrev, bRelNow, dt) : null;

  if (candidateA && candidateB) {
    if (Math.abs(candidateA.crossTime - candidateB.crossTime) < EPS) {
      // Ambiguous simultaneous crossing: treat as lateral contact, not stomp.
      return null;
    }
    return candidateA.crossTime < candidateB.crossTime ? candidateA : candidateB;
  }
  return candidateA ?? candidateB;
}

function getCrossCandidate(
  attacker: EntityState,
  victim: EntityState,
  attackerPrevY: number,
  victimPrevY: number,
  relPrev: number,
  relNow: number,
  dt: number,
): StompEvent | null {
  const denom = relPrev - relNow;
  const t = denom !== 0 ? clamp(relPrev / denom, 0, 1) : 0;
  const attackerX = attacker.x; // X already integrated for this tick
  const victimX = victim.x;
  const horizontalOverlap = Math.abs(attackerX - victimX) < MIN_GAP - 0.5;
  if (!horizontalOverlap) return null;

  // Avoid classifying side/underneath contacts as stomps: attacker should be above around crossing.
  const attackerYAtCross = attackerPrevY + (attacker.y - attackerPrevY) * t;
  const victimYAtCross = victimPrevY + (victim.y - victimPrevY) * t;
  const attackerBottomAtCross = attackerYAtCross + PLAYER_HALF_HEIGHT;
  const victimTopAtCross = victimYAtCross - PLAYER_HALF_HEIGHT;
  if (attackerBottomAtCross > victimTopAtCross + STOMP_VERTICAL_TOLERANCE + 2) return null;
  if (attackerYAtCross >= victimYAtCross) return null;

  if ((attacker.stompCooldown ?? 0) > 0) return null;

  return { attacker, victim, crossTime: t, attackerX };
}

function applyStomp(event: StompEvent): void {
  const { attacker, victim } = event;
  const victimTop = victim.y - PLAYER_HALF_HEIGHT;
  attacker.y = victimTop - PLAYER_HALF_HEIGHT;
  attacker.prevY = Math.min(attacker.prevY ?? attacker.y, attacker.y);
  attacker.vy = STOMP_BOUNCE;
  attacker.grounded = false;
  attacker.stompCooldown = 6;

  victim.vy = Math.max(victim.vy, STOMP_PUSH_DOWN);
  victim.grounded = false;

  // Small deterministic horizontal separation to avoid re-overlap.
  const direction = attacker.x < victim.x ? -1 : attacker.x > victim.x ? 1 : (entityOrder(attacker, victim) <= 0 ? -1 : 1);
  const sep = 1;
  attacker.x += direction * sep;
  victim.x -= direction * sep;
  clampToArena(attacker);
  clampToArena(victim);
}

function hasPlayerOverlap(a: EntityState, b: EntityState): boolean {
  return Math.abs(a.x - b.x) < MIN_GAP - EPS && Math.abs(a.y - b.y) < MIN_VERTICAL_GAP - EPS;
}

function separateOverlap(a: EntityState, b: EntityState): void {
  // Deterministic left/right.
  let left = a;
  let right = b;
  if (entityOrder(a, b) > 0) {
    left = b;
    right = a;
  }

  const dx = right.x - left.x;
  const dy = right.y - left.y;
  const overlapX = MIN_GAP - Math.abs(dx);
  const overlapY = MIN_VERTICAL_GAP - Math.abs(dy);
  if (overlapX <= EPS || overlapY <= EPS) return;

  // Prefer resolving along the axis of minimum penetration. For typical platform
  // movement, lateral overlaps are resolved on X; vertical stomp crossings are
  // handled separately.
  if (overlapX <= overlapY) {
    const leftWantsRight = left.vx > EPS;
    const rightWantsLeft = right.vx < -EPS;
    const leftResistance = clamp(getKnockbackTaken(left), 0, 1);
    const rightResistance = clamp(getKnockbackTaken(right), 0, 1);

    if (leftWantsRight && !rightWantsLeft) {
      // Left pushes right: right receives impulse scaled by its resistance.
      const rightMove = overlapX * rightResistance;
      const leftMove = overlapX - rightMove;
      right.x += rightMove;
      left.x -= leftMove;
      left.vx = 0;
      if (right.vx < 0) right.vx = 0;
    } else if (rightWantsLeft && !leftWantsRight) {
      // Right pushes left.
      const leftMove = overlapX * leftResistance;
      const rightMove = overlapX - leftMove;
      left.x -= leftMove;
      right.x += rightMove;
      right.vx = 0;
      if (left.vx > 0) left.vx = 0;
    } else if (leftWantsRight && rightWantsLeft) {
      const total = leftResistance + rightResistance || 1;
      const leftShare = (leftResistance / total) * overlapX;
      const rightShare = overlapX - leftShare;
      left.x -= leftShare;
      right.x += rightShare;
      left.vx = 0;
      right.vx = 0;
    } else {
      // No active push: separate by relative velocity or split evenly.
      if (left.vx - right.vx > EPS) {
        const rightMove = overlapX * rightResistance;
        const leftMove = overlapX - rightMove;
        right.x += rightMove;
        left.x -= leftMove;
        left.vx = Math.min(left.vx, 0);
        right.vx = Math.max(right.vx, 0);
      } else if (right.vx - left.vx > EPS) {
        const leftMove = overlapX * leftResistance;
        const rightMove = overlapX - leftMove;
        left.x -= leftMove;
        right.x += rightMove;
        left.vx = Math.min(left.vx, 0);
        right.vx = Math.max(right.vx, 0);
      } else {
        const total = leftResistance + rightResistance || 1;
        const leftShare = (leftResistance / total) * overlapX;
        const rightShare = overlapX - leftShare;
        left.x -= leftShare;
        right.x += rightShare;
      }
    }

    // Ensure ordering after resolution.
    if (right.x - left.x < MIN_GAP - EPS) {
      const mid = (left.x + right.x) / 2;
      left.x = mid - MIN_GAP / 2;
      right.x = mid + MIN_GAP / 2;
    }
  } else {
    // Vertical overlap resolution (rare for lateral contacts). Keep deterministic.
    if (dy >= 0) {
      // left is above right (smaller y)
      left.y -= overlapY;
      if (left.vy > 0) left.vy = 0;
      if (left.vy >= 0 && Math.abs(left.y + PLAYER_HALF_HEIGHT - (right.y - PLAYER_HALF_HEIGHT)) < 0.5) {
        left.grounded = true;
      }
    } else {
      right.y -= overlapY;
      if (right.vy > 0) right.vy = 0;
    }
  }

  clampToArena(left);
  clampToArena(right);
}

function resolveOverlaps(players: EntityState[]): void {
  // Iterative full-pair separation; deterministic order each iteration.
  for (let iter = 0; iter < PLAYER_COLLISION_ITERATIONS; iter++) {
    let any = false;
    const sorted = [...players].sort(entityOrder);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        if (!hasPlayerOverlap(a, b)) continue;
        const overlapX = MIN_GAP - Math.abs(a.x - b.x);
        const overlapY = MIN_VERTICAL_GAP - Math.abs(a.y - b.y);
        // If vertical penetration is much smaller than horizontal, it's likely a stomp
        // crossing; skip lateral forcing here (stomp phase handles it).
        if (overlapY > EPS && overlapY < overlapX - 1) continue;
        separateOverlap(a, b);
        any = true;
      }
    }
    if (!any) break;
  }

  // Final hard safety pass: no overlaps allowed, resolve on minimum axis.
  for (let iter = 0; iter < 4; iter++) {
    let any = false;
    const sorted = [...players].sort(entityOrder);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        if (!hasPlayerOverlap(a, b)) continue;
        separateOverlap(a, b);
        any = true;
      }
    }
    if (!any) break;
  }
}

/**
 * Resolves player-vs-player contacts after all entities have been integrated.
 * Deterministic: order of input array does not matter.
 */
export function resolvePlayerCollisions(players: EntityState[], dt = 1 / 30): void {
  for (const player of players) {
    if (player.stompCooldown && player.stompCooldown > 0) {
      player.stompCooldown--;
    }
  }

  // 1) Detect stomps by vertical sweep crossing.
  const stompEvents: StompEvent[] = [];
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const event = getStompEvent(players[i], players[j], dt);
      if (event) stompEvents.push(event);
    }
  }
  stompEvents.sort((a, b) => {
    if (a.crossTime !== b.crossTime) return a.crossTime - b.crossTime;
    return entityOrder(a.attacker, b.attacker) || entityOrder(a.victim, b.victim);
  });
  const used = new Set<EntityState>();
  for (const event of stompEvents) {
    if (used.has(event.attacker) || used.has(event.victim)) continue;
    if (!getStompEvent(event.attacker, event.victim, dt)) continue;
    applyStomp(event);
    used.add(event.attacker);
    used.add(event.victim);
  }

  // 2) Resolve remaining overlaps (lateral contacts, stacking edge cases).
  resolveOverlaps(players);

  for (const player of players) {
    clampToArena(player);
  }
}

/**
 * Prediction-only constraint: resolve local player against remote players treated
 * as immovable obstacles. Remote positions/velocities are not modified.
 * This prevents the local predicted state from passing through stale remote clones.
 */
export function resolveLocalPlayerAgainstStaticRemotes(
  local: EntityState,
  remotes: ReadonlyArray<EntityState>,
  dt = 1 / 30,
): void {
  if (local.stompCooldown && local.stompCooldown > 0) {
    local.stompCooldown--;
  }

  // Stomp detection: only local as attacker, remotes as immovable victims.
  for (let iter = 0; iter < 2; iter++) {
    let stomped: EntityState | null = null;
    let best: StompEvent | null = null;
    for (const remote of remotes) {
      const event = getStompEvent(local, remote, dt);
      if (!event) continue;
      if (event.attacker !== local) continue; // remote stomping local is server-authoritative
      if (!best || event.crossTime < best.crossTime) best = event;
    }
    if (!best) break;
    // Apply stomp but keep remote immovable by restoring it after applyStomp.
    const victimSnapshot = { x: best.victim.x, y: best.victim.y, vx: best.victim.vx, vy: best.victim.vy, grounded: best.victim.grounded, prevY: best.victim.prevY, stompCooldown: best.victim.stompCooldown };
    applyStomp(best);
    best.victim.x = victimSnapshot.x;
    best.victim.y = victimSnapshot.y;
    best.victim.vx = victimSnapshot.vx;
    best.victim.vy = victimSnapshot.vy;
    best.victim.grounded = victimSnapshot.grounded;
    best.victim.prevY = victimSnapshot.prevY;
    best.victim.stompCooldown = victimSnapshot.stompCooldown;
    stomped = best.victim;
    if (!stomped) break;
  }

  // Lateral/overlap constraints: local is moved out of remotes; remotes never move.
  for (let iter = 0; iter < PLAYER_COLLISION_ITERATIONS; iter++) {
    let any = false;
    const sortedRemotes = [...remotes].sort(entityOrder);
    for (const remote of sortedRemotes) {
      if (!hasPlayerOverlap(local, remote)) continue;
      const overlapX = MIN_GAP - Math.abs(local.x - remote.x);
      const overlapY = MIN_VERTICAL_GAP - Math.abs(local.y - remote.y);
      // If vertical penetration is clearly smaller, it's likely a stomp crossing handled above.
      if (overlapY > EPS && overlapY < overlapX - 1) continue;
      if (overlapX <= EPS || overlapY <= EPS) continue;

      if (overlapX <= overlapY) {
        // Resolve horizontally by moving only local away from remote.
        if (local.x < remote.x) {
          local.x = remote.x - MIN_GAP;
          if (local.vx > 0) local.vx = 0;
        } else if (local.x > remote.x) {
          local.x = remote.x + MIN_GAP;
          if (local.vx < 0) local.vx = 0;
        } else {
          // Exactly aligned: deterministic side based on id ordering.
          const dir = entityOrder(local, remote) <= 0 ? -1 : 1;
          local.x = remote.x + dir * MIN_GAP;
          local.vx = 0;
        }
      } else {
        // Vertical overlap: move local only. Prefer pushing local up when above.
        if (local.y < remote.y) {
          local.y = remote.y - MIN_VERTICAL_GAP;
          if (local.vy > 0) { local.vy = 0; local.grounded = true; }
        } else {
          local.y = remote.y + MIN_VERTICAL_GAP;
          if (local.vy < 0) local.vy = 0;
        }
      }
      clampToArena(local);
      any = true;
    }
    if (!any) break;
  }

  // Final hard safety pass: only local is moved; remotes must never be modified.
  for (let iter = 0; iter < 4; iter++) {
    let any = false;
    const sortedRemotes = [...remotes].sort(entityOrder);
    for (const remote of sortedRemotes) {
      if (!hasPlayerOverlap(local, remote)) continue;
      const overlapX = MIN_GAP - Math.abs(local.x - remote.x);
      const overlapY = MIN_VERTICAL_GAP - Math.abs(local.y - remote.y);
      if (overlapX <= EPS || overlapY <= EPS) continue;

      if (overlapX <= overlapY) {
        if (local.x < remote.x) {
          local.x = remote.x - MIN_GAP;
          if (local.vx > 0) local.vx = 0;
        } else if (local.x > remote.x) {
          local.x = remote.x + MIN_GAP;
          if (local.vx < 0) local.vx = 0;
        } else {
          const dir = entityOrder(local, remote) <= 0 ? -1 : 1;
          local.x = remote.x + dir * MIN_GAP;
          local.vx = 0;
        }
      } else {
        if (local.y < remote.y) {
          local.y = remote.y - MIN_VERTICAL_GAP;
          if (local.vy > 0) { local.vy = 0; local.grounded = true; }
        } else {
          local.y = remote.y + MIN_VERTICAL_GAP;
          if (local.vy < 0) local.vy = 0;
        }
      }
      clampToArena(local);
      any = true;
    }
    if (!any) break;
  }

  clampToArena(local);
}