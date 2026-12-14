import Phaser from "phaser";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  floorPlatforms,
  raisedPlatforms,
  type Platform,
} from "../shared/constants.js";
import { MAP_IDS, type MapId } from "../shared/maps.js";

/**
 * Per-map stage scenery. Everything drawn here lives at negative depths so the
 * ninjas, sushi, boxes and HUD always stay in front. The geometry is supplied
 * by the caller: this module never changes what is solid.
 */
export function drawMapScenery(
  scene: Phaser.Scene,
  map: MapId,
  platforms: readonly Platform[],
): Phaser.GameObjects.GameObject[] {
  // Track every object added by the scenery so the scene can rebuild the stage
  // if the room turns out to use a different map than the menu preview.
  const first = scene.children.list.length;
  switch (map) {
    case MAP_IDS.TEMPLOS:
      drawTemplos(scene, platforms);
      break;
    case MAP_IDS.SAKURA:
      drawSakura(scene, platforms);
      break;
    case MAP_IDS.MINA:
      drawMina(scene, platforms);
      break;
    case MAP_IDS.MUSICA:
    default:
      drawMusica(scene, platforms);
  }
  return scene.children.list.slice(first);
}

const W = ARENA_WIDTH;
const H = ARENA_HEIGHT;

type G = Phaser.GameObjects.Graphics;

function graphics(
  scene: Phaser.Scene,
  depth: number,
  scrollFactor = 1,
): G {
  const g = scene.add.graphics().setDepth(depth);
  if (scrollFactor !== 1) g.setScrollFactor(scrollFactor, scrollFactor);
  return g;
}

/** Fill a vertical gradient with hard pixel bands. */
function skyBands(
  g: G,
  colors: readonly number[],
  top = 0,
  bottom = H,
): void {
  const band = (bottom - top) / colors.length;
  colors.forEach((color, index) => {
    g.fillStyle(color, 1);
    g.fillRect(-400, top + index * band, W + 800, Math.ceil(band) + 1);
  });
}

/** Blocky pixel disc, aligned to the pixel grid. */
function pixelDisc(
  g: G,
  cx: number,
  cy: number,
  radius: number,
  color: number,
  pixel = 4,
): void {
  g.fillStyle(color, 1);
  const step = Math.max(2, Math.round(pixel));
  for (let y = -radius; y < radius; y += step) {
    const half = Math.sqrt(Math.max(0, radius * radius - y * y));
    const left = Math.round((cx - half) / step) * step;
    const right = Math.round((cx + half) / step) * step;
    g.fillRect(left, cy + y, right - left, step);
  }
}

function platformRect(p: Platform): {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
} {
  return {
    left: p.x - p.width / 2,
    right: p.x + p.width / 2,
    top: p.y - p.height / 2,
    bottom: p.y + p.height / 2,
    width: p.width,
    height: p.height,
  };
}

type Rect = ReturnType<typeof platformRect>;

/** Generic platform shadow so every map keeps a consistent readable 3D edge. */
function platformShadows(g: G, platforms: readonly Platform[]): void {
  for (const p of platforms.slice(1)) {
    const r = platformRect(p);
    g.fillStyle(0x120f1c, 0.32);
    g.fillRect(r.left + 5, r.bottom + 1, p.width, 7);
  }
}

function ambientDot(
  scene: Phaser.Scene,
  x: number,
  y: number,
  size: number,
  color: number,
  alpha: number,
  depth = -1,
): Phaser.GameObjects.Rectangle {
  return scene.add
    .rectangle(x, y, size, size, color, alpha)
    .setDepth(depth);
}

function addPetal(
  scene: Phaser.Scene,
  x: number,
  y: number,
  color: number,
  drift: number,
  duration: number,
  delay: number,
): void {
  const petal = scene.add
    .rectangle(x, y, 5, 3, color, 0.9)
    .setDepth(-1)
    .setAngle(Phaser.Math.Between(0, 180));
  scene.tweens.add({
    targets: petal,
    x: x + drift,
    y: y + 640,
    angle: petal.angle + 240,
    duration,
    delay,
    repeat: -1,
    ease: "Linear",
  });
}

/* ------------------------------------------------------------------ */
/* TEMPLOS                                                             */
/* ------------------------------------------------------------------ */

function drawTemplos(scene: Phaser.Scene, platforms: readonly Platform[]): void {
  scene.cameras.main.setBackgroundColor("#2a2b52");

  const sky = graphics(scene, -100);
  skyBands(sky, [
    0x232554, 0x32376b, 0x4c4e82, 0x74658f, 0xa87d91, 0xd69a86, 0xf0bd8a,
  ]);
  // Setting sun behind the mountains.
  pixelDisc(sky, 1490, 250, 66, 0xffd79a, 5);
  pixelDisc(sky, 1490, 250, 52, 0xffc06a, 5);

  const clouds = graphics(scene, -92, 0.18);
  for (const cloud of [
    { x: 280, y: 130, w: 170 },
    { x: 760, y: 84, w: 120 },
    { x: 1230, y: 168, w: 200 },
    { x: 1760, y: 108, w: 140 },
  ]) {
    clouds.fillStyle(0xffe0c0, 0.28);
    clouds.fillRect(cloud.x, cloud.y, cloud.w, 10);
    clouds.fillRect(cloud.x + 16, cloud.y - 8, cloud.w * 0.62, 10);
    clouds.fillStyle(0xffd0b0, 0.2);
    clouds.fillRect(cloud.x + 34, cloud.y + 10, cloud.w * 0.72, 7);
  }

  const far = graphics(scene, -78, 0.24);
  for (const mountain of [
    { x: 140, base: 520, w: 430, h: 250, color: 0x3b3b6c },
    { x: 620, base: 520, w: 520, h: 320, color: 0x353562 },
    { x: 1180, base: 520, w: 480, h: 280, color: 0x3b3b6c },
    { x: 1780, base: 520, w: 440, h: 240, color: 0x353562 },
  ]) {
    far.fillStyle(mountain.color, 1);
    far.fillTriangle(
      mountain.x - mountain.w / 2,
      mountain.base,
      mountain.x + mountain.w / 2,
      mountain.base,
      mountain.x,
      mountain.base - mountain.h,
    );
    far.fillStyle(0x4b4b80, 0.8);
    far.fillTriangle(
      mountain.x - mountain.w * 0.32,
      mountain.base,
      mountain.x + mountain.w * 0.05,
      mountain.base,
      mountain.x,
      mountain.base - mountain.h,
    );
  }

  const near = graphics(scene, -58, 0.42);
  templeSilhouette(near, 330, 610, 1.15, 0x2b2338, 0x6b2f3a);
  templeSilhouette(near, 1660, 600, 1.35, 0x2b2338, 0x6b2f3a);
  torii(near, 600, 640, 1.05, 0x7c2f37);
  torii(near, 1380, 630, 0.9, 0x6e2932);

  // Foreground pine silhouettes framing the view.
  const pines = graphics(scene, -38);
  for (const pine of [
    { x: 40, y: 640, s: 1.2 },
    { x: 1880, y: 650, s: 1.4 },
  ]) {
    pines.fillStyle(0x1b2630, 1);
    pines.fillRect(pine.x - 7 * pine.s, pine.y - 230 * pine.s, 14 * pine.s, 230 * pine.s);
    for (let i = 0; i < 4; i++) {
      const w = (150 - i * 26) * pine.s;
      pines.fillTriangle(
        pine.x - w / 2,
        pine.y - (90 + i * 44) * pine.s,
        pine.x + w / 2,
        pine.y - (90 + i * 44) * pine.s,
        pine.x,
        pine.y - (170 + i * 44) * pine.s,
      );
    }
  }

  drawTemplosFloor(scene, platforms);
  drawTemplosPlatforms(scene, platforms);
  addLanterns(scene, [
    { x: 250, y: 190, s: 1 },
    { x: 1680, y: 160, s: 1.1 },
    { x: 760, y: 120, s: 0.8 },
    { x: 1180, y: 205, s: 0.9 },
  ]);

  // Warm fireflies drifting over the courtyard.
  for (let i = 0; i < 12; i++) {
    const x = 80 + i * 155 + Phaser.Math.Between(-30, 30);
    const y = 380 + Phaser.Math.Between(-80, 170);
    const dot = ambientDot(scene, x, y, 4, 0xffcf7a, 0.5);
    scene.tweens.add({
      targets: dot,
      y: y - Phaser.Math.Between(18, 44),
      alpha: { from: 0.15, to: 0.85 },
      duration: Phaser.Math.Between(1600, 3200),
      delay: Phaser.Math.Between(0, 1400),
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
  }
}

function templeSilhouette(
  g: G,
  cx: number,
  base: number,
  scale: number,
  body: number,
  roof: number,
): void {
  g.fillStyle(body, 1);
  g.fillRect(cx - 100 * scale, base - 92 * scale, 200 * scale, 92 * scale);
  g.fillStyle(roof, 1);
  // Stepped pagoda roof tiers.
  for (let tier = 0; tier < 3; tier++) {
    const y = base - (110 + tier * 52) * scale;
    const half = (130 - tier * 26) * scale;
    g.fillRect(cx - half, y, half * 2, 14 * scale);
    g.fillRect(cx - half + 18 * scale, y - 10 * scale, half * 2 - 36 * scale, 10 * scale);
    g.fillStyle(0xd6a35a, 0.8);
    g.fillRect(cx - half, y, half * 2, 3 * scale);
    g.fillStyle(roof, 1);
  }
  g.fillStyle(0x1d1a2b, 1);
  for (let i = -2; i <= 2; i++) {
    g.fillRect(cx + i * 38 * scale, base - 70 * scale, 9 * scale, 70 * scale);
  }
  g.fillStyle(0xffd27a, 0.5);
  for (let i = -1; i <= 1; i++) {
    g.fillRect(cx + i * 52 * scale - 5, base - 44 * scale, 10 * scale, 16 * scale);
  }
}

function torii(
  g: G,
  cx: number,
  base: number,
  scale: number,
  color: number,
): void {
  g.fillStyle(color, 1);
  g.fillRect(cx - 56 * scale, base - 132 * scale, 12 * scale, 132 * scale);
  g.fillRect(cx + 44 * scale, base - 132 * scale, 12 * scale, 132 * scale);
  g.fillRect(cx - 92 * scale, base - 148 * scale, 184 * scale, 12 * scale);
  g.fillRect(cx - 78 * scale, base - 168 * scale, 156 * scale, 10 * scale);
  g.fillRect(cx - 70 * scale, base - 112 * scale, 140 * scale, 9 * scale);
  g.fillStyle(0x241923, 1);
  g.fillRect(cx - 92 * scale, base - 148 * scale, 184 * scale, 3 * scale);
  g.fillStyle(0xd6a35a, 0.8);
  g.fillRect(cx - 78 * scale, base - 168 * scale, 156 * scale, 2 * scale);
}

function addLanterns(
  scene: Phaser.Scene,
  lanterns: readonly { x: number; y: number; s: number }[],
): void {
  for (const lantern of lanterns) {
    const { x, y, s } = lantern;
    const glow = scene.add
      .circle(x, y + 12 * s, 34 * s, 0xffc56b, 0.16)
      .setDepth(-37);
    scene.add
      .rectangle(x, y, 2 * s, 46 * s, 0x2a2030, 1)
      .setDepth(-36);
    scene.add
      .rectangle(x, y + 8 * s, 16 * s, 22 * s, 0x7a2d31, 1)
      .setDepth(-36);
    scene.add
      .rectangle(x, y - 4 * s, 20 * s, 4 * s, 0x2a2030, 1)
      .setDepth(-35);
    scene.add
      .rectangle(x, y + 20 * s, 14 * s, 3 * s, 0x2a2030, 1)
      .setDepth(-35);
    scene.add
      .rectangle(x, y + 8 * s, 8 * s, 14 * s, 0xffd58a, 0.85)
      .setDepth(-35);
    scene.tweens.add({
      targets: glow,
      alpha: { from: 0.08, to: 0.3 },
      scale: { from: 0.92, to: 1.08 },
      duration: Phaser.Math.Between(1200, 2100),
      delay: Phaser.Math.Between(0, 900),
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
  }
}

function drawTemplosFloor(
  scene: Phaser.Scene,
  platforms: readonly Platform[],
): void {
  const floors = floorPlatforms(platforms);
  if (floors.length === 0) return;

  const floorTop = platformRect(floors[0]).top;

  // The void below the courtyards is what makes the gaps read as real pits.
  const pit = graphics(scene, -11);
  pit.fillStyle(0x0d0b14, 1);
  pit.fillRect(0, floorTop, W, H - floorTop);
  pit.fillStyle(0x241b2a, 1);
  for (let x = 20; x < W; x += 74) {
    pit.fillTriangle(
      x,
      H,
      x + 22,
      H,
      x + 11,
      H - 30 - ((x / 74) % 3) * 8,
    );
  }

  const g = graphics(scene, -10);
  for (const floor of floors) {
    const r = platformRect(floor);
    g.fillStyle(0x3a3038, 1);
    g.fillRect(r.left, r.top, r.width, r.height);
    g.fillStyle(0x5c4b4d, 1);
    g.fillRect(r.left, r.top, r.width, 9);
    g.fillStyle(0x8a6a5a, 1);
    g.fillRect(r.left, r.top, r.width, 3);

    // Stone tiles and mossy cracks, clipped to this solid segment.
    for (let x = Math.ceil(r.left / 96) * 96; x < r.right; x += 96) {
      if (x < r.left) continue;
      g.fillStyle(0x2c252d, 0.8);
      g.fillRect(x, r.top + 14, 4, floor.height - 14);
      g.fillStyle(0x6d5952, 0.65);
      g.fillRect(x + 24, r.top + 24, 34, 5);
      g.fillRect(x + 64, r.top + 38, 18, 4);
    }
    g.fillStyle(0x40553d, 0.85);
    for (let x = r.left + 30; x < r.right; x += 150) {
      g.fillRect(x, r.top - 3, 18, 5);
      g.fillRect(x + 8, r.top - 6, 5, 5);
    }
  }
}

function drawTemplosPlatforms(
  scene: Phaser.Scene,
  platforms: readonly Platform[],
): void {
  const floors = floorPlatforms(platforms);
  const floorTop = floors.length > 0 ? platformRect(floors[0]).top : H;
  const g = graphics(scene, -8);

  raisedPlatforms(platforms).forEach((p, index) => {
    const r = platformRect(p);
    // The whole temple is built from the blocking rectangle: the roof top is
    // exactly the walkable surface while the facade hangs below it.
    drawTempleFacade(g, r, floorTop, index);
    drawTempleRoof(g, r, index);
  });
}

interface TemplePalette {
  wall: number;
  trim: number;
  plaster: number;
}

const TEMPLE_PALETTES: readonly TemplePalette[] = [
  { wall: 0x5a3b2e, trim: 0x8e3438, plaster: 0xcdbb96 },
  { wall: 0x4b342b, trim: 0x9a3d3d, plaster: 0xd6c6a2 },
  { wall: 0x61412f, trim: 0x7a2f37, plaster: 0xc9b58e },
  { wall: 0x54382c, trim: 0x8e3438, plaster: 0xd2c09b },
];

/** Wooden Japanese building under a roof platform (purely decorative). */
function drawTempleFacade(g: G, r: Rect, floorTop: number, index: number): void {
  const palette = TEMPLE_PALETTES[index % TEMPLE_PALETTES.length];
  const height = floorTop - r.bottom;
  if (height <= 0) return;

  // Timber frame and plaster panels.
  g.fillStyle(palette.wall, 1);
  g.fillRect(r.left + 4, r.bottom, r.width - 8, height);
  g.fillStyle(palette.plaster, 0.92);
  g.fillRect(r.left + 12, r.bottom + 10, r.width - 24, Math.max(0, height - 20));

  // Vertical posts along the facade.
  g.fillStyle(palette.wall, 1);
  for (let x = r.left + 12; x <= r.right - 16; x += 32) {
    g.fillRect(x, r.bottom, 5, height);
  }

  // Horizontal beams: the tall central pagoda gets an extra storey band.
  g.fillStyle(palette.trim, 1);
  g.fillRect(r.left + 4, r.bottom + 4, r.width - 8, 5);
  if (height > 150) {
    g.fillRect(r.left + 8, r.bottom + 82, r.width - 16, 4);
    g.fillRect(r.left + 8, r.bottom + 154, r.width - 16, 4);
  }

  // Warm lattice windows, repeated when the building is tall enough.
  const rows = Math.max(1, Math.floor((height - 44) / 62));
  for (let row = 0; row < rows; row++) {
    const wy = r.bottom + 24 + row * 62;
    if (wy + 26 > floorTop - 12) break;
    for (let x = r.left + 24; x <= r.right - 44; x += 46) {
      g.fillStyle(0x2a1f24, 1);
      g.fillRect(x - 2, wy - 2, 26, 28);
      g.fillStyle(0xffcf7a, 0.9);
      g.fillRect(x, wy, 22, 24);
      g.fillStyle(0x4a2b22, 1);
      g.fillRect(x + 9, wy, 3, 24);
      g.fillRect(x, wy + 10, 22, 3);
    }
  }

  // Entrance and stone foundation sitting flush on the ground.
  const doorWidth = Math.min(44, r.width * 0.32);
  const doorHeight = Math.min(58, height - 14);
  if (doorHeight > 18) {
    g.fillStyle(0x241a1d, 1);
    g.fillRect(r.left + r.width / 2 - doorWidth / 2, floorTop - doorHeight, doorWidth, doorHeight);
    g.fillStyle(0x8e3438, 0.8);
    g.fillRect(r.left + r.width / 2 - doorWidth / 2 + 4, floorTop - doorHeight + 4, 4, doorHeight - 4);
  }
  g.fillStyle(0x3d3540, 1);
  g.fillRect(r.left, floorTop - 10, r.width, 10);
  g.fillStyle(0x554a52, 1);
  g.fillRect(r.left, floorTop - 10, r.width, 3);
}

/** Tiled temple roof whose top edge is the exact collision surface. */
function drawTempleRoof(g: G, r: Rect, index: number): void {
  const cx = (r.left + r.right) / 2;

  // Dark slate roof body.
  g.fillStyle(0x3a3948, 1);
  g.fillRect(r.left, r.top, r.width, r.height);
  g.fillStyle(0x586078, 1);
  g.fillRect(r.left, r.top, r.width, 4);
  g.fillStyle(0x8d97b3, 1);
  g.fillRect(r.left, r.top, r.width, 2);

  // Vertical tile ridges and the darker eave edge.
  g.fillStyle(0x2b2a36, 0.9);
  for (let x = r.left + 8; x < r.right - 6; x += 14) {
    g.fillRect(x, r.top + 4, 3, r.height - 4);
  }
  g.fillStyle(0x252431, 1);
  g.fillRect(r.left, r.bottom - 3, r.width, 3);

  // Upturned roof corners, kept inside the collision width.
  g.fillStyle(0x3a3948, 1);
  g.fillTriangle(r.left, r.top + 6, r.left, r.bottom, r.left + 12, r.bottom);
  g.fillTriangle(r.right, r.top + 6, r.right, r.bottom, r.right - 12, r.bottom);

  // Vermilion under-eave and wooden brackets.
  g.fillStyle(0x8e3438, 1);
  g.fillRect(r.left + 4, r.bottom - 6, r.width - 8, 3);
  g.fillStyle(0x3b2620, 1);
  for (let x = r.left + 12; x < r.right - 12; x += 28) {
    g.fillRect(x, r.bottom, 5, 10);
  }

  // Golden ridge ornament; it stays below the walkable top edge.
  g.fillStyle(0xd6a35a, 1);
  g.fillRect(cx - 13, r.top + 2, 26, 3);
  g.fillStyle(0xffe2a0, 0.8);
  g.fillRect(cx - 5, r.top + 1, 10, 2);

  // Hanging paper lantern under some roofs.
  if (index % 2 === 1) {
    g.fillStyle(0x2a2030, 1);
    g.fillRect(cx - 1, r.bottom + 8, 2, 12);
    g.fillStyle(0xffd58a, 0.85);
    g.fillRect(cx - 6, r.bottom + 20, 12, 12);
    g.fillStyle(0x8e3438, 1);
    g.fillRect(cx - 7, r.bottom + 18, 14, 3);
  }
}

/* ------------------------------------------------------------------ */
/* SAKURA                                                              */
/* ------------------------------------------------------------------ */

function drawSakura(scene: Phaser.Scene, platforms: readonly Platform[]): void {
  scene.cameras.main.setBackgroundColor("#2b2f5e");

  const sky = graphics(scene, -100);
  skyBands(sky, [
    0x252b5c, 0x363a70, 0x585282, 0x80658e, 0xa97791, 0xcf8fa0, 0xf0b7c0,
  ]);
  const sun = graphics(scene, -95);
  pixelDisc(sun, 1530, 180, 54, 0xffe1ea, 5);
  pixelDisc(sun, 1530, 180, 40, 0xffc8d8, 5);

  const clouds = graphics(scene, -90, 0.2);
  for (const cloud of [
    { x: 130, y: 92, w: 180 },
    { x: 660, y: 150, w: 130 },
    { x: 1120, y: 70, w: 210 },
    { x: 1660, y: 190, w: 150 },
  ]) {
    clouds.fillStyle(0xffe1ea, 0.3);
    clouds.fillRect(cloud.x, cloud.y, cloud.w, 9);
    clouds.fillRect(cloud.x + 22, cloud.y - 8, cloud.w * 0.55, 9);
  }

  const far = graphics(scene, -76, 0.25);
  far.fillStyle(0x4d4b82, 1);
  for (let x = -200; x <= W + 200; x += 260) {
    far.fillTriangle(x, 500, x + 260, 500, x + 130, 300);
  }
  far.fillStyle(0x5c5a91, 0.85);
  for (let x = -100; x <= W + 100; x += 310) {
    far.fillTriangle(x, 520, x + 240, 520, x + 110, 360);
  }

  // Dense cherry line on the horizon.
  const treeLine = graphics(scene, -56, 0.4);
  for (let x = -40; x <= W + 40; x += 92) {
    const height = 90 + ((x / 92) % 3) * 26;
    treeLine.fillStyle(0x4a3038, 1);
    treeLine.fillRect(x - 4, 560 - height, 8, height);
    pixelDisc(treeLine, x, 548 - height, 46, 0x9d5c7c, 5);
    pixelDisc(treeLine, x - 14, 556 - height, 28, 0xc77a98, 5);
    pixelDisc(treeLine, x + 16, 552 - height, 24, 0xe7a1b6, 5);
  }

  // Large foreground trees frame both sides.
  const trees = graphics(scene, -34);
  cherryTree(trees, 150, 650, 1.35);
  cherryTree(trees, 1780, 660, 1.55);
  cherryTree(trees, 980, 650, 0.8);

  drawSakuraFloor(scene, platforms[0]);
  drawSakuraPlatforms(scene, platforms);

  // Falling petals across the whole stage.
  const petals = [0xffc8d8, 0xf2a7bf, 0xffe0e8, 0xd980a2];
  for (let i = 0; i < 22; i++) {
    addPetal(
      scene,
      (i * 173 + 40) % W,
      -40 - (i % 6) * 90,
      petals[i % petals.length],
      Phaser.Math.Between(-70, 70),
      Phaser.Math.Between(9000, 16000),
      Phaser.Math.Between(0, 5000),
    );
  }
}

function cherryTree(g: G, x: number, base: number, scale: number): void {
  g.fillStyle(0x4a2d34, 1);
  g.fillRect(x - 9 * scale, base - 250 * scale, 18 * scale, 250 * scale);
  g.fillRect(x - 38 * scale, base - 180 * scale, 34 * scale, 12 * scale);
  g.fillRect(x + 4 * scale, base - 210 * scale, 40 * scale, 12 * scale);
  g.fillRect(x - 62 * scale, base - 250 * scale, 26 * scale, 10 * scale);
  g.fillRect(x + 36 * scale, base - 272 * scale, 26 * scale, 10 * scale);

  const clusters = [
    { dx: -68, dy: -280, r: 54, c: 0xa85f80 },
    { dx: -18, dy: -330, r: 66, c: 0xc17494 },
    { dx: 56, dy: -300, r: 58, c: 0xd98da6 },
    { dx: 22, dy: -372, r: 46, c: 0xe7a2b8 },
    { dx: -92, dy: -330, r: 38, c: 0xc17494 },
    { dx: 102, dy: -348, r: 34, c: 0xa85f80 },
  ];
  for (const cluster of clusters) {
    pixelDisc(
      g,
      x + cluster.dx * scale,
      base + cluster.dy * scale,
      cluster.r * scale,
      cluster.c,
      5,
    );
  }
  g.fillStyle(0xffd6e4, 0.9);
  for (let i = 0; i < 7; i++) {
    g.fillRect(
      x - 120 * scale + i * 34 * scale,
      base - 360 * scale + (i % 3) * 28 * scale,
      7,
      5,
    );
  }
}

function drawSakuraFloor(scene: Phaser.Scene, floor: Platform): void {
  const g = graphics(scene, -10);
  const r = platformRect(floor);
  g.fillStyle(0x3d5839, 1);
  g.fillRect(r.left, r.top, floor.width, floor.height);
  g.fillStyle(0x668c4b, 1);
  g.fillRect(r.left, r.top, floor.width, 10);
  g.fillStyle(0x86ac62, 1);
  g.fillRect(r.left, r.top, floor.width, 3);
  // Grass tufts, flowers and fallen petals.
  for (let x = 14; x < W; x += 54) {
    g.fillStyle(0x2f492f, 0.9);
    g.fillRect(x, r.top - 4, 4, 6);
    g.fillRect(x + 6, r.top - 7, 4, 9);
    if (x % 162 === 14) {
      g.fillStyle(0xf2a7bf, 0.9);
      g.fillRect(x + 14, r.top - 4, 5, 4);
      g.fillStyle(0xffd6e4, 0.8);
      g.fillRect(x + 34, r.top - 3, 4, 3);
    }
  }
  g.fillStyle(0x2c412d, 0.8);
  for (let x = 0; x < W; x += 120) {
    g.fillRect(x, r.top + 18, 5, floor.height - 18);
  }
}

function drawSakuraPlatforms(scene: Phaser.Scene, platforms: readonly Platform[]): void {
  const floorTop = platformRect(platforms[0]).top;
  const g = graphics(scene, -8);

  platforms.slice(1).forEach((p, index) => {
    const r = platformRect(p);
    // Each platform is a thick horizontal branch growing out of its own
    // cherry trunk. The slab top is the exact collision surface.
    drawCherryBranch(g, r, floorTop, index);
  });
}

const TRUNK_POSITIONS = [0.3, 0.62, 0.42, 0.68, 0.34, 0.64, 0.5];

function drawCherryBranch(g: G, r: Rect, floorTop: number, index: number): void {
  const cx = (r.left + r.right) / 2;
  const trunkX = r.left + r.width * TRUNK_POSITIONS[index % TRUNK_POSITIONS.length];
  const trunkWidth = 22 + (index % 3) * 4;
  const trunkHeight = floorTop - r.bottom;

  // Blossom canopy first so the branch and trunk stay crisp in front of it.
  const clusters = [
    { x: r.left + 4, y: r.top - 14, radius: 30, color: 0xa85f80 },
    { x: cx - 16, y: r.top - 26, radius: 34, color: 0xc17494 },
    { x: r.right - 6, y: r.top - 12, radius: 28, color: 0xd98da6 },
    { x: r.left + 34, y: r.top + 20, radius: 20, color: 0xb4658a },
    { x: r.right - 36, y: r.top + 24, radius: 18, color: 0xe7a2b8 },
  ];
  for (const cluster of clusters) {
    pixelDisc(g, cluster.x, cluster.y, cluster.radius, cluster.color, 5);
  }
  g.fillStyle(0xffd6e4, 0.9);
  for (let i = 0; i < 6; i++) {
    g.fillRect(
      r.left + 12 + i * (r.width - 24) / 5,
      r.top - 22 + (i % 3) * 9,
      6,
      4,
    );
  }

  // Trunk growing from the floor up to the branch, with roots at the base.
  if (trunkHeight > 10) {
    g.fillStyle(0x4a2d34, 1);
    g.fillRect(trunkX - trunkWidth / 2, r.bottom - 2, trunkWidth, trunkHeight + 2);
    g.fillStyle(0x6a423f, 1);
    g.fillRect(trunkX - trunkWidth / 2 + 4, r.bottom + 6, 3, trunkHeight - 6);
    g.fillStyle(0x3a2229, 1);
    g.fillTriangle(
      trunkX - trunkWidth / 2,
      floorTop,
      trunkX - trunkWidth / 2 - 14,
      floorTop,
      trunkX - 2,
      floorTop - 16,
    );
    g.fillTriangle(
      trunkX + trunkWidth / 2,
      floorTop,
      trunkX + trunkWidth / 2 + 16,
      floorTop,
      trunkX + 2,
      floorTop - 14,
    );
    // A secondary limb reaching toward the branch tip.
    g.fillStyle(0x452a31, 1);
    g.fillRect(trunkX - 4, r.bottom + 18, trunkWidth + 26, 8);
  }

  // Solid branch slab.
  g.fillStyle(0x5b3a34, 1);
  g.fillRect(r.left, r.top, r.width, r.height);
  g.fillStyle(0x7a5244, 1);
  g.fillRect(r.left, r.top + 4, r.width, 5);
  g.fillStyle(0x8fae72, 0.95);
  g.fillRect(r.left, r.top, r.width, 3);
  g.fillStyle(0xb6d18e, 1);
  g.fillRect(r.left + 4, r.top, r.width - 8, 1);
  g.fillStyle(0x3f272c, 1);
  for (let x = 16; x < r.width - 12; x += 38) {
    g.fillRect(r.left + x, r.top + 7, 7, 3);
    g.fillRect(r.left + x + 12, r.top + 11, 4, 2);
  }

  // Rounded branch tips, kept inside the collision width.
  g.fillStyle(0x4a2d34, 1);
  g.fillTriangle(r.left, r.top + 6, r.left, r.bottom, r.left + 14, r.bottom);
  g.fillTriangle(r.right, r.top + 6, r.right, r.bottom, r.right - 14, r.bottom);

  // Moss hanging from the underside and petals resting on the bark.
  g.fillStyle(0x45693c, 0.95);
  for (let x = 8; x < r.width - 8; x += 26) {
    const drop = 4 + (x % 11);
    g.fillRect(r.left + x, r.bottom, 6, drop);
  }
  g.fillStyle(0xf2a7bf, 0.9);
  g.fillRect(r.left + 12, r.top - 3, 5, 3);
  g.fillRect(r.left + r.width * 0.46, r.top - 3, 4, 3);
  g.fillRect(r.right - 18, r.top - 3, 5, 3);
  g.fillStyle(0xffd6e4, 0.85);
  g.fillRect(r.left + r.width * 0.72, r.top - 2, 3, 2);
}

/* ------------------------------------------------------------------ */
/* MINA                                                                */
/* ------------------------------------------------------------------ */

function drawMina(scene: Phaser.Scene, platforms: readonly Platform[]): void {
  scene.cameras.main.setBackgroundColor("#16121f");

  const cave = graphics(scene, -100);
  cave.fillStyle(0x17131f, 1);
  cave.fillRect(-400, 0, W + 800, H);
  const strata = [
    0x201a29, 0x271f31, 0x2e2438, 0x241c2c, 0x382b3c,
  ];
  strata.forEach((color, index) => {
    cave.fillStyle(color, 0.9);
    cave.fillRect(-400, 80 + index * 92, W + 800, 58);
  });
  // Rock spurs and cracks.
  cave.fillStyle(0x120f19, 0.85);
  for (let x = -20; x < W + 40; x += 150) {
    cave.fillTriangle(x, 330, x + 120, 330, x + 58, 210 + (x % 4) * 12);
    cave.fillRect(x + 42, 330, 8, 90);
  }

  // Distant tunnel arches.
  const tunnels = graphics(scene, -76, 0.32);
  for (const tunnel of [
    { x: 310, w: 240, h: 280 },
    { x: 960, w: 300, h: 330 },
    { x: 1620, w: 250, h: 300 },
  ]) {
    tunnels.fillStyle(0x0e0b15, 0.9);
    tunnels.fillRect(tunnel.x - tunnel.w / 2, 610 - tunnel.h, tunnel.w, tunnel.h);
    tunnels.fillStyle(0x3b2b30, 1);
    tunnels.fillRect(tunnel.x - tunnel.w / 2 - 18, 610 - tunnel.h, 18, tunnel.h);
    tunnels.fillRect(tunnel.x + tunnel.w / 2, 610 - tunnel.h, 18, tunnel.h);
    tunnels.fillRect(tunnel.x - tunnel.w / 2 - 26, 610 - tunnel.h - 16, tunnel.w + 52, 18);
    tunnels.fillStyle(0x665043, 0.9);
    tunnels.fillRect(tunnel.x - tunnel.w / 2 - 8, 610 - tunnel.h + 18, 8, 10);
    tunnels.fillRect(tunnel.x + tunnel.w / 2, 610 - tunnel.h + 18, 8, 10);
  }

  // Timber supports across the cave.
  const beams = graphics(scene, -46, 0.62);
  for (const x of [110, 540, 1380, 1820]) {
    beams.fillStyle(0x4a3228, 1);
    beams.fillRect(x - 10, 260, 20, 412);
    beams.fillRect(x - 92, 268, 184, 16);
    beams.fillStyle(0x6b4a36, 1);
    beams.fillRect(x - 10, 260, 6, 412);
    beams.fillStyle(0x2b1d1b, 1);
    beams.fillRect(x - 86, 284, 172, 5);
  }

  // Gold veins and crystal pockets.
  const minerals = graphics(scene, -38);
  const ore = [
    { x: 170, y: 470, c: 0xffc84d },
    { x: 760, y: 385, c: 0x6de0ff },
    { x: 1210, y: 500, c: 0xb88cff },
    { x: 1760, y: 420, c: 0xffc84d },
    { x: 420, y: 330, c: 0x8effc1 },
    { x: 1500, y: 330, c: 0x6de0ff },
  ];
  for (const pocket of ore) {
    minerals.fillStyle(0x0f0c16, 0.8);
    minerals.fillRect(pocket.x - 18, pocket.y - 14, 36, 28);
    minerals.fillStyle(pocket.c, 1);
    minerals.fillTriangle(
      pocket.x - 14, pocket.y + 10,
      pocket.x + 14, pocket.y + 10,
      pocket.x, pocket.y - 16,
    );
    minerals.fillStyle(pocket.c, 0.55);
    minerals.fillRect(pocket.x - 9, pocket.y - 16, 4, 20);
  }

  drawMinaFloor(scene, platforms[0]);
  drawMinaPlatforms(scene, platforms);
  addMineLamps(scene, [
    { x: 220, y: 120 },
    { x: 700, y: 96 },
    { x: 1240, y: 130 },
    { x: 1720, y: 104 },
  ]);

  // Dust motes drifting in the lamp light.
  for (let i = 0; i < 14; i++) {
    const x = 60 + i * 135;
    const y = 300 + ((i * 53) % 300);
    const dot = ambientDot(scene, x, y, 3, 0xf3c98b, 0.45);
    scene.tweens.add({
      targets: dot,
      y: y - Phaser.Math.Between(14, 34),
      x: x + Phaser.Math.Between(-12, 12),
      alpha: { from: 0.1, to: 0.6 },
      duration: Phaser.Math.Between(2200, 4200),
      delay: Phaser.Math.Between(0, 1800),
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
  }
}

function addMineLamps(
  scene: Phaser.Scene,
  lamps: readonly { x: number; y: number }[],
): void {
  for (const lamp of lamps) {
    const glow = scene.add
      .circle(lamp.x, lamp.y + 18, 44, 0xffbf63, 0.14)
      .setDepth(-36);
    scene.add
      .rectangle(lamp.x, lamp.y, 3, 34, 0x2a2025, 1)
      .setDepth(-37);
    scene.add
      .rectangle(lamp.x, lamp.y + 26, 18, 22, 0x3a2a26, 1)
      .setDepth(-36);
    scene.add
      .rectangle(lamp.x, lamp.y + 26, 10, 14, 0xffcf7d, 0.9)
      .setDepth(-35);
    scene.add
      .rectangle(lamp.x, lamp.y + 16, 22, 4, 0x6b4a36, 1)
      .setDepth(-35);
    scene.tweens.add({
      targets: glow,
      alpha: { from: 0.08, to: 0.3 },
      duration: Phaser.Math.Between(900, 1800),
      delay: Phaser.Math.Between(0, 800),
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
  }
}

function drawMinaFloor(scene: Phaser.Scene, floor: Platform): void {
  const g = graphics(scene, -10);
  const r = platformRect(floor);
  g.fillStyle(0x2c2224, 1);
  g.fillRect(r.left, r.top, floor.width, floor.height);
  g.fillStyle(0x463431, 1);
  g.fillRect(r.left, r.top, floor.width, 9);
  g.fillStyle(0x6b5142, 1);
  g.fillRect(r.left, r.top, floor.width, 3);

  // Wooden sleepers and the two rails.
  for (let x = 8; x < W; x += 62) {
    g.fillStyle(0x3b2a25, 1);
    g.fillRect(x, r.top - 4, 42, 8);
    g.fillStyle(0x6b4a36, 1);
    g.fillRect(x, r.top - 6, 42, 3);
  }
  g.fillStyle(0x7f8c95, 1);
  g.fillRect(r.left, r.top - 7, floor.width, 3);
  g.fillRect(r.left, r.top - 1, floor.width, 3);
  g.fillStyle(0xb6c1c7, 0.8);
  g.fillRect(r.left, r.top - 7, floor.width, 1);
  g.fillRect(r.left, r.top - 1, floor.width, 1);

  // Gold flecks in the rock.
  for (let x = 20; x < W; x += 110) {
    g.fillStyle(0xffc84d, 0.8);
    g.fillRect(x, r.top + 20, 5, 4);
    g.fillRect(x + 16, r.top + 34, 3, 3);
  }
}

function drawMinaPlatforms(scene: Phaser.Scene, platforms: readonly Platform[]): void {
  const floorTop = platformRect(platforms[0]).top;
  const shadow = graphics(scene, -9);
  platformShadows(shadow, platforms);

  const g = graphics(scene, -8);
  for (const p of platforms.slice(1)) {
    const r = platformRect(p);
    g.fillStyle(0x4a3228, 1);
    g.fillRect(r.left, r.top, p.width, p.height);
    g.fillStyle(0x6e4c37, 1);
    g.fillRect(r.left, r.top + 3, p.width, 5);
    g.fillStyle(0x8e929e, 1);
    g.fillRect(r.left, r.top, p.width, 3);
    g.fillStyle(0xc4c9d2, 0.8);
    g.fillRect(r.left, r.top, p.width, 1);
    // Plank seams and metal brackets.
    g.fillStyle(0x3a2825, 0.9);
    for (let x = 18; x < p.width - 12; x += 26) {
      g.fillRect(r.left + x, r.top + 8, 3, p.height - 9);
    }
    g.fillStyle(0x2c2122, 1);
    for (let x = 10; x < p.width - 10; x += 34) {
      g.fillRect(r.left + x, r.top + 7, 6, 3);
    }
    // Timber supports, long enough to read as a raised catwalk.
    const drop = Math.min(34, floorTop - r.bottom);
    g.fillStyle(0x3a2825, 1);
    g.fillRect(r.left + 10, r.bottom, 8, drop);
    g.fillRect(r.right - 18, r.bottom, 8, drop);
    g.fillStyle(0x2c2122, 1);
    g.fillRect(r.left + 14, r.bottom + drop - 4, p.width - 28, 4);
    g.fillStyle(0xffc84d, 0.9);
    g.fillRect(p.x - 3, r.top + 7, 6, 4);
  }
}

/* ------------------------------------------------------------------ */
/* MUSICA                                                              */
/* ------------------------------------------------------------------ */

function drawMusica(scene: Phaser.Scene, platforms: readonly Platform[]): void {
  scene.cameras.main.setBackgroundColor("#211a4d");

  const sky = graphics(scene, -100);
  skyBands(sky, [
    0x2a1c5c, 0x3c226e, 0x5b2a7e, 0x84318a, 0xb1408b, 0xd8607f, 0xf28a70,
  ]);
  // Colorful spotlights.
  sky.fillStyle(0x54e0ff, 0.18);
  sky.fillTriangle(240, 0, 420, 0, 560, 560);
  sky.fillStyle(0xff75c8, 0.16);
  sky.fillTriangle(1540, 0, 1740, 0, 1340, 560);
  sky.fillStyle(0xffd75e, 0.12);
  sky.fillTriangle(860, 0, 1020, 0, 960, 560);

  // Staff lines across the sky.
  const staff = graphics(scene, -84, 0.3);
  for (let line = 0; line < 5; line++) {
    staff.fillStyle(0xffe6ff, 0.16);
    staff.fillRect(-200, 120 + line * 34, W + 400, 3);
  }
  for (const note of [
    { x: 240, y: 170, s: 1.4 },
    { x: 760, y: 120, s: 1.1 },
    { x: 1240, y: 205, s: 1.6 },
    { x: 1700, y: 150, s: 1.2 },
  ]) {
    drawNote(staff, note.x, note.y, note.s, 0xffd75e);
  }

  // Equalizer hills in the distance.
  const eq = graphics(scene, -70, 0.38);
  const bars = [70, 120, 90, 170, 130, 210, 150, 100, 190, 140, 230, 110];
  bars.forEach((height, index) => {
    const x = -100 + index * 190;
    eq.fillStyle(index % 2 === 0 ? 0x5a3c9e : 0x7a3f9e, 0.9);
    eq.fillRect(x, 540 - height, 150, height + 80);
    eq.fillStyle(0xff7ac8, 0.4);
    eq.fillRect(x, 540 - height, 150, 8);
  });

  // Instrument silhouettes behind the stage.
  const instruments = graphics(scene, -40, 0.55);
  drawPiano(instruments, 260, 600, 1.1);
  drawTrumpet(instruments, 1580, 530, 1.15);
  drawHarp(instruments, 990, 590, 1);

  drawMusicaFloor(scene, platforms[0]);
  drawMusicaPlatforms(scene, platforms);

  // Floating notes rise from the stage.
  const noteColors = [0xffd75e, 0x6df0ff, 0xff8bd8, 0xb6ff7a];
  for (let i = 0; i < 16; i++) {
    const x = 60 + ((i * 149) % (W - 120));
    const y = 420 + ((i * 67) % 220);
    const note = scene.add.container(x, y).setDepth(-1);
    const head = scene.add.rectangle(0, 0, 10, 7, noteColors[i % noteColors.length], 0.9);
    const stem = scene.add.rectangle(5, -12, 2, 18, noteColors[i % noteColors.length], 0.9);
    const flag = scene.add.rectangle(9, -20, 7, 4, noteColors[i % noteColors.length], 0.9);
    note.add([head, stem, flag]);
    scene.tweens.add({
      targets: note,
      y: y - Phaser.Math.Between(150, 260),
      x: x + Phaser.Math.Between(-40, 40),
      alpha: { from: 0.15, to: 0.9 },
      duration: Phaser.Math.Between(4200, 7600),
      delay: Phaser.Math.Between(0, 3000),
      repeat: -1,
      ease: "Sine.easeInOut",
    });
  }
}

function drawNote(
  g: G,
  x: number,
  y: number,
  scale: number,
  color: number,
): void {
  g.fillStyle(color, 1);
  g.fillRect(x - 10 * scale, y, 20 * scale, 10 * scale);
  g.fillRect(x + 8 * scale, y - 30 * scale, 4 * scale, 34 * scale);
  g.fillRect(x + 12 * scale, y - 32 * scale, 14 * scale, 6 * scale);
}

function drawPiano(g: G, x: number, base: number, scale: number): void {
  g.fillStyle(0x2b1a45, 1);
  g.fillRect(x - 150 * scale, base - 120 * scale, 300 * scale, 120 * scale);
  g.fillStyle(0xfff3ff, 1);
  g.fillRect(x - 132 * scale, base - 112 * scale, 264 * scale, 62 * scale);
  g.fillStyle(0x241633, 1);
  for (let i = 0; i < 9; i++) {
    g.fillRect(x - 118 * scale + i * 28 * scale, base - 112 * scale, 12 * scale, 34 * scale);
  }
  g.fillStyle(0xff7ac8, 0.8);
  g.fillRect(x - 150 * scale, base - 120 * scale, 300 * scale, 6 * scale);
}

function drawTrumpet(g: G, x: number, y: number, scale: number): void {
  g.fillStyle(0xffd75e, 0.95);
  g.fillRect(x - 80 * scale, y, 120 * scale, 16 * scale);
  g.fillRect(x + 30 * scale, y - 20 * scale, 16 * scale, 56 * scale);
  g.fillTriangle(
    x + 46 * scale, y - 30 * scale,
    x + 100 * scale, y - 50 * scale,
    x + 100 * scale, y + 52 * scale,
  );
  g.fillStyle(0xffa03c, 0.9);
  g.fillRect(x - 84 * scale, y - 6 * scale, 14 * scale, 28 * scale);
  g.fillStyle(0xfff0a8, 0.8);
  for (let i = 0; i < 3; i++) {
    g.fillRect(x - 30 * scale + i * 24 * scale, y - 6 * scale, 8 * scale, 6 * scale);
  }
}

function drawHarp(g: G, x: number, base: number, scale: number): void {
  g.fillStyle(0xffb45e, 0.9);
  g.fillRect(x - 8 * scale, base - 190 * scale, 10 * scale, 190 * scale);
  g.fillRect(x - 8 * scale, base - 190 * scale, 96 * scale, 9 * scale);
  g.fillRect(x + 78 * scale, base - 190 * scale, 9 * scale, 190 * scale);
  g.fillStyle(0xfff0c0, 0.7);
  for (let i = 0; i < 6; i++) {
    g.fillRect(x + 8 * scale + i * 12 * scale, base - 172 * scale, 2 * scale, 160 * scale);
  }
}

function drawMusicaFloor(scene: Phaser.Scene, floor: Platform): void {
  const g = graphics(scene, -10);
  const r = platformRect(floor);
  g.fillStyle(0x2b1c45, 1);
  g.fillRect(r.left, r.top, floor.width, floor.height);
  g.fillStyle(0x462b68, 1);
  g.fillRect(r.left, r.top, floor.width, 9);
  g.fillStyle(0xff7ac8, 1);
  g.fillRect(r.left, r.top, floor.width, 3);
  g.fillStyle(0x6df0ff, 0.6);
  g.fillRect(r.left, r.top + 9, floor.width, 2);

  // Stage planks and small speaker grills.
  for (let x = 0; x < W; x += 120) {
    g.fillStyle(0x392452, 0.9);
    g.fillRect(x, r.top + 14, 4, floor.height - 14);
    g.fillStyle(0x241536, 0.9);
    g.fillRect(x + 22, r.top + 22, 54, 5);
  }
  for (let x = 180; x < W; x += 520) {
    g.fillStyle(0x161021, 1);
    g.fillRect(x, r.top + 4, 70, 28);
    g.fillStyle(0x6df0ff, 0.6);
    g.fillRect(x + 8, r.top + 10, 54, 3);
    g.fillStyle(0xff7ac8, 0.6);
    g.fillRect(x + 8, r.top + 18, 54, 3);
  }
}

function drawMusicaPlatforms(scene: Phaser.Scene, platforms: readonly Platform[]): void {
  const shadow = graphics(scene, -9);
  platformShadows(shadow, platforms);

  const g = graphics(scene, -8);
  platforms.slice(1).forEach((p, index) => {
    const r = platformRect(p);
    const bodyColors = [0x4b2a70, 0x2f5c7a, 0x7a2d63, 0x2f6b5c];
    const neonColors = [0xff7ac8, 0x6df0ff, 0xffd75e, 0xb6ff7a];
    const body = bodyColors[index % bodyColors.length];
    const neon = neonColors[index % neonColors.length];

    g.fillStyle(body, 1);
    g.fillRect(r.left, r.top, p.width, p.height);
    g.fillStyle(0x1c122d, 1);
    g.fillRect(r.left, r.top + 6, p.width, 3);
    g.fillStyle(0xfff3ff, 1);
    g.fillRect(r.left, r.top, p.width, 5);
    g.fillStyle(neon, 1);
    g.fillRect(r.left, r.top + 5, p.width, 2);

    // Piano-key pattern: black keys over the white top.
    g.fillStyle(0x21172e, 1);
    for (let x = 12; x < p.width - 12; x += 30) {
      g.fillRect(r.left + x, r.top, 13, 9);
    }
    // Neon underside glow.
    g.fillStyle(neon, 0.35);
    g.fillRect(r.left + 3, r.bottom, p.width - 6, 4);
    g.fillStyle(0x1c122d, 1);
    g.fillRect(r.left + 10, r.bottom, 7, 16);
    g.fillRect(r.right - 17, r.bottom, 7, 16);
  });
}
