import { NINJA_COLOR_HEX, type NinjaColor } from "../shared/ninja.js";

/**
 * Original pixel-art ninja, authored as 16 x 24 character grids.
 *
 * The sprite is rendered at 2x (32 x 48) so it occupies exactly the same
 * visual box the old coloured rectangle used. The physical hitbox never reads
 * from this data: it stays the shared `PLAYER_HALF_*` rectangle on the server.
 *
 * Legend:
 *   . transparent   o outline      b base colour   d base shadow
 *   l highlight     k dark cloth   g glove/boot    m metal headband
 *   s gold sash     w eye white    e pupil
 */
export const NINJA_FRAME_WIDTH = 16;
export const NINJA_FRAME_HEIGHT = 24;

export type NinjaAnimation =
  | "idle"
  | "run"
  | "jump"
  | "fall"
  | "dash"
  | "hurt";

export const NINJA_ANIMATIONS: readonly NinjaAnimation[] = [
  "idle",
  "run",
  "jump",
  "fall",
  "dash",
  "hurt",
];

type Frame = string[];

/**
 * Shared head, torso, arms and sash. Every animation keeps these pixels so the
 * four colour variants and all poses share the same proportions.
 */
const UPPER_BODY: Frame = [
  "......oooo......",
  ".....obllbo.....",
  "....obbbbbbo....",
  "....obbbbbbo....",
  "....obbbbbbo....",
  "...obmmmmmmbo...",
  "...obbbbbbbbo...",
  "...owwbbbbwwo...",
  "...obebbbbbeo...",
  "....okkkkkko....",
  ".....okkkko.....",
  "....obbbbbbo....",
  "..oobbbbbbbboo..",
  "..obbdbbbbdbbo..",
  "..obbdssssdbbo..",
  "..obbdssssdbbo..",
  "..ogbdbbbbdbgo..",
];

/** Feet together, shoulders relaxed. */
const IDLE_LEGS: Frame = [
  "....obbbbbbo....",
  "....okbbbbko....",
  "....okboobko....",
  "....okboobko....",
  "...okkboobkko...",
  "...okkkookkko...",
  "....oooooooo....",
];

/**
 * Sprint stride facing right: the front foot plants low while the trailing
 * foot lifts behind the body. Mirroring this frame gives the opposite step.
 */
const STRIDE_LEGS: Frame = [
  "....obbbbbbo....",
  "...okbbbbbbko...",
  "..okbo....obko..",
  ".okko......bko..",
  ".oooo......bko..",
  "...........okko.",
  "...........oooo.",
];

/** Knees pulled up, feet hidden under the body while ascending. */
const JUMP_LEGS: Frame = [
  "....obbbbbbo....",
  "....okbbbbko....",
  "...okkboobkko...",
  "...okko..okko...",
  "...oooo..oooo...",
  "................",
  "................",
];

/** Legs braced apart, ready to absorb a landing while falling. */
const FALL_LEGS: Frame = [
  "....obbbbbbo....",
  "...okbbbbbbko...",
  "...okkboobkko...",
  "...okko..okko...",
  "...okko..okko...",
  "...okko..okko...",
  "...oooo..oooo...",
];

const HURT_EYES: Record<number, string> = {
  7: "...obbbbbbbbo...",
  8: "...okkbbbbkko...",
};

/** Build a full 16 x 24 frame from the shared upper body and a leg set. */
function compose(legs: Frame, overrides: Record<number, string> = {}): Frame {
  const frame = [...UPPER_BODY, ...legs];
  for (const [row, value] of Object.entries(overrides)) {
    frame[Number(row)] = value;
  }
  return frame;
}

/** Flip a frame horizontally. Used for the opposite step of the run cycle. */
export function mirrorFrame(frame: Frame): Frame {
  return frame.map((row) => row.split("").reverse().join(""));
}

/**
 * Move the whole frame vertically. Positive values move down, negative values
 * move up, and vacated rows become transparent.
 */
export function shiftFrame(frame: Frame, dy: number): Frame {
  const blank = ".".repeat(NINJA_FRAME_WIDTH);
  const shifted: Frame = Array.from(
    { length: NINJA_FRAME_HEIGHT },
    () => blank,
  );
  for (let y = 0; y < NINJA_FRAME_HEIGHT; y++) {
    const target = y + dy;
    if (target >= 0 && target < NINJA_FRAME_HEIGHT) {
      shifted[target] = frame[y];
    }
  }
  return shifted;
}

/**
 * Move only the upper body, keeping the feet planted. The idle breathing bob
 * uses this so the boots never float.
 */
export function bobUpperBody(frame: Frame, dy: number): Frame {
  const shifted = [...frame];
  const lastUpperRow = UPPER_BODY.length - 1;
  for (let y = 0; y <= lastUpperRow; y++) {
    shifted[y] = ".".repeat(NINJA_FRAME_WIDTH);
  }
  for (let y = 0; y <= lastUpperRow; y++) {
    const target = y + dy;
    if (target >= 0 && target <= lastUpperRow) {
      shifted[target] = frame[y];
    }
  }
  return shifted;
}

const IDLE_FRAME = compose(IDLE_LEGS);
const STRIDE_FRAME = compose(STRIDE_LEGS);

export const NINJA_ANIMATION_FRAMES: Record<NinjaAnimation, Frame[]> = {
  idle: [IDLE_FRAME, bobUpperBody(IDLE_FRAME, 1)],
  run: [STRIDE_FRAME, shiftFrame(compose(IDLE_LEGS), -1), mirrorFrame(STRIDE_FRAME)],
  jump: [compose(JUMP_LEGS)],
  fall: [compose(FALL_LEGS)],
  dash: [
    shiftFrame(STRIDE_FRAME, 1),
    mirrorFrame(shiftFrame(STRIDE_FRAME, 1)),
  ],
  hurt: [shiftFrame(compose(FALL_LEGS, HURT_EYES), 1)],
};

const PALETTE_KEYS = new Set([
  "o",
  "b",
  "d",
  "l",
  "k",
  "g",
  "m",
  "s",
  "w",
  "e",
]);

/** Palette entry per legend character, as CSS colours, for one ninja colour. */
export type NinjaPalette = Record<string, string>;

function mixColor(color: number, target: number, amount: number): number {
  const channel = (value: number, shift: number) =>
    (value >> shift) & 0xff;
  const mix = (a: number, b: number) =>
    Math.round(a + (b - a) * amount) & 0xff;

  const r = mix(channel(color, 16), channel(target, 16));
  const g = mix(channel(color, 8), channel(target, 8));
  const b = mix(channel(color, 0), channel(target, 0));
  return (r << 16) | (g << 8) | b;
}

function shade(color: number, factor: number): number {
  return mixColor(color, 0x000000, 1 - factor);
}

function toCss(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

/** Build the full palette for a ninja colour. */
export function buildNinjaPalette(ninja: NinjaColor): NinjaPalette {
  const base = NINJA_COLOR_HEX[ninja];
  return {
    o: toCss(shade(base, 0.28)),
    b: toCss(base),
    d: toCss(shade(base, 0.62)),
    l: toCss(mixColor(base, 0xffffff, 0.4)),
    k: toCss(0x252c3a),
    g: toCss(0x161d2b),
    m: toCss(0xd3dbe6),
    s: toCss(0xf2c14e),
    w: toCss(0xf8fbff),
    e: toCss(0x101722),
  };
}

/** Return validation errors instead of throwing, so tests can report all. */
export function validateNinjaFrames(
  animations: Partial<Record<NinjaAnimation, Frame[]>> = NINJA_ANIMATION_FRAMES,
): string[] {
  const errors: string[] = [];

  for (const [animation, frames] of Object.entries(animations)) {
    if (!frames || !frames.length) {
      errors.push(`${animation}: no frames`);
      continue;
    }

    frames.forEach((frame, frameIndex) => {
      if (frame.length !== NINJA_FRAME_HEIGHT) {
        errors.push(
          `${animation}[${frameIndex}]: ${frame.length} rows (expected ${NINJA_FRAME_HEIGHT})`,
        );
      }

      frame.forEach((row, rowIndex) => {
        if (row.length !== NINJA_FRAME_WIDTH) {
          errors.push(
            `${animation}[${frameIndex}] row ${rowIndex}: ${row.length} columns (expected ${NINJA_FRAME_WIDTH})`,
          );
        }
        for (const pixel of row) {
          if (pixel !== "." && !PALETTE_KEYS.has(pixel)) {
            errors.push(
              `${animation}[${frameIndex}] row ${rowIndex}: unknown pixel "${pixel}"`,
            );
          }
        }
      });
    });
  }

  return errors;
}
