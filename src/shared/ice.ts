import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PLAYER_HALF_HEIGHT,
  PLAYER_HALF_WIDTH,
  TICK_RATE,
} from "./constants.js";

/** Collectible kind produced by an ice box. */
export const POWER_UP_ICE = "ice";

/** Three consecutive shots, then a two-second reload. */
export const ICE_MAX_AMMO = 3;
export const ICE_RELOAD_SECONDS = 2;
export const ICE_RELOAD_TICKS = Math.round(ICE_RELOAD_SECONDS * TICK_RATE);

/** Ice hits freeze the victim for two seconds without changing base stats. */
export const ICE_FREEZE_SECONDS = 2;
export const ICE_FREEZE_TICKS = Math.round(ICE_FREEZE_SECONDS * TICK_RATE);

/**
 * Straight horizontal projectile, fired toward the player's facing. Ice uses
 * its own size, speed and tuning so both power-ups can evolve independently.
 */
export const ICE_PROJECTILE_SPEED = 480;
export const ICE_PROJECTILE_WIDTH = 22;
export const ICE_PROJECTILE_HEIGHT = 16;
export const ICE_PROJECTILE_HALF_WIDTH = ICE_PROJECTILE_WIDTH / 2;
export const ICE_PROJECTILE_HALF_HEIGHT = ICE_PROJECTILE_HEIGHT / 2;

/** Spawn the projectile just in front of the shooter, never on top of them. */
export const ICE_PROJECTILE_SPAWN_OFFSET_X =
  PLAYER_HALF_WIDTH + ICE_PROJECTILE_HALF_WIDTH + 2;
export const ICE_PROJECTILE_SPAWN_OFFSET_Y = -4;

/** Margin used to retire projectiles once they leave the playable arena. */
export const ICE_PROJECTILE_ARENA_MARGIN = ICE_PROJECTILE_WIDTH;

export interface IceProjectileBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface IceState {
  hasIce?: boolean;
  iceAmmo?: number;
  iceReloadTicks?: number;
}

export interface FreezablePlayer {
  stunTicks?: number;
  frozenTicks?: number;
}

/** A player is frozen while it still has remaining freeze ticks. */
export function isPlayerFrozen(player: FreezablePlayer): boolean {
  return (player.frozenTicks ?? 0) > 0;
}

/** True when the player is unable to start a new ice shot. */
export function canPlayerShootIce(
  player: IceState & FreezablePlayer,
): boolean {
  return (
    player.hasIce === true &&
    !isPlayerFrozen(player) &&
    (player.stunTicks ?? 0) <= 0 &&
    (player.iceReloadTicks ?? 0) <= 0 &&
    (player.iceAmmo ?? 0) > 0
  );
}

/** Advance one server-owned ice projectile by one fixed step. */
export function stepIceProjectile(
  projectile: IceProjectileBody,
  dt: number,
): void {
  projectile.x += projectile.vx * dt;
  projectile.y += projectile.vy * dt;
}

/** True once the projectile can no longer affect the arena. */
export function isIceProjectileOutsideArena(
  projectile: IceProjectileBody,
): boolean {
  return (
    projectile.x < -ICE_PROJECTILE_ARENA_MARGIN ||
    projectile.x > ARENA_WIDTH + ICE_PROJECTILE_ARENA_MARGIN ||
    projectile.y < -ICE_PROJECTILE_ARENA_MARGIN ||
    projectile.y > ARENA_HEIGHT + ICE_PROJECTILE_ARENA_MARGIN
  );
}

/** Rectangle overlap between an ice projectile and a player. */
export function iceProjectileHitsPlayer(
  projectile: IceProjectileBody,
  player: { x: number; y: number },
): boolean {
  return (
    Math.abs(projectile.x - player.x) <=
      PLAYER_HALF_WIDTH + ICE_PROJECTILE_HALF_WIDTH &&
    Math.abs(projectile.y - player.y) <=
      PLAYER_HALF_HEIGHT + ICE_PROJECTILE_HALF_HEIGHT
  );
}
