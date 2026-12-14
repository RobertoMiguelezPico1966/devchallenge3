import {
  resolvePlayerCollisions,
  type EntityState,
} from "../shared/movement.js";

export interface StompContact {
  /** Index in the array passed to `resolvePlayerCollisionsWithStomps`. */
  attackerIndex: number;
  /** Index in the array passed to `resolvePlayerCollisionsWithStomps`. */
  victimIndex: number;
}

/**
 * Run the existing player-collision solver and report the stomps it actually
 * applied.
 *
 * Stomp detection is NOT duplicated here. The solver remains the only source
 * of truth; the proxies merely observe the two writes that its internal
 * `applyStomp()` performs in the same synchronous call:
 *
 *   1. `attacker.stompCooldown = 6`
 *   2. the victim's subsequent `vy` assignment (always present, even when the
 *      value is unchanged)
 *
 * This lets the room apply damage exactly to the victim the physics already
 * chose, without changing `movement.ts` or reimplementing the sweep test.
 */
export function resolvePlayerCollisionsWithStomps<T extends EntityState>(
  players: T[],
  dt = 1 / 30,
): StompContact[] {
  const contacts: StompContact[] = [];
  let pendingAttackerIndex = -1;

  const proxies = players.map(
    (player, index) =>
      new Proxy(player, {
        set(target, property, value) {
          const previous = (target as any)[property];
          const applied = Reflect.set(target, property, value);

          // `applyStomp()` sets exactly 6 after the cooldown-decrement pass.
          // Ignore a 7 -> 6 decrement in case an external caller ever seeds a
          // larger cooldown.
          if (property === "stompCooldown" && value === 6 && previous !== 7) {
            pendingAttackerIndex = index;
          } else if (
            property === "vy" &&
            pendingAttackerIndex !== -1 &&
            pendingAttackerIndex !== index
          ) {
            // applyStomp() writes the attacker first and the victim immediately
            // afterwards, so the first foreign `vy` write belongs to the victim.
            contacts.push({
              attackerIndex: pendingAttackerIndex,
              victimIndex: index,
            });
            pendingAttackerIndex = -1;
          }

          return applied;
        },
      }),
  );

  resolvePlayerCollisions(proxies as T[], dt);
  return contacts;
}
