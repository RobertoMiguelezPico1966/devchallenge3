import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  TICK_RATE,
} from "./constants.js";

/** Collectible kind produced by a fire box. */
export const POWER_UP_FIRE = "fire";

/** Three consecutive shots, then a two-second reload. */
export const FIRE_MAX_AMMO = 3;
export const FIRE_RELOAD_SECONDS = 2;
export const FIRE_RELOAD_TICKS = Math.round(FIRE_RELOAD_SECONDS * TICK_RATE);

/** Fire hits stun the victim without changing any of their permanent stats. */
export const FIRE_STUN_SECONDS = 1;
export const FIRE_STUN_TICKS = Math.round(FIRE_STUN_SECONDS * TICK_RATE);

/** Straight horizontal projectile, fired toward the player's facing. */
export const FIRE_PROJECTILE_SPEED = 520;
export const FIRE_PROJECTILE_WIDTH = 24;
export const FIRE_PROJECTILE_HEIGHT = 14;
export const FIRE_PROJECTILE_HALF_WIDTH = FIRE_PROJECTILE_WIDTH / 2;
export const FIRE_PROJECTILE_HALF_HEIGHT = FIRE_PROJECTILE_HEIGHT / 2;

/** Spawn the projectile just in front of the shooter, never on top of them. */
export const FIRE_PROJECTILE_SPAWN_OFFSET_X =
  PLAYER_HALF_WIDTH + FIRE_PROJECTILE_HALF_WIDTH + 2;
export const FIRE_PROJECTILE_SPAWN_OFFSET_Y = -4;

/** Margin used to retire projectiles once they leave the playable arena. */
export const FIRE_PROJECTILE_ARENA_MARGIN = FIRE_PROJECTILE_WIDTH;

export interface FireProjectileBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface FireState {
  hasFire?: boolean;
  fireAmmo?: number;
  fireReloadTicks?: number;
}

export interface StunnablePlayer {
  stunTicks?: number;
}

/** A player is stunned while it still has remaining stun ticks. */
export function isPlayerStunned(player: StunnablePlayer): boolean {
  return (player.stunTicks ?? 0) > 0;
}

/** True when the player can currently start a new shot. */
export function canPlayerShoot(
  player: FireState & StunnablePlayer,
): boolean {
  return (
    player.hasFire === true &&
    !isPlayerStunned(player) &&
    (player.fireReloadTicks ?? 0) <= 0 &&
    (player.fireAmmo ?? 0) > 0
  );
}

/** Advance one server-owned projectile by one fixed step. */
export function stepFireProjectile(
  projectile: FireProjectileBody,
  dt: number,
): void {
  projectile.x += projectile.vx * dt;
  projectile.y += projectile.vy * dt;
}

/** True once the projectile can no longer affect the arena. */
export function isFireProjectileOutsideArena(
  projectile: FireProjectileBody,
): boolean {
  return (
    projectile.x < -FIRE_PROJECTILE_ARENA_MARGIN ||
    projectile.x > ARENA_WIDTH + FIRE_PROJECTILE_ARENA_MARGIN ||
    projectile.y < -FIRE_PROJECTILE_ARENA_MARGIN ||
    projectile.y > ARENA_HEIGHT + FIRE_PROJECTILE_ARENA_MARGIN
  );
}

/** Rectangle overlap between a projectile and a player. */
export function fireProjectileHitsPlayer(
  projectile: FireProjectileBody,
  player: { x: number; y: number },
): boolean {
  return (
    Math.abs(projectile.x - player.x) <=
      PLAYER_HALF_WIDTH + FIRE_PROJECTILE_HALF_WIDTH &&
    Math.abs(projectile.y - player.y) <=
      PLAYER_HALF_HEIGHT + FIRE_PROJECTILE_HALF_HEIGHT
  );
}
