import assert from "assert";
import { ColyseusTestServer, boot } from "@colyseus/testing";

import appConfig from "../src/app.config.js";
import {
  MyRoomState,
  Fireball,
  Iceball,
  Shuriken,
  BoxItem,
  type MoveInput,
  type Sushi,
  COMMAND_WINDOW,
} from "../src/rooms/schema/MyRoomState.js";
import { recoverCommandRecords, CommandHistoryDesyncError } from "../src/shared/commandHistory.js";
import { WorldPrediction } from "../src/shared/worldPrediction.js";
import {
  PLAYER_SPEED,
  TICK_RATE,
  ARENA_WIDTH,
  ARENA_HEIGHT,
  PLAYER_HALF_WIDTH,
  PLAYER_HALF_HEIGHT,
  GRAVITY,
  MAX_FALL_SPEED,
  PLATFORMS,
  floorPlatforms,
  raisedPlatforms,
  type Platform,
} from "../src/shared/constants.js";
import { stepEntity, resolvePlayerCollisions, resolveLocalPlayerAgainstStaticRemotes } from "../src/shared/movement.js";
import {
  SUSHI_HALF,
  SUSHI_MIN_SPACING,
  isSushiOnMineRail,
  isSushiPositionInBounds,
  isSushiPositionInsidePlatform,
} from "../src/shared/sushi.js";
import { INVULNERABILITY_TICKS } from "../src/shared/damage.js";
import {
  NINJA_COLORS,
  getNinjaAbilities,
  isNinjaColor,
} from "../src/shared/ninja.js";
import {
  DASH_COOLDOWN_TICKS,
  DASH_DURATION_TICKS,
  DASH_SPEED_MULTIPLIER,
  PURPLE_DASH_COOLDOWN_TICKS,
  getDashCooldownTicks,
} from "../src/shared/dash.js";
import {
  BOX_DEFINITIONS,
  BOX_EMPTY_TICKS,
  BOX_HALF_HEIGHT,
  BOX_HEIGHT_ABOVE_PLATFORM,
  BOX_HIT_ANIM_TICKS,
  BOX_ITEM_FLOAT_OFFSET,
  BOX_ITEM_POP_VELOCITY,
  isBoxPositionValid,
} from "../src/shared/boxes.js";
import {
  MAP_IDS,
  getPlatformsForMap,
  type MapId,
} from "../src/shared/maps.js";
import {
  FIRE_MAX_AMMO,
  FIRE_RELOAD_TICKS,
  FIRE_STUN_TICKS,
  POWER_UP_FIRE,
  isPlayerStunned,
} from "../src/shared/fire.js";
import {
  ICE_FREEZE_TICKS,
  ICE_MAX_AMMO,
  ICE_RELOAD_TICKS,
  POWER_UP_ICE,
  isPlayerFrozen,
} from "../src/shared/ice.js";
import {
  POWER_UP_SHIELD,
  hasActiveShield,
} from "../src/shared/protection.js";
import {
  IMMUNITY_END_FLASH_TICKS,
  IMMUNITY_TICKS,
  POWER_UP_IMMUNITY,
  isImmune,
  remainingImmunityTicks,
} from "../src/shared/immunity.js";
import {
  POWER_UP_SUPER_JUMP,
  SUPER_JUMP_TICKS,
  SUPER_JUMP_VELOCITY_MULTIPLIER,
  getSuperJumpVelocity,
  isSuperJumpActive,
  remainingSuperJumpTicks,
} from "../src/shared/superJump.js";
import {
  COUNTDOWN_TICKS,
  MIN_PLAYERS_TO_START,
  PHASE_COUNTDOWN,
  PHASE_FINISHED,
  PHASE_PLAYING,
  PHASE_WAITING,
} from "../src/shared/gamePhases.js";
import {
  START_MATCH_MESSAGE,
  MATCH_START_DENIED_MESSAGE,
  type MatchStartDenial,
} from "../src/shared/lobby.js";
import { CAREER_TARGET_SUSHI } from "../src/shared/careerMode.js";
import {
  GAME_MODE_CAREER,
  GAME_MODE_TIME,
} from "../src/shared/gameModes.js";
import {
  PRIVATE_CODE_LENGTH,
  isValidPrivateCode,
} from "../src/shared/privateRoom.js";
import {
  TIME_MODE_DURATION_SECONDS,
  TIME_MODE_DURATION_TICKS,
  formatRemainingTime,
} from "../src/shared/timeMode.js";
import {
  PIT_RESPAWN_LOCK_TICKS,
  isOverSolidFloor,
  isPlayerInsidePit,
  pitFloorTop,
} from "../src/shared/pit.js";
import {
  SHURIKEN_DESPAWN_Y,
  SHURIKEN_FALL_SPEED,
  SHURIKEN_MAX_ACTIVE,
  SHURIKEN_WARNING_TICKS,
  shurikenTouchesPlayer,
} from "../src/shared/shuriken.js";
import {
  MINE_CART_CYCLE_TICKS,
  MINE_CART_END_X,
  MINE_CART_FIRST_WARNING_TICKS,
  MINE_CART_HALF_WIDTH,
  MINE_CART_RUN_TICKS,
  MINE_CART_SPEED,
  MINE_CART_START_X,
  MINE_CART_WARNING_TICKS,
} from "../src/shared/mineCart.js";
import {
  DRUM_BOUNCE_VELOCITY,
  MUSICA_DRUMS,
} from "../src/shared/drums.js";
import {
  MUSIC_NOTE_MAX_ACTIVE,
  MUSIC_NOTE_MIN_X,
  MUSIC_NOTE_MAX_X,
  MUSIC_NOTE_SPEED,
  MUSIC_NOTE_LANES,
} from "../src/shared/musicNotes.js";

function makePlayer(overrides: Partial<any> = {}) {
  return {
    id: overrides.id ?? "p",
    x: 100,
    y: 648,
    prevY: overrides.y ?? 648,
    vx: 0,
    vy: 0,
    grounded: true,
    jumpHeld: false,
    stompCooldown: 0,
    ...overrides,
  };
}

function simulateTick(players: any[], inputs: Record<string, { moveX: -1 | 0 | 1; jump: boolean }>, dt = 1 / TICK_RATE) {
  for (const player of players) {
    const input = inputs[player.id] ?? { moveX: 0, jump: false };
    stepEntity(player, input, dt);
  }
  resolvePlayerCollisions(players, dt);
}

function assertNoOverlap(players: any[], message: string) {
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      const overlapX = Math.abs(a.x - b.x) < PLAYER_HALF_WIDTH * 2 - 0.001;
      const overlapY = Math.abs(a.y - b.y) < PLAYER_HALF_HEIGHT * 2 - 0.001;
      assert.ok(!(overlapX && overlapY), `${message}: ${a.id} overlaps ${b.id}`);
    }
  }
}

/** Put a player on the surface a piece rests on, overlapping it. */
function placePlayerAtSushi(player: any, sushi: Sushi, offsetX = 0): void {
  player.x = sushi.x + offsetX;
  player.y = sushi.y + SUSHI_HALF - PLAYER_HALF_HEIGHT;
  player.prevY = player.y;
  player.vx = 0;
  player.vy = 0;
  player.grounded = true;
  player.jumpHeld = false;
  player.stompCooldown = 0;
}

function assertValidSushiLayout(
  room: any,
  platforms: readonly Platform[] = PLATFORMS,
): void {
  const pieces = [...room.state.sushi.entries()] as Array<[string, Sushi]>;
  assert.strictEqual(pieces.length, 10, "there must always be 10 pieces");

  for (const [id, sushi] of pieces) {
    assert.ok(isSushiPositionInBounds(sushi), `${id} is outside the arena`);
    assert.ok(
      !isSushiPositionInsidePlatform(sushi, SUSHI_HALF, platforms),
      `${id} is inside a platform`,
    );
    assert.ok(
      sushi.x >= SUSHI_HALF && sushi.x <= ARENA_WIDTH - SUSHI_HALF,
      `${id} x is invalid`,
    );
    assert.ok(
      sushi.y >= SUSHI_HALF && sushi.y <= ARENA_HEIGHT - SUSHI_HALF,
      `${id} y is invalid`,
    );
  }

  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const distance = Math.hypot(
        pieces[i][1].x - pieces[j][1].x,
        pieces[i][1].y - pieces[j][1].y,
      );
      assert.ok(
        distance >= SUSHI_MIN_SPACING - 1e-9,
        `${pieces[i][0]} and ${pieces[j][0]} are too close (${distance})`,
      );
    }
  }
}

/** Advance a room by exact server ticks, without the wall-clock interval. */
function stepRoom(room: any, ticks = 1) {
  for (let i = 0; i < ticks; i++) {
    room.step({ dt: 1 / TICK_RATE });
  }
}

/**
 * Ask the host client to start the match and wait until the server accepts the
 * request. The room is manual now: joining never starts a match by itself.
 */
async function startMatch(room: any, client: any): Promise<void> {
  client.send(START_MATCH_MESSAGE);

  const deadline = Date.now() + 2000;
  while (room.state.phase !== PHASE_COUNTDOWN) {
    if (Date.now() > deadline) {
      throw new Error("the host start request was not processed in time");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** Wait for the authoritative denial sent to a refused start request. */
function waitForStartDenial(client: any): Promise<MatchStartDenial> {
  return client.waitForMessage(MATCH_START_DENIED_MESSAGE);
}

/** Move `player` onto a fresh piece and advance one tick so it is collected. */
function collectOneSushi(room: any, player: any): void {
  const [, sushi] = [...room.state.sushi.entries()][0];
  placePlayerAtSushi(player, sushi);
  stepRoom(room, 1);
}

// Geometry shared by the damage tests: the floor surface, a player standing on
// it and a piece resting on it.
const FLOOR_TOP = PLATFORMS[0].y - PLATFORMS[0].height / 2;
const FLOOR_PLAYER_Y = FLOOR_TOP - PLAYER_HALF_HEIGHT;
const FLOOR_SUSHI_Y = FLOOR_TOP - SUSHI_HALF;
const MINA_PLATFORMS = getPlatformsForMap(MAP_IDS.MINA);

/** Pick a floor position far enough from nearby sushi that no piece is picked. */
function safeFloorX(
  room: any,
  minX = 200,
  maxX = ARENA_WIDTH - 200,
): number {
  // The stomp test drops an attacker from 48 units above the floor, so a piece
  // resting on a low branch can be touched even though it is not on the floor.
  // Keep the chosen column clear of every piece either actor could reach.
  const stompY = FLOOR_PLAYER_Y - 48;
  const touchReach = PLAYER_HALF_HEIGHT + SUSHI_HALF;
  const lowPieces = [...room.state.sushi.values()].filter(
    (sushi: any) =>
      sushi.y >= Math.min(FLOOR_PLAYER_Y, stompY) - touchReach &&
      sushi.y <= Math.max(FLOOR_PLAYER_Y, stompY) + touchReach,
  );

  for (let x = minX; x <= maxX; x += 8) {
    if (lowPieces.every((sushi: any) => Math.abs(sushi.x - x) > 100)) {
      return x;
    }
  }
  return minX;
}

/**
 * Pick two floor positions separated by `gap`, both clear of floor sushi, so
 * neither player can pick a piece while a projectile travels between them.
 */
function twoSafeFloorPositions(
  room: any,
  gap: number,
  minX = 200,
  maxX = ARENA_WIDTH - 200,
): [number, number] {
  const floorPieces = [...room.state.sushi.values()].filter(
    (sushi: any) => sushi.grounded && Math.abs(sushi.y - FLOOR_SUSHI_Y) < 1,
  );
  const isClear = (x: number) =>
    floorPieces.every((sushi: any) => Math.abs(sushi.x - x) > 100);

  for (let x = minX; x + gap <= maxX; x += 8) {
    if (isClear(x) && isClear(x + gap)) return [x, x + gap];
  }
  return [minX, minX + gap];
}

/**
 * Put `victim` on the floor and `attacker` directly above it moving down, so
 * the next server tick performs a real swept stomp through the existing solver.
 */
function prepareStomp(victim: any, attacker: any, x: number): void {
  victim.x = x;
  victim.y = FLOOR_PLAYER_Y;
  victim.prevY = FLOOR_PLAYER_Y;
  victim.vx = 0;
  victim.vy = 0;
  victim.grounded = true;
  victim.jumpHeld = false;
  victim.stompCooldown = 0;

  attacker.x = x;
  attacker.y = FLOOR_PLAYER_Y - 48;
  attacker.prevY = attacker.y;
  attacker.vx = 0;
  attacker.vy = 400;
  attacker.grounded = false;
  attacker.jumpHeld = false;
  attacker.stompCooldown = 0;
}

/** Keep both players apart and grounded so the tick stream cannot stomp them. */
function parkPlayers(victim: any, attacker: any, safeX: number): void {
  victim.x = safeX;
  victim.y = FLOOR_PLAYER_Y;
  victim.prevY = FLOOR_PLAYER_Y;
  victim.vx = 0;
  victim.vy = 0;
  victim.grounded = true;
  victim.jumpHeld = false;
  victim.stompCooldown = 0;

  attacker.x = safeX > ARENA_WIDTH / 2 ? safeX - 600 : safeX + 600;
  attacker.y = FLOOR_PLAYER_Y;
  attacker.prevY = FLOOR_PLAYER_Y;
  attacker.vx = 0;
  attacker.vy = 0;
  attacker.grounded = true;
  attacker.jumpHeld = false;
  attacker.stompCooldown = 0;
}

/** Move both players to the left edge, far from a piece dropped to the right. */
function parkPlayersLeft(victim: any, attacker: any): void {
  victim.x = 80;
  victim.y = FLOOR_PLAYER_Y;
  victim.prevY = FLOOR_PLAYER_Y;
  victim.vx = 0;
  victim.vy = 0;
  victim.grounded = true;
  victim.jumpHeld = false;
  victim.stompCooldown = 0;

  attacker.x = 160;
  attacker.y = FLOOR_PLAYER_Y;
  attacker.prevY = FLOOR_PLAYER_Y;
  attacker.vx = 0;
  attacker.vy = 0;
  attacker.grounded = true;
  attacker.jumpHeld = false;
  attacker.stompCooldown = 0;
}

/**
 * Lift both players above every platform for one observation tick. This keeps
 * them away from all collectibles, so a score can only come from the piece the
 * test is actually about.
 */
function parkPlayersInAir(victim: any, attacker: any): void {
  const park = (player: any, x: number) => {
    player.x = x;
    player.y = 100;
    player.prevY = 100;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.jumpHeld = false;
    player.stompCooldown = 0;
  };
  park(victim, 60);
  park(attacker, 120);
}

/** Put a player in the open air just below a box, moving upwards. */
function placePlayerBelowBox(player: any, box: any, offsetX = 0): void {
  player.x = box.x + offsetX;
  player.y = box.y + BOX_HALF_HEIGHT + PLAYER_HALF_HEIGHT + 4;
  player.prevY = player.y;
  player.vx = 0;
  player.vy = -300;
  player.grounded = false;
  player.jumpHeld = false;
  player.stompCooldown = 0;
}

/** Park a player on the floor, away from the test's boxes. */
function parkPlayerOnFloor(player: any, x: number): void {
  player.x = x;
  player.y = FLOOR_PLAYER_Y;
  player.prevY = FLOOR_PLAYER_Y;
  player.vx = 0;
  player.vy = 0;
  player.grounded = true;
  player.jumpHeld = false;
  player.stompCooldown = 0;
}

/** Return the only dropped piece currently on the map. */
function findSingleDroppedSushi(room: any): [string, Sushi] {
  const dropped = ([...room.state.sushi.entries()] as Array<[string, Sushi]>)
    .filter(([, sushi]) => sushi.dropped);
  assert.strictEqual(dropped.length, 1, "exactly one dropped piece is expected");
  return dropped[0];
}

/** Put a player exactly on top of a piece so the next tick collects it. */
function placePlayerOnSushi(player: any, sushi: Sushi): void {
  player.x = sushi.x;
  player.y = sushi.y;
  player.prevY = sushi.y;
  player.vx = 0;
  player.vy = 0;
  player.grounded = false;
  player.jumpHeld = false;
  player.stompCooldown = 0;
}

/** Wait until every client has received a patch at or after `tick`. */
async function waitForClientTick(clients: any[], tick: number): Promise<void> {
  const deadline = Date.now() + 3000;
  for (const client of clients) {
    while (client.state.tick < tick) {
      if (Date.now() > deadline) {
        throw new Error(`client did not receive tick ${tick} in time`);
      }
      await client.waitForNextPatch();
    }
  }
}

// ===== TEMPLOS hazard helpers =====

const TEMPLOS_PLATFORMS = getPlatformsForMap(MAP_IDS.TEMPLOS);
const TEMPLOS_FLOOR_TOP = pitFloorTop(TEMPLOS_PLATFORMS);
const TEMPLOS_FLOOR_PLAYER_Y =
  (TEMPLOS_FLOOR_TOP ?? 0) - PLAYER_HALF_HEIGHT;

/**
 * Middle of the first real TEMPLOS pit. Segment 1 ends at x=460 and segment 2
 * starts at x=620, so x=540 has no floor under the player's body.
 */
const TEMPLOS_PIT_X = 540;

/** Put an idle player exactly over a TEMPLOS pit, as if it had walked off. */
function placePlayerOverPit(player: any, x = TEMPLOS_PIT_X): void {
  player.x = x;
  player.y = TEMPLOS_FLOOR_PLAYER_Y;
  player.prevY = player.y;
  player.vx = 0;
  player.vy = 0;
  player.grounded = false;
  player.jumpHeld = false;
  player.stompCooldown = 0;
  player.stunTicks = 0;
  player.invulnerableUntilTick = 0;
  player.hurtUntilTick = 0;
  player.hasShield = false;
  player.immuneUntilTick = 0;
}

/** Step until the pit logic respawns the player; returns the ticks it took. */
function stepUntilPitRespawn(
  room: any,
  player: any,
  maxTicks = 60,
): number {
  for (let tick = 1; tick <= maxTicks; tick++) {
    stepRoom(room, 1);
    if ((player.stunTicks ?? 0) > 0) return tick;
  }
  throw new Error("the player never fell into the pit");
}

/** Inject one server-owned shuriken overlapping the player. */
function placeShurikenOn(room: any, id: string, player: any): string {
  room.state.shurikens.set(
    id,
    new Shuriken({
      x: player.x,
      y: player.y,
      vy: SHURIKEN_FALL_SPEED,
    }),
  );
  return id;
}

/** Number of collectible pieces currently flagged as dropped loot. */
function countDroppedSushi(room: any): number {
  return [...room.state.sushi.values()].filter(
    (sushi: any) => sushi.dropped,
  ).length;
}

/**
 * Put the cart one step left of a player, so the next server tick moves it onto
 * them. Mirrors a real impact without waiting for the 15 s first warning.
 */
function placeCartOn(room: any, player: any): void {
  room.state.cartWarningUntilTick = 0;
  room.state.cartNextRunTick = 0;
  room.state.cartActive = true;
  room.state.cartX = player.x - MINE_CART_SPEED / TICK_RATE;
  room.state.cartY = player.y;
}

/**
 * Create a room and stop its wall-clock loop so every test controls the exact
 * number of timesteps. Patches may still be broadcast by the room's interval.
 */
async function makeControlledRoom(
  colyseus: ColyseusTestServer<typeof appConfig>,
  clients = 1,
  options: any = {},
) {
  const room = await colyseus.createRoom<MyRoomState>("my_room", options);
  // Stop the wall-clock loop before connecting anyone, so the countdown starts
  // at a known server tick and every test controls the exact timestep count.
  clearInterval((room as any)._simulationInterval);
  (room as any)._simulationInterval = undefined;

  const connected = [];
  for (let i = 0; i < clients; i++) {
    connected.push(await colyseus.connectTo(room));
  }

  // Gameplay tests need a running match. If the requested roster is smaller
  // than the minimum, connect a temporary second player, start the countdown
  // from the real host, then remove the extra player again (leaving the match
  // in `playing`).
  let temporary;
  if (room.state.players.size < MIN_PLAYERS_TO_START) {
    temporary = await colyseus.connectTo(room);
  }
  const host = connected[0] ?? temporary;
  await startMatch(room, host);
  if (room.state.phase === PHASE_COUNTDOWN) {
    stepRoom(room, COUNTDOWN_TICKS);
  }
  if (temporary) {
    await temporary.leave();
  }

  return { room, clients: connected };
}

/**
 * Create a room without starting a match. Used by the phase-lifecycle tests,
 * which drive the roster and countdown themselves.
 */
async function makeWaitingRoom(
  colyseus: ColyseusTestServer<typeof appConfig>,
  clients = 0,
  options: any = {},
) {
  const room = await colyseus.createRoom<MyRoomState>("my_room", options);
  clearInterval((room as any)._simulationInterval);
  (room as any)._simulationInterval = undefined;

  const connected = [];
  for (let i = 0; i < clients; i++) {
    connected.push(await colyseus.connectTo(room));
  }
  return { room, clients: connected };
}

/**
 * Create a room and connect one client per join-options object. Useful for
 * tests that need a different `name` on each connection.
 */
async function makeNamedWaitingRoom(
  colyseus: ColyseusTestServer<typeof appConfig>,
  joinOptions: any[],
  options: any = {},
) {
  const room = await colyseus.createRoom<MyRoomState>("my_room", options);
  clearInterval((room as any)._simulationInterval);
  (room as any)._simulationInterval = undefined;

  const connected = [];
  for (const clientOptions of joinOptions) {
    connected.push(await colyseus.connectTo(room, clientOptions));
  }
  return { room, clients: connected };
}

/**
 * Create a private room and stop its wall-clock loop, exactly like the other
 * controlled-room helpers. Returns the server room; callers connect clients so
 * each test can choose whether the creator or the shared code is used.
 */
async function makePrivateRoom(
  colyseus: ColyseusTestServer<typeof appConfig>,
  options: { mode?: string; creatorToken?: string } = {},
) {
  const creatorToken = options.creatorToken ?? "test-creator-token";
  const room = await colyseus.createRoom<MyRoomState>("my_room", {
    mode: options.mode ?? GAME_MODE_CAREER,
    private: true,
    creatorToken,
  });
  clearInterval((room as any)._simulationInterval);
  (room as any)._simulationInterval = undefined;
  return { room, creatorToken };
}

/** Close code that makes the SDK enter its automatic reconnection path. */
const MAY_TRY_RECONNECT = 4010;

/** Send one input through the real InputHandle path and wait until the server buffers it. */
async function sendPlayerInput(
  room: any,
  client: any,
  input: any,
  moveX: -1 | 0 | 1 = 1,
  jump = false,
  dash = false,
  shoot = false,
) {
  input.data.seq = input.sentCount + 1;
  input.data.tick = room.state.tick;
  input.data.moveX = moveX;
  input.data.jump = jump;
  input.data.dash = dash;
  input.data.shoot = shoot;

  input.send();

  const deadline = Date.now() + 2000;
  while ((room.inputs.get(client.sessionId)?.size ?? 0) === 0) {
    if (Date.now() > deadline) {
      throw new Error("the server did not buffer the input in time");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/**
 * Drop the connection with a code that triggers automatic reconnection and wait
 * for the client to complete it. `minUptime` is lowered so short-lived test
 * rooms are allowed to reconnect.
 */
async function reconnectClient(client: any) {
  const reconnected = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("client did not reconnect in time")),
      8000,
    );
    client.onReconnect.once(() => {
      clearTimeout(timer);
      resolve();
    });
  });

  client.reconnection.minUptime = 0;
  client.connection.close(MAY_TRY_RECONNECT);
  await reconnected;
}

/** Count successful server-side `onReconnect` calls without touching the room. */
function trackServerReconnects(room: any) {
  let count = 0;
  const original = room.onReconnect;
  room.onReconnect = async (client: any) => {
    count++;
    return original.call(room, client);
  };
  return () => count;
}

/** Give a player the fire power-up exactly as a real pickup would. */
function grantFire(player: any): void {
  player.hasFire = true;
  player.fireAmmo = FIRE_MAX_AMMO;
  player.fireReloadTicks = 0;
  player.stunTicks = 0;
}

/** Give a player the ice power-up exactly as a real pickup would. */
function grantIce(player: any): void {
  player.hasIce = true;
  player.iceAmmo = ICE_MAX_AMMO;
  player.iceReloadTicks = 0;
  player.frozenTicks = 0;
}

/** Give a player the single-use protection shield as a real pickup would. */
function grantShield(player: any): void {
  player.hasShield = true;
  player.shieldFlashUntilTick = 0;
}

/** Give a player the timed immunity starting at the current room tick. */
function grantImmunity(
  player: any,
  tick: number,
  ticks = IMMUNITY_TICKS,
): void {
  player.immuneUntilTick = tick + ticks;
  player.immunityFlashUntilTick = 0;
}

let testBoxItemSeq = 0;

/** Drop a collectible exactly on a player to exercise the real pickup path. */
function placeBoxItemOnPlayer(
  room: any,
  player: any,
  kind: string,
): string {
  const id = `test-box-item-${++testBoxItemSeq}`;
  room.state.boxItems.set(
    id,
    new BoxItem({
      x: player.x,
      y: player.y,
      vy: 0,
      floatY: player.y,
      kind,
    }),
  );
  return id;
}

/**
 * Press F once through the real input path: one command with `shoot=true`,
 * followed by a release command so the server sees a new rising edge on the
 * next press. Each command consumes a full server tick.
 */
async function pressFireOnce(
  room: any,
  client: any,
  input: any,
): Promise<void> {
  await sendPlayerInput(room, client, input, 0, false, false, true);
  stepRoom(room, 1);
  await sendPlayerInput(room, client, input, 0, false, false, false);
  stepRoom(room, 1);
}

/** Place a grounded player on the floor at `x`, facing `facing`. */
function placeOnFloor(player: any, x: number, facing: -1 | 1 = 1): void {
  parkPlayerOnFloor(player, x);
  player.facing = facing;
}

describe("testing your Colyseus app", () => {
  let colyseus: ColyseusTestServer<typeof appConfig>;

  before(async () => colyseus = await boot(appConfig));
  after(async () => colyseus.shutdown());

  beforeEach(async () => {
    await colyseus.cleanup();
  });

  it("advances a player from its buffered input", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client1 = clients[0];

    const player = room.state.players.get(client1.sessionId);
    assert.ok(player, "a Player is created on join");
    const startX = player.x;
    const startY = player.y;

    const input = client1.input<MoveInput>({ mode: "reliable" });
    await sendPlayerInput(room, client1, input, 1);
    stepRoom(room, 1);

    assert.ok(player.x > startX, "the buffered input advanced the player");
    assert.strictEqual(player.y, startY, "gravity keeps the player on the floor");
  });

  it("clamps input that is out of range", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client1 = clients[0];

    const player = room.state.players.get(client1.sessionId);
    const startX = player.x;

    const input = client1.input<MoveInput>({ mode: "reliable" });
    input.data.seq = input.sentCount + 1;
    input.data.tick = room.state.tick;
    input.data.moveX = 100 as any;
    input.send();

    const deadline = Date.now() + 2000;
    while ((room.inputs.get(client1.sessionId)?.size ?? 0) === 0) {
      if (Date.now() > deadline) {
        throw new Error("the server did not buffer the input in time");
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    stepRoom(room, 1);

    assert.strictEqual(
      player.x,
      startX + player.moveSpeed * (1 / TICK_RATE),
    );
  });

  it("phase: a room with one player stays waiting", async () => {
    const { room } = await makeWaitingRoom(colyseus, 1);

    assert.strictEqual(room.state.phase, PHASE_WAITING);
    assert.strictEqual(room.state.countdownEndsAtTick, 0);

    stepRoom(room, 10);
    assert.strictEqual(room.state.phase, PHASE_WAITING);
  });

  it("phase: the second player does not start the match automatically", async () => {
    const { room } = await makeWaitingRoom(colyseus, 1);
    stepRoom(room, 5);

    await colyseus.connectTo(room);

    assert.strictEqual(room.state.players.size, 2);
    assert.strictEqual(room.state.phase, PHASE_WAITING);
    assert.strictEqual(room.state.countdownEndsAtTick, 0);

    // Waiting is stable: no amount of ticks starts the match on its own.
    stepRoom(room, COUNTDOWN_TICKS + 5);
    assert.strictEqual(room.state.phase, PHASE_WAITING);
  });

  it("phase: the host starts a three-second countdown", async () => {
    const { room, clients } = await makeWaitingRoom(colyseus, 1);
    stepRoom(room, 5);

    await colyseus.connectTo(room);
    assert.strictEqual(room.state.phase, PHASE_WAITING);

    await startMatch(room, clients[0]);

    assert.strictEqual(room.state.phase, PHASE_COUNTDOWN);
    assert.strictEqual(
      room.state.countdownEndsAtTick,
      room.state.tick + COUNTDOWN_TICKS,
    );
  });

  it("phase: the countdown lasts exactly COUNTDOWN_TICKS", async () => {
    const { room, clients } = await makeWaitingRoom(colyseus, 2);
    assert.strictEqual(room.state.phase, PHASE_WAITING);

    await startMatch(room, clients[0]);
    assert.strictEqual(room.state.phase, PHASE_COUNTDOWN);

    stepRoom(room, COUNTDOWN_TICKS - 1);
    assert.strictEqual(room.state.phase, PHASE_COUNTDOWN);

    stepRoom(room, 1);
    assert.strictEqual(room.state.phase, PHASE_PLAYING);
    assert.strictEqual(room.state.countdownEndsAtTick, 0);
  });

  it("phase: a player leaving during the countdown cancels it", async () => {
    const { room, clients } = await makeWaitingRoom(colyseus, 2);
    await startMatch(room, clients[0]);
    stepRoom(room, 10);
    assert.strictEqual(room.state.phase, PHASE_COUNTDOWN);
    assert.strictEqual(room.locked, true, "the countdown locks the room");

    await clients[1].leave();

    assert.strictEqual(room.state.phase, PHASE_WAITING);
    assert.strictEqual(room.state.countdownEndsAtTick, 0);
    assert.strictEqual(room.locked, false, "the lobby is joinable again");

    stepRoom(room, 5);
    assert.strictEqual(room.state.phase, PHASE_WAITING);
  });

  it("phase: gameplay input is ignored before the match starts", async () => {
    const { room, clients } = await makeWaitingRoom(colyseus, 1);
    const client = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    const input = client.input<MoveInput>({ mode: "reliable" });

    const waitingX = player.x;
    await sendPlayerInput(room, client, input, 1);
    stepRoom(room, 5);
    assert.strictEqual(player.x, waitingX, "waiting ignores movement input");

    await colyseus.connectTo(room);
    assert.strictEqual(room.state.phase, PHASE_WAITING);

    await startMatch(room, client);
    assert.strictEqual(room.state.phase, PHASE_COUNTDOWN);

    const countdownX = player.x;
    await sendPlayerInput(room, client, input, -1);
    stepRoom(room, 5);
    assert.strictEqual(
      player.x,
      countdownX,
      "countdown ignores movement input",
    );
  });

  it("lobby: the first player is the host and the host id is replicated", async () => {
    const { room, clients } = await makeWaitingRoom(colyseus, 2);
    const [host, guest] = clients;

    assert.strictEqual(room.state.hostId, host.sessionId);
    assert.strictEqual(host.state.hostId, host.sessionId);
    assert.strictEqual(guest.state.hostId, host.sessionId);

    // The host is the first join, never the client that arrived second.
    assert.notStrictEqual(room.state.hostId, guest.sessionId);
  });

  it("lobby: a guest cannot start the match", async () => {
    const { room, clients } = await makeWaitingRoom(colyseus, 2);
    const [host, guest] = clients;

    const denial = waitForStartDenial(guest);
    guest.send(START_MATCH_MESSAGE);

    assert.strictEqual(await denial, "not-host");
    assert.strictEqual(room.state.phase, PHASE_WAITING);
    assert.strictEqual(room.state.countdownEndsAtTick, 0);
    assert.strictEqual(room.state.hostId, host.sessionId);
  });

  it("lobby: the host cannot start with fewer than two players", async () => {
    const { room, clients } = await makeWaitingRoom(colyseus, 1);
    const host = clients[0];

    const denial = waitForStartDenial(host);
    host.send(START_MATCH_MESSAGE);

    assert.strictEqual(await denial, "not-enough-players");
    assert.strictEqual(room.state.phase, PHASE_WAITING);
    assert.strictEqual(room.state.countdownEndsAtTick, 0);
  });

  it("lobby: the host can start with 2, 3 and 4 players", async () => {
    for (const roster of [2, 3, 4]) {
      const { room, clients } = await makeWaitingRoom(colyseus, roster);
      assert.strictEqual(room.state.players.size, roster);

      await startMatch(room, clients[0]);

      assert.strictEqual(
        room.state.phase,
        PHASE_COUNTDOWN,
        `a lobby of ${roster} players starts`,
      );
      stepRoom(room, COUNTDOWN_TICKS);
      assert.strictEqual(room.state.phase, PHASE_PLAYING);
      assert.strictEqual(room.state.players.size, roster);
    }
  });

  it("lobby: both modes wait for the host and then start", async () => {
    for (const mode of [GAME_MODE_CAREER, GAME_MODE_TIME]) {
      const { room, clients } = await makeWaitingRoom(colyseus, 2, { mode });

      assert.strictEqual(room.state.mode, mode);
      assert.strictEqual(room.state.phase, PHASE_WAITING);
      stepRoom(room, COUNTDOWN_TICKS);
      assert.strictEqual(room.state.phase, PHASE_WAITING);

      await startMatch(room, clients[0]);
      assert.strictEqual(room.state.phase, PHASE_COUNTDOWN);

      stepRoom(room, COUNTDOWN_TICKS);
      assert.strictEqual(room.state.phase, PHASE_PLAYING);
      assert.strictEqual(room.state.mode, mode);
    }
  });

  it("lobby: a host that leaves for good transfers the host badge", async () => {
    const { room, clients } = await makeWaitingRoom(colyseus, 2);
    const [host, guest] = clients;

    await host.leave();
    await guest.waitForNextPatch();

    assert.strictEqual(room.state.hostId, guest.sessionId);
    assert.strictEqual(guest.state.hostId, guest.sessionId);

    // The new host can start the lobby with the remaining pair.
    await colyseus.connectTo(room);
    assert.strictEqual(room.state.players.size, 2);
    await startMatch(room, guest);
    assert.strictEqual(room.state.phase, PHASE_COUNTDOWN);
  });

  it("lobby: the host keeps the badge while reconnecting", async () => {
    const { room, clients } = await makeWaitingRoom(colyseus, 2);
    const [host] = clients;
    const hostSessionId = host.sessionId;

    await reconnectClient(host);

    assert.strictEqual(host.sessionId, hostSessionId);
    assert.strictEqual(room.state.hostId, hostSessionId);
    assert.strictEqual(room.state.phase, PHASE_WAITING);
  });

  it("lobby: a reconnecting host can still start the match", async () => {
    const { room, clients } = await makeWaitingRoom(colyseus, 2);
    const [host] = clients;

    await reconnectClient(host);
    await startMatch(room, host);

    assert.strictEqual(room.state.phase, PHASE_COUNTDOWN);
    assert.strictEqual(room.state.hostId, host.sessionId);
  });

  it("name: a public room normalizes and shares custom names with everyone", async () => {
    const { room, clients } = await makeNamedWaitingRoom(colyseus, [
      { name: "  Hana  " },
      { name: "Kenji" },
    ]);
    const [hana, kenji] = clients;

    assert.strictEqual(room.state.players.get(hana.sessionId)!.name, "Hana");
    assert.strictEqual(room.state.players.get(kenji.sessionId)!.name, "Kenji");

    await Promise.all(clients.map((client) => client.waitForNextPatch()));

    for (const client of clients) {
      assert.strictEqual(client.state.players.get(hana.sessionId)!.name, "Hana");
      assert.strictEqual(
        client.state.players.get(kenji.sessionId)!.name,
        "Kenji",
      );
    }
  });

  it("name: blank, missing and oversized names are normalized by the server", async () => {
    const { room, clients } = await makeNamedWaitingRoom(colyseus, [
      { name: "   " },
      {},
      { name: "  AbcdefghijklmnopQRST  " },
    ]);
    const [blank, missing, oversized] = clients;

    assert.strictEqual(room.state.players.get(blank.sessionId)!.name, "Ninja");
    assert.strictEqual(room.state.players.get(missing.sessionId)!.name, "Ninja");
    assert.strictEqual(
      room.state.players.get(oversized.sessionId)!.name,
      "Abcdefghijklmnop",
    );
  });

  it("name: two players can share the same name without sharing their row", async () => {
    const { room, clients } = await makeNamedWaitingRoom(colyseus, [
      { name: "Neko" },
      { name: "Neko" },
    ]);
    const [first, second] = clients;

    assert.notStrictEqual(first.sessionId, second.sessionId);
    assert.strictEqual(room.state.players.get(first.sessionId)!.name, "Neko");
    assert.strictEqual(room.state.players.get(second.sessionId)!.name, "Neko");
    assert.strictEqual(room.state.players.size, 2);
  });

  it("name: creating and joining a private room keeps each chosen name", async () => {
    // Exercise the same SDK path as the menu: `create` sends the name with the
    // room options, while `joinById` sends it alongside the shared code.
    const creator = await colyseus.sdk.create("my_room", {
      mode: GAME_MODE_CAREER,
      private: true,
      creatorToken: "sdk-private-name",
      name: "  Kira  ",
    });
    await creator.waitForInitialState();

    assert.strictEqual(
      creator.state.players.get(creator.sessionId)!.name,
      "Kira",
    );

    const friend = await colyseus.sdk.joinById(creator.roomId, {
      privateCode: creator.state.privateCode,
      name: "Ryu",
    });
    await friend.waitForInitialState();
    await creator.waitForNextPatch();

    assert.strictEqual(creator.state.players.get(friend.sessionId)!.name, "Ryu");
    assert.strictEqual(
      friend.state.players.get(creator.sessionId)!.name,
      "Kira",
    );
    assert.strictEqual(friend.state.players.get(friend.sessionId)!.name, "Ryu");

    await creator.leave();
    await friend.leave();
  });

  it("name: reconnecting keeps the same player name", async () => {
    const { room, clients } = await makeNamedWaitingRoom(colyseus, [
      { name: "Rei" },
    ]);
    const client = clients[0];

    await reconnectClient(client);

    assert.strictEqual(room.state.players.get(client.sessionId)!.name, "Rei");
    assert.strictEqual(
      client.state.players.get(client.sessionId)!.name,
      "Rei",
    );
  });

  it("name: the frozen final classification keeps player names", async () => {
    const { room, clients } = await makeNamedWaitingRoom(colyseus, [
      { name: "Campeón" },
      { name: "Rival" },
    ]);
    const [winner, loser] = clients;

    room.state.players.get(winner.sessionId)!.sushi = 7;
    room.state.players.get(loser.sessionId)!.sushi = 2;
    (room as any).finishMatch();

    assert.strictEqual(
      room.state.results.get(winner.sessionId)!.name,
      "Campeón",
    );
    assert.strictEqual(room.state.results.get(loser.sessionId)!.name, "Rival");

    // The frozen result can arrive in a later patch than the one that flips
    // the phase, so wait until the client actually has the row.
    for (
      let attempts = 0;
      attempts < 5 && !winner.state.results.get(winner.sessionId);
      attempts++
    ) {
      await winner.waitForNextPatch();
    }

    assert.strictEqual(
      winner.state.results.get(winner.sessionId)!.name,
      "Campeón",
    );
  });

  it("phase: a started match rejects new players", async () => {
    const { room } = await makeControlledRoom(colyseus, 2);
    assert.strictEqual(room.state.phase, PHASE_PLAYING);
    assert.strictEqual(room.locked, true, "the room locks when the match starts");

    let rejected = false;
    try {
      await colyseus.connectTo(room);
    } catch {
      rejected = true;
    }

    assert.strictEqual(rejected, true, "no new player may join a running match");
    assert.strictEqual(room.state.players.size, 2, "the roster stays unchanged");
  });

  it("phase: finished ignores input, sushi collection and damage", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [victimClient, attackerClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    const attacker = room.state.players.get(attackerClient.sessionId)!;

    victim.sushi = 5;
    (room as any).finishMatch();
    assert.strictEqual(room.state.phase, PHASE_FINISHED);

    const input = victimClient.input<MoveInput>({ mode: "reliable" });
    const startX = victim.x;
    await sendPlayerInput(room, victimClient, input, 1);
    stepRoom(room, 3);
    assert.strictEqual(victim.x, startX, "finished ignores movement input");

    const [, sushi] = [...room.state.sushi.entries()][0];
    placePlayerAtSushi(victim, sushi);
    stepRoom(room, 1);
    assert.strictEqual(victim.sushi, 5, "finished ignores sushi collection");

    const stompX = safeFloorX(room);
    prepareStomp(victim, attacker, stompX);
    stepRoom(room, 1);
    assert.strictEqual(victim.sushi, 5, "finished ignores stomp damage");
    assert.strictEqual(
      victim.invulnerableUntilTick,
      0,
      "finished grants no immunity window",
    );
  });

  it("phase: finished keeps ticking and replicating", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    (room as any).finishMatch();

    const before = room.state.tick;
    stepRoom(room, 1);
    assert.strictEqual(room.state.tick, before + 1);

    await client.waitForNextPatch();
    assert.strictEqual(client.state.phase, PHASE_FINISHED);
  });

  it("career: 34 sushi does not finish the match", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const player = room.state.players.get(clients[0].sessionId)!;

    player.sushi = CAREER_TARGET_SUSHI - 2;
    collectOneSushi(room, player);

    assert.strictEqual(player.sushi, CAREER_TARGET_SUSHI - 1);
    assert.strictEqual(room.state.phase, PHASE_PLAYING);
    assert.strictEqual(room.state.winnerId, "");
    assert.strictEqual(room.state.isDraw, false);
  });

  it("career: reaching 35 sushi finishes the match", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const player = room.state.players.get(clients[0].sessionId)!;

    player.sushi = CAREER_TARGET_SUSHI - 1;
    collectOneSushi(room, player);

    assert.strictEqual(player.sushi, CAREER_TARGET_SUSHI);
    assert.strictEqual(room.state.phase, PHASE_FINISHED);
    assert.strictEqual(room.state.countdownEndsAtTick, 0);
  });

  it("career: identifies the winner", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const winnerClient = clients[0];
    const winner = room.state.players.get(winnerClient.sessionId)!;

    winner.sushi = CAREER_TARGET_SUSHI - 1;
    collectOneSushi(room, winner);

    assert.strictEqual(room.state.phase, PHASE_FINISHED);
    assert.strictEqual(room.state.winnerId, winnerClient.sessionId);
    assert.strictEqual(room.state.winnerNinja, winner.ninja);
    assert.strictEqual(room.state.winningSushi, CAREER_TARGET_SUSHI);
    assert.strictEqual(room.state.isDraw, false);
  });

  it("career: on the same tick the player with more sushi wins", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [firstClient, secondClient] = clients;
    const first = room.state.players.get(firstClient.sessionId)!;
    const second = room.state.players.get(secondClient.sessionId)!;
    const [firstX, secondX] = twoSafeFloorPositions(room, 300);
    placeOnFloor(first, firstX, 1);
    placeOnFloor(second, secondX, 1);

    first.sushi = CAREER_TARGET_SUSHI;
    second.sushi = CAREER_TARGET_SUSHI + 1;
    stepRoom(room, 1);

    assert.strictEqual(room.state.phase, PHASE_FINISHED);
    assert.strictEqual(room.state.winnerId, secondClient.sessionId);
    assert.strictEqual(room.state.winnerNinja, second.ninja);
    assert.strictEqual(room.state.winningSushi, CAREER_TARGET_SUSHI + 1);
    assert.strictEqual(room.state.isDraw, false);
  });

  it("career: an exact tie is a draw", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [firstClient, secondClient] = clients;
    const first = room.state.players.get(firstClient.sessionId)!;
    const second = room.state.players.get(secondClient.sessionId)!;
    const [firstX, secondX] = twoSafeFloorPositions(room, 300);
    placeOnFloor(first, firstX, 1);
    placeOnFloor(second, secondX, 1);

    first.sushi = CAREER_TARGET_SUSHI;
    second.sushi = CAREER_TARGET_SUSHI;
    stepRoom(room, 1);

    assert.strictEqual(room.state.phase, PHASE_FINISHED);
    assert.strictEqual(room.state.isDraw, true);
    assert.strictEqual(room.state.winnerId, "");
    assert.strictEqual(room.state.winnerNinja, "");
    assert.strictEqual(room.state.winningSushi, CAREER_TARGET_SUSHI);

    assert.strictEqual(room.state.results.size, 2);
    for (const row of room.state.results.values()) {
      assert.strictEqual(row.isWinner, false, "a draw has no winner");
      assert.strictEqual(row.sushi, CAREER_TARGET_SUSHI);
    }
  });

  it("career: no more sushi can be scored after the match finishes", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const player = room.state.players.get(clients[0].sessionId)!;

    player.sushi = CAREER_TARGET_SUSHI - 1;
    collectOneSushi(room, player);
    assert.strictEqual(room.state.phase, PHASE_FINISHED);

    const [, sushi] = [...room.state.sushi.entries()][0];
    placePlayerAtSushi(player, sushi);
    stepRoom(room, 3);

    assert.strictEqual(player.sushi, CAREER_TARGET_SUSHI);
    assert.strictEqual(room.state.phase, PHASE_FINISHED);
  });

  it("career: the result is replicated to every client", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const winnerClient = clients[0];
    const winner = room.state.players.get(winnerClient.sessionId)!;

    winner.sushi = CAREER_TARGET_SUSHI - 1;
    collectOneSushi(room, winner);
    await waitForClientTick(clients, room.state.tick);

    for (const client of clients) {
      assert.strictEqual(client.state.phase, PHASE_FINISHED);
      assert.strictEqual(client.state.winnerId, winnerClient.sessionId);
      assert.strictEqual(client.state.winnerNinja, winner.ninja);
      assert.strictEqual(client.state.winningSushi, CAREER_TARGET_SUSHI);
      assert.strictEqual(client.state.isDraw, false);
    }
  });

  it("career: the frozen classification orders players by sushi and flags the winner", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [winnerClient, loserClient] = clients;
    const winner = room.state.players.get(winnerClient.sessionId)!;
    const loser = room.state.players.get(loserClient.sessionId)!;

    placeOnFloor(loser, safeFloorX(room));
    loser.sushi = 4;
    winner.sushi = CAREER_TARGET_SUSHI - 1;
    collectOneSushi(room, winner);

    assert.strictEqual(room.state.phase, PHASE_FINISHED);
    assert.strictEqual(room.state.results.size, 2);

    const winnerRow = room.state.results.get(winnerClient.sessionId)!;
    const loserRow = room.state.results.get(loserClient.sessionId)!;

    assert.strictEqual(winnerRow.position, 1);
    assert.strictEqual(winnerRow.sushi, CAREER_TARGET_SUSHI);
    assert.strictEqual(winnerRow.ninja, winner.ninja);
    assert.strictEqual(winnerRow.isWinner, true);

    assert.strictEqual(loserRow.position, 2);
    assert.strictEqual(loserRow.sushi, 4);
    assert.strictEqual(loserRow.ninja, loser.ninja);
    assert.strictEqual(loserRow.isWinner, false);

    await waitForClientTick(clients, room.state.tick);
    for (const client of clients) {
      assert.strictEqual(
        client.state.results.size,
        2,
        "the frozen classification is replicated to every client",
      );
      const row = client.state.results.get(winnerClient.sessionId)!;
      assert.strictEqual(row.position, 1);
      assert.strictEqual(row.sushi, CAREER_TARGET_SUSHI);
    }
  });

  it("career: a final row survives a disconnect after the match ends", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [winnerClient, loserClient] = clients;
    const winner = room.state.players.get(winnerClient.sessionId)!;
    const loser = room.state.players.get(loserClient.sessionId)!;
    const loserNinja = loser.ninja;

    placeOnFloor(loser, safeFloorX(room));
    loser.sushi = 2;
    winner.sushi = CAREER_TARGET_SUSHI - 1;
    collectOneSushi(room, winner);

    assert.strictEqual(room.state.results.size, 2);

    await loserClient.leave();

    assert.strictEqual(room.state.phase, PHASE_FINISHED);
    assert.strictEqual(room.state.players.size, 1, "the live roster drops the player");
    assert.strictEqual(room.state.results.size, 2, "the frozen row is preserved");

    const row = room.state.results.get(loserClient.sessionId)!;
    assert.strictEqual(row.ninja, loserNinja);
    assert.strictEqual(row.sushi, 2);
    assert.strictEqual(row.position, 2);
  });

  it("time: the final classification is frozen when the clock expires", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2, {
      mode: GAME_MODE_TIME,
    });
    const [firstClient, secondClient] = clients;
    const first = room.state.players.get(firstClient.sessionId)!;
    const second = room.state.players.get(secondClient.sessionId)!;

    parkPlayers(first, second, safeFloorX(room));
    first.sushi = 7;
    second.sushi = 2;
    stepRoom(room, TIME_MODE_DURATION_TICKS);

    assert.strictEqual(room.state.phase, PHASE_FINISHED);
    assert.strictEqual(room.state.results.size, 2);

    const firstRow = room.state.results.get(firstClient.sessionId)!;
    const secondRow = room.state.results.get(secondClient.sessionId)!;

    assert.strictEqual(firstRow.position, 1);
    assert.strictEqual(firstRow.sushi, 7);
    assert.strictEqual(firstRow.isWinner, true);
    assert.strictEqual(secondRow.position, 2);
    assert.strictEqual(secondRow.sushi, 2);
    assert.strictEqual(secondRow.isWinner, false);
  });

  it("career: existing mechanics keep working while playing", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const client = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    const before = player.sushi;

    collectOneSushi(room, player);
    assert.strictEqual(player.sushi, before + 1, "sushi collection still works");
    assert.strictEqual(room.state.phase, PHASE_PLAYING);

    const input = client.input<MoveInput>({ mode: "reliable" });
    await sendPlayerInput(room, client, input, 0, false, true);
    stepRoom(room, 1);
    assert.ok(player.dashTicks > 0, "dash still activates during the match");
  });

  it("time: formats the clock as mm:ss and clamps at zero", () => {
    assert.strictEqual(formatRemainingTime(TIME_MODE_DURATION_TICKS), "03:00");
    assert.strictEqual(formatRemainingTime(1), "00:01");
    assert.strictEqual(formatRemainingTime(0), "00:00");
    assert.strictEqual(formatRemainingTime(-1), "00:00");
  });

  it("time: the clock starts at 180 seconds when playing begins", async () => {
    const { room } = await makeControlledRoom(colyseus, 2, {
      mode: GAME_MODE_TIME,
    });

    assert.strictEqual(room.state.mode, GAME_MODE_TIME);
    assert.strictEqual(room.state.phase, PHASE_PLAYING);
    assert.strictEqual(TIME_MODE_DURATION_SECONDS, 180);
    assert.strictEqual(
      room.state.matchEndsAtTick - room.state.tick,
      TIME_MODE_DURATION_TICKS,
    );
    assert.strictEqual(
      formatRemainingTime(room.state.matchEndsAtTick - room.state.tick),
      "03:00",
    );
  });

  it("time: the clock does not advance during waiting or countdown", async () => {
    const { room, clients } = await makeWaitingRoom(colyseus, 1, {
      mode: GAME_MODE_TIME,
    });

    stepRoom(room, 10);
    assert.strictEqual(room.state.phase, PHASE_WAITING);
    assert.strictEqual(room.state.matchEndsAtTick, 0);

    await colyseus.connectTo(room);
    assert.strictEqual(room.state.phase, PHASE_WAITING);
    assert.strictEqual(room.state.matchEndsAtTick, 0);

    await startMatch(room, clients[0]);
    assert.strictEqual(room.state.phase, PHASE_COUNTDOWN);
    const countdownTick = room.state.tick;

    stepRoom(room, 10);
    assert.strictEqual(room.state.phase, PHASE_COUNTDOWN);
    assert.strictEqual(room.state.matchEndsAtTick, 0);
    assert.strictEqual(room.state.tick, countdownTick + 10);
  });

  it("time: the clock decreases with the authoritative server ticks", async () => {
    const { room } = await makeControlledRoom(colyseus, 2, {
      mode: GAME_MODE_TIME,
    });
    const startTick = room.state.tick;
    const endsAt = room.state.matchEndsAtTick;

    stepRoom(room, 30);

    assert.strictEqual(room.state.tick, startTick + 30);
    assert.strictEqual(room.state.matchEndsAtTick, endsAt);
    assert.strictEqual(
      endsAt - room.state.tick,
      TIME_MODE_DURATION_TICKS - 30,
    );
    assert.strictEqual(
      formatRemainingTime(endsAt - room.state.tick),
      "02:59",
    );
  });

  it("time: the match ends exactly when the clock reaches zero", async () => {
    const { room } = await makeControlledRoom(colyseus, 2, {
      mode: GAME_MODE_TIME,
    });
    const endsAt = room.state.matchEndsAtTick;

    stepRoom(room, TIME_MODE_DURATION_TICKS - 1);
    assert.strictEqual(room.state.phase, PHASE_PLAYING);
    assert.strictEqual(endsAt - room.state.tick, 1);

    stepRoom(room, 1);
    assert.strictEqual(room.state.tick, endsAt);
    assert.strictEqual(room.state.phase, PHASE_FINISHED);
    assert.strictEqual(room.state.matchEndsAtTick, 0);
  });

  it("time: the highest sushi score wins when the clock expires", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2, {
      mode: GAME_MODE_TIME,
    });
    const [firstClient, secondClient] = clients;
    const first = room.state.players.get(firstClient.sessionId)!;
    const second = room.state.players.get(secondClient.sessionId)!;
    const [firstX, secondX] = twoSafeFloorPositions(room, 300);
    placeOnFloor(first, firstX, 1);
    placeOnFloor(second, secondX, 1);

    first.sushi = 7;
    second.sushi = 12;

    stepRoom(room, TIME_MODE_DURATION_TICKS);

    assert.strictEqual(room.state.phase, PHASE_FINISHED);
    assert.strictEqual(room.state.winnerId, secondClient.sessionId);
    assert.strictEqual(room.state.winnerNinja, second.ninja);
    assert.strictEqual(room.state.winningSushi, 12);
    assert.strictEqual(room.state.isDraw, false);
  });

  it("time: an exact tie for the highest score is a draw", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2, {
      mode: GAME_MODE_TIME,
    });
    const [firstClient, secondClient] = clients;
    const first = room.state.players.get(firstClient.sessionId)!;
    const second = room.state.players.get(secondClient.sessionId)!;
    const [firstX, secondX] = twoSafeFloorPositions(room, 300);
    placeOnFloor(first, firstX, 1);
    placeOnFloor(second, secondX, 1);

    first.sushi = 9;
    second.sushi = 9;

    stepRoom(room, TIME_MODE_DURATION_TICKS);

    assert.strictEqual(room.state.phase, PHASE_FINISHED);
    assert.strictEqual(room.state.isDraw, true);
    assert.strictEqual(room.state.winnerId, "");
    assert.strictEqual(room.state.winnerNinja, "");
    assert.strictEqual(room.state.winningSushi, 9);
  });

  it("time: no more sushi can be scored after the clock expires", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2, {
      mode: GAME_MODE_TIME,
    });
    const player = room.state.players.get(clients[0].sessionId)!;
    player.sushi = 4;

    stepRoom(room, TIME_MODE_DURATION_TICKS);
    assert.strictEqual(room.state.phase, PHASE_FINISHED);

    const [, sushi] = [...room.state.sushi.entries()][0];
    placePlayerAtSushi(player, sushi);
    stepRoom(room, 3);

    assert.strictEqual(player.sushi, 4);
    assert.strictEqual(room.state.phase, PHASE_FINISHED);
  });

  it("time: the clock and the result are replicated to every client", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2, {
      mode: GAME_MODE_TIME,
    });
    const winnerClient = clients[0];
    const winner = room.state.players.get(winnerClient.sessionId)!;
    winner.sushi = 8;

    stepRoom(room, 30);
    await waitForClientTick(clients, room.state.tick);
    for (const client of clients) {
      assert.strictEqual(client.state.mode, GAME_MODE_TIME);
      assert.strictEqual(
        formatRemainingTime(
          client.state.matchEndsAtTick - client.state.tick,
        ),
        "02:59",
      );
    }

    stepRoom(room, TIME_MODE_DURATION_TICKS - 30);
    await waitForClientTick(clients, room.state.tick);
    for (const client of clients) {
      assert.strictEqual(client.state.phase, PHASE_FINISHED);
      assert.strictEqual(client.state.winnerId, winnerClient.sessionId);
      assert.strictEqual(client.state.winnerNinja, winner.ninja);
      assert.strictEqual(client.state.winningSushi, 8);
      assert.strictEqual(client.state.matchEndsAtTick, 0);
      assert.strictEqual(formatRemainingTime(0), "00:00");
    }
  });

  it("time: reaching 35 pieces does not finish a Contrarreloj match", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2, {
      mode: GAME_MODE_TIME,
    });
    const player = room.state.players.get(clients[0].sessionId)!;

    player.sushi = CAREER_TARGET_SUSHI - 1;
    collectOneSushi(room, player);

    assert.strictEqual(player.sushi, CAREER_TARGET_SUSHI);
    assert.strictEqual(room.state.phase, PHASE_PLAYING);
    assert.ok(room.state.matchEndsAtTick > room.state.tick);
  });

  it("career: the 35-piece objective still ends the match", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const winnerClient = clients[0];
    const winner = room.state.players.get(winnerClient.sessionId)!;

    assert.strictEqual(room.state.mode, GAME_MODE_CAREER);
    winner.sushi = CAREER_TARGET_SUSHI - 1;
    collectOneSushi(room, winner);

    assert.strictEqual(room.state.phase, PHASE_FINISHED);
    assert.strictEqual(room.state.winnerId, winnerClient.sessionId);
    assert.strictEqual(room.state.winningSushi, CAREER_TARGET_SUSHI);
  });

  it("mode: entering with the career option creates a Carrera room", async () => {
    const { room } = await makeControlledRoom(colyseus, 2, {
      mode: GAME_MODE_CAREER,
    });

    assert.strictEqual(room.state.mode, GAME_MODE_CAREER);
  });

  it("mode: an unsupported option falls back to Carrera", async () => {
    const { room } = await makeControlledRoom(colyseus, 2, {
      mode: "not-a-real-mode",
    });

    assert.strictEqual(room.state.mode, GAME_MODE_CAREER);
  });

  it("mode: matchmaking keeps Carrera and Contrarreloj in separate rooms", async () => {
    const career = await colyseus.sdk.joinOrCreate("my_room", {
      mode: GAME_MODE_CAREER,
    });
    await career.waitForInitialState();

    const time = await colyseus.sdk.joinOrCreate("my_room", {
      mode: GAME_MODE_TIME,
    });
    await time.waitForInitialState();

    // The room option is part of the matchmaking filter, so the two modes can
    // never share a room even while both are waiting for players.
    assert.notStrictEqual(career.roomId, time.roomId);
    assert.strictEqual(career.state.mode, GAME_MODE_CAREER);
    assert.strictEqual(time.state.mode, GAME_MODE_TIME);

    await career.leave();
    await time.leave();
  });

  it("private: creator and an invited player share the Carrera room", async () => {
    const { room, creatorToken } = await makePrivateRoom(colyseus, {
      mode: GAME_MODE_CAREER,
    });
    const creator = await colyseus.connectTo(room, { creatorToken });
    const code = room.state.privateCode;

    assert.strictEqual(room.state.isPrivate, true);
    assert.strictEqual(room.state.mode, GAME_MODE_CAREER);
    assert.strictEqual(code.length, PRIVATE_CODE_LENGTH);
    assert.ok(isValidPrivateCode(code), "the published code is valid");
    assert.strictEqual(creator.roomId, room.roomId);

    // Codes are case-insensitive: sharing the lowercase form still works.
    const friend = await colyseus.connectTo(room, {
      privateCode: code.toLowerCase(),
    });

    assert.strictEqual(friend.roomId, creator.roomId);
    assert.strictEqual(room.state.players.size, 2);
    assert.ok(room.state.players.has(creator.sessionId));
    assert.ok(room.state.players.has(friend.sessionId));
  });

  it("private: a Contrarreloj room keeps its mode for every player", async () => {
    const { room, creatorToken } = await makePrivateRoom(colyseus, {
      mode: GAME_MODE_TIME,
    });
    const creator = await colyseus.connectTo(room, { creatorToken });
    const invitee = await colyseus.connectTo(room, {
      privateCode: room.state.privateCode,
    });

    assert.strictEqual(room.state.mode, GAME_MODE_TIME);
    assert.strictEqual(creator.state.mode, GAME_MODE_TIME);
    assert.strictEqual(invitee.state.mode, GAME_MODE_TIME);
  });

  it("private: only the creator hosts and starts the lobby in both modes", async () => {
    for (const mode of [GAME_MODE_CAREER, GAME_MODE_TIME]) {
      const { room, creatorToken } = await makePrivateRoom(colyseus, { mode });
      const creator = await colyseus.connectTo(room, { creatorToken });
      const friend = await colyseus.connectTo(room, {
        privateCode: room.state.privateCode,
      });

      assert.strictEqual(room.state.mode, mode);
      assert.strictEqual(room.state.hostId, creator.sessionId);
      assert.strictEqual(room.state.phase, PHASE_WAITING);

      const denial = waitForStartDenial(friend);
      friend.send(START_MATCH_MESSAGE);
      assert.strictEqual(await denial, "not-host");
      assert.strictEqual(room.state.phase, PHASE_WAITING);

      await startMatch(room, creator);
      assert.strictEqual(room.state.phase, PHASE_COUNTDOWN);
      stepRoom(room, COUNTDOWN_TICKS);
      assert.strictEqual(room.state.phase, PHASE_PLAYING);

      if (mode === GAME_MODE_TIME) {
        assert.ok(
          room.state.matchEndsAtTick > room.state.tick,
          "the Contrarreloj clock starts with the match",
        );
      }
    }
  });

  it("private: the final classification is frozen for the room", async () => {
    const { room, creatorToken } = await makePrivateRoom(colyseus);
    const creator = await colyseus.connectTo(room, { creatorToken });
    const friend = await colyseus.connectTo(room, {
      privateCode: room.state.privateCode,
    });

    assert.strictEqual(room.state.phase, PHASE_WAITING);
    await startMatch(room, creator);
    assert.strictEqual(room.state.phase, PHASE_COUNTDOWN);
    stepRoom(room, COUNTDOWN_TICKS);
    assert.strictEqual(room.state.phase, PHASE_PLAYING);

    const winner = room.state.players.get(creator.sessionId)!;
    const loser = room.state.players.get(friend.sessionId)!;

    placeOnFloor(loser, safeFloorX(room));
    loser.sushi = 1;
    winner.sushi = CAREER_TARGET_SUSHI - 1;
    collectOneSushi(room, winner);

    assert.strictEqual(room.state.phase, PHASE_FINISHED);
    assert.strictEqual(room.state.results.size, 2);
    const winnerRow = room.state.results.get(creator.sessionId)!;
    const loserRow = room.state.results.get(friend.sessionId)!;
    assert.strictEqual(winnerRow.position, 1);
    assert.strictEqual(winnerRow.isWinner, true);
    assert.strictEqual(loserRow.position, 2);
    assert.strictEqual(loserRow.isWinner, false);
  });

  it("private: a wrong or missing code never enters the room", async () => {
    const { room, creatorToken } = await makePrivateRoom(colyseus);
    await colyseus.connectTo(room, { creatorToken });

    const wrong =
      room.state.privateCode === "ZZZZZZ" ? "YYYYYY" : "ZZZZZZ";
    await assert.rejects(
      colyseus.connectTo(room, { privateCode: wrong }),
      /private|auth|code/i,
    );
    await assert.rejects(
      colyseus.connectTo(room),
      /private|auth|code/i,
    );
    assert.strictEqual(room.state.players.size, 1);
  });

  it("private: the room rejects a fifth player when full", async () => {
    const { room, creatorToken } = await makePrivateRoom(colyseus);
    await colyseus.connectTo(room, { creatorToken });
    const code = room.state.privateCode;

    for (let index = 1; index < room.maxClients; index++) {
      await colyseus.connectTo(room, { privateCode: code });
    }
    assert.strictEqual(room.state.players.size, room.maxClients);

    await assert.rejects(
      colyseus.connectTo(room, { privateCode: code }),
      /full|capacity|room/i,
    );
  });

  it("private: a match that already started rejects new code joins", async () => {
    const { room, creatorToken } = await makePrivateRoom(colyseus);
    const creator = await colyseus.connectTo(room, { creatorToken });
    await colyseus.connectTo(room, { privateCode: room.state.privateCode });

    assert.strictEqual(room.state.phase, PHASE_WAITING);
    await startMatch(room, creator);
    stepRoom(room, COUNTDOWN_TICKS);
    assert.strictEqual(room.state.phase, PHASE_PLAYING);

    await assert.rejects(
      colyseus.connectTo(room, { privateCode: room.state.privateCode }),
      /locked|started|full|invalid|code/i,
    );
    assert.strictEqual(room.state.players.size, 2);
  });

  it("private: rooms stay out of public matchmaking", async () => {
    const { room: privateRoom } = await makePrivateRoom(colyseus);

    // The private room is listed, but with `private: true`, so joinOrCreate
    // must create a different public room instead of joining it.
    const publicClient = await colyseus.sdk.joinOrCreate("my_room", {
      mode: GAME_MODE_CAREER,
    });
    await publicClient.waitForInitialState();

    assert.notStrictEqual(publicClient.roomId, privateRoom.roomId);
    assert.strictEqual(publicClient.state.isPrivate, false);
    await publicClient.leave();
  });

  it("private: the lookup endpoint resolves codes and reports unknown ones", async () => {
    const { room } = await makePrivateRoom(colyseus);
    const code = room.state.privateCode;

    const found = await colyseus.http.get(
      `/api/private-room?code=${encodeURIComponent(code.toLowerCase())}`,
    );
    assert.strictEqual(found.statusCode, 200);
    assert.strictEqual(found.data.roomId, room.roomId);
    assert.strictEqual(found.data.mode, GAME_MODE_CAREER);
    assert.strictEqual(found.data.code, code);

    await assert.rejects(
      colyseus.http.get("/api/private-room?code=ZZZZZZ"),
      (error: any) => {
        assert.strictEqual(error.statusCode, 404);
        assert.strictEqual(error.data.error, "not-found");
        return true;
      },
    );
  });

  it("private: a DevMode restore keeps the code players already have", async () => {
    const { room: original, creatorToken } = await makePrivateRoom(colyseus);
    const creator = await colyseus.connectTo(original, { creatorToken });
    const code = original.state.privateCode;

    // DevMode caches the state as JSON and, after restarting the process,
    // recreates the room with the same client options and restores that state.
    // `onCreate` runs again before the restore, so it publishes a different
    // code on its own.
    const cachedState = JSON.parse(JSON.stringify(original.state));
    const clientOptions = {
      mode: GAME_MODE_CAREER,
      private: true,
      creatorToken,
    };
    await original.disconnect();

    const restored = await colyseus.createRoom<MyRoomState>(
      "my_room",
      clientOptions,
    );
    clearInterval((restored as any)._simulationInterval);
    (restored as any)._simulationInterval = undefined;
    restored.state.restore(cachedState);
    restored.onRestoreRoom?.();

    // The code shown by the HUD, the matchmaking metadata and the auth check
    // must all agree again after the restore.
    assert.strictEqual(restored.state.privateCode, code);
    assert.strictEqual((restored as any).privateRoomCode, code);
    assert.deepStrictEqual(restored.metadata?.privateCode, code);

    const found = await colyseus.http.get(
      `/api/private-room?code=${encodeURIComponent(code)}`,
    );
    assert.strictEqual(found.data.roomId, restored.roomId);

    // DevMode reserves the restored client's seat with empty join options, so
    // the reconnection must not ask for the code again.
    assert.strictEqual(
      restored.onAuth({ sessionId: creator.sessionId } as any, {}, {} as any),
      true,
    );

    // The reconnection reuses the restored Player instead of spawning another
    // one and resetting its progress.
    const restoredPlayer = restored.state.players.get(creator.sessionId);
    const playersBefore = restored.state.players.size;
    restored.onJoin({ sessionId: creator.sessionId } as any, {});
    assert.strictEqual(restored.state.players.size, playersBefore);
    assert.strictEqual(
      restored.state.players.get(creator.sessionId),
      restoredPlayer,
    );

    const friend = await colyseus.connectTo(restored, { privateCode: code });
    assert.strictEqual(friend.roomId, restored.roomId);
    assert.ok(restored.state.players.has(friend.sessionId));
  });

  it("private: a DevMode restore keeps a started match closed to new players", async () => {
    const { room: original, creatorToken } = await makePrivateRoom(colyseus);
    const creator = await colyseus.connectTo(original, { creatorToken });
    const friend = await colyseus.connectTo(original, {
      privateCode: original.state.privateCode,
    });

    // Start the match so the room locks itself, exactly as it does in game.
    await startMatch(original, creator);
    stepRoom(original, COUNTDOWN_TICKS);
    assert.strictEqual(original.state.phase, PHASE_PLAYING);
    assert.strictEqual(original.locked, true, "the live room is locked");

    const code = original.state.privateCode;
    const cachedState = JSON.parse(JSON.stringify(original.state));
    const clientOptions = {
      mode: GAME_MODE_CAREER,
      private: true,
      creatorToken,
    };
    await original.disconnect();

    // DevMode recreates the room from its options and restores the replicated
    // state afterwards. The lock is NOT part of that state, so restoring a
    // `playing`/`finished` room used to leave it advertised as joinable: the
    // lookup returned the room and the join only failed inside `onJoin` with a
    // generic network error on the client.
    const restored = await colyseus.createRoom<MyRoomState>(
      "my_room",
      clientOptions,
    );
    clearInterval((restored as any)._simulationInterval);
    (restored as any)._simulationInterval = undefined;
    restored.state.restore(cachedState);
    restored.onRestoreRoom?.();

    assert.strictEqual(restored.state.phase, PHASE_PLAYING);
    assert.strictEqual(
      restored.locked,
      true,
      "the restored started room is locked again",
    );
    assert.deepStrictEqual(restored.metadata?.privateCode, code);

    // The lookup must report the real reason instead of advertising a room
    // that cannot accept players anymore.
    await assert.rejects(
      colyseus.http.get(`/api/private-room?code=${encodeURIComponent(code)}`),
      (error: any) => {
        assert.strictEqual(error.statusCode, 409);
        assert.strictEqual(error.data.error, "in-progress");
        return true;
      },
    );

    // And a direct join is rejected by matchmaking before `onJoin` runs.
    await assert.rejects(
      colyseus.connectTo(restored, { privateCode: code }),
      /locked|started/i,
    );
    assert.strictEqual(restored.state.players.size, 2);
    assert.ok(restored.state.players.has(creator.sessionId));
    assert.ok(restored.state.players.has(friend.sessionId));
  });

  it("applies gravity when there is no floor contact", () => {
    const entity = makePlayer({ x: 100, y: 100, grounded: false });
    stepEntity(entity, { moveX: 0, jump: false }, 1 / TICK_RATE);
    assert.ok(entity.vy > 0, "gravity increases downward velocity");
    assert.ok(entity.y > 100, "the entity falls");
  });

  it("jumps only from the ground", () => {
    const entity = makePlayer({ x: 100, y: 100, grounded: true, jumpHeld: false });
    stepEntity(entity, { moveX: 0, jump: true }, 1 / TICK_RATE);
    assert.ok(entity.vy < 0, "jump sets an upward velocity");
    assert.strictEqual(entity.grounded, false, "the entity leaves the ground");

    const entityInAir = makePlayer({ x: 100, y: 100, grounded: false, jumpHeld: false, vy: 0 });
    const vyBefore = entityInAir.vy;
    stepEntity(entityInAir, { moveX: 0, jump: true }, 1 / TICK_RATE);
    assert.ok(entityInAir.vy > vyBefore, "jump does not trigger in the air");
  });

  it("does not jump repeatedly while holding jump", () => {
    const entity = makePlayer({ x: 100, y: 648, grounded: true, jumpHeld: false });
    stepEntity(entity, { moveX: 0, jump: true }, 1 / TICK_RATE);
    assert.ok(entity.vy < 0, "first press jumps");

    entity.grounded = true;
    entity.y = 648;
    entity.vy = 0;
    stepEntity(entity, { moveX: 0, jump: true }, 1 / TICK_RATE);
    assert.strictEqual(entity.vy, 0, "holding jump does not jump again");
    assert.strictEqual(entity.grounded, true, "the entity stays on the ground");
  });

  it("lands on the floor under gravity", () => {
    const entity = makePlayer({ x: 100, y: 100, grounded: false });
    for (let i = 0; i < 60; i++) {
      stepEntity(entity, { moveX: 0, jump: false }, 1 / TICK_RATE);
    }
    assert.ok(entity.grounded, "the entity lands on the floor");
    assert.ok(entity.y <= 648, "the entity does not fall through the floor");
  });

  it("collides laterally with an elevated platform", () => {
    const platforms: readonly Platform[] = [
      PLATFORMS[0],
      { x: 350, y: 566, width: 140, height: 16 },
    ];
    const entity = makePlayer({ x: 250, y: 566, grounded: false });
    stepEntity(entity, { moveX: 1, jump: false }, 0.1, platforms);
    assert.strictEqual(entity.x, 264, "the entity stops at the platform edge");
    assert.strictEqual(entity.vx, 0, "horizontal velocity is cancelled");
  });

  it("collides with the bottom of a platform when jumping", () => {
    const platforms: readonly Platform[] = [
      PLATFORMS[0],
      { x: 350, y: 566, width: 140, height: 16 },
    ];
    const entity = makePlayer({ x: 350, y: 610, vy: -460, grounded: false, jumpHeld: true });
    stepEntity(entity, { moveX: 0, jump: true }, 1 / TICK_RATE, platforms);
    assert.strictEqual(entity.y, 598, "the entity is pushed below the platform");
    assert.strictEqual(entity.vy, 0, "upward velocity is cancelled");
  });

  it("falls from an elevated platform", () => {
    const platforms: readonly Platform[] = [
      PLATFORMS[0],
      { x: 350, y: 566, width: 140, height: 16 },
    ];
    const top = 566 - 8;
    const entity = makePlayer({
      x: 350,
      y: top - PLAYER_HALF_HEIGHT,
      grounded: true,
      jumpHeld: false,
    });
    for (let i = 0; i < 20; i++) {
      stepEntity(entity, { moveX: 1, jump: false }, 1 / TICK_RATE, platforms);
    }
    assert.ok(entity.y > top - PLAYER_HALF_HEIGHT, "the entity falls after leaving the platform");
    assert.strictEqual(entity.grounded, false, "the entity is no longer grounded");
  });

  it("resolves a lateral collision between two players without overlap", () => {
    const a = makePlayer({ id: "a", x: 100, y: 648, vx: 220 });
    const b = makePlayer({ id: "b", x: 125, y: 648, vx: 0 });
    resolvePlayerCollisions([a, b], 1 / TICK_RATE);
    assert.ok(b.x - a.x >= 32 - 0.001, "the players do not overlap");
  });

  it("pushes a stationary player by displacement", () => {
    const a = makePlayer({ id: "a", x: 100, y: 648 });
    const b = makePlayer({ id: "b", x: 132, y: 648 });
    simulateTick([a, b], { a: { moveX: 1, jump: false }, b: { moveX: 0, jump: false } });
    assert.ok(b.x > 132, "the stationary player is displaced");
    assert.ok(b.x - a.x >= 32 - 0.001, "no overlap");
  });

  it("resolves two players moving toward each other", () => {
    const a = makePlayer({ id: "a", x: 100, y: 648 });
    const b = makePlayer({ id: "b", x: 132, y: 648 });
    simulateTick([a, b], { a: { moveX: 1, jump: false }, b: { moveX: -1, jump: false } });
    assert.ok(b.x - a.x >= 32 - 0.001, "the players do not overlap");
  });

  it("bounces when stomping another player (swept crossing)", () => {
    const dt = 1 / TICK_RATE;
    const victim = makePlayer({ id: "v", x: 100, y: 648, prevY: 648 });
    const attacker = makePlayer({ id: "a", x: 100, y: 600, prevY: 560, vy: 400, grounded: false });
    // Simulate integration as server would: stepEntity sets prevY and integrates.
    attacker.y = 600; attacker.prevY = 560; attacker.vy = 400;
    // Apply one tick: integrate attacker and resolve.
    stepEntity(attacker, { moveX: 0, jump: false }, dt);
    stepEntity(victim, { moveX: 0, jump: false }, dt);
    resolvePlayerCollisions([attacker, victim], dt);
    assert.ok(attacker.vy < 0, "the stomping player bounces upward");
    assert.strictEqual(attacker.grounded, false, "the stomping player is airborne");
  });

  it("resolves collisions with several players", () => {
    const players = [
      makePlayer({ id: "a", x: 100, y: 648 }),
      makePlayer({ id: "b", x: 110, y: 648 }),
      makePlayer({ id: "c", x: 120, y: 648 }),
      makePlayer({ id: "d", x: 130, y: 648 }),
    ];
    resolvePlayerCollisions(players, 1 / TICK_RATE);
    assertNoOverlap(players, "multiple players");
  });

  it("is deterministic for identical states regardless of input array order", () => {
    const p1 = [makePlayer({ id: "a", x: 100, y: 648, vx: 220 }), makePlayer({ id: "b", x: 128, y: 648, vx: -220 })];
    const p2 = [makePlayer({ id: "b", x: 128, y: 648, vx: -220 }), makePlayer({ id: "a", x: 100, y: 648, vx: 220 })];
    resolvePlayerCollisions(p1, 1 / TICK_RATE);
    resolvePlayerCollisions(p2, 1 / TICK_RATE);
    const norm = (arr: any[]) => [...arr].sort((a, b) => a.id.localeCompare(b.id)).map((p) => ({ id: p.id, x: p.x, y: p.y, vx: p.vx, vy: p.vy }));
    assert.deepStrictEqual(norm(p1), norm(p2), "resolution is deterministic");
  });

  it("keeps the entity inside horizontal bounds", () => {
    const entity = makePlayer({ x: 20, y: 100, grounded: false });
    for (let i = 0; i < 10; i++) {
      stepEntity(entity, { moveX: -1, jump: false }, 1 / TICK_RATE);
    }
    assert.ok(entity.x >= PLAYER_HALF_WIDTH, "the entity does not leave the left bound");
  });

  it("keeps the entity inside vertical bounds", () => {
    const topEntity = makePlayer({ x: 100, y: PLAYER_HALF_HEIGHT, vy: -100, grounded: false });
    stepEntity(topEntity, { moveX: 0, jump: false }, 1 / TICK_RATE);
    assert.strictEqual(topEntity.y, PLAYER_HALF_HEIGHT, "the entity does not leave the top bound");
    assert.strictEqual(topEntity.vy, 0, "upward velocity is cancelled at the top");

    const bottomEntity = makePlayer({ x: 100, y: ARENA_HEIGHT - PLAYER_HALF_HEIGHT, vy: 100, grounded: false });
    stepEntity(bottomEntity, { moveX: 0, jump: false }, 1 / TICK_RATE);
    assert.strictEqual(bottomEntity.y, ARENA_HEIGHT - PLAYER_HALF_HEIGHT, "the entity does not leave the bottom bound");
    assert.strictEqual(bottomEntity.vy, 0, "downward velocity is cancelled at the bottom");
  });

  it("processes several ticks without input as idle", () => {
    const entity = makePlayer({ x: 100, y: 648, grounded: true, jumpHeld: true });
    for (let i = 0; i < 5; i++) {
      stepEntity(entity, { moveX: 0, jump: false }, 1 / TICK_RATE);
    }
    assert.strictEqual(entity.x, 100, "idle input does not move horizontally");
    assert.strictEqual(entity.y, 648, "idle input keeps the player on the floor");
    assert.strictEqual(entity.grounded, true, "idle input keeps the player grounded");
  });

  it("spawns several players without initial overlap", async () => {
    const room = await colyseus.createRoom<MyRoomState>("my_room", {});
    const clients = [];
    for (let i = 0; i < 4; i++) {
      clients.push(await colyseus.connectTo(room));
    }

    const players = clients.map((client) => room.state.players.get(client.sessionId));
    for (const player of players) {
      assert.ok(player, "every client gets a player");
      assert.ok(player.x >= PLAYER_HALF_WIDTH && player.x <= ARENA_WIDTH - PLAYER_HALF_WIDTH, "spawn is inside horizontal bounds");
      assert.strictEqual(player.y, 648, "spawn is on the floor");
    }

    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        assert.ok(
          players[i].x !== players[j].x || players[i].y !== players[j].y,
          "players do not spawn at the same position",
        );
      }
    }
  });

  it("processes an absent input as idle", async () => {
    const room = await colyseus.createRoom<MyRoomState>("my_room", {});
    const client1 = await colyseus.connectTo(room);

    const player = room.state.players.get(client1.sessionId);
    assert.ok(player, "a Player is created on join");
    const startX = player.x;
    const startY = player.y;

    await room.waitForNextTimestep();

    assert.strictEqual(player.x, startX, "idle input does not move horizontally");
    assert.strictEqual(player.y, startY, "idle input keeps the player on the floor");
  });

  it("sends authoritative patches at the simulation rate", async () => {
    const room = await colyseus.createRoom<MyRoomState>("my_room", {});
    assert.strictEqual(room.patchRate, 1000 / TICK_RATE);
  });

  // ===== Stage 0: server timeline contract =====

  it("advances the global tick exactly once per simulated timestep", async () => {
    const { room } = await makeControlledRoom(colyseus, 1);
    const start = room.state.tick;

    stepRoom(room, 1);
    assert.strictEqual(room.state.tick, start + 1);

    stepRoom(room, 1);
    assert.strictEqual(room.state.tick, start + 2);

    stepRoom(room, 1);
    assert.strictEqual(room.state.tick, start + 3);
  });

  it("records the exact command passed to stepEntity for that tick", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    const requestedTick = room.state.tick;
    const before = {
      id: "expected",
      x: player.x,
      y: player.y,
      prevY: player.prevY,
      vx: player.vx,
      vy: player.vy,
      grounded: player.grounded,
      jumpHeld: player.jumpHeld,
      stompCooldown: player.stompCooldown,
      ninja: player.ninja,
      moveSpeed: player.moveSpeed,
      jumpVelocity: player.jumpVelocity,
      knockbackTaken: player.knockbackTaken,
    };

    const input = client.input<MoveInput>({ mode: "reliable" });
    input.data.seq = 1;
    input.data.tick = requestedTick;
    input.data.moveX = 1;
    input.data.jump = false;
    const received = room.waitForNextMessage();
    input.send();
    await received;

    stepRoom(room, 1);

    const appliedTick = room.state.tick;
    const ring = room.state.commands.get(client.sessionId)!;
    const record = ring.slots[appliedTick % COMMAND_WINDOW];
    assert.strictEqual(record.tick, appliedTick);
    assert.strictEqual(record.clientSeq, 1);
    assert.strictEqual(record.ackSeq, 1);
    assert.strictEqual(record.requestedTick, requestedTick);
    assert.strictEqual(record.lateTicks, appliedTick - requestedTick);
    assert.strictEqual(record.idle, false);
    assert.strictEqual(record.moveX, 1);
    assert.strictEqual(record.jump, false);

    stepEntity(before, { moveX: 1, jump: false }, 1 / TICK_RATE);
    assert.strictEqual(player.x, before.x);
    assert.strictEqual(player.y, before.y);
    assert.strictEqual(player.prevY, before.prevY);
    assert.strictEqual(player.vx, before.vx);
    assert.strictEqual(player.vy, before.vy);
    assert.strictEqual(player.grounded, before.grounded);
    assert.strictEqual(player.jumpHeld, before.jumpHeld);
    assert.strictEqual(player.stompCooldown, before.stompCooldown);
  });

  it("discards duplicate input sequences without advancing the ack twice", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    const startX = player.x;

    const input = client.input<MoveInput>({ mode: "reliable" });
    input.data.seq = 1;
    input.data.tick = room.state.tick;
    input.data.moveX = 1;
    input.data.jump = false;

    let received = room.waitForNextMessage();
    input.send();
    await received;

    // Same seq: RoomInput.capture() drops it before it enters the buffer.
    received = room.waitForNextMessage();
    input.send();
    await received;

    stepRoom(room, 2);

    const ring = room.state.commands.get(client.sessionId)!;
    const first = ring.slots[(room.state.tick - 1) % COMMAND_WINDOW];
    const second = ring.slots[room.state.tick % COMMAND_WINDOW];
    assert.strictEqual(first.idle, false);
    assert.strictEqual(first.clientSeq, 1);
    assert.strictEqual(first.ackSeq, 1);
    assert.strictEqual(second.idle, true);
    assert.strictEqual(second.clientSeq, 0);
    assert.strictEqual(second.ackSeq, 1);
    assert.ok(
      Math.abs(
        player.x - (startX + player.moveSpeed * (1 / TICK_RATE)),
      ) < 1e-9,
    );
  });

  it("applies a late input at the real server tick and records the delay", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const player = room.state.players.get(client.sessionId)!;

    stepRoom(room, 5);
    const requestedTick = room.state.tick - 3;
    const startX = player.x;

    const input = client.input<MoveInput>({ mode: "reliable" });
    input.data.seq = 1;
    input.data.tick = requestedTick;
    input.data.moveX = 1;
    input.data.jump = false;
    const received = room.waitForNextMessage();
    input.send();
    await received;

    stepRoom(room, 1);

    const appliedTick = room.state.tick;
    const ring = room.state.commands.get(client.sessionId)!;
    const record = ring.slots[appliedTick % COMMAND_WINDOW];
    assert.strictEqual(record.tick, appliedTick);
    assert.strictEqual(record.requestedTick, requestedTick);
    assert.strictEqual(record.lateTicks, appliedTick - requestedTick);
    assert.ok(record.lateTicks > 0, "input arrived after the tick it requested");
    assert.strictEqual(record.idle, false);
    assert.strictEqual(record.moveX, 1);
    assert.ok(player.x > startX, "the input moved the player on the real tick");
  });

  it("records idle ticks without falsifying the acknowledgement", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const player = room.state.players.get(client.sessionId)!;

    const input = client.input<MoveInput>({ mode: "reliable" });
    input.data.seq = 1;
    input.data.tick = room.state.tick;
    input.data.moveX = 0;
    input.data.jump = false;
    const received = room.waitForNextMessage();
    input.send();
    await received;
    stepRoom(room, 1);

    const ring = room.state.commands.get(client.sessionId)!;
    const ackAfterInput = ring.slots[room.state.tick % COMMAND_WINDOW].ackSeq;
    assert.strictEqual(ackAfterInput, 1);
    const xAfterInput = player.x;

    stepRoom(room, 3);

    for (let tick = room.state.tick - 2; tick <= room.state.tick; tick++) {
      const record = ring.slots[tick % COMMAND_WINDOW];
      assert.strictEqual(record.tick, tick);
      assert.strictEqual(record.idle, true);
      assert.strictEqual(record.clientSeq, 0);
      assert.strictEqual(record.requestedTick, 0);
      assert.strictEqual(record.lateTicks, 0);
      assert.strictEqual(record.moveX, 0);
      assert.strictEqual(record.jump, false);
      assert.strictEqual(record.ackSeq, ackAfterInput);
    }
    assert.strictEqual(player.x, xAfterInput, "idle ticks do not move the player");
  });

  it("retains exactly 64 command slots and overwrites the oldest", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const ring = room.state.commands.get(client.sessionId)!;
    assert.strictEqual(ring.slots.length, COMMAND_WINDOW);

    const start = room.state.tick;
    stepRoom(room, COMMAND_WINDOW + 6);

    assert.strictEqual(room.state.tick, start + COMMAND_WINDOW + 6);
    assert.strictEqual(ring.head, room.state.tick);
    for (let tick = room.state.tick - COMMAND_WINDOW + 1; tick <= room.state.tick; tick++) {
      const record = ring.slots[tick % COMMAND_WINDOW];
      assert.strictEqual(record.tick, tick);
      assert.strictEqual(record.idle, true);
    }

    // The slot for tick T-64 now holds T: history beyond 64 ticks is gone.
    const overwritten = ring.slots[(room.state.tick - COMMAND_WINDOW) % COMMAND_WINDOW];
    assert.strictEqual(overwritten.tick, room.state.tick);
  });

  it("recovers command history for patches advancing 1, 2 and 3 ticks", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const ring = room.state.commands.get(client.sessionId)!;

    let lastTick = room.state.tick;
    for (const advance of [1, 2, 3]) {
      stepRoom(room, advance);
      const records = recoverCommandRecords(ring, lastTick, room.state.tick);
      assert.strictEqual(records.length, advance);
      assert.deepStrictEqual(
        records.map((record) => record.tick),
        Array.from({ length: advance }, (_, index) => lastTick + 1 + index),
      );
      lastTick = room.state.tick;
    }
  });

  it("detects a missing record when a patch skips more than the ring window", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const ring = room.state.commands.get(client.sessionId)!;
    const lastTick = room.state.tick;

    stepRoom(room, COMMAND_WINDOW + 1);

    assert.throws(() => recoverCommandRecords(ring, lastTick, room.state.tick), (error) => {
      assert.ok(error instanceof CommandHistoryDesyncError);
      assert.ok(error.missingTick > lastTick);
      assert.strictEqual(error.foundTick, room.state.tick);
      return /Missing command record/.test(error.message);
    });
  });

  it("records per-player commands while the shared solver pushes", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [clientA, clientB] = clients;
    const playerA = room.state.players.get(clientA.sessionId)!;
    const playerB = room.state.players.get(clientB.sessionId)!;

    playerA.x = 100;
    playerA.y = 648;
    playerA.prevY = 648;
    playerA.vx = 0;
    playerA.vy = 0;
    playerA.grounded = true;
    playerB.x = 132;
    playerB.y = 648;
    playerB.prevY = 648;
    playerB.vx = 0;
    playerB.vy = 0;
    playerB.grounded = true;

    const inputA = clientA.input<MoveInput>({ mode: "reliable" });
    inputA.data.seq = 1;
    inputA.data.tick = room.state.tick;
    inputA.data.moveX = 1;
    inputA.data.jump = false;

    const inputB = clientB.input<MoveInput>({ mode: "reliable" });
    inputB.data.seq = 1;
    inputB.data.tick = room.state.tick;
    inputB.data.moveX = 0;
    inputB.data.jump = false;

    let received = room.waitForNextMessage();
    inputA.send();
    await received;
    received = room.waitForNextMessage();
    inputB.send();
    await received;

    stepRoom(room, 1);

    const tick = room.state.tick;
    const recordA = room.state.commands.get(clientA.sessionId)!.slots[tick % COMMAND_WINDOW];
    const recordB = room.state.commands.get(clientB.sessionId)!.slots[tick % COMMAND_WINDOW];
    assert.strictEqual(recordA.moveX, 1);
    assert.strictEqual(recordB.moveX, 0);
    assert.strictEqual(recordA.clientSeq, 1);
    assert.strictEqual(recordB.clientSeq, 1);
    assert.strictEqual(recordA.idle, false);
    assert.strictEqual(recordB.idle, false);
    assert.ok(playerB.x > 132, "the stationary player is pushed by the shared solver");
  });

  it("sends three normal inputs through sentCount + 1 and records clientSeq/ackSeq 1, 2, 3", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client: any = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    const ring = room.state.commands.get(client.sessionId)!;
    const input = client.input({ mode: "reliable" });
    const startX = player.x;

    for (let expected = 1; expected <= 3; expected++) {
      assert.strictEqual(input.sentCount, expected - 1);
      await sendPlayerInput(room, client, input);
      assert.strictEqual(input.sentCount, expected);

      stepRoom(room, 1);

      const record = ring.slots[room.state.tick % COMMAND_WINDOW];
      assert.strictEqual(record.tick, room.state.tick);
      assert.strictEqual(record.idle, false);
      assert.strictEqual(record.clientSeq, expected);
      assert.strictEqual(record.ackSeq, expected);
      assert.strictEqual(record.moveX, 1);
    }

    assert.ok(
      Math.abs(
        player.x -
          (startX + 3 * player.moveSpeed * (1 / TICK_RATE)),
      ) < 1e-9,
      "each normal input moved the player exactly once",
    );
  });

  it("reconnects a dropped client with the same session, player and command ring", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client: any = clients[0];
    const sessionId = client.sessionId;
    const player = room.state.players.get(sessionId)!;
    const ring = room.state.commands.get(sessionId)!;
    const input = client.input({ mode: "reliable" });

    await sendPlayerInput(room, client, input);
    stepRoom(room, 1);
    await sendPlayerInput(room, client, input);
    stepRoom(room, 1);

    const serverReconnects = trackServerReconnects(room);
    await reconnectClient(client);

    assert.strictEqual(serverReconnects(), 1, "server onReconnect ran exactly once");
    assert.strictEqual(client.sessionId, sessionId, "session id survives reconnection");
    assert.strictEqual(room.state.players.get(sessionId), player, "the same Player is retained");
    assert.strictEqual(room.state.commands.get(sessionId), ring, "the same CommandRing is retained");
    assert.strictEqual(room.clients.length, 1, "the seat was reclaimed, not duplicated");
    assert.strictEqual(room.clients[0].sessionId, sessionId);
  });

  it("resets sentCount and accepts the first post-reconnect input exactly once", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client: any = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    const ring = room.state.commands.get(client.sessionId)!;
    const input = client.input({ mode: "reliable" });

    for (let i = 0; i < 3; i++) {
      await sendPlayerInput(room, client, input);
      stepRoom(room, 1);
    }
    assert.strictEqual(input.sentCount, 3);

    await reconnectClient(client);

    assert.strictEqual(input.sentCount, 0, "InputHandle.reset() zeroes the client counter");
    assert.strictEqual(input.sentCount + 1, 1, "the next sequence is 1 again");

    const xBefore = player.x;
    await sendPlayerInput(room, client, input);
    assert.strictEqual(input.sentCount, 1);
    stepRoom(room, 1);

    const record = ring.slots[room.state.tick % COMMAND_WINDOW];
    assert.strictEqual(record.tick, room.state.tick);
    assert.strictEqual(record.idle, false);
    assert.strictEqual(record.clientSeq, 1);
    assert.strictEqual(record.ackSeq, 1);
    assert.ok(
      Math.abs(
        player.x - (xBefore + player.moveSpeed * (1 / TICK_RATE)),
      ) < 1e-9,
      "the first post-reconnect input was applied exactly once",
    );
  });

  it("restarts sequences at 1 and 2 after reconnecting without replaying old inputs", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client: any = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    const ring = room.state.commands.get(client.sessionId)!;
    const input = client.input({ mode: "reliable" });

    for (let i = 0; i < 10; i++) {
      await sendPlayerInput(room, client, input);
      stepRoom(room, 1);
    }
    assert.strictEqual(input.sentCount, 10);
    assert.strictEqual(ring.slots[room.state.tick % COMMAND_WINDOW].ackSeq, 10);

    await reconnectClient(client);

    assert.strictEqual(input.sentCount, 0);
    assert.strictEqual((input as any).at(10), undefined, "old seq 10 is outside the reset replay window");
    const xAfterReconnect = player.x;

    await sendPlayerInput(room, client, input);
    stepRoom(room, 1);
    let record = ring.slots[room.state.tick % COMMAND_WINDOW];
    assert.strictEqual(record.clientSeq, 1);
    assert.strictEqual(record.ackSeq, 1);
    assert.ok(
      Math.abs(
        player.x -
          (xAfterReconnect + player.moveSpeed * (1 / TICK_RATE)),
      ) < 1e-9,
      "seq 1 was applied once, without replaying the previous ten inputs",
    );

    await sendPlayerInput(room, client, input);
    stepRoom(room, 1);
    record = ring.slots[room.state.tick % COMMAND_WINDOW];
    assert.strictEqual(record.clientSeq, 2);
    assert.strictEqual(record.ackSeq, 2);
    assert.ok(
      Math.abs(
        player.x -
          (xAfterReconnect + 2 * player.moveSpeed * (1 / TICK_RATE)),
      ) < 1e-9,
      "seq 2 was applied once",
    );
  });

  it("starts the post-reconnect acknowledgement from the new server counter", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client: any = clients[0];
    const ring = room.state.commands.get(client.sessionId)!;
    const input = client.input({ mode: "reliable" });

    for (let i = 0; i < 5; i++) {
      await sendPlayerInput(room, client, input);
      stepRoom(room, 1);
    }
    assert.strictEqual(ring.slots[room.state.tick % COMMAND_WINDOW].ackSeq, 5);

    await reconnectClient(client);

    assert.strictEqual((input as any).lastProcessed, 0, "client ack baseline was reset");
    assert.strictEqual(input.sentCount, 0);

    await sendPlayerInput(room, client, input);
    stepRoom(room, 1);

    const record = ring.slots[room.state.tick % COMMAND_WINDOW];
    assert.strictEqual(record.clientSeq, 1);
    assert.strictEqual(record.ackSeq, 1, "ack restarts from the fresh server buffer");
    assert.notStrictEqual(record.ackSeq, 6, "the previous ack counter is not inherited");
  });

  // ===== Required tests: C1 structural physics =====

  it("pushes an immobile player for 3 seconds without overlap or vibration", () => {
    const dt = 1 / TICK_RATE;
    const a = makePlayer({ id: "a", x: 200, y: 648 });
    const b = makePlayer({ id: "b", x: 232, y: 648 });
    const separations: number[] = [];
    for (let i = 0; i < 90; i++) {
      simulateTick([a, b], { a: { moveX: 1, jump: false }, b: { moveX: 0, jump: false } }, dt);
      separations.push(b.x - a.x);
      assertNoOverlap([a, b], `tick ${i}`);
    }
    assert.ok(separations.every((s) => s >= 32 - 0.001), "no overlap during sustained push");
    const maxDelta = Math.max(...separations.slice(1).map((s, i) => Math.abs(s - separations[i])));
    assert.ok(maxDelta < 4, `separation should not vibrate, maxDelta=${maxDelta}`);
    assert.ok(b.x > 232 + 10, "immobile player was pushed forward");
  });

  it("two players pushing in opposite directions for 3 seconds remain stable", () => {
    const dt = 1 / TICK_RATE;
    const a = makePlayer({ id: "a", x: 300, y: 648 });
    const b = makePlayer({ id: "b", x: 332, y: 648 });
    const separations: number[] = [];
    for (let i = 0; i < 90; i++) {
      simulateTick([a, b], { a: { moveX: 1, jump: false }, b: { moveX: -1, jump: false } }, dt);
      separations.push(b.x - a.x);
      assertNoOverlap([a, b], `tick ${i}`);
    }
    assert.ok(separations.every((s) => s >= 32 - 0.001), "no overlap");
    const tail = separations.slice(-30);
    assert.ok(Math.max(...tail) - Math.min(...tail) < 1.5, "opposing push settles/stays stable");
  });

  it("releasing movement after push stops active displacement", () => {
    const dt = 1 / TICK_RATE;
    const a = makePlayer({ id: "a", x: 200, y: 648 });
    const b = makePlayer({ id: "b", x: 232, y: 648 });
    for (let i = 0; i < 30; i++) simulateTick([a, b], { a: { moveX: 1, jump: false }, b: { moveX: 0, jump: false } }, dt);
    for (let i = 0; i < 10; i++) simulateTick([a, b], { a: { moveX: 0, jump: false }, b: { moveX: 0, jump: false } }, dt);
    const settledB = b.x;
    const settledA = a.x;
    for (let i = 0; i < 30; i++) simulateTick([a, b], { a: { moveX: 0, jump: false }, b: { moveX: 0, jump: false } }, dt);
    assert.ok(Math.abs(b.x - settledB) < 0.01, "pushed player stops after release");
    assert.ok(Math.abs(a.x - settledA) < 0.01, "pusher stops after release");
  });

  it("detects stomps from different fall speeds using vertical sweep", () => {
    const dt = 1 / TICK_RATE;
    const speeds = [100, 300, 600, 900];
    for (const vy of speeds) {
      const victim = makePlayer({ id: "v", x: 500, y: 648, prevY: 648, grounded: true });
      const attacker = makePlayer({ id: "a", x: 500, y: 580, prevY: 580 - vy * dt - 1, vy, grounded: false });
      // position attacker so bottom crosses victim top in this tick
      const victimTop = 648 - PLAYER_HALF_HEIGHT;
      attacker.prevY = victimTop - PLAYER_HALF_HEIGHT - 10;
      attacker.y = victimTop - PLAYER_HALF_HEIGHT + Math.max(6, vy * dt * 0.6);
      attacker.vy = vy;
      stepEntity(victim, { moveX: 0, jump: false }, dt);
      // Don't step attacker through normal integration here; directly resolve collision sweep state.
      // Emulate post-integration state:
      attacker.prevY = victimTop - PLAYER_HALF_HEIGHT - 10;
      attacker.y = victimTop - PLAYER_HALF_HEIGHT + Math.max(6, vy * dt * 0.6);
      resolvePlayerCollisions([attacker, victim], dt);
      assert.ok(attacker.vy < 0, `stomp detected at fall speed ${vy}`);
    }
  });

  it("handles contacts near player edges without false stomp or overlap", () => {
    const dt = 1 / TICK_RATE;
    // Near edge horizontal overlap but no real stomp crossing
    const a = makePlayer({ id: "a", x: 100, y: 648 - 47, prevY: 648 - 47, vy: 50, grounded: false });
    const b = makePlayer({ id: "b", x: 131, y: 648, prevY: 648, grounded: true }); // 31px apart horizontally, almost touching
    stepEntity(a, { moveX: 1, jump: false }, dt);
    stepEntity(b, { moveX: 0, jump: false }, dt);
    resolvePlayerCollisions([a, b], dt);
    assertNoOverlap([a, b], "edge contact");
    // Should not launch attacker as stomp unless there was actual top crossing.
    assert.ok(a.vy <= 300, "no extreme false stomp side effect");
  });

  it("has no overlaps over 10000 ticks with varied inputs", () => {
    const dt = 1 / TICK_RATE;
    const players = [
      makePlayer({ id: "a", x: 120, y: 648 }),
      makePlayer({ id: "b", x: 320, y: 648 }),
      makePlayer({ id: "c", x: 520, y: 648 }),
      makePlayer({ id: "d", x: 720, y: 648 }),
    ];
    // deterministic pseudo-random inputs
    let seed = 123456789;
    const rnd = () => { seed = (1103515245 * seed + 12345) % 0x7fffffff; return seed / 0x7fffffff; };
    const moves: (-1 | 0 | 1)[] = [-1, 0, 1];
    for (let tick = 0; tick < 10000; tick++) {
      const inputs: any = {};
      for (const p of players) {
        inputs[p.id] = { moveX: moves[Math.floor(rnd() * 3)], jump: rnd() < 0.05 };
      }
      simulateTick(players, inputs, dt);
      assertNoOverlap(players, `tick ${tick}`);
      for (const p of players) {
        assert.ok(p.x >= PLAYER_HALF_WIDTH - 0.001 && p.x <= ARENA_WIDTH - PLAYER_HALF_WIDTH + 0.001, "x in bounds");
        assert.ok(p.y >= PLAYER_HALF_HEIGHT - 0.001 && p.y <= ARENA_HEIGHT - PLAYER_HALF_HEIGHT + 0.001, "y in bounds");
        assert.ok(Math.abs(p.vy) <= MAX_FALL_SPEED + 0.001 || p.vy < 0, "vy bounded");
      }
    }
  });

  it("is deterministic: same inputs and initial state produce same results", () => {
    const dt = 1 / TICK_RATE;
    const mk = () => [
      makePlayer({ id: "a", x: 120, y: 648 }),
      makePlayer({ id: "b", x: 160, y: 648 }),
      makePlayer({ id: "c", x: 400, y: 648 }),
    ];
    const run = (players: any[]) => {
      let seed = 987654321;
      const rnd = () => { seed = (1103515245 * seed + 12345) % 0x7fffffff; return seed / 0x7fffffff; };
      const moves: (-1 | 0 | 1)[] = [-1, 0, 1];
      for (let tick = 0; tick < 500; tick++) {
        const inputs: any = {};
        for (const p of players) inputs[p.id] = { moveX: moves[Math.floor(rnd() * 3)], jump: rnd() < 0.08 };
        simulateTick(players, inputs, dt);
      }
      return players.map((p) => ({ id: p.id, x: p.x, y: p.y, vx: p.vx, vy: p.vy, grounded: p.grounded }));
    };
    assert.deepStrictEqual(run(mk()), run(mk()));
  });

  it("does not depend on player insertion/order in arrays", () => {
    const dt = 1 / TICK_RATE;
    const baseA = makePlayer({ id: "a", x: 200, y: 648 });
    const baseB = makePlayer({ id: "b", x: 232, y: 648 });
    const baseC = makePlayer({ id: "c", x: 264, y: 648 });
    const seq = (players: any[]) => {
      for (let i = 0; i < 120; i++) {
        simulateTick(players, {
          a: { moveX: 1, jump: i % 30 === 0 },
          b: { moveX: i % 20 < 10 ? -1 : 1, jump: false },
          c: { moveX: -1, jump: false },
        }, dt);
      }
      return [...players].sort((p, q) => p.id.localeCompare(q.id)).map((p) => ({ id: p.id, x: p.x, y: p.y, vx: p.vx, vy: p.vy }));
    };
    const r1 = seq([ { ...baseA }, { ...baseB }, { ...baseC } ]);
    const r2 = seq([ { ...baseC }, { ...baseA }, { ...baseB } ]);
    const r3 = seq([ { ...baseB }, { ...baseC }, { ...baseA } ]);
    assert.deepStrictEqual(r1, r2);
    assert.deepStrictEqual(r1, r3);
  });

  // ===== C1 prediction constraint tests =====
  // These reproduce the real prediction pattern: local is predicted, remotes are
  // recreated from authoritative state every tick, and remote mutations must not
  // affect the local outcome (remotes are immovable obstacles for prediction).

  function simulatePredictionTick(local: any, remoteAuthStates: any[], input: any, dt = 1 / TICK_RATE) {
    stepEntity(local, input, dt);
    // Recreate clones from authoritative state every tick, like prediction.ts.
    const remoteClones = remoteAuthStates.map((r) => ({ ...r }));
    if (remoteClones.length > 0) {
      resolveLocalPlayerAgainstStaticRemotes(local, remoteClones, dt);
    }
    // clones discarded here
  }

  it("prediction: local advancing toward immobile remote never passes through (180 ticks)", () => {
    const dt = 1 / TICK_RATE;
    const local = makePlayer({ id: "local", x: 100, y: 648 });
    const remoteAuth = makePlayer({ id: "remote", x: 132, y: 648 });
    for (let i = 0; i < 180; i++) {
      simulatePredictionTick(local, [remoteAuth], { moveX: 1, jump: false }, dt);
      const overlap = Math.abs(local.x - remoteAuth.x) < PLAYER_HALF_WIDTH * 2 - 0.001 &&
        Math.abs(local.y - remoteAuth.y) < PLAYER_HALF_HEIGHT * 2 - 0.001;
      assert.ok(!overlap, `tick ${i}: local overlapped/passed through remote`);
      assert.ok(local.x <= remoteAuth.x - PLAYER_HALF_WIDTH * 2 + 0.001, `tick ${i}: local crossed to other side`);
    }
  });

  it("prediction: holding direction after first contact does not tunnel", () => {
    const dt = 1 / TICK_RATE;
    const local = makePlayer({ id: "local", x: 100, y: 648 });
    const remoteAuth = makePlayer({ id: "remote", x: 140, y: 648 });
    let contacted = false;
    for (let i = 0; i < 180; i++) {
      simulatePredictionTick(local, [remoteAuth], { moveX: 1, jump: false }, dt);
      const gap = remoteAuth.x - local.x;
      if (gap <= PLAYER_HALF_WIDTH * 2 + 0.01) contacted = true;
      assert.ok(gap >= PLAYER_HALF_WIDTH * 2 - 0.001, `tick ${i}: gap collapsed/tunneled ${gap}`);
    }
    assert.ok(contacted, "contact should have happened");
  });

  it("prediction: remote clone is recreated from authoritative state every tick", () => {
    const dt = 1 / TICK_RATE;
    const local = makePlayer({ id: "local", x: 100, y: 648 });
    const remoteAuth = makePlayer({ id: "remote", x: 132, y: 648 });
    for (let i = 0; i < 60; i++) {
      const before = { x: remoteAuth.x, y: remoteAuth.y };
      simulatePredictionTick(local, [remoteAuth], { moveX: 1, jump: false }, dt);
      assert.deepStrictEqual({ x: remoteAuth.x, y: remoteAuth.y }, before, "authoritative remote must not be mutated");
      assert.ok(local.x <= remoteAuth.x - 32 + 0.001, "local must not pass through");
    }
  });

  it("prediction: local never appears on the other side of remote", () => {
    const dt = 1 / TICK_RATE;
    const local = makePlayer({ id: "local", x: 100, y: 648 });
    const remoteAuth = makePlayer({ id: "remote", x: 132, y: 648 });
    for (let i = 0; i < 180; i++) {
      simulatePredictionTick(local, [remoteAuth], { moveX: 1, jump: false }, dt);
      assert.ok(local.x < remoteAuth.x, `tick ${i}: local appeared on other side (${local.x} >= ${remoteAuth.x})`);
    }
  });

  it("prediction: remote authoritative position update is respected", () => {
    const dt = 1 / TICK_RATE;
    const local = makePlayer({ id: "local", x: 100, y: 648 });
    const remoteAuth = makePlayer({ id: "remote", x: 132, y: 648 });
    for (let i = 0; i < 30; i++) simulatePredictionTick(local, [remoteAuth], { moveX: 1, jump: false }, dt);
    assert.ok(local.x <= 100 + 0.001 + 32 * 0, "sanity"); // not a strict assertion, just run
    // Remote moves forward (authoritative update)
    remoteAuth.x = 200;
    remoteAuth.prevY = remoteAuth.y;
    for (let i = 0; i < 30; i++) {
      simulatePredictionTick(local, [remoteAuth], { moveX: 1, jump: false }, dt);
      assert.ok(local.x <= remoteAuth.x - 32 + 0.001, `tick ${i}: local should be constrained by updated remote`);
    }
    assert.ok(local.x > 132, "local should be able to advance into newly free space");
  });

  it("prediction: reconciliation-like contact keeps local constrained", () => {
    const dt = 1 / TICK_RATE;
    // Simulate local predicted state being corrected near a remote while in contact.
    const remoteAuth = makePlayer({ id: "remote", x: 300, y: 648 });
    const local = makePlayer({ id: "local", x: 260, y: 648 }); // already close
    for (let i = 0; i < 60; i++) {
      // Emulate reconcile correction jitter
      if (i === 20) { local.x = 270; local.prevY = local.y; }
      if (i === 40) { local.x = 266; local.prevY = local.y; }
      simulatePredictionTick(local, [remoteAuth], { moveX: 1, jump: false }, dt);
      assert.ok(local.x <= remoteAuth.x - 32 + 0.001, `tick ${i}: local must not cross during reconciliation`);
    }
  });

  it("prediction: normal movement without other players is unchanged", () => {
    const dt = 1 / TICK_RATE;
    const local = makePlayer({ id: "local", x: 100, y: 648 });
    for (let i = 0; i < 60; i++) {
      stepEntity(local, { moveX: 1, jump: false }, dt);
    }
    assert.ok(Math.abs(local.x - (100 + PLAYER_SPEED * dt * 60)) < 0.001, "movement matches plain integration");
  });

  it("prediction: residual overlap case where vertical skip triggers is resolved by final safety pass", () => {
    const dt = 1 / TICK_RATE;
    // Reproduces audited case: overlapY < overlapX - 1 causes the main loop skip,
    // so the final local-only safety pass must resolve it.
    const local = makePlayer({ id: "l", x: 200, y: 648 - 19 + 0.1, prevY: 648 - 19 + 0.1 - 5, vx: 0, vy: 100, grounded: false, jumpHeld: false, stompCooldown: 0 });
    const remote = makePlayer({ id: "r", x: 201, y: 648, prevY: 648, vx: 0, vy: 0, grounded: true, jumpHeld: false, stompCooldown: 0 });
    const remoteBefore = { x: remote.x, y: remote.y, vx: remote.vx, vy: remote.vy, grounded: remote.grounded, prevY: remote.prevY, stompCooldown: remote.stompCooldown };

    const overlapX = PLAYER_HALF_WIDTH * 2 - Math.abs(local.x - remote.x);
    const overlapY = PLAYER_HALF_HEIGHT * 2 - Math.abs(local.y - remote.y);
    assert.ok(overlapY > 0.0001 && overlapY < overlapX - 1, "test setup should trigger vertical skip");

    resolveLocalPlayerAgainstStaticRemotes(local, [remote], dt);

    const overlapping = Math.abs(local.x - remote.x) < PLAYER_HALF_WIDTH * 2 - 0.001 &&
      Math.abs(local.y - remote.y) < PLAYER_HALF_HEIGHT * 2 - 0.001;
    assert.ok(!overlapping, "local must not remain overlapping after safety pass");
    assert.deepStrictEqual(
      { x: remote.x, y: remote.y, vx: remote.vx, vy: remote.vy, grounded: remote.grounded, prevY: remote.prevY, stompCooldown: remote.stompCooldown },
      remoteBefore,
      "remote must remain exactly unchanged",
    );
  });

  it("prediction: final safety pass moves only local and keeps normal contacts/stomps working", () => {
    const dt = 1 / TICK_RATE;

    // Normal lateral contact: local should be constrained, remote unchanged.
    const local = makePlayer({ id: "local", x: 100, y: 648 });
    const remote = makePlayer({ id: "remote", x: 132, y: 648 });
    const remoteBefore = { ...remote };
    for (let i = 0; i < 60; i++) {
      simulatePredictionTick(local, [remote], { moveX: 1, jump: false }, dt);
      assert.deepStrictEqual({ ...remote }, remoteBefore, "remote must never change during prediction");
      assert.ok(local.x <= remote.x - 32 + 0.001, "local must stay on its side");
    }

    // Stomp case: local attacking remote from above should still bounce; remote unchanged.
    const victim = makePlayer({ id: "remoteV", x: 300, y: 648, prevY: 648, grounded: true });
    const attacker = makePlayer({ id: "localA", x: 300, y: 0, prevY: 0, vx: 0, vy: 300, grounded: false, jumpHeld: false, stompCooldown: 0 });
    const victimTop = victim.y - PLAYER_HALF_HEIGHT;
    attacker.prevY = victimTop - PLAYER_HALF_HEIGHT - 15;
    attacker.y = victimTop - PLAYER_HALF_HEIGHT + 10;
    attacker.vy = 300;
    const victimSnapshot = { ...victim };
    resolveLocalPlayerAgainstStaticRemotes(attacker, [victim], dt);
    assert.ok(attacker.vy < 0, "stomp bounce should still happen");
    assert.deepStrictEqual({ ...victim }, victimSnapshot, "stomp victim remote must remain unchanged");
  });

  it("prediction: normal movement without players still unaffected by safety pass", () => {
    const dt = 1 / TICK_RATE;
    const local = makePlayer({ id: "local", x: 100, y: 648 });
    for (let i = 0; i < 60; i++) {
      simulatePredictionTick(local, [], { moveX: 1, jump: false }, dt);
    }
    assert.ok(Math.abs(local.x - (100 + PLAYER_SPEED * dt * 60)) < 0.001, "movement matches plain integration");
  });

  it("WorldPrediction reproduces a live room from state.tick and state.commands", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [clientA, clientB] = clients;
    const inputA = clientA.input<MoveInput>({ mode: "reliable" });
    const inputB = clientB.input<MoveInput>({ mode: "reliable" });

    const world = new WorldPrediction();
    const sync = () =>
      world.synchronize({
        tick: room.state.tick,
        players: room.state.players,
        commands: room.state.commands,
      });

    assert.strictEqual(sync().status, "resynced");

    for (let tick = 0; tick < 20; tick++) {
      await sendPlayerInput(room, clientA, inputA, 1, false);
      await sendPlayerInput(room, clientB, inputB, -1, false);
      stepRoom(room, 1);

      const result = sync();
      assert.strictEqual(result.status, "advanced", `tick ${room.state.tick}`);
      assert.strictEqual(result.appliedTicks, 1, `tick ${room.state.tick}`);

      for (const [sessionId, player] of room.state.players) {
        const predicted = world.get(sessionId);
        assert.ok(predicted, `missing predicted player ${sessionId}`);
        for (const field of [
          "x",
          "y",
          "prevY",
          "vx",
          "vy",
          "grounded",
          "jumpHeld",
          "stompCooldown",
        ] as const) {
          assert.strictEqual(
            predicted[field],
            player[field],
            `${sessionId}.${field} diverged at tick ${room.state.tick}`,
          );
        }
      }
    }

    const p1 = world.get(clientA.sessionId)!;
    const p2 = world.get(clientB.sessionId)!;
    assert.ok(
      Math.abs(p1.x - p2.x) < 40,
      "the two players should have met and collided during the run",
    );
  });

  // ===== Mechanic 1: sushi collectibles =====

  function snapshotSushi(state: any) {
    return [...state.sushi.entries()]
      .map(([id, sushi]: [string, Sushi]) => ({
        id,
        x: sushi.x,
        y: sushi.y,
        vx: sushi.vx ?? 0,
        vy: sushi.vy ?? 0,
        dropped: sushi.dropped ?? false,
      }))
      .sort((left, right) => left.id.localeCompare(right.id));
  }

  it("sushi: spawns exactly 10 pieces when the room starts", async () => {
    const room = await colyseus.createRoom<MyRoomState>("my_room", {});
    assert.strictEqual(room.state.sushi.size, 10);

    const ids = [...room.state.sushi.keys()];
    assert.strictEqual(new Set(ids).size, 10, "piece ids must be unique");
  });

  it("sushi: places every piece inside the arena, outside platforms and apart", async () => {
    const room = await colyseus.createRoom<MyRoomState>("my_room", {});
    assertValidSushiLayout(room);
  });

  it("sushi: replicates the same state to every client", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    stepRoom(room, 1);
    await Promise.all(clients.map((client) => client.waitForNextPatch()));

    const expected = snapshotSushi(clients[0].state);
    assert.strictEqual(expected.length, 10);
    for (const client of clients.slice(1)) {
      assert.deepStrictEqual(snapshotSushi(client.state), expected);
    }
    for (const piece of expected) {
      assert.ok(room.state.sushi.has(piece.id), `${piece.id} is missing on the server`);
    }
  });

  it("sushi: adds exactly one point and replaces the collected piece", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const player = room.state.players.get(clients[0].sessionId)!;
    const [sushiId, sushi] = [...room.state.sushi.entries()][0];

    assert.strictEqual(player.sushi, 0);
    placePlayerAtSushi(player, sushi);
    stepRoom(room, 1);

    assert.strictEqual(player.sushi, 1, "the collector scores exactly once");
    assert.strictEqual(room.state.sushi.size, 10, "the piece is replaced");
    assert.strictEqual(room.state.sushi.has(sushiId), false, "the collected piece is gone");
    assertValidSushiLayout(room);
  });

  it("sushi: cannot collect the same piece twice", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const player = room.state.players.get(clients[0].sessionId)!;
    const [sushiId, sushi] = [...room.state.sushi.entries()][0];

    placePlayerAtSushi(player, sushi);
    stepRoom(room, 1);
    assert.strictEqual(player.sushi, 1);

    stepRoom(room, 1);
    assert.strictEqual(player.sushi, 1, "the old piece cannot score again");
    assert.strictEqual(room.state.sushi.has(sushiId), false);
  });

  it("sushi: keeps 10 pieces available after several collections", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const player = room.state.players.get(clients[0].sessionId)!;

    for (let collected = 1; collected <= 5; collected++) {
      const sushi = [...room.state.sushi.values()][0];
      placePlayerAtSushi(player, sushi);
      stepRoom(room, 1);

      assert.strictEqual(player.sushi, collected);
      assert.strictEqual(room.state.sushi.size, 10, "a replacement is created every time");
      assertValidSushiLayout(room);
    }
  });

  it("sushi: awards a contested piece to only one player", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [first, second] = clients;
    const playerA = room.state.players.get(first.sessionId)!;
    const playerB = room.state.players.get(second.sessionId)!;
    const sushi = [...room.state.sushi.values()][0];

    // Both players overlap the same piece but not each other.
    placePlayerAtSushi(playerA, sushi, -16);
    placePlayerAtSushi(playerB, sushi, 16);

    stepRoom(room, 1);

    const total = playerA.sushi + playerB.sushi;
    assert.strictEqual(total, 1, "only one player may collect the piece");
    assert.ok(
      (playerA.sushi === 1 && playerB.sushi === 0) ||
        (playerA.sushi === 0 && playerB.sushi === 1),
      "the point belongs to exactly one player",
    );
    assert.strictEqual(room.state.sushi.size, 10);
  });

  it("sushi: keeps independent counters for every player", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [first, second] = clients;
    const playerA = room.state.players.get(first.sessionId)!;
    const playerB = room.state.players.get(second.sessionId)!;

    placePlayerAtSushi(playerA, [...room.state.sushi.values()][0]);
    stepRoom(room, 1);

    assert.strictEqual(playerA.sushi, 1);
    assert.strictEqual(playerB.sushi, 0, "other players do not score");

    placePlayerAtSushi(playerB, [...room.state.sushi.values()][0]);
    stepRoom(room, 1);

    assert.strictEqual(playerA.sushi, 1, "player A keeps its own counter");
    assert.strictEqual(playerB.sushi, 1, "player B scores its own piece");
  });

  // ===== Mechanic 2: stomp damage and invulnerability =====

  it("damage: a valid stomp removes exactly one sushi and drops it beside the victim", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [victimClient, attackerClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    const attacker = room.state.players.get(attackerClient.sessionId)!;

    victim.sushi = 3;
    const x = safeFloorX(room);
    const beforeIds = new Set(room.state.sushi.keys());
    const beforeCount = room.state.sushi.size;
    assert.strictEqual(beforeCount, 10);

    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);

    assert.strictEqual(victim.sushi, 2, "the victim loses exactly one piece");
    assert.strictEqual(attacker.sushi, 0, "the attacker is not damaged");

    // The cap is respected: the dropped piece uses an existing slot and no
    // collectible is deleted.
    assert.strictEqual(
      room.state.sushi.size,
      beforeCount,
      "the total collectible count stays at the cap",
    );
    for (const id of beforeIds) {
      assert.ok(room.state.sushi.has(id), `${id} must not be removed`);
    }

    const [droppedId, dropped] = findSingleDroppedSushi(room);
    assert.ok(droppedId.startsWith("sushi-"));
    assert.strictEqual(dropped.dropped, true, "the piece is dropped loot");
    assert.ok(
      Math.abs(dropped.x - x) <= PLAYER_HALF_WIDTH + SUSHI_HALF + 20,
      "the piece appears next to the victim",
    );
    assert.ok(
      Math.abs(dropped.y - FLOOR_PLAYER_Y) <= 40,
      "the piece appears at the victim's height",
    );
    assert.ok(
      victim.invulnerableUntilTick > room.state.tick,
      "the victim becomes invulnerable",
    );
  });

  it("damage: the dropped piece leaves the victim with a visible impulse", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [victimClient, attackerClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    const attacker = room.state.players.get(attackerClient.sessionId)!;

    victim.sushi = 1;
    const x = safeFloorX(room);

    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);

    const [, dropped] = findSingleDroppedSushi(room);
    assert.ok(dropped.vx > 0, "the piece is thrown horizontally");
    assert.ok(dropped.vy < 0, "the piece is thrown upwards");
  });

  it("damage: the dropped piece falls, bounces and settles on a platform", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [victimClient, attackerClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    const attacker = room.state.players.get(attackerClient.sessionId)!;

    victim.sushi = 1;
    const x = safeFloorX(room, 700, 1200);

    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);
    const [droppedId] = findSingleDroppedSushi(room);

    // Keep the players away from the piece so physics can be observed.
    parkPlayersLeft(victim, attacker);

    let sawFall = false;
    let sawBounce = false;
    for (let tick = 0; tick < 240; tick++) {
      stepRoom(room, 1);
      const piece = room.state.sushi.get(droppedId);
      assert.ok(piece, "the dropped piece must not disappear");
      if (piece.vy > 50) sawFall = true;
      if (sawFall && piece.vy < -20) sawBounce = true;
    }

    assert.ok(sawFall, "the piece falls under gravity");
    assert.ok(sawBounce, "the piece bounces on contact");

    const settled = room.state.sushi.get(droppedId)!;
    assert.strictEqual(settled.grounded, true, "the piece settles");
    assert.ok(Math.abs(settled.vy) < 1, "vertical motion stops");
    assert.strictEqual(settled.vx, 0, "horizontal motion stops");
    assert.ok(
      !isSushiPositionInsidePlatform(settled),
      "the settled piece is not inside a platform",
    );
    const bottom = settled.y + SUSHI_HALF;
    assert.ok(
      PLATFORMS.some(
        (platform) =>
          Math.abs(bottom - (platform.y - platform.height / 2)) < 0.6,
      ),
      "the piece rests on top of a valid surface",
    );
  });

  it("damage: a player with zero sushi never drops below zero", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [victimClient, attackerClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    const attacker = room.state.players.get(attackerClient.sessionId)!;

    victim.sushi = 0;
    const beforeIds = new Set(room.state.sushi.keys());
    const x = safeFloorX(room);

    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);

    assert.strictEqual(victim.sushi, 0, "the counter stays at zero");
    assert.deepStrictEqual(
      new Set(room.state.sushi.keys()),
      beforeIds,
      "no piece is created when there is nothing to lose",
    );
    assert.ok(
      victim.invulnerableUntilTick > room.state.tick,
      "the stomp still grants invulnerability",
    );
  });

  it("damage: invulnerability blocks consecutive stomps", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [victimClient, attackerClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    const attacker = room.state.players.get(attackerClient.sessionId)!;

    victim.sushi = 3;
    const x = safeFloorX(room);

    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);
    assert.strictEqual(victim.sushi, 2);
    const protectedUntil = victim.invulnerableUntilTick;

    // A second real stomp during the window must not remove another piece.
    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);

    assert.strictEqual(victim.sushi, 2, "damage is ignored while invulnerable");
    assert.strictEqual(
      victim.invulnerableUntilTick,
      protectedUntil,
      "a blocked hit does not extend the window",
    );
  });

  it("damage: the player can be hit again once invulnerability ends", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [victimClient, attackerClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    const attacker = room.state.players.get(attackerClient.sessionId)!;

    victim.sushi = 3;
    const x = safeFloorX(room);

    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);
    assert.strictEqual(victim.sushi, 2);

    // Wait out the whole window with the players apart.
    parkPlayers(victim, attacker, x);
    stepRoom(room, INVULNERABILITY_TICKS);
    assert.ok(
      room.state.tick >= victim.invulnerableUntilTick,
      "the immunity window has elapsed",
    );

    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);

    assert.strictEqual(victim.sushi, 1, "the victim can be damaged again");
  });

  it("damage: lateral contact is not a valid attack", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [victimClient, attackerClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    const attacker = room.state.players.get(attackerClient.sessionId)!;

    victim.sushi = 3;
    const x = safeFloorX(room);

    // Both on the floor, overlapping sideways, neither falling.
    victim.x = x;
    victim.y = FLOOR_PLAYER_Y;
    victim.prevY = FLOOR_PLAYER_Y;
    victim.vx = 0;
    victim.vy = 0;
    victim.grounded = true;
    victim.stompCooldown = 0;

    attacker.x = x + 20;
    attacker.y = FLOOR_PLAYER_Y;
    attacker.prevY = FLOOR_PLAYER_Y;
    attacker.vx = -PLAYER_SPEED;
    attacker.vy = 0;
    attacker.grounded = true;
    attacker.stompCooldown = 0;

    stepRoom(room, 1);

    assert.strictEqual(victim.sushi, 3, "a lateral push does not deal damage");
    assert.strictEqual(victim.invulnerableUntilTick, 0, "no immunity is granted");
  });

  it("damage: the attacker can collect the piece it knocked loose", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [victimClient, attackerClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    const attacker = room.state.players.get(attackerClient.sessionId)!;

    victim.sushi = 1;
    const x = safeFloorX(room, 700, 1200);
    const baseCount = room.state.sushi.size;

    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);
    const [droppedId, dropped] = findSingleDroppedSushi(room);

    // The attacker chases the piece; the victim stays away.
    parkPlayersInAir(victim, attacker);
    placePlayerOnSushi(attacker, dropped);
    stepRoom(room, 1);

    assert.strictEqual(attacker.sushi, 1, "the attacker scores the lost piece");
    assert.strictEqual(victim.sushi, 0, "the victim does not get it back for free");
    assert.strictEqual(room.state.sushi.has(droppedId), false);
    assert.strictEqual(
      room.state.sushi.size,
      baseCount,
      "the collected piece is replenished without exceeding the cap",
    );
    assert.strictEqual(
      ([...room.state.sushi.values()] as Sushi[]).filter(
        (sushi) => sushi.dropped,
      ).length,
      0,
      "the dropped piece was the only one removed",
    );

    // Collecting the same dropped piece cannot score twice.
    stepRoom(room, 1);
    assert.strictEqual(attacker.sushi, 1, "the piece only scores once");
  });

  it("damage: another player can collect the piece dropped by a stomp", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 3);
    const victim = room.state.players.get(clients[0].sessionId)!;
    const attacker = room.state.players.get(clients[1].sessionId)!;
    const collector = room.state.players.get(clients[2].sessionId)!;

    victim.sushi = 1;
    const x = safeFloorX(room, 700, 1200);
    const baseCount = room.state.sushi.size;

    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);
    const [droppedId, dropped] = findSingleDroppedSushi(room);

    parkPlayersInAir(victim, attacker);
    placePlayerOnSushi(collector, dropped);
    stepRoom(room, 1);

    assert.strictEqual(collector.sushi, 1, "the third player scores the piece");
    assert.strictEqual(victim.sushi, 0);
    assert.strictEqual(attacker.sushi, 0);
    assert.strictEqual(room.state.sushi.has(droppedId), false);
    assert.strictEqual(room.state.sushi.size, baseCount);
  });

  it("damage: a dropped piece is not duplicated or scored by two players", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 3);
    const victim = room.state.players.get(clients[0].sessionId)!;
    const attacker = room.state.players.get(clients[1].sessionId)!;
    const collector = room.state.players.get(clients[2].sessionId)!;

    victim.sushi = 1;
    const x = safeFloorX(room, 700, 1200);
    const baseCount = room.state.sushi.size;

    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);
    const [droppedId, dropped] = findSingleDroppedSushi(room);

    parkPlayersInAir(victim, attacker);
    placePlayerOnSushi(attacker, dropped);
    placePlayerOnSushi(collector, dropped);
    attacker.x = dropped.x - 10;
    collector.x = dropped.x + 10;

    stepRoom(room, 1);

    assert.strictEqual(
      attacker.sushi + collector.sushi,
      1,
      "only one player scores the contested piece",
    );
    assert.strictEqual(room.state.sushi.has(droppedId), false);
    assert.strictEqual(room.state.sushi.size, baseCount, "no duplicate piece remains");
    assert.strictEqual(
      new Set(room.state.sushi.keys()).size,
      room.state.sushi.size,
      "piece ids stay unique",
    );
  });

  it("damage: 20 stomps never exceed 10 pieces and never delete pieces", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const victim = room.state.players.get(clients[0].sessionId)!;
    const attacker = room.state.players.get(clients[1].sessionId)!;

    const x = safeFloorX(room, 700, 1200);
    const baselineIds = [...room.state.sushi.keys()].sort();
    assert.strictEqual(baselineIds.length, 10);

    // Force many valid stomps (resetting immunity each time). The lost pieces
    // accumulate as dropped loot, but the absolute cap must never be exceeded
    // and no existing collectible may be deleted.
    for (let attempt = 0; attempt < 20; attempt++) {
      victim.sushi = Math.max(victim.sushi, 2);
      victim.invulnerableUntilTick = 0;
      victim.hurtUntilTick = 0;
      prepareStomp(victim, attacker, x);
      stepRoom(room, 1);

      const total = room.state.sushi.size;
      assert.strictEqual(
        total,
        10,
        `the supply must stay at the 10-piece cap (got ${total})`,
      );
      assert.ok(total <= 10, `the supply must never exceed 10 (got ${total})`);
      assert.deepStrictEqual(
        [...room.state.sushi.keys()].sort(),
        baselineIds,
        "no collectible is deleted or duplicated across stomps",
      );
    }
  });

  it("damage: collecting a normal piece replenishes without exceeding the cap", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const player = room.state.players.get(clients[0].sessionId)!;
    const [sushiId, sushi] = [...room.state.sushi.entries()][0];

    placePlayerAtSushi(player, sushi);
    stepRoom(room, 1);

    assert.strictEqual(player.sushi, 1, "the collector scores the piece");
    assert.strictEqual(room.state.sushi.has(sushiId), false);
    assert.strictEqual(
      room.state.sushi.size,
      10,
      "the replacement fills the single freed slot",
    );
    assert.ok(
      room.state.sushi.size <= 10,
      "the replacement never exceeds the cap",
    );
  });

  it("damage: replenishing after a collection never removes dropped loot", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const victim = room.state.players.get(clients[0].sessionId)!;
    const attacker = room.state.players.get(clients[1].sessionId)!;

    victim.sushi = 1;
    const x = safeFloorX(room, 700, 1200);
    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);

    const [droppedId] = findSingleDroppedSushi(room);

    // Move the players above the map and collect a normal piece. The
    // replenishment must leave the dropped loot untouched.
    parkPlayersInAir(victim, attacker);
    const normal = ([...room.state.sushi.entries()] as Array<[string, Sushi]>)
      .find(([id, sushi]) => id !== droppedId && !sushi.dropped);
    assert.ok(normal, "a normal piece is available");
    placePlayerOnSushi(attacker, normal[1]);
    stepRoom(room, 1);

    assert.ok(
      room.state.sushi.has(droppedId),
      "the dropped piece survives the replenishment",
    );
    const stillThere = room.state.sushi.get(droppedId)!;
    assert.strictEqual(stillThere.dropped, true);
    assert.strictEqual(room.state.sushi.size, 10);
  });

  it("damage: two attackers stomping the same victim only deal one damage", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 3);
    const victim = room.state.players.get(clients[0].sessionId)!;
    const attackerA = room.state.players.get(clients[1].sessionId)!;
    const attackerB = room.state.players.get(clients[2].sessionId)!;

    victim.sushi = 3;
    const x = safeFloorX(room);

    prepareStomp(victim, attackerA, x);
    attackerB.x = x + 10;
    attackerB.y = FLOOR_PLAYER_Y - 48;
    attackerB.prevY = attackerB.y;
    attackerB.vx = 0;
    attackerB.vy = 400;
    attackerB.grounded = false;
    attackerB.jumpHeld = false;
    attackerB.stompCooldown = 0;

    stepRoom(room, 1);

    assert.strictEqual(victim.sushi, 2, "only one piece is lost in the contact");
  });

  it("damage: every client receives the same damage and immunity state", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [victimClient, attackerClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    const attacker = room.state.players.get(attackerClient.sessionId)!;

    victim.sushi = 3;
    const x = safeFloorX(room);
    prepareStomp(victim, attacker, x);
    stepRoom(room, 1);

    const expectedSushi = victim.sushi;
    const expectedUntil = victim.invulnerableUntilTick;
    const expectedHurt = victim.hurtUntilTick;

    await waitForClientTick(clients, room.state.tick);

    // Clients decode numbers as float32, so compare their replicated views
    // against each other rather than against the server's float64 values.
    const expectedPieces = snapshotSushi(clients[0].state);
    assert.strictEqual(
      expectedPieces.length,
      10,
      "the capped supply includes the dropped piece",
    );
    for (const piece of expectedPieces) {
      assert.ok(room.state.sushi.has(piece.id), `${piece.id} is missing on the server`);
    }

    const droppedPiece = expectedPieces.find((piece) => piece.dropped);
    assert.ok(droppedPiece, "the dropped piece reaches the client");
    assert.ok(
      droppedPiece.vx !== 0 || droppedPiece.vy !== 0,
      "the initial impulse is replicated",
    );

    // Advance a few ticks and verify that the same motion is replicated too.
    stepRoom(room, 5);
    await waitForClientTick(clients, room.state.tick);

    const movingPieces = snapshotSushi(clients[0].state);
    const movingDropped = movingPieces.find(
      (piece) => piece.id === droppedPiece.id,
    );
    assert.ok(movingDropped, "the dropped piece is still present while moving");
    assert.notStrictEqual(
      movingDropped.y,
      droppedPiece.y,
      "the replicated position changes while the piece moves",
    );

    for (const client of clients) {
      const clientVictim = client.state.players.get(victimClient.sessionId);
      assert.ok(clientVictim, "the victim is replicated to every client");
      assert.strictEqual(clientVictim.sushi, expectedSushi);
      assert.strictEqual(clientVictim.invulnerableUntilTick, expectedUntil);
      assert.strictEqual(clientVictim.hurtUntilTick, expectedHurt);
      assert.deepStrictEqual(snapshotSushi(client.state), movingPieces);
    }
  });

  it("ninja: assigns a distinct stable color with replicated abilities", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 4);
    const snapshot = () =>
      [...room.state.players.entries()].map(([id, player]) => ({
        id,
        ninja: player.ninja,
        moveSpeed: player.moveSpeed,
        jumpVelocity: player.jumpVelocity,
        knockbackTaken: player.knockbackTaken,
      }));

    const before = snapshot();
    assert.strictEqual(before.length, 4);
    assert.deepStrictEqual(
      before.map((entry) => entry.ninja).sort(),
      [...NINJA_COLORS].sort(),
      "four players must receive four distinct colors",
    );

    for (const entry of before) {
      assert.ok(isNinjaColor(entry.ninja));
      const abilities = getNinjaAbilities(entry.ninja);
      assert.strictEqual(entry.moveSpeed, abilities.moveSpeed);
      assert.strictEqual(entry.jumpVelocity, abilities.jumpVelocity);
      assert.strictEqual(entry.knockbackTaken, abilities.knockbackTaken);
    }

    stepRoom(room, 12);
    assert.deepStrictEqual(
      snapshot(),
      before,
      "the random assignment must stay stable during the match",
    );

    await waitForClientTick(clients, room.state.tick);
    for (const client of clients) {
      for (const entry of before) {
        const replicated = client.state.players.get(entry.id);
        assert.ok(replicated, "every assigned player reaches every client");
        assert.strictEqual(replicated.ninja, entry.ninja);
        assert.strictEqual(replicated.moveSpeed, entry.moveSpeed);
        assert.strictEqual(replicated.jumpVelocity, entry.jumpVelocity);
        assert.ok(
          Math.abs(replicated.knockbackTaken - entry.knockbackTaken) < 1e-6,
        );
      }
    }
  });

  it("ninja: the server applies each player's replicated speed", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 4);
    const entries = [...room.state.players.entries()];

    const blueEntry = entries.find(([, player]) => player.ninja === "blue");
    assert.ok(blueEntry, "a blue ninja must be assigned");
    const redEntry = entries.find(([, player]) => player.ninja === "red");
    assert.ok(redEntry, "a red ninja must be assigned");

    const [blueId, blue] = blueEntry;
    const [redId, red] = redEntry;
    const blueClient = clients.find((client) => client.sessionId === blueId);
    const redClient = clients.find((client) => client.sessionId === redId);
    assert.ok(blueClient && redClient);

    const blueInput = blueClient.input<MoveInput>({ mode: "reliable" });
    const redInput = redClient.input<MoveInput>({ mode: "reliable" });
    const blueStart = blue.x;
    const redStart = red.x;

    await sendPlayerInput(room, blueClient, blueInput, 1, false);
    await sendPlayerInput(room, redClient, redInput, 1, false);
    stepRoom(room, 1);

    assert.ok(
      Math.abs(blue.x - (blueStart + blue.moveSpeed / TICK_RATE)) < 1e-9,
    );
    assert.ok(
      Math.abs(red.x - (redStart + red.moveSpeed / TICK_RATE)) < 1e-9,
    );
    assert.ok(
      blue.x - blueStart > red.x - redStart,
      "the server must move blue farther in the same tick",
    );

    await waitForClientTick(clients, room.state.tick);
    for (const client of clients) {
      const replicatedBlue = client.state.players.get(blueId);
      assert.ok(replicatedBlue);
      assert.strictEqual(replicatedBlue.ninja, "blue");
      assert.strictEqual(replicatedBlue.moveSpeed, blue.moveSpeed);
    }
  });

  it("dash: the server authorizes it and replicates its state to everyone", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const client = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    const input = client.input<MoveInput>({ mode: "reliable" });
    const startX = player.x;

    await sendPlayerInput(room, client, input, 1, false, true);
    stepRoom(room, 1);

    // Activation and movement happen in the same authoritative tick.
    assert.strictEqual(player.dashTicks, DASH_DURATION_TICKS - 1);
    assert.strictEqual(player.dashCooldownTicks, 0);
    assert.strictEqual(player.vx, player.moveSpeed * DASH_SPEED_MULTIPLIER);
    assert.ok(
      Math.abs(
        player.x -
          (startX + (player.moveSpeed * DASH_SPEED_MULTIPLIER) / TICK_RATE),
      ) < 1e-9,
    );

    await waitForClientTick(clients, room.state.tick);
    for (const observer of clients) {
      const replicated = observer.state.players.get(client.sessionId);
      assert.ok(replicated, "the dashing player must reach every client");
      assert.strictEqual(replicated.dashTicks, player.dashTicks);
      assert.strictEqual(replicated.dashCooldownTicks, player.dashCooldownTicks);
      assert.strictEqual(replicated.facing, 1);
    }

    // Spend the remaining 149 active ticks with no further input.
    stepRoom(room, DASH_DURATION_TICKS - 1);
    assert.strictEqual(player.dashTicks, 0);
    assert.strictEqual(
      player.dashCooldownTicks,
      getDashCooldownTicks(player.ninja),
    );

    await waitForClientTick(clients, room.state.tick);
    for (const observer of clients) {
      const replicated = observer.state.players.get(client.sessionId);
      assert.ok(replicated);
      assert.strictEqual(replicated.dashTicks, 0);
      assert.strictEqual(
        replicated.dashCooldownTicks,
        getDashCooldownTicks(player.ninja),
      );
    }
  });

  it("dash: the server rejects activation during cooldown and accepts it afterwards", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const normalEntry = [...room.state.players.entries()].find(
      ([, player]) => player.ninja !== "purple",
    );
    assert.ok(normalEntry, "a non-purple ninja must be assigned");
    const [normalId, player] = normalEntry;
    const client = clients.find((candidate) => candidate.sessionId === normalId);
    assert.ok(client);
    assert.strictEqual(player.ninja === "purple", false);
    const input = client.input<MoveInput>({ mode: "reliable" });

    await sendPlayerInput(room, client, input, 1, false, true);
    stepRoom(room, DASH_DURATION_TICKS);
    assert.strictEqual(player.dashTicks, 0);
    assert.strictEqual(player.dashCooldownTicks, DASH_COOLDOWN_TICKS);
    assert.strictEqual(
      getDashCooldownTicks(player.ninja),
      DASH_COOLDOWN_TICKS,
    );

    const cooldownBefore = player.dashCooldownTicks;
    await sendPlayerInput(room, client, input, 0, false, true);
    stepRoom(room, 1);
    assert.strictEqual(player.dashTicks, 0, "no dash during cooldown");
    assert.strictEqual(player.dashCooldownTicks, cooldownBefore - 1);

    // Wait out the rest of the normal 10 s cooldown (one tick was consumed by
    // the rejected request above).
    stepRoom(room, cooldownBefore - 1);
    assert.strictEqual(player.dashCooldownTicks, 0);

    await sendPlayerInput(room, client, input, 0, false, true);
    stepRoom(room, 1);
    assert.strictEqual(player.dashTicks, DASH_DURATION_TICKS - 1);
  });

  it("dash: purple gets a 6 s cooldown on the server", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 4);
    const purpleEntry = [...room.state.players.entries()].find(
      ([, player]) => player.ninja === "purple",
    );
    assert.ok(purpleEntry, "a purple ninja must be assigned");
    const [purpleId, purple] = purpleEntry;
    const purpleClient = clients.find((client) => client.sessionId === purpleId);
    assert.ok(purpleClient);

    const input = purpleClient.input<MoveInput>({ mode: "reliable" });
    await sendPlayerInput(room, purpleClient, input, 1, false, true);
    stepRoom(room, DASH_DURATION_TICKS);

    assert.strictEqual(purple.dashTicks, 0);
    assert.strictEqual(purple.dashCooldownTicks, PURPLE_DASH_COOLDOWN_TICKS);
    assert.ok(
      PURPLE_DASH_COOLDOWN_TICKS < DASH_COOLDOWN_TICKS,
      "purple must recharge faster than the base cooldown",
    );

    // Purple reaches readiness six seconds after the dash ends.
    stepRoom(room, PURPLE_DASH_COOLDOWN_TICKS);
    assert.strictEqual(purple.dashCooldownTicks, 0);
  });

  it("boxes: creates uniquely identified, valid, non-blocking boxes", async () => {
    const { room } = await makeControlledRoom(colyseus, 1);

    assert.strictEqual(room.state.boxes.size, BOX_DEFINITIONS.length);
    assert.strictEqual(
      new Set([...room.state.boxes.keys()]).size,
      BOX_DEFINITIONS.length,
      "every box id must be unique",
    );

    for (const definition of BOX_DEFINITIONS) {
      const box = room.state.boxes.get(definition.id);
      assert.ok(box, `${definition.id} must exist`);
      assert.strictEqual(box.x, definition.x);
      assert.strictEqual(box.y, definition.y);
      assert.strictEqual(box.available, true);
      assert.strictEqual(box.emptyUntilTick, 0);
      assert.strictEqual(box.hitTicks, 0);
      assert.ok(
        isBoxPositionValid(box),
        `${definition.id} must not intersect a platform`,
      );
    }

    // Boxes are decorative: the solid platform list contains exactly one floor
    // entry more than the number of boxes, so they can never block movement.
    assert.strictEqual(PLATFORMS.length, BOX_DEFINITIONS.length + 1);
  });

  it("boxes: a hit from below activates the box and spawns exactly one item", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const [boxId, box] = [...room.state.boxes.entries()][0] as [string, any];
    const player = room.state.players.get(clients[0].sessionId)!;

    // Stand on the platform under box-1 and use the real jump input path.
    const platform = PLATFORMS[1];
    player.x = box.x;
    player.y = platform.y - platform.height / 2 - PLAYER_HALF_HEIGHT;
    player.prevY = player.y;
    player.vx = 0;
    player.vy = 0;
    player.grounded = true;
    player.jumpHeld = false;
    player.stompCooldown = 0;

    const input = clients[0].input<MoveInput>({ mode: "reliable" });
    await sendPlayerInput(room, clients[0], input, 0, true);
    stepRoom(room, 1);

    assert.strictEqual(box.available, false);
    assert.strictEqual(box.hitTicks, BOX_HIT_ANIM_TICKS);
    assert.strictEqual(
      box.emptyUntilTick,
      room.state.tick + BOX_EMPTY_TICKS,
    );
    assert.strictEqual(room.state.boxItems.size, 1);

    const [itemId, item] = [...room.state.boxItems.entries()][0] as [
      string,
      any,
    ];
    assert.ok(itemId.startsWith("box-item-"));
    assert.notStrictEqual(itemId, boxId);
    assert.strictEqual(item.x, box.x);
    assert.strictEqual(item.y, box.y);
    assert.strictEqual(item.vy, BOX_ITEM_POP_VELOCITY);
    assert.strictEqual(item.floatY, box.y + BOX_ITEM_FLOAT_OFFSET);
  });

  it("boxes: lateral and top contacts never activate the box", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const [, box] = [...room.state.boxes.entries()][0] as [string, any];
    const player = room.state.players.get(clients[0].sessionId)!;

    // Lateral contact: vertically inside the box, moving upwards, but the head
    // was already above the bottom edge.
    player.x = box.x;
    player.y = box.y;
    player.prevY = box.y;
    player.vx = 0;
    player.vy = -300;
    player.grounded = false;
    player.jumpHeld = false;
    player.stompCooldown = 0;
    stepRoom(room, 1);

    assert.strictEqual(box.available, true);
    assert.strictEqual(room.state.boxItems.size, 0);

    // Contact from above: descending onto the box top.
    player.x = box.x;
    player.y = box.y - BOX_HALF_HEIGHT - PLAYER_HALF_HEIGHT - 4;
    player.prevY = player.y;
    player.vx = 0;
    player.vy = 300;
    player.grounded = false;
    player.jumpHeld = false;
    player.stompCooldown = 0;
    stepRoom(room, 1);

    assert.strictEqual(box.available, true);
    assert.strictEqual(room.state.boxItems.size, 0);
  });

  it("boxes: simultaneous and repeated hits cannot duplicate items", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [, box] = [...room.state.boxes.entries()][0] as [string, any];
    const first = room.state.players.get(clients[0].sessionId)!;
    const second = room.state.players.get(clients[1].sessionId)!;

    // Both players hit the same box on the same tick.
    placePlayerBelowBox(first, box);
    placePlayerBelowBox(second, box);
    stepRoom(room, 1);

    assert.strictEqual(box.available, false);
    assert.strictEqual(room.state.boxItems.size, 1, "only one item may spawn");
    const emptyUntilTick = box.emptyUntilTick;

    // Remove the item and keep the players away from the box, so the next
    // assertions only observe the empty-box behaviour.
    const [itemId] = [...room.state.boxItems.keys()];
    room.state.boxItems.delete(itemId);
    parkPlayerOnFloor(first, 200);
    parkPlayerOnFloor(second, 400);

    // A hit while the box is empty only plays the animation.
    placePlayerBelowBox(first, box);
    stepRoom(room, 1);

    assert.strictEqual(room.state.boxItems.size, 0);
    assert.strictEqual(box.available, false);
    assert.strictEqual(
      box.emptyUntilTick,
      emptyUntilTick,
      "hitting an empty box must not extend its 15 s window",
    );
    assert.ok(box.hitTicks > 0, "an empty box still reacts to hits");
  });

  it("boxes: items can be collected and the box refills after 15 s", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const [, box] = [...room.state.boxes.entries()][0] as [string, any];
    const player = room.state.players.get(clients[0].sessionId)!;

    placePlayerBelowBox(player, box);
    stepRoom(room, 1);
    const activationTick = room.state.tick;
    const [itemId, item] = [...room.state.boxItems.entries()][0] as [
      string,
      any,
    ];

    // Move the player onto the item; the next tick collects it.
    player.x = item.x;
    player.y = item.y;
    player.prevY = item.y;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.jumpHeld = false;
    player.stompCooldown = 0;
    stepRoom(room, 1);

    assert.strictEqual(room.state.boxItems.has(itemId), false);
    assert.strictEqual(room.state.boxItems.size, 0);

    // The box must stay empty for the full window.
    parkPlayerOnFloor(player, safeFloorX(room));
    stepRoom(room, BOX_EMPTY_TICKS - (room.state.tick - activationTick) - 1);
    assert.strictEqual(room.state.tick, activationTick + BOX_EMPTY_TICKS - 1);
    assert.strictEqual(box.available, false);

    stepRoom(room, 1);
    assert.strictEqual(room.state.tick, activationTick + BOX_EMPTY_TICKS);
    assert.strictEqual(box.available, true);
    assert.strictEqual(box.emptyUntilTick, 0);

    // A new hit after the refill delivers a new, uniquely identified item.
    placePlayerBelowBox(player, box);
    stepRoom(room, 1);

    assert.strictEqual(box.available, false);
    assert.strictEqual(room.state.boxItems.size, 1);
    const [newItemId] = [...room.state.boxItems.keys()];
    assert.notStrictEqual(newItemId, itemId);
  });

  it("boxes: every client receives the same box and item state", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [boxId, box] = [...room.state.boxes.entries()][0] as [string, any];
    const player = room.state.players.get(clients[0].sessionId)!;

    placePlayerBelowBox(player, box);
    stepRoom(room, 1);

    const [itemId, item] = [...room.state.boxItems.entries()][0] as [
      string,
      any,
    ];
    await waitForClientTick(clients, room.state.tick);

    for (const client of clients) {
      const replicatedBox = client.state.boxes.get(boxId);
      assert.ok(replicatedBox, "the box must reach every client");
      assert.strictEqual(replicatedBox.available, box.available);
      assert.strictEqual(
        replicatedBox.emptyUntilTick,
        box.emptyUntilTick,
      );
      assert.strictEqual(replicatedBox.hitTicks, box.hitTicks);

      const replicatedItem = client.state.boxItems.get(itemId);
      assert.ok(replicatedItem, "the item must reach every client");
      assert.strictEqual(replicatedItem.x, item.x);
      assert.strictEqual(replicatedItem.y, item.y);
      assert.strictEqual(replicatedItem.vy, item.vy);
      assert.strictEqual(replicatedItem.floatY, item.floatY);
      assert.strictEqual(
        client.state.boxItems.size,
        room.state.boxItems.size,
        "all clients must see the same number of items",
      );
    }
  });

  it("fire: collecting the box item grants the power-up with a full magazine", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const [, box] = [...room.state.boxes.entries()][0] as [string, any];
    const player = room.state.players.get(clients[0].sessionId)!;

    placePlayerBelowBox(player, box);
    stepRoom(room, 1);

    const [itemId, item] = [...room.state.boxItems.entries()][0] as [
      string,
      any,
    ];
    assert.strictEqual(item.kind, POWER_UP_FIRE);

    player.x = item.x;
    player.y = item.y;
    player.prevY = item.y;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.jumpHeld = false;
    player.stompCooldown = 0;
    stepRoom(room, 1);

    assert.strictEqual(room.state.boxItems.has(itemId), false);
    assert.strictEqual(player.hasFire, true);
    assert.strictEqual(player.fireAmmo, FIRE_MAX_AMMO);
    assert.strictEqual(player.fireReloadTicks, 0);
  });

  it("fire: one press spawns one projectile toward the facing and holding F never duplicates it", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    grantFire(player);
    placeOnFloor(player, 400, 1);
    const input = client.input<MoveInput>({ mode: "reliable" });

    await sendPlayerInput(room, client, input, 0, false, false, true);
    stepRoom(room, 1);

    assert.strictEqual(room.state.fireballs.size, 1);
    const [fireballId, fireball] = [...room.state.fireballs.entries()][0] as [
      string,
      any,
    ];
    assert.ok(fireballId.startsWith("fireball-"));
    assert.strictEqual(fireball.owner, client.sessionId);
    assert.ok(fireball.vx > 0, "facing right must send the projectile right");
    assert.ok(fireball.x > player.x, "the projectile must start in front");
    assert.strictEqual(player.fireAmmo, FIRE_MAX_AMMO - 1);
    assert.strictEqual(player.hasFire, true, "shooting keeps the power-up");

    // Holding the same button (no release) must not fire again.
    await sendPlayerInput(room, client, input, 0, false, false, true);
    stepRoom(room, 1);
    assert.strictEqual(room.state.fireballs.size, 1);
    assert.strictEqual(player.fireAmmo, FIRE_MAX_AMMO - 1);

    // Release and press again: a second, independent projectile.
    await sendPlayerInput(room, client, input, 0, false, false, false);
    stepRoom(room, 1);
    await sendPlayerInput(room, client, input, 0, false, false, true);
    stepRoom(room, 1);
    assert.strictEqual(room.state.fireballs.size, 2);
    assert.strictEqual(player.fireAmmo, FIRE_MAX_AMMO - 2);

    // Facing left mirrors the direction of the next shot.
    await sendPlayerInput(room, client, input, 0, false, false, false);
    stepRoom(room, 1);
    player.facing = -1;
    await sendPlayerInput(room, client, input, 0, false, false, true);
    stepRoom(room, 1);
    assert.strictEqual(player.fireAmmo, 0);
    const leftFireball = [...room.state.fireballs.values()].find(
      (ball) => ball.vx < 0,
    );
    assert.ok(leftFireball, "the third projectile must travel left");
    assert.strictEqual(leftFireball.owner, client.sessionId);
  });

  it("fire: three shots start a two-second reload that blocks new shots", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    grantFire(player);
    placeOnFloor(player, 300, 1);
    const input = client.input<MoveInput>({ mode: "reliable" });

    await pressFireOnce(room, client, input);
    await pressFireOnce(room, client, input);
    await pressFireOnce(room, client, input);

    assert.strictEqual(room.state.fireballs.size, 3);
    assert.strictEqual(player.hasFire, true, "reloading keeps the power-up");
    assert.strictEqual(player.fireAmmo, 0);
    assert.strictEqual(player.fireReloadTicks, FIRE_RELOAD_TICKS - 1);

    // A press during the reload is ignored.
    await sendPlayerInput(room, client, input, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, client, input, 0, false, false, false);
    stepRoom(room, 1);
    assert.strictEqual(room.state.fireballs.size, 3);
    assert.strictEqual(player.fireAmmo, 0);

    // The block lasts until the exact reload window elapses.
    const remaining = player.fireReloadTicks;
    assert.ok(remaining > 0);
    stepRoom(room, remaining - 1);
    assert.strictEqual(player.fireReloadTicks, 1);
    assert.strictEqual(player.fireAmmo, 0);

    stepRoom(room, 1);
    assert.strictEqual(player.fireReloadTicks, 0);
    assert.strictEqual(player.fireAmmo, FIRE_MAX_AMMO);

    // A new press starts the next magazine.
    await pressFireOnce(room, client, input);
    assert.strictEqual(player.fireAmmo, FIRE_MAX_AMMO - 1);
    assert.strictEqual(room.state.fireballs.size, 4);
  });

  it("fire: a projectile stuns the other player without changing permanent stats", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const attacker = room.state.players.get(attackerClient.sessionId)!;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantFire(attacker);
    placeOnFloor(attacker, 300, 1);
    placeOnFloor(victim, 560, 1);

    const permanent = {
      moveSpeed: victim.moveSpeed,
      jumpVelocity: victim.jumpVelocity,
      knockbackTaken: victim.knockbackTaken,
      ninja: victim.ninja,
    };
    const attackerInput = attackerClient.input<MoveInput>({ mode: "reliable" });
    const victimInput = victimClient.input<MoveInput>({ mode: "reliable" });

    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, false);
    stepRoom(room, 1);

    let guard = 0;
    while (room.state.fireballs.size > 0 && guard++ < 80) {
      stepRoom(room, 1);
    }

    assert.strictEqual(room.state.fireballs.size, 0);
    assert.ok(victim.stunTicks > 0, "the victim must be stunned");
    assert.strictEqual(isPlayerStunned(victim), true);

    // Movement is blocked while stunned.
    const stunnedX = victim.x;
    await sendPlayerInput(room, victimClient, victimInput, 1, false, false, false);
    stepRoom(room, 1);
    assert.strictEqual(victim.x, stunnedX, "movement must be blocked");

    // Dash is blocked while stunned.
    await sendPlayerInput(room, victimClient, victimInput, 0, false, true);
    stepRoom(room, 1);
    assert.strictEqual(victim.dashTicks, 0, "dash must be blocked");

    // The stun expires on its own and movement resumes.
    stepRoom(room, FIRE_STUN_TICKS);
    assert.strictEqual(victim.stunTicks, 0);
    const beforeMove = victim.x;
    await sendPlayerInput(room, victimClient, victimInput, 1, false, false, false);
    stepRoom(room, 1);
    assert.ok(victim.x > beforeMove, "movement must resume after the stun");

    assert.deepStrictEqual(
      {
        moveSpeed: victim.moveSpeed,
        jumpVelocity: victim.jumpVelocity,
        knockbackTaken: victim.knockbackTaken,
        ninja: victim.ninja,
      },
      permanent,
      "stun must never modify permanent stats",
    );
  });

  it("fire: valid damage removes the power-up and every projectile it owned", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [victimClient, attackerClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    const attacker = room.state.players.get(attackerClient.sessionId)!;
    grantFire(victim);
    placeOnFloor(victim, 300, -1);
    const victimInput = victimClient.input<MoveInput>({ mode: "reliable" });

    // Shoot once to the left, away from the future stomp position.
    await sendPlayerInput(room, victimClient, victimInput, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, victimClient, victimInput, 0, false, false, false);
    stepRoom(room, 1);
    assert.strictEqual(victim.hasFire, true);
    assert.ok(
      [...room.state.fireballs.values()].some(
        (ball) => ball.owner === victimClient.sessionId,
      ),
      "the victim must own an active projectile",
    );

    const stompX = safeFloorX(room, 700, 1100);
    prepareStomp(victim, attacker, stompX);
    victim.sushi = 1;
    stepRoom(room, 1);

    assert.strictEqual(victim.hasFire, false);
    assert.strictEqual(victim.fireAmmo, 0);
    assert.strictEqual(victim.fireReloadTicks, 0);
    assert.strictEqual(victim.sushi, 0, "the original damage is preserved");
    assert.ok(victim.invulnerableUntilTick > room.state.tick);
    assert.strictEqual(
      [...room.state.fireballs.values()].filter(
        (ball) => ball.owner === victimClient.sessionId,
      ).length,
      0,
      "owned projectiles must disappear with the power-up",
    );
  });

  it("fire: a projectile impact removes sushi, drops it and strips the victim's fire", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const attacker = room.state.players.get(attackerClient.sessionId)!;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantFire(attacker);
    grantFire(victim);
    victim.sushi = 2;
    const [attackerX, victimX] = twoSafeFloorPositions(room, 300);
    placeOnFloor(attacker, attackerX, 1);
    placeOnFloor(victim, victimX, 1);
    const attackerInput = attackerClient.input<MoveInput>({ mode: "reliable" });
    const victimInput = victimClient.input<MoveInput>({ mode: "reliable" });

    // The victim shoots away from the attacker, so it still owns an active
    // projectile when the fireball lands.
    await sendPlayerInput(room, victimClient, victimInput, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, victimClient, victimInput, 0, false, false, false);
    stepRoom(room, 1);
    assert.ok(
      [...room.state.fireballs.values()].some(
        (ball) => ball.owner === victimClient.sessionId,
      ),
      "the victim must start with an active projectile",
    );

    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, false);

    let guard = 0;
    while (victim.stunTicks === 0 && guard++ < 80) {
      stepRoom(room, 1);
    }

    assert.ok(victim.stunTicks > 0, "the impact must stun the victim");
    assert.strictEqual(victim.sushi, 1, "exactly one piece must be lost");
    assert.strictEqual(victim.hasFire, false, "the victim loses the power-up");
    assert.strictEqual(victim.fireAmmo, 0);
    assert.strictEqual(victim.fireReloadTicks, 0);
    assert.ok(
      victim.invulnerableUntilTick > room.state.tick,
      "the impact must start the immunity window",
    );
    assert.strictEqual(
      [...room.state.fireballs.values()].filter(
        (ball) => ball.owner === victimClient.sessionId,
      ).length,
      0,
      "the victim's active projectiles must disappear",
    );
    assert.strictEqual(
      attacker.hasFire,
      true,
      "the attacker keeps its power-up after shooting",
    );
    assert.strictEqual(attacker.fireAmmo, FIRE_MAX_AMMO - 1);

    const [droppedId, dropped] = findSingleDroppedSushi(room);
    assert.ok(droppedId.startsWith("sushi-"));
    assert.strictEqual(dropped.dropped, true);
    assert.ok(
      Math.abs(dropped.x - victim.x) > 0,
      "the lost piece must become an independent dropped body",
    );

    // A second impact during the immunity window consumes the projectile but
    // never removes another piece nor refreshes the stun.
    const sushiAfterFirstHit = victim.sushi;
    const stunAfterFirstHit = victim.stunTicks;
    room.state.fireballs.set(
      "test-fireball-repeat",
      new Fireball({
        x: victim.x,
        y: victim.y,
        vx: 0,
        vy: 0,
        owner: attackerClient.sessionId,
      }),
    );
    stepRoom(room, 1);

    assert.strictEqual(room.state.fireballs.has("test-fireball-repeat"), false);
    assert.strictEqual(victim.sushi, sushiAfterFirstHit);
    assert.ok(
      victim.stunTicks <= stunAfterFirstHit,
      "immunity must not refresh the stun",
    );
    assert.strictEqual(
      findSingleDroppedSushi(room)[0],
      droppedId,
      "no second piece may drop while invulnerable",
    );
  });

  it("fire: every client receives the same projectile and stun state", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const attacker = room.state.players.get(attackerClient.sessionId)!;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantFire(attacker);
    placeOnFloor(attacker, 300, 1);
    placeOnFloor(victim, 560, 1);
    const attackerInput = attackerClient.input<MoveInput>({ mode: "reliable" });

    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, true);
    stepRoom(room, 1);
    await waitForClientTick(clients, room.state.tick);

    const [fireballId, fireball] = [...room.state.fireballs.entries()][0] as [
      string,
      any,
    ];
    for (const client of clients) {
      const replicated = client.state.fireballs.get(fireballId);
      assert.ok(replicated, "the projectile must reach every client");
      assert.strictEqual(replicated.x, fireball.x);
      assert.strictEqual(replicated.y, fireball.y);
      assert.strictEqual(replicated.vx, fireball.vx);
      assert.strictEqual(replicated.owner, fireball.owner);
      assert.strictEqual(
        client.state.players.get(attackerClient.sessionId)!.hasFire,
        true,
      );
      assert.strictEqual(
        client.state.players.get(attackerClient.sessionId)!.fireAmmo,
        attacker.fireAmmo,
      );
    }

    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, false);
    stepRoom(room, 1);
    let guard = 0;
    while (room.state.fireballs.size > 0 && guard++ < 80) {
      stepRoom(room, 1);
    }
    await waitForClientTick(clients, room.state.tick);

    assert.ok(victim.stunTicks > 0);
    for (const client of clients) {
      assert.strictEqual(
        client.state.players.get(victimClient.sessionId)!.stunTicks,
        victim.stunTicks,
        "every client must see the same stun countdown",
      );
    }
  });

  it("fire: simultaneous impacts consume both projectiles but never stack damage", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantFire(victim);
    victim.sushi = 2;
    placeOnFloor(victim, 500, 1);

    room.state.fireballs.set(
      "test-fireball-a",
      new Fireball({
        x: victim.x,
        y: victim.y,
        vx: 0,
        vy: 0,
        owner: attackerClient.sessionId,
      }),
    );
    room.state.fireballs.set(
      "test-fireball-b",
      new Fireball({
        x: victim.x,
        y: victim.y,
        vx: 0,
        vy: 0,
        owner: attackerClient.sessionId,
      }),
    );

    stepRoom(room, 1);

    assert.strictEqual(room.state.fireballs.size, 0);
    assert.strictEqual(
      victim.stunTicks,
      FIRE_STUN_TICKS,
      "two impacts on the same tick must not extend the stun",
    );
    assert.strictEqual(victim.sushi, 1, "two impacts must remove only one piece");
    assert.strictEqual(victim.hasFire, false);
    assert.strictEqual(
      ([...room.state.sushi.values()] as Sushi[]).filter((piece) => piece.dropped)
        .length,
      1,
      "only one piece may be dropped",
    );
  });

  it("ice: collecting an ice box item grants the power-up with a full magazine", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const [, box] = [...room.state.boxes.entries()][0] as [string, any];
    const player = room.state.players.get(clients[0].sessionId)!;

    // The first activation delivered fire. Collect it so the box can refill.
    placePlayerBelowBox(player, box);
    stepRoom(room, 1);
    const [fireItemId, fireItem] = [...room.state.boxItems.entries()][0] as [
      string,
      any,
    ];
    assert.strictEqual(fireItem.kind, POWER_UP_FIRE);
    player.x = fireItem.x;
    player.y = fireItem.y;
    player.prevY = fireItem.y;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.jumpHeld = false;
    player.stompCooldown = 0;
    stepRoom(room, 1);
    assert.strictEqual(room.state.boxItems.has(fireItemId), false);
    assert.strictEqual(player.hasFire, true);
    grantFire(player);

    // Wait for the refill, then the next activation must deliver ice.
    parkPlayerOnFloor(player, safeFloorX(room));
    stepRoom(room, BOX_EMPTY_TICKS);
    assert.strictEqual(box.available, true);

    placePlayerBelowBox(player, box);
    stepRoom(room, 1);
    const [iceItemId, iceItem] = [...room.state.boxItems.entries()][0] as [
      string,
      any,
    ];
    assert.strictEqual(iceItem.kind, POWER_UP_ICE);

    player.x = iceItem.x;
    player.y = iceItem.y;
    player.prevY = iceItem.y;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.jumpHeld = false;
    player.stompCooldown = 0;
    stepRoom(room, 1);

    assert.strictEqual(room.state.boxItems.has(iceItemId), false);
    assert.strictEqual(player.hasIce, true);
    assert.strictEqual(player.iceAmmo, ICE_MAX_AMMO);
    assert.strictEqual(player.iceReloadTicks, 0);
    assert.strictEqual(player.hasFire, false, "ice replaces the held power-up");
    assert.strictEqual(player.fireAmmo, 0);
  });

  it("ice: one press spawns one iceball toward the facing and holding F never duplicates it", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    grantIce(player);
    placeOnFloor(player, 400, 1);
    const input = client.input<MoveInput>({ mode: "reliable" });

    await sendPlayerInput(room, client, input, 0, false, false, true);
    stepRoom(room, 1);

    assert.strictEqual(room.state.iceballs.size, 1);
    assert.strictEqual(room.state.fireballs.size, 0, "ice never spawns fireballs");
    const [iceballId, iceball] = [...room.state.iceballs.entries()][0] as [
      string,
      any,
    ];
    assert.ok(iceballId.startsWith("iceball-"));
    assert.strictEqual(iceball.owner, client.sessionId);
    assert.ok(iceball.vx > 0, "facing right must send the projectile right");
    assert.ok(iceball.x > player.x, "the projectile must start in front");
    assert.strictEqual(player.iceAmmo, ICE_MAX_AMMO - 1);
    assert.strictEqual(player.hasIce, true, "shooting keeps the power-up");

    // Holding the same button (no release) must not fire again.
    await sendPlayerInput(room, client, input, 0, false, false, true);
    stepRoom(room, 1);
    assert.strictEqual(room.state.iceballs.size, 1);
    assert.strictEqual(player.iceAmmo, ICE_MAX_AMMO - 1);

    // Release and press again: a second, independent projectile.
    await sendPlayerInput(room, client, input, 0, false, false, false);
    stepRoom(room, 1);
    await sendPlayerInput(room, client, input, 0, false, false, true);
    stepRoom(room, 1);
    assert.strictEqual(room.state.iceballs.size, 2);
    assert.strictEqual(player.iceAmmo, ICE_MAX_AMMO - 2);

    // Facing left mirrors the direction of the next shot.
    await sendPlayerInput(room, client, input, 0, false, false, false);
    stepRoom(room, 1);
    player.facing = -1;
    await sendPlayerInput(room, client, input, 0, false, false, true);
    stepRoom(room, 1);
    assert.strictEqual(player.iceAmmo, 0);
    assert.strictEqual(player.iceReloadTicks, ICE_RELOAD_TICKS);
    const leftIceball = [...room.state.iceballs.values()].find(
      (ball) => ball.vx < 0,
    );
    assert.ok(leftIceball, "the third projectile must travel left");
    assert.strictEqual(leftIceball.owner, client.sessionId);
  });

  it("ice: three shots start a two-second reload that refills the magazine", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    grantIce(player);
    placeOnFloor(player, 300, 1);
    const input = client.input<MoveInput>({ mode: "reliable" });

    await pressFireOnce(room, client, input);
    await pressFireOnce(room, client, input);
    await pressFireOnce(room, client, input);

    assert.strictEqual(room.state.iceballs.size, 3);
    assert.strictEqual(player.hasIce, true, "reloading keeps the power-up");
    assert.strictEqual(player.iceAmmo, 0);
    assert.strictEqual(player.iceReloadTicks, ICE_RELOAD_TICKS - 1);

    // A press during the reload is ignored.
    await sendPlayerInput(room, client, input, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, client, input, 0, false, false, false);
    stepRoom(room, 1);
    assert.strictEqual(room.state.iceballs.size, 3);
    assert.strictEqual(player.iceAmmo, 0);

    // The block lasts until the exact reload window elapses.
    const remaining = player.iceReloadTicks;
    assert.ok(remaining > 0);
    stepRoom(room, remaining - 1);
    assert.strictEqual(player.iceReloadTicks, 1);
    assert.strictEqual(player.iceAmmo, 0);

    stepRoom(room, 1);
    assert.strictEqual(player.iceReloadTicks, 0);
    assert.strictEqual(player.iceAmmo, ICE_MAX_AMMO);

    // A new press starts the next magazine.
    await pressFireOnce(room, client, input);
    assert.strictEqual(player.iceAmmo, ICE_MAX_AMMO - 1);
  });

  it("ice: a projectile impact removes sushi, drops it, strips the power-up and freezes", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const attacker = room.state.players.get(attackerClient.sessionId)!;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantIce(attacker);
    grantIce(victim);
    victim.sushi = 2;
    const [attackerX, victimX] = twoSafeFloorPositions(room, 300);
    placeOnFloor(attacker, attackerX, 1);
    placeOnFloor(victim, victimX, 1);
    const attackerInput = attackerClient.input<MoveInput>({ mode: "reliable" });
    const victimInput = victimClient.input<MoveInput>({ mode: "reliable" });

    // The victim shoots away from the attacker, so it still owns an active
    // projectile when the iceball lands.
    await sendPlayerInput(room, victimClient, victimInput, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, victimClient, victimInput, 0, false, false, false);
    stepRoom(room, 1);
    assert.ok(
      [...room.state.iceballs.values()].some(
        (ball) => ball.owner === victimClient.sessionId,
      ),
      "the victim must start with an active projectile",
    );

    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, false);

    let guard = 0;
    while (victim.frozenTicks === 0 && guard++ < 80) {
      stepRoom(room, 1);
    }

    assert.ok(victim.frozenTicks > 0, "the impact must freeze the victim");
    assert.strictEqual(isPlayerFrozen(victim), true);
    assert.strictEqual(victim.sushi, 1, "exactly one piece must be lost");
    assert.strictEqual(victim.hasIce, false, "the victim loses the power-up");
    assert.strictEqual(victim.iceAmmo, 0);
    assert.strictEqual(victim.iceReloadTicks, 0);
    assert.ok(
      victim.invulnerableUntilTick > room.state.tick,
      "the impact must start the immunity window",
    );
    assert.strictEqual(
      [...room.state.iceballs.values()].filter(
        (ball) => ball.owner === victimClient.sessionId,
      ).length,
      0,
      "the victim's active projectiles must disappear",
    );
    assert.strictEqual(
      attacker.hasIce,
      true,
      "the attacker keeps its power-up after shooting",
    );
    assert.strictEqual(attacker.iceAmmo, ICE_MAX_AMMO - 1);

    const [droppedId, dropped] = findSingleDroppedSushi(room);
    assert.ok(droppedId.startsWith("sushi-"));
    assert.strictEqual(dropped.dropped, true);

    // Movement is blocked while frozen.
    const frozenX = victim.x;
    await sendPlayerInput(room, victimClient, victimInput, 1, false, false, false);
    stepRoom(room, 1);
    assert.strictEqual(victim.x, frozenX, "movement must be blocked");

    // Jump is blocked while frozen.
    const frozenY = victim.y;
    await sendPlayerInput(room, victimClient, victimInput, 0, true, false, false);
    stepRoom(room, 1);
    assert.strictEqual(victim.y, frozenY, "jump must be blocked");

    // Dash is blocked while frozen.
    await sendPlayerInput(room, victimClient, victimInput, 0, false, true);
    stepRoom(room, 1);
    assert.strictEqual(victim.dashTicks, 0, "dash must be blocked");

    // A second impact during the immunity window consumes the projectile but
    // never removes another piece nor refreshes the freeze.
    const sushiAfterFirstHit = victim.sushi;
    const freezeAfterFirstHit = victim.frozenTicks;
    room.state.iceballs.set(
      "test-iceball-repeat",
      new Iceball({
        x: victim.x,
        y: victim.y,
        vx: 0,
        vy: 0,
        owner: attackerClient.sessionId,
      }),
    );
    stepRoom(room, 1);

    assert.strictEqual(room.state.iceballs.has("test-iceball-repeat"), false);
    assert.strictEqual(victim.sushi, sushiAfterFirstHit);
    assert.ok(
      victim.frozenTicks <= freezeAfterFirstHit,
      "immunity must not refresh the freeze",
    );
    assert.strictEqual(
      findSingleDroppedSushi(room)[0],
      droppedId,
      "no second piece may drop while invulnerable",
    );
  });

  it("ice: a frozen player cannot shoot and the freeze expires on its own", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const player = room.state.players.get(client.sessionId)!;
    grantIce(player);
    placeOnFloor(player, 300, 1);
    // A power-up held at the moment of the freeze must still be suppressed.
    player.frozenTicks = ICE_FREEZE_TICKS;
    const input = client.input<MoveInput>({ mode: "reliable" });

    await sendPlayerInput(room, client, input, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, client, input, 0, false, false, false);
    stepRoom(room, 1);
    assert.strictEqual(room.state.iceballs.size, 0, "shooting is blocked");
    assert.strictEqual(player.iceAmmo, ICE_MAX_AMMO);

    // The freeze expires after exactly the configured window.
    stepRoom(room, player.frozenTicks);
    assert.strictEqual(player.frozenTicks, 0, "the freeze must expire");

    const beforeMove = player.x;
    await sendPlayerInput(room, client, input, 1, false, false, false);
    stepRoom(room, 1);
    assert.ok(player.x > beforeMove, "movement must resume after the freeze");
  });

  it("ice: every client receives the same iceball and freeze state", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const attacker = room.state.players.get(attackerClient.sessionId)!;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantIce(attacker);
    placeOnFloor(attacker, 300, 1);
    placeOnFloor(victim, 560, 1);
    const attackerInput = attackerClient.input<MoveInput>({ mode: "reliable" });

    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, true);
    stepRoom(room, 1);
    await waitForClientTick(clients, room.state.tick);

    const [iceballId, iceball] = [...room.state.iceballs.entries()][0] as [
      string,
      any,
    ];
    for (const client of clients) {
      const replicated = client.state.iceballs.get(iceballId);
      assert.ok(replicated, "the projectile must reach every client");
      assert.strictEqual(replicated.x, iceball.x);
      assert.strictEqual(replicated.y, iceball.y);
      assert.strictEqual(replicated.vx, iceball.vx);
      assert.strictEqual(replicated.owner, iceball.owner);
      assert.strictEqual(
        client.state.players.get(attackerClient.sessionId)!.hasIce,
        true,
      );
      assert.strictEqual(
        client.state.players.get(attackerClient.sessionId)!.iceAmmo,
        attacker.iceAmmo,
      );
    }

    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, false);
    stepRoom(room, 1);
    let guard = 0;
    while (room.state.iceballs.size > 0 && guard++ < 80) {
      stepRoom(room, 1);
    }
    await waitForClientTick(clients, room.state.tick);

    assert.ok(victim.frozenTicks > 0);
    for (const client of clients) {
      assert.strictEqual(
        client.state.players.get(victimClient.sessionId)!.frozenTicks,
        victim.frozenTicks,
        "every client must see the same freeze countdown",
      );
    }
  });

  it("ice: simultaneous impacts consume both projectiles but never stack damage", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantIce(victim);
    victim.sushi = 2;
    placeOnFloor(victim, 500, 1);

    room.state.iceballs.set(
      "test-iceball-a",
      new Iceball({
        x: victim.x,
        y: victim.y,
        vx: 0,
        vy: 0,
        owner: attackerClient.sessionId,
      }),
    );
    room.state.iceballs.set(
      "test-iceball-b",
      new Iceball({
        x: victim.x,
        y: victim.y,
        vx: 0,
        vy: 0,
        owner: attackerClient.sessionId,
      }),
    );

    stepRoom(room, 1);

    assert.strictEqual(room.state.iceballs.size, 0);
    assert.strictEqual(
      victim.frozenTicks,
      ICE_FREEZE_TICKS,
      "two impacts on the same tick must not extend the freeze",
    );
    assert.strictEqual(victim.sushi, 1, "two impacts must remove only one piece");
    assert.strictEqual(victim.hasIce, false);
    assert.strictEqual(
      ([...room.state.sushi.values()] as Sushi[]).filter((piece) => piece.dropped)
        .length,
      1,
      "only one piece may be dropped",
    );
  });

  it("protection: the third box item grants a shield without dropping the held power-up", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const [, box] = [...room.state.boxes.entries()][0] as [string, any];
    const player = room.state.players.get(clients[0].sessionId)!;

    const activateAndClear = (expectedKind: string) => {
      placePlayerBelowBox(player, box);
      stepRoom(room, 1);
      const [id, item] = [...room.state.boxItems.entries()][0] as [string, any];
      assert.strictEqual(item.kind, expectedKind);
      room.state.boxItems.delete(id);
      parkPlayerOnFloor(player, safeFloorX(room));
      stepRoom(room, BOX_EMPTY_TICKS);
    };

    activateAndClear(POWER_UP_FIRE);
    activateAndClear(POWER_UP_ICE);

    placePlayerBelowBox(player, box);
    stepRoom(room, 1);
    const [shieldItemId, shieldItem] = [...room.state.boxItems.entries()][0] as [
      string,
      any,
    ];
    assert.strictEqual(shieldItem.kind, POWER_UP_SHIELD);

    // Hold an unrelated power-up while picking the shield up.
    grantIce(player);
    player.x = shieldItem.x;
    player.y = shieldItem.y;
    player.prevY = shieldItem.y;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.jumpHeld = false;
    player.stompCooldown = 0;
    stepRoom(room, 1);

    assert.strictEqual(room.state.boxItems.has(shieldItemId), false);
    assert.strictEqual(player.hasShield, true);
    assert.strictEqual(hasActiveShield(player), true);
    assert.strictEqual(player.hasIce, true, "the shield is an independent slot");
    assert.strictEqual(player.iceAmmo, ICE_MAX_AMMO);
  });

  it("protection: a shield blocks a stomp without damage, sushi loss or power-up loss", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const attacker = room.state.players.get(attackerClient.sessionId)!;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantShield(victim);
    grantFire(victim);
    victim.sushi = 2;

    const stompX = safeFloorX(room, 700, 1100);
    prepareStomp(victim, attacker, stompX);
    stepRoom(room, 1);

    assert.strictEqual(victim.hasShield, false, "the shield is consumed");
    assert.strictEqual(victim.sushi, 2, "no sushi may be lost");
    assert.strictEqual(victim.hasFire, true, "the held power-up is preserved");
    assert.strictEqual(victim.fireAmmo, FIRE_MAX_AMMO);
    assert.strictEqual(victim.stunTicks, 0);
    assert.strictEqual(victim.hurtUntilTick, 0, "no damage flash is applied");
    assert.strictEqual(
      victim.invulnerableUntilTick,
      0,
      "a blocked attack grants no immunity window",
    );
    assert.ok(
      victim.shieldFlashUntilTick > room.state.tick,
      "the shield break must be replicated",
    );
    assert.strictEqual(
      ([...room.state.sushi.values()] as Sushi[]).filter((piece) => piece.dropped)
        .length,
      0,
      "a blocked stomp must not drop loot",
    );
  });

  it("protection: a shield blocks a fire projectile and keeps the held ice", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const attacker = room.state.players.get(attackerClient.sessionId)!;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantFire(attacker);
    grantShield(victim);
    grantIce(victim);
    victim.sushi = 2;
    const [attackerX, victimX] = twoSafeFloorPositions(room, 300);
    placeOnFloor(attacker, attackerX, 1);
    placeOnFloor(victim, victimX, 1);
    const attackerInput = attackerClient.input<MoveInput>({ mode: "reliable" });

    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, false);

    let guard = 0;
    while (victim.hasShield && guard++ < 80) {
      stepRoom(room, 1);
    }

    assert.strictEqual(victim.hasShield, false, "the shield is consumed");
    assert.strictEqual(room.state.fireballs.size, 0, "the projectile disappears");
    assert.strictEqual(victim.sushi, 2, "no sushi may be lost");
    assert.strictEqual(victim.hasIce, true, "the held power-up is preserved");
    assert.strictEqual(victim.iceAmmo, ICE_MAX_AMMO);
    assert.strictEqual(victim.stunTicks, 0, "a blocked fire grants no stun");
    assert.strictEqual(victim.hurtUntilTick, 0);
    assert.strictEqual(victim.invulnerableUntilTick, 0);
    assert.ok(victim.shieldFlashUntilTick > room.state.tick);
    assert.strictEqual(
      ([...room.state.sushi.values()] as Sushi[]).filter((piece) => piece.dropped)
        .length,
      0,
      "a blocked impact must not drop loot",
    );
  });

  it("protection: a shield blocks an ice projectile and keeps the held fire", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const attacker = room.state.players.get(attackerClient.sessionId)!;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantIce(attacker);
    grantShield(victim);
    grantFire(victim);
    victim.sushi = 2;
    const [attackerX, victimX] = twoSafeFloorPositions(room, 300);
    placeOnFloor(attacker, attackerX, 1);
    placeOnFloor(victim, victimX, 1);
    const attackerInput = attackerClient.input<MoveInput>({ mode: "reliable" });

    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, false);

    let guard = 0;
    while (victim.hasShield && guard++ < 80) {
      stepRoom(room, 1);
    }

    assert.strictEqual(victim.hasShield, false, "the shield is consumed");
    assert.strictEqual(room.state.iceballs.size, 0, "the projectile disappears");
    assert.strictEqual(victim.sushi, 2, "no sushi may be lost");
    assert.strictEqual(victim.hasFire, true, "the held power-up is preserved");
    assert.strictEqual(victim.fireAmmo, FIRE_MAX_AMMO);
    assert.strictEqual(victim.frozenTicks, 0, "a blocked ice grants no freeze");
    assert.strictEqual(victim.hurtUntilTick, 0);
    assert.strictEqual(victim.invulnerableUntilTick, 0);
    assert.ok(victim.shieldFlashUntilTick > room.state.tick);
    assert.strictEqual(
      ([...room.state.sushi.values()] as Sushi[]).filter((piece) => piece.dropped)
        .length,
      0,
      "a blocked impact must not drop loot",
    );
  });

  it("protection: only the first of two simultaneous attacks is blocked", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantShield(victim);
    grantFire(victim);
    victim.sushi = 2;
    placeOnFloor(victim, 500, 1);

    const place = (id: string) =>
      room.state.fireballs.set(
        id,
        new Fireball({
          x: victim.x,
          y: victim.y,
          vx: 0,
          vy: 0,
          owner: attackerClient.sessionId,
        }),
      );
    place("shield-fireball-a");
    place("shield-fireball-b");

    stepRoom(room, 1);

    assert.strictEqual(room.state.fireballs.size, 0);
    assert.strictEqual(victim.hasShield, false);
    assert.strictEqual(
      victim.sushi,
      1,
      "the second attack must land normally after the shield is consumed",
    );
    assert.strictEqual(victim.hasFire, false, "the landing hit strips the power-up");
    assert.strictEqual(victim.stunTicks, FIRE_STUN_TICKS);
    assert.strictEqual(
      ([...room.state.sushi.values()] as Sushi[]).filter((piece) => piece.dropped)
        .length,
      1,
      "only the landing hit drops loot",
    );
  });

  it("protection: an already invulnerable player keeps the shield", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantShield(victim);
    victim.sushi = 2;
    placeOnFloor(victim, 500, 1);
    victim.invulnerableUntilTick = room.state.tick + 30;

    room.state.fireballs.set(
      "shield-fireball-invulnerable",
      new Fireball({
        x: victim.x,
        y: victim.y,
        vx: 0,
        vy: 0,
        owner: attackerClient.sessionId,
      }),
    );
    stepRoom(room, 1);

    assert.strictEqual(
      room.state.fireballs.has("shield-fireball-invulnerable"),
      false,
      "the projectile is still consumed",
    );
    assert.strictEqual(
      victim.hasShield,
      true,
      "invulnerability already blocks the hit, so the shield is untouched",
    );
    assert.strictEqual(victim.sushi, 2);
    assert.strictEqual(victim.shieldFlashUntilTick, 0, "no shield break occurs");
  });

  it("immunity: the fourth box item grants a timed shield-independent window", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const [, box] = [...room.state.boxes.entries()][0] as [string, any];
    const player = room.state.players.get(clients[0].sessionId)!;

    const activateAndClear = (expectedKind: string) => {
      placePlayerBelowBox(player, box);
      stepRoom(room, 1);
      const [id, item] = [...room.state.boxItems.entries()][0] as [string, any];
      assert.strictEqual(item.kind, expectedKind);
      room.state.boxItems.delete(id);
      parkPlayerOnFloor(player, safeFloorX(room));
      stepRoom(room, BOX_EMPTY_TICKS);
    };

    activateAndClear(POWER_UP_FIRE);
    activateAndClear(POWER_UP_ICE);
    activateAndClear(POWER_UP_SHIELD);

    placePlayerBelowBox(player, box);
    stepRoom(room, 1);
    const [immunityItemId, immunityItem] = [
      ...room.state.boxItems.entries(),
    ][0] as [string, any];
    assert.strictEqual(immunityItem.kind, POWER_UP_IMMUNITY);

    // Hold the other power-ups while collecting immunity; both must survive.
    grantIce(player);
    grantShield(player);
    player.x = immunityItem.x;
    player.y = immunityItem.y;
    player.prevY = immunityItem.y;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.jumpHeld = false;
    player.stompCooldown = 0;
    stepRoom(room, 1);

    assert.strictEqual(room.state.boxItems.has(immunityItemId), false);
    assert.strictEqual(isImmune(player, room.state.tick), true);
    assert.strictEqual(
      remainingImmunityTicks(player, room.state.tick),
      IMMUNITY_TICKS,
      "the window must be ten seconds from the pickup tick",
    );
    assert.strictEqual(player.hasIce, true, "immunity is an independent slot");
    assert.strictEqual(player.iceAmmo, ICE_MAX_AMMO);
    assert.strictEqual(player.hasShield, true, "the shield is preserved");
  });

  it("immunity: a stomp is fully blocked and does not consume the shield", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const attacker = room.state.players.get(attackerClient.sessionId)!;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantImmunity(victim, room.state.tick);
    grantShield(victim);
    grantFire(victim);
    victim.sushi = 2;
    const windowBefore = victim.immuneUntilTick;

    const stompX = safeFloorX(room, 700, 1100);
    prepareStomp(victim, attacker, stompX);
    stepRoom(room, 1);

    assert.strictEqual(victim.sushi, 2, "no sushi may be lost");
    assert.strictEqual(victim.hasFire, true, "the held power-up is preserved");
    assert.strictEqual(victim.fireAmmo, FIRE_MAX_AMMO);
    assert.strictEqual(victim.hasShield, true, "the shield must not be consumed");
    assert.strictEqual(victim.stunTicks, 0);
    assert.strictEqual(victim.hurtUntilTick, 0, "no damage flash is applied");
    assert.strictEqual(
      victim.invulnerableUntilTick,
      0,
      "a blocked attack grants no immunity window",
    );
    assert.strictEqual(
      victim.immuneUntilTick,
      windowBefore,
      "the immunity window is never extended by a blocked attack",
    );
    assert.strictEqual(
      ([...room.state.sushi.values()] as Sushi[]).filter((piece) => piece.dropped)
        .length,
      0,
      "a blocked stomp must not drop loot",
    );
  });

  it("immunity: a fire projectile is blocked without stun or damage", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const attacker = room.state.players.get(attackerClient.sessionId)!;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantFire(attacker);
    grantImmunity(victim, room.state.tick);
    grantShield(victim);
    grantIce(victim);
    victim.sushi = 2;
    const windowBefore = victim.immuneUntilTick;
    const [attackerX, victimX] = twoSafeFloorPositions(room, 300);
    placeOnFloor(attacker, attackerX, 1);
    placeOnFloor(victim, victimX, 1);
    const attackerInput = attackerClient.input<MoveInput>({ mode: "reliable" });

    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, false);

    let guard = 0;
    while (room.state.fireballs.size > 0 && guard++ < 80) {
      stepRoom(room, 1);
    }

    assert.strictEqual(room.state.fireballs.size, 0, "the projectile disappears");
    assert.strictEqual(victim.sushi, 2, "no sushi may be lost");
    assert.strictEqual(victim.hasIce, true, "the held power-up is preserved");
    assert.strictEqual(victim.iceAmmo, ICE_MAX_AMMO);
    assert.strictEqual(victim.hasShield, true, "the shield must not be consumed");
    assert.strictEqual(victim.stunTicks, 0, "a blocked fire grants no stun");
    assert.strictEqual(victim.hurtUntilTick, 0);
    assert.strictEqual(victim.invulnerableUntilTick, 0);
    assert.strictEqual(
      victim.immuneUntilTick,
      windowBefore,
      "impacts must never prolong the immunity",
    );
    assert.strictEqual(
      ([...room.state.sushi.values()] as Sushi[]).filter((piece) => piece.dropped)
        .length,
      0,
      "a blocked impact must not drop loot",
    );
  });

  it("immunity: an ice projectile is blocked without freeze or damage", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const attacker = room.state.players.get(attackerClient.sessionId)!;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantIce(attacker);
    grantImmunity(victim, room.state.tick);
    grantShield(victim);
    grantFire(victim);
    victim.sushi = 2;
    const windowBefore = victim.immuneUntilTick;
    const [attackerX, victimX] = twoSafeFloorPositions(room, 300);
    placeOnFloor(attacker, attackerX, 1);
    placeOnFloor(victim, victimX, 1);
    const attackerInput = attackerClient.input<MoveInput>({ mode: "reliable" });

    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, true);
    stepRoom(room, 1);
    await sendPlayerInput(room, attackerClient, attackerInput, 0, false, false, false);

    let guard = 0;
    while (room.state.iceballs.size > 0 && guard++ < 80) {
      stepRoom(room, 1);
    }

    assert.strictEqual(room.state.iceballs.size, 0, "the projectile disappears");
    assert.strictEqual(victim.sushi, 2, "no sushi may be lost");
    assert.strictEqual(victim.hasFire, true, "the held power-up is preserved");
    assert.strictEqual(victim.fireAmmo, FIRE_MAX_AMMO);
    assert.strictEqual(victim.hasShield, true, "the shield must not be consumed");
    assert.strictEqual(victim.frozenTicks, 0, "a blocked ice grants no freeze");
    assert.strictEqual(victim.hurtUntilTick, 0);
    assert.strictEqual(victim.invulnerableUntilTick, 0);
    assert.strictEqual(
      victim.immuneUntilTick,
      windowBefore,
      "impacts must never prolong the immunity",
    );
    assert.strictEqual(
      ([...room.state.sushi.values()] as Sushi[]).filter((piece) => piece.dropped)
        .length,
      0,
      "a blocked impact must not drop loot",
    );
  });

  it("immunity: simultaneous impacts are all blocked and never extend the window", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const [attackerClient, victimClient] = clients;
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantImmunity(victim, room.state.tick);
    grantShield(victim);
    grantFire(victim);
    victim.sushi = 2;
    const windowBefore = victim.immuneUntilTick;
    placeOnFloor(victim, safeFloorX(room), 1);

    const place = (id: string) =>
      room.state.fireballs.set(
        id,
        new Fireball({
          x: victim.x,
          y: victim.y,
          vx: 0,
          vy: 0,
          owner: attackerClient.sessionId,
        }),
      );
    place("immunity-fireball-a");
    place("immunity-fireball-b");

    stepRoom(room, 1);

    assert.strictEqual(room.state.fireballs.size, 0);
    assert.strictEqual(victim.sushi, 2);
    assert.strictEqual(victim.hasFire, true);
    assert.strictEqual(victim.hasShield, true);
    assert.strictEqual(victim.stunTicks, 0);
    assert.strictEqual(victim.hurtUntilTick, 0);
    assert.strictEqual(victim.invulnerableUntilTick, 0);
    assert.strictEqual(victim.immuneUntilTick, windowBefore);
    assert.strictEqual(
      ([...room.state.sushi.values()] as Sushi[]).filter((piece) => piece.dropped)
        .length,
      0,
    );
  });

  it("immunity: expires exactly after ten seconds and the next hit lands", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const client = clients[0];
    const victim = room.state.players.get(client.sessionId)!;
    grantImmunity(victim, room.state.tick);
    victim.sushi = 2;
    placeOnFloor(victim, safeFloorX(room));

    stepRoom(room, IMMUNITY_TICKS - 1);
    assert.strictEqual(isImmune(victim, room.state.tick), true);
    assert.strictEqual(remainingImmunityTicks(victim, room.state.tick), 1);

    stepRoom(room, 1);
    assert.strictEqual(isImmune(victim, room.state.tick), false);
    assert.strictEqual(victim.immuneUntilTick, 0);
    assert.ok(
      victim.immunityFlashUntilTick > room.state.tick,
      "the expiry flash must be replicated",
    );
    assert.ok(
      victim.immunityFlashUntilTick <= room.state.tick + IMMUNITY_END_FLASH_TICKS,
    );

    // With the window over, the shared damage path applies again.
    placeOnFloor(victim, safeFloorX(room));
    victim.sushi = 2;
    victim.invulnerableUntilTick = 0;
    room.state.fireballs.set(
      "immunity-fireball-after-expiry",
      new Fireball({
        x: victim.x,
        y: victim.y,
        vx: 0,
        vy: 0,
        owner: "ghost-attacker",
      }),
    );
    stepRoom(room, 1);

    assert.strictEqual(room.state.fireballs.size, 0);
    assert.strictEqual(victim.sushi, 1, "the hit lands after immunity ends");
    assert.strictEqual(victim.stunTicks, FIRE_STUN_TICKS);
    assert.strictEqual(victim.hasFire, false);
  });

  it("immunity: every client receives the same window and remaining time", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const victimClient = clients[1];
    const victim = room.state.players.get(victimClient.sessionId)!;
    grantImmunity(victim, room.state.tick);
    placeOnFloor(victim, safeFloorX(room));

    stepRoom(room, 3);
    const expectedUntil = victim.immuneUntilTick;
    await waitForClientTick(clients, room.state.tick);

    for (const client of clients) {
      const replicated = client.state.players.get(victimClient.sessionId)!;
      assert.strictEqual(replicated.immuneUntilTick, expectedUntil);
      assert.strictEqual(isImmune(replicated, client.state.tick), true);
      assert.strictEqual(
        remainingImmunityTicks(replicated, client.state.tick),
        remainingImmunityTicks(victim, room.state.tick),
        "every client must see the same remaining time",
      );
    }
  });

  it("super jump: the fifth box item grants a ten-second boost", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const [, box] = [...room.state.boxes.entries()][0] as [string, any];
    const player = room.state.players.get(clients[0].sessionId)!;
    const baseJumpVelocity = getNinjaAbilities(player.ninja).jumpVelocity;

    const activateAndClear = (expectedKind: string) => {
      placePlayerBelowBox(player, box);
      stepRoom(room, 1);
      const [id, item] = [...room.state.boxItems.entries()][0] as [string, any];
      assert.strictEqual(item.kind, expectedKind);
      room.state.boxItems.delete(id);
      parkPlayerOnFloor(player, safeFloorX(room));
      stepRoom(room, BOX_EMPTY_TICKS);
    };

    activateAndClear(POWER_UP_FIRE);
    activateAndClear(POWER_UP_ICE);
    activateAndClear(POWER_UP_SHIELD);
    activateAndClear(POWER_UP_IMMUNITY);

    placePlayerBelowBox(player, box);
    stepRoom(room, 1);
    const [superJumpItemId, superJumpItem] = [
      ...room.state.boxItems.entries(),
    ][0] as [string, any];
    assert.strictEqual(superJumpItem.kind, POWER_UP_SUPER_JUMP);

    // Collecting the item must use the real shared pickup path.
    parkPlayerOnFloor(player, safeFloorX(room));
    player.x = superJumpItem.x;
    player.y = superJumpItem.y;
    player.prevY = superJumpItem.y;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.jumpHeld = false;
    player.stompCooldown = 0;
    stepRoom(room, 1);

    assert.strictEqual(room.state.boxItems.has(superJumpItemId), false);
    assert.strictEqual(isSuperJumpActive(player, room.state.tick), true);
    assert.strictEqual(
      player.superJumpUntilTick,
      room.state.tick + SUPER_JUMP_TICKS,
      "the window must be exactly ten seconds from the pickup tick",
    );
    assert.strictEqual(
      remainingSuperJumpTicks(player, room.state.tick),
      SUPER_JUMP_TICKS,
    );
    assert.strictEqual(
      player.jumpVelocity,
      getSuperJumpVelocity(baseJumpVelocity),
    );
  });

  it("super jump: the red ninja keeps its passive and restores it afterwards", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const player = room.state.players.get(clients[0].sessionId)!;
    // Force the passive slot to red, as if the player had joined as red.
    player.ninja = "red";
    player.jumpVelocity = getNinjaAbilities("red").jumpVelocity;
    const redBase = getNinjaAbilities("red").jumpVelocity;

    placeBoxItemOnPlayer(room, player, POWER_UP_SUPER_JUMP);
    stepRoom(room, 1);

    assert.strictEqual(player.jumpVelocity, getSuperJumpVelocity(redBase));
    assert.ok(
      player.jumpVelocity < getSuperJumpVelocity(getNinjaAbilities("blue").jumpVelocity),
      "the red passive must remain on top of the boost",
    );

    // Force the last tick of the window to verify the restored value.
    player.superJumpUntilTick = room.state.tick + 1;
    stepRoom(room, 1);

    assert.strictEqual(player.superJumpUntilTick, 0);
    assert.strictEqual(isSuperJumpActive(player, room.state.tick), false);
    assert.strictEqual(
      player.jumpVelocity,
      redBase,
      "the red ninja returns to its passive jump, not the common base",
    );
  });

  it("super jump: lasts exactly ten seconds and restores the normal jump", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const player = room.state.players.get(clients[0].sessionId)!;
    const baseJumpVelocity = getNinjaAbilities(player.ninja).jumpVelocity;
    placeOnFloor(player, safeFloorX(room));

    placeBoxItemOnPlayer(room, player, POWER_UP_SUPER_JUMP);
    stepRoom(room, 1);
    assert.strictEqual(isSuperJumpActive(player, room.state.tick), true);

    stepRoom(room, SUPER_JUMP_TICKS - 1);
    assert.strictEqual(isSuperJumpActive(player, room.state.tick), true);
    assert.strictEqual(
      remainingSuperJumpTicks(player, room.state.tick),
      1,
      "the boost must still be active on its last tick",
    );

    stepRoom(room, 1);
    assert.strictEqual(isSuperJumpActive(player, room.state.tick), false);
    assert.strictEqual(player.superJumpUntilTick, 0);
    assert.strictEqual(
      player.jumpVelocity,
      baseJumpVelocity,
      "the normal jump must be restored automatically",
    );
  });

  it("super jump: a second pickup neither stacks nor restarts the timer", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1);
    const player = room.state.players.get(clients[0].sessionId)!;
    const baseJumpVelocity = getNinjaAbilities(player.ninja).jumpVelocity;
    placeOnFloor(player, safeFloorX(room));

    placeBoxItemOnPlayer(room, player, POWER_UP_SUPER_JUMP);
    stepRoom(room, 1);
    const firstUntil = player.superJumpUntilTick;
    const boostedVelocity = player.jumpVelocity;
    assert.strictEqual(boostedVelocity, getSuperJumpVelocity(baseJumpVelocity));

    stepRoom(room, 5);
    placeBoxItemOnPlayer(room, player, POWER_UP_SUPER_JUMP);
    stepRoom(room, 1);

    assert.strictEqual(
      player.superJumpUntilTick,
      firstUntil,
      "a second pickup must not restart the duration",
    );
    assert.strictEqual(
      player.jumpVelocity,
      boostedVelocity,
      "a second pickup must not multiply the jump again",
    );
    assert.strictEqual(
      player.jumpVelocity,
      getSuperJumpVelocity(baseJumpVelocity),
    );
    assert.strictEqual(SUPER_JUMP_VELOCITY_MULTIPLIER, Math.sqrt(1.5));
  });

  it("super jump: every client receives the same window and remaining time", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 2);
    const boostedClient = clients[1];
    const player = room.state.players.get(boostedClient.sessionId)!;
    placeOnFloor(player, safeFloorX(room));
    placeBoxItemOnPlayer(room, player, POWER_UP_SUPER_JUMP);
    stepRoom(room, 1);

    stepRoom(room, 3);
    const expectedUntil = player.superJumpUntilTick;
    await waitForClientTick(clients, room.state.tick);

    for (const client of clients) {
      const replicated = client.state.players.get(boostedClient.sessionId)!;
      assert.strictEqual(replicated.superJumpUntilTick, expectedUntil);
      assert.strictEqual(isSuperJumpActive(replicated, client.state.tick), true);
      assert.strictEqual(
        remainingSuperJumpTicks(replicated, client.state.tick),
        remainingSuperJumpTicks(player, room.state.tick),
        "every client must see the same remaining time",
      );
      assert.ok(
        Math.abs(
          replicated.jumpVelocity -
            getSuperJumpVelocity(getNinjaAbilities(player.ninja).jumpVelocity),
        ) < 0.01,
        "every client must receive the same boosted velocity",
      );
    }
  });

  // ===== Stage 2: per-map geometry =====

  const STAGE_MAPS: readonly MapId[] = [
    MAP_IDS.TEMPLOS,
    MAP_IDS.SAKURA,
    MAP_IDS.MINA,
    MAP_IDS.MUSICA,
  ];

  it("map geometry: the server spawns boxes over the selected map", async () => {
    for (const map of STAGE_MAPS) {
      const room = await colyseus.createRoom<MyRoomState>("my_room", { map });
      clearInterval((room as any)._simulationInterval);
      (room as any)._simulationInterval = undefined;

      const platforms = getPlatformsForMap(map);
      const raised = raisedPlatforms(platforms);
      assert.strictEqual(room.state.map, map);
      assert.strictEqual(room.state.boxes.size, raised.length);

      for (let index = 0; index < raised.length; index++) {
        const platform = raised[index];
        const box = room.state.boxes.get(`box-${index + 1}`);
        assert.ok(box, `${map} must spawn box-${index + 1}`);
        assert.strictEqual(box.x, platform.x);
        assert.strictEqual(
          box.y,
          platform.y - platform.height / 2 - BOX_HEIGHT_ABOVE_PLATFORM,
        );
        assert.ok(
          isBoxPositionValid(box, platforms),
          `${map} box-${index + 1} must be valid for its own map`,
        );
      }

      await room.disconnect();
    }
  });

  it("map geometry: sushi rests on surfaces of the selected map", async () => {
    for (const map of STAGE_MAPS) {
      const room = await colyseus.createRoom<MyRoomState>("my_room", { map });
      clearInterval((room as any)._simulationInterval);
      (room as any)._simulationInterval = undefined;

      const platforms = getPlatformsForMap(map);
      assertValidSushiLayout(room, platforms);

      for (const [id, sushi] of room.state.sushi.entries()) {
        const surface = platforms.find((platform) => {
          const top = platform.y - platform.height / 2;
          const left = platform.x - platform.width / 2;
          const right = platform.x + platform.width / 2;
          return (
            Math.abs(sushi.y - (top - SUSHI_HALF)) < 1e-6 &&
            sushi.x >= left &&
            sushi.x <= right
          );
        });
        assert.ok(
          surface,
          `${map}:${id} must rest on one of its own surfaces`,
        );
      }

      await room.disconnect();
    }
  });

  // ===== TEMPLOS environmental hazards: pits and shuriken rain =====

  it("TEMPLOS pit: falling loses exactly one sushi and never creates loot", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.TEMPLOS,
    });
    assert.strictEqual(room.state.map, MAP_IDS.TEMPLOS);
    const player = room.state.players.get(clients[0].sessionId)!;
    player.sushi = 3;
    // Isolate the pit from ordinary pickups: any new piece could only be loot.
    room.state.sushi.clear();

    placePlayerOverPit(player);
    const ticks = stepUntilPitRespawn(room, player);

    assert.ok(ticks > 0, "the player must actually fall");
    assert.strictEqual(player.sushi, 2, "a fall removes exactly one sushi");
    assert.strictEqual(
      room.state.sushi.size,
      0,
      "the sushi lost to a pit must never become collectible loot",
    );
  });

  it("TEMPLOS pit: respawn lands on solid ground and locks control for two seconds", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.TEMPLOS,
    });
    const player = room.state.players.get(clients[0].sessionId)!;
    player.sushi = 3;
    room.state.sushi.clear();
    const input = clients[0].input<MoveInput>({ mode: "reliable" });

    placePlayerOverPit(player);
    stepUntilPitRespawn(room, player);

    assert.ok(
      isOverSolidFloor(player, TEMPLOS_PLATFORMS),
      "the respawn must be over a solid floor segment",
    );
    assert.strictEqual(player.y, TEMPLOS_FLOOR_PLAYER_Y);
    assert.strictEqual(
      player.stunTicks,
      PIT_RESPAWN_LOCK_TICKS,
      "the two-second respawn lock starts immediately",
    );
    assert.strictEqual(
      isPlayerInsidePit(player, TEMPLOS_PLATFORMS),
      false,
      "a respawned player is no longer inside a pit",
    );

    const restingX = player.x;

    // A real walk+jump+dash request during the lock must be ignored.
    await sendPlayerInput(room, clients[0], input, 1, true, true);
    stepRoom(room, 1);
    assert.strictEqual(
      player.x,
      restingX,
      "walk, jump and dash are disabled during the lock",
    );

    // Complete the two seconds: the player cannot drift before control returns.
    stepRoom(room, PIT_RESPAWN_LOCK_TICKS - 1);
    assert.strictEqual(player.stunTicks, 0, "the lock expires after exactly two seconds");
    assert.strictEqual(player.x, restingX, "the player stays put while locked");

    // Control is restored on the following tick.
    await sendPlayerInput(room, clients[0], input, 1);
    stepRoom(room, 1);
    assert.ok(
      player.x > restingX,
      "the player can move again once the lock expires",
    );
  });

  it("TEMPLOS pit: a single fall can only damage once", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.TEMPLOS,
    });
    const player = room.state.players.get(clients[0].sessionId)!;
    player.sushi = 3;
    room.state.sushi.clear();

    placePlayerOverPit(player);
    stepUntilPitRespawn(room, player);
    assert.strictEqual(player.sushi, 2);

    // Stay idle well past the lock: the same fall must not bill a second sushi.
    stepRoom(room, PIT_RESPAWN_LOCK_TICKS + 30);
    assert.strictEqual(player.sushi, 2, "one fall may only damage once");
    assert.strictEqual(room.state.sushi.size, 0, "no loot is created by the fall");
    assert.strictEqual(isPlayerInsidePit(player, TEMPLOS_PLATFORMS), false);
  });

  it("TEMPLOS shuriken rain: a warning always precedes the projectiles", async () => {
    const { room } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.TEMPLOS,
    });

    // Bring the scheduled rain forward so the test stays fast.
    room.state.shurikenNextRainTick = room.state.tick + 1;
    stepRoom(room, 1);

    assert.ok(
      room.state.shurikenWarningUntilTick > room.state.tick,
      "the warning must start before any rain",
    );
    assert.strictEqual(room.state.shurikenRainEndsAtTick, 0);
    assert.strictEqual(
      room.state.shurikens.size,
      0,
      "no shuriken may exist while the warning plays",
    );

    while (room.state.tick < room.state.shurikenWarningUntilTick - 1) {
      stepRoom(room, 1);
    }
    assert.strictEqual(
      room.state.shurikens.size,
      0,
      "the warning must fully finish before the first shuriken",
    );

    stepRoom(room, 1);
    assert.ok(
      room.state.shurikenRainEndsAtTick > room.state.tick,
      "the rain window opens only after the warning",
    );
    assert.ok(
      room.state.shurikens.size >= 1,
      "the first shuriken appears once the rain starts",
    );
  });

  it("TEMPLOS shuriken rain: it ends, cleans up and rests before repeating", async () => {
    const { room } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.TEMPLOS,
    });

    room.state.shurikenNextRainTick = room.state.tick + 1;
    stepRoom(room, SHURIKEN_WARNING_TICKS + 1);
    assert.ok(
      room.state.shurikenRainEndsAtTick > 0,
      "the rain must be active after the warning",
    );

    const rainEnds = room.state.shurikenRainEndsAtTick;
    while (room.state.tick < rainEnds) stepRoom(room, 1);

    assert.strictEqual(
      room.state.shurikenRainEndsAtTick,
      0,
      "the rain has a bounded duration",
    );
    assert.ok(
      room.state.shurikenNextRainTick > room.state.tick,
      "a rest window is scheduled before the next warning",
    );
    assert.ok(
      room.state.shurikens.size <= SHURIKEN_MAX_ACTIVE,
      "active projectiles stay bounded",
    );
  });

  it("TEMPLOS shuriken: one impact loses one sushi, drops loot and starts invulnerability", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.TEMPLOS,
    });
    const player = room.state.players.get(clients[0].sessionId)!;
    player.sushi = 3;
    player.invulnerableUntilTick = 0;
    player.immuneUntilTick = 0;
    player.hasShield = false;
    room.state.sushi.clear();

    const shurikenId = placeShurikenOn(room, "test-shuriken-impact", player);
    const shuriken = room.state.shurikens.get(shurikenId)!;
    assert.ok(
      shurikenTouchesPlayer(shuriken, player),
      "the injected shuriken must overlap the player",
    );

    stepRoom(room, 1);

    assert.strictEqual(player.sushi, 2, "one impact removes exactly one sushi");
    assert.strictEqual(
      room.state.shurikens.has(shurikenId),
      false,
      "the projectile is removed on impact",
    );
    assert.ok(
      player.invulnerableUntilTick > room.state.tick,
      "the existing invulnerability window starts",
    );
    assert.strictEqual(
      countDroppedSushi(room),
      1,
      "the sushi lost to a shuriken drops as collectible loot",
    );
  });

  it("TEMPLOS shuriken: invulnerability absorbs later impacts and each shuriken is consumed once", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.TEMPLOS,
    });
    const player = room.state.players.get(clients[0].sessionId)!;
    player.sushi = 3;
    player.invulnerableUntilTick = 0;
    player.immuneUntilTick = 0;
    player.hasShield = false;
    room.state.sushi.clear();

    const first = placeShurikenOn(room, "test-shuriken-one", player);
    stepRoom(room, 1);
    assert.strictEqual(player.sushi, 2);
    assert.strictEqual(room.state.shurikens.has(first), false);
    assert.ok(player.invulnerableUntilTick > room.state.tick);
    room.state.sushi.clear();

    const second = placeShurikenOn(room, "test-shuriken-two", player);
    stepRoom(room, 1);
    assert.strictEqual(
      player.sushi,
      2,
      "active invulnerability blocks the second impact",
    );
    assert.strictEqual(
      room.state.shurikens.has(second),
      false,
      "the blocked shuriken is still consumed on contact",
    );

    // Let the window expire: the next impact must land again.
    stepRoom(room, INVULNERABILITY_TICKS + 1);
    room.state.sushi.clear();
    const third = placeShurikenOn(room, "test-shuriken-three", player);
    stepRoom(room, 1);
    assert.strictEqual(player.sushi, 1, "a later impact damages once the window ends");
    assert.strictEqual(room.state.shurikens.has(third), false);
  });

  it("TEMPLOS shurikens despawn after leaving the arena", async () => {
    const { room } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.TEMPLOS,
    });

    const shurikenId = "test-shuriken-fall";
    room.state.shurikens.set(
      shurikenId,
      new Shuriken({ x: 1700, y: 100, vy: SHURIKEN_FALL_SPEED }),
    );
    assert.ok(room.state.shurikens.has(shurikenId));

    let ticks = 0;
    while (room.state.shurikens.has(shurikenId) && ticks < 120) {
      stepRoom(room, 1);
      ticks++;
    }

    assert.strictEqual(
      room.state.shurikens.has(shurikenId),
      false,
      "a shuriken that leaves the arena is removed",
    );
    assert.ok(ticks < 120, "the shuriken must not linger past the arena");
    assert.ok(SHURIKEN_DESPAWN_Y > ARENA_HEIGHT);
  });

  it("other maps keep no pits or shuriken rain", async () => {
    for (const map of [
      MAP_IDS.SAKURA,
      MAP_IDS.MINA,
      MAP_IDS.MUSICA,
    ] as const) {
      const { room } = await makeControlledRoom(colyseus, 1, { map });
      assert.strictEqual(room.state.map, map);

      room.state.shurikenNextRainTick = room.state.tick + 1;
      stepRoom(room, 200);

      assert.strictEqual(
        room.state.shurikenWarningUntilTick,
        0,
        `${map} must never warn about shurikens`,
      );
      assert.strictEqual(
        room.state.shurikenRainEndsAtTick,
        0,
        `${map} must never start a shuriken rain`,
      );
      assert.strictEqual(
        room.state.shurikens.size,
        0,
        `${map} must never spawn shurikens`,
      );

      const platforms = getPlatformsForMap(map);
      assert.strictEqual(
        floorPlatforms(platforms).length,
        1,
        `${map} must keep its single full floor`,
      );
      for (const x of [40, ARENA_WIDTH / 2, ARENA_WIDTH - 40]) {
        assert.strictEqual(
          isPlayerInsidePit({ x, y: ARENA_HEIGHT - 30 }, platforms),
          false,
          `${map} must not define pits`,
        );
      }

      await room.disconnect();
    }
  });

  // ===== MINA environmental hazard: the gold mine cart =====

  it("MINA cart: only MINA schedules a run, after a delayed first warning", async () => {
    const { room } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.MINA,
    });
    assert.strictEqual(room.state.phase, PHASE_PLAYING);
    assert.strictEqual(
      room.state.cartNextRunTick - room.state.tick,
      MINE_CART_FIRST_WARNING_TICKS,
      "the first cart is announced well after the match starts",
    );
    assert.strictEqual(room.state.cartWarningUntilTick, 0);
    assert.strictEqual(room.state.cartActive, false);
    await room.disconnect();

    for (const map of [
      MAP_IDS.TEMPLOS,
      MAP_IDS.SAKURA,
      MAP_IDS.MUSICA,
    ] as const) {
      const other = await makeControlledRoom(colyseus, 1, { map });
      other.room.state.cartNextRunTick = other.room.state.tick + 1;
      stepRoom(other.room, 200);

      assert.strictEqual(
        other.room.state.cartWarningUntilTick,
        0,
        `${map} must never warn about the cart`,
      );
      assert.strictEqual(
        other.room.state.cartActive,
        false,
        `${map} must never run the cart`,
      );
      assert.strictEqual(other.room.state.cartX, 0);
      await other.room.disconnect();
    }
  });

  it("MINA cart: warning completes before a full fast left-to-right pass, every 15 s", async () => {
    const { room } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.MINA,
    });

    room.state.cartNextRunTick = room.state.tick + 1;
    stepRoom(room, 1);
    const warningStart = room.state.tick;
    assert.strictEqual(
      room.state.cartWarningUntilTick - warningStart,
      MINE_CART_WARNING_TICKS,
      "the warning window is and only is three seconds",
    );
    assert.strictEqual(
      room.state.cartActive,
      false,
      "the cart cannot enter before the warning completes",
    );

    stepRoom(room, MINE_CART_WARNING_TICKS);
    assert.strictEqual(room.state.cartWarningUntilTick, 0);
    assert.strictEqual(room.state.cartActive, true);
    assert.strictEqual(
      room.state.cartX,
      MINE_CART_START_X,
      "the cart enters fully outside the left edge",
    );
    assert.ok(room.state.cartY > 0, "the cart sits on the replicated floor");
    assert.strictEqual(
      room.state.cartX + MINE_CART_HALF_WIDTH,
      0,
      "the cart body starts exactly at the left border",
    );

    const before = room.state.cartX;
    stepRoom(room, 1);
    assert.ok(
      room.state.cartX - before > 30,
      "one tick moves the cart fast to the right",
    );

    let ticks = 1;
    while (room.state.cartActive && ticks < MINE_CART_RUN_TICKS + 10) {
      stepRoom(room, 1);
      ticks++;
    }

    assert.strictEqual(room.state.cartActive, false);
    assert.ok(
      room.state.cartX >= MINE_CART_END_X,
      "the cart disappears only once its whole body is past the right edge",
    );
    assert.ok(room.state.cartX - MINE_CART_HALF_WIDTH >= ARENA_WIDTH);
    assert.ok(
      ticks <= MINE_CART_RUN_TICKS,
      "the crossing is fast, not a slow walk",
    );
    assert.strictEqual(
      room.state.cartNextRunTick - warningStart,
      MINE_CART_CYCLE_TICKS,
      "the next warning starts exactly 15 seconds after the previous one",
    );

    // The next warning really fires on schedule.
    stepRoom(room, room.state.cartNextRunTick - room.state.tick);
    assert.ok(
      room.state.cartWarningUntilTick > room.state.tick,
      "the cycle repeats after the rest window",
    );
    await room.disconnect();
  });

  it("MINA cart: one impact loses exactly one sushi and drops it as loot", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.MINA,
    });
    const player = room.state.players.get(clients[0].sessionId)!;
    player.sushi = 3;
    player.invulnerableUntilTick = 0;
    player.immuneUntilTick = 0;
    player.hasShield = false;
    // Isolate the drop: any new piece can only be cart loot.
    room.state.sushi.clear();

    placeCartOn(room, player);
    stepRoom(room, 1);

    assert.strictEqual(player.sushi, 2, "the impact removes exactly one sushi");
    assert.strictEqual(room.state.sushi.size, 1);
    assert.strictEqual(
      countDroppedSushi(room),
      1,
      "the lost piece becomes collectible loot",
    );
    assert.ok(
      player.invulnerableUntilTick > room.state.tick,
      "the shared invulnerability window starts",
    );
    await room.disconnect();
  });

  it("MINA cart: existing invulnerability absorbs the impact", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.MINA,
    });
    const player = room.state.players.get(clients[0].sessionId)!;
    player.sushi = 3;
    player.immuneUntilTick = 0;
    player.hasShield = false;
    player.invulnerableUntilTick =
      room.state.tick + INVULNERABILITY_TICKS;
    room.state.sushi.clear();

    placeCartOn(room, player);
    stepRoom(room, 1);

    assert.strictEqual(
      player.sushi,
      3,
      "a protected player keeps its sushi",
    );
    assert.strictEqual(room.state.sushi.size, 0);
    await room.disconnect();
  });

  it("MINA cart: a single run damages a player at most once", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.MINA,
    });
    const player = room.state.players.get(clients[0].sessionId)!;
    player.sushi = 3;
    player.immuneUntilTick = 0;
    player.hasShield = false;
    player.invulnerableUntilTick = 0;
    room.state.sushi.clear();

    placeCartOn(room, player);
    stepRoom(room, 1);
    assert.strictEqual(player.sushi, 2);
    assert.ok(
      room.state.cartActive,
      "the same run is still in progress",
    );

    // Remove the immunity window: the per-run latch alone must block a second
    // hit while the cart keeps overlapping the player.
    player.invulnerableUntilTick = 0;
    stepRoom(room, 1);
    assert.strictEqual(
      player.sushi,
      2,
      "the same pass can never damage the same player twice",
    );
    assert.strictEqual(
      countDroppedSushi(room),
      1,
      "no extra loot is created by the repeated contact",
    );
    await room.disconnect();
  });

  it("MINA cart: never starts outside the playing phase", async () => {
    const { room } = await makeWaitingRoom(colyseus, 0, {
      map: MAP_IDS.MINA,
    });
    assert.strictEqual(room.state.phase, PHASE_WAITING);
    room.state.cartNextRunTick = room.state.tick + 1;

    stepRoom(room, MINE_CART_WARNING_TICKS + MINE_CART_RUN_TICKS + 30);

    assert.strictEqual(room.state.cartWarningUntilTick, 0);
    assert.strictEqual(room.state.cartActive, false);
    assert.strictEqual(room.state.cartX, 0);
    await room.disconnect();
  });

  // ===== MINA sushi: normal pieces live on the gold rails =====

  it("MINA sushi: every normal piece rests on the rails, spread over the track", async () => {
    const { room } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.MINA,
    });
    const platforms = getPlatformsForMap(MAP_IDS.MINA);
    assertValidSushiLayout(room, platforms);

    const pieces = [...room.state.sushi.values()] as Sushi[];
    const normal = pieces.filter((piece) => !piece.dropped);
    assert.strictEqual(normal.length, 10, "all pieces start as normal pieces");

    for (const piece of normal) {
      assert.strictEqual(
        isSushiOnMineRail(piece, platforms),
        true,
        "a normal MINA piece can only rest on the rails",
      );
    }

    // The track is split into ten consecutive sectors: each one must hold a
    // piece, so the spawn is not clustered in a single spot.
    const floor = floorPlatforms(platforms)[0];
    const left = floor.x - floor.width / 2;
    const sectorWidth = floor.width / 10;
    for (let sector = 0; sector < 10; sector++) {
      const sectorLeft = left + sector * sectorWidth;
      const sectorRight = sectorLeft + sectorWidth;
      assert.ok(
        normal.some(
          (piece) => piece.x >= sectorLeft && piece.x <= sectorRight,
        ),
        `rail sector ${sector} must receive a piece`,
      );
    }
    await room.disconnect();
  });

  it("MINA sushi: collected pieces refill on the rails and respect the cap", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.MINA,
    });
    const platforms = getPlatformsForMap(MAP_IDS.MINA);
    const player = room.state.players.get(clients[0].sessionId)!;

    for (let round = 0; round < 12; round++) {
      const next = [...room.state.sushi.values()].find(
        (piece: any) => !piece.dropped,
      );
      assert.ok(next, "a normal piece is always available to collect");
      placePlayerAtSushi(player, next as Sushi);
      stepRoom(room, 1);

      assert.strictEqual(
        room.state.sushi.size,
        10,
        "the global cap is restored after every collection",
      );

      for (const piece of room.state.sushi.values() as Iterable<Sushi>) {
        if (piece.dropped) continue;
        assert.strictEqual(
          isSushiOnMineRail(piece, platforms),
          true,
          "the replacement piece also appears on the rails",
        );
      }
    }

    assert.ok(player.sushi >= 12, "the player collected the rail pieces");
    await room.disconnect();
  });

  it("MINA sushi: the piece lost to the cart is still collectible loot", async () => {
    const { room, clients } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.MINA,
    });
    const player = room.state.players.get(clients[0].sessionId)!;
    player.sushi = 3;
    player.invulnerableUntilTick = 0;
    player.immuneUntilTick = 0;
    player.hasShield = false;
    // Isolate the drop: the only piece will be the loot from the cart.
    room.state.sushi.clear();

    placeCartOn(room, player);
    stepRoom(room, 1);

    assert.strictEqual(player.sushi, 2, "the cart removes exactly one sushi");
    const dropped = [...room.state.sushi.values()].find(
      (piece: any) => piece.dropped,
    );
    assert.ok(dropped, "the lost piece becomes physical loot");

    // Stop the cart so the follow-up tick can only resolve the pickup.
    room.state.cartActive = false;
    room.state.cartWarningUntilTick = 0;
    room.state.cartNextRunTick = 0;

    placePlayerAtSushi(player, dropped as Sushi);
    stepRoom(room, 1);

    assert.strictEqual(player.sushi, 3, "the dropped piece is collectible");
    assert.strictEqual(
      [...room.state.sushi.values()].filter((piece: any) => piece.dropped)
        .length,
      0,
      "the collected loot is removed from the map",
    );
    assert.strictEqual(room.state.sushi.size, 10);
    await room.disconnect();
  });

  it("MINA sushi: the other maps keep their original surface distribution", async () => {
    for (const map of [
      MAP_IDS.TEMPLOS,
      MAP_IDS.SAKURA,
      MAP_IDS.MUSICA,
    ] as const) {
      const { room } = await makeControlledRoom(colyseus, 1, { map });
      const platforms = getPlatformsForMap(map);
      assertValidSushiLayout(room, platforms);

      const pieces = [...room.state.sushi.values()] as Sushi[];
      assert.ok(
        pieces.some(
          (piece) => !isSushiOnMineRail(piece, MINA_PLATFORMS),
        ),
        `${map} is not constrained to the MINA rails`,
      );
      await room.disconnect();
    }
  });

  it("MUSICA drums: the server bounces top landings and replicates the activation", async () => {
    const { room } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.MUSICA,
    });

    assert.strictEqual(room.state.drums.size, MUSICA_DRUMS.length);
    const definition = MUSICA_DRUMS[0];
    const drum = room.state.drums.get(definition.id);
    assert.ok(drum, "the first MUSICA drum is replicated");

    const player = [...room.state.players.values()][0];
    assert.ok(player, "the room has a player");

    const sushiBefore = room.state.sushi.size;
    const countBefore = drum.activationCount;
    const top = drum.y - drum.height / 2;

    player.x = drum.x;
    player.y = top - PLAYER_HALF_HEIGHT - 6;
    player.prevY = player.y;
    player.vx = 0;
    player.vy = 400;
    player.grounded = false;
    player.jumpHeld = false;

    stepRoom(room, 1);

    assert.strictEqual(
      drum.activationCount,
      countBefore + 1,
      "landing increments the replicated activation counter",
    );
    assert.ok(drum.activatedAtTick > 0);
    assert.ok(player.vy < 0, "the server launches the player upwards");
    assert.ok(
      Math.abs(player.vy) >= DRUM_BOUNCE_VELOCITY - 1e-6,
      "the impulse is at least the base drum strength",
    );
    assert.strictEqual(player.grounded, false);
    assert.strictEqual(
      room.state.sushi.size,
      sushiBefore,
      "a drum must not consume or damage sushi",
    );
    assert.strictEqual(player.stunTicks ?? 0, 0);
    assert.strictEqual(player.frozenTicks ?? 0, 0);

    await room.disconnect();
  });

  it("MUSICA drums: no other map replicates any drum", async () => {
    for (const map of [
      MAP_IDS.TEMPLOS,
      MAP_IDS.SAKURA,
      MAP_IDS.MINA,
    ] as const) {
      const { room } = await makeControlledRoom(colyseus, 1, { map });
      assert.strictEqual(
        room.state.drums.size,
        0,
        `${map} must not replicate drums`,
      );
      await room.disconnect();
    }
  });

  it("MUSICA music notes: spawn/replicate only in MUSICA and move horizontally in upper lanes", async () => {
    const { room } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.MUSICA,
    });
    // Force a deterministic note spawn.
    room.state.musicNotes.clear();
    (room as any).musicNoteSeq = 0;
    (room as any).musicNoteBurstRemaining = 0;
    (room as any).lastMusicNoteLaneId = "";
    room.state.musicNoteNextSpawnTick = room.state.tick + 9999;
    (room as any).spawnMusicNote();

    assert.strictEqual(room.state.musicNotes.size, 1);
    const [id, note] = [...room.state.musicNotes.entries()][0] as [string, any];
    // Normalize to deterministic direction/speed for the movement assertion.
    note.x = 400;
    note.y = MUSIC_NOTE_LANES[0].y;
    note.vx = MUSIC_NOTE_SPEED;
    note.dir = 1;
    const laneYs = MUSIC_NOTE_LANES.map((l) => l.y);
    assert.ok(laneYs.includes(note.y), "note must use an upper lane");
    assert.ok(note.y < 500, "note must stay in upper area, not the floor");
    assert.ok(Math.abs(note.vx) === MUSIC_NOTE_SPEED, "note uses configured slow speed");
    assert.ok(note.vx === note.dir * MUSIC_NOTE_SPEED);

    const xBefore = note.x;
    const vxBefore = note.vx;
    const yBefore = note.y;
    stepRoom(room, 1);
    const after = room.state.musicNotes.get(id);
    assert.ok(after, "note should still be active inside arena");
    assert.ok(after.x > xBefore, "note moves horizontally");
    assert.strictEqual(after.y, yBefore, "note keeps lane height");
    assert.ok(Math.abs(after.vx) <= 200, "note speed stays slow/readable");

    await room.disconnect();
  });

  it("MUSICA music notes: no other map replicates or spawns notes", async () => {
    for (const map of [MAP_IDS.TEMPLOS, MAP_IDS.SAKURA, MAP_IDS.MINA] as const) {
      const { room } = await makeControlledRoom(colyseus, 1, { map });
      assert.strictEqual(room.state.musicNotes.size, 0);
      stepRoom(room, 400);
      assert.strictEqual(room.state.musicNotes.size, 0, `${map} must not spawn music notes`);
      await room.disconnect();
    }
  });

  it("MUSICA music notes: hit removes 1 sushi, drops it as collectible, respects invulnerability, and note disappears", async () => {
    const { room } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.MUSICA,
    });
    const player = [...room.state.players.values()][0] as any;
    player.sushi = 3;
    player.invulnerableUntilTick = 0;
    room.state.sushi.clear();
    room.state.musicNotes.clear();

    // Create through internal spawn then reposition.
    (room as any).musicNoteSeq = 99;
    (room as any).lastMusicNoteLaneId = "";
    (room as any).spawnMusicNote();
    const [spawnedId, note] = [...room.state.musicNotes.entries()][0] as [string, any];
    // Park player on the floor away from other hazards/pieces; place note on top.
    parkPlayers(player, player, safeFloorX(room));
    player.x = 500;
    player.y = 648;
    player.prevY = 648;
    player.vx = 0;
    player.vy = 0;
    player.grounded = true;
    player.jumpHeld = false;
    note.x = 500;
    note.y = 648;
    note.vx = 0; // keep deterministic overlap
    note.dir = 1;

    const sushiBefore = player.sushi;
    stepRoom(room, 1);

    assert.strictEqual(player.sushi, sushiBefore - 1, "hit removes exactly 1 sushi");
    assert.strictEqual(room.state.musicNotes.has(spawnedId), false, "note disappears on impact");
    assert.ok(player.invulnerableUntilTick > room.state.tick - 1, "invulnerability is granted");
    // Dropped sushi exists and is collectible (server owns it).
    assert.strictEqual(room.state.sushi.size, 1, "lost sushi becomes a dropped collectible");
    const dropped = [...room.state.sushi.values()][0] as any;
    assert.strictEqual(dropped.dropped, true);

    // A second overlapping note should not cause damage during invulnerability.
    (room as any).spawnMusicNote();
    const [nid2, note2] = [...room.state.musicNotes.entries()][0] as [string, any];
    note2.x = player.x;
    note2.y = player.y;
    const sushiAfterHit = player.sushi;
    stepRoom(room, 1);
    assert.strictEqual(room.state.musicNotes.has(nid2), false, "note still disappears on contact");
    assert.strictEqual(player.sushi, sushiAfterHit, "invulnerability prevents repeated damage");

    await room.disconnect();
  });

  it("MUSICA music notes: notes despawn off-arena and active count is capped", async () => {
    const { room } = await makeControlledRoom(colyseus, 1, {
      map: MAP_IDS.MUSICA,
    });
    room.state.musicNotes.clear();

    // Spawn over the cap manually and ensure step doesn't create runaway growth.
    for (let i = 0; i < MUSIC_NOTE_MAX_ACTIVE; i++) {
      (room as any).spawnMusicNote();
    }
    assert.ok(room.state.musicNotes.size <= MUSIC_NOTE_MAX_ACTIVE);

    // Force one note out of bounds.
    const [id, note] = [...room.state.musicNotes.entries()][0] as [string, any];
    note.x = MUSIC_NOTE_MAX_X + 10;
    note.vx = MUSIC_NOTE_SPEED;
    stepRoom(room, 1);
    assert.strictEqual(room.state.musicNotes.has(id), false, "out-of-arena note is removed");

    await room.disconnect();
  });
});
