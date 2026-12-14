import Phaser from "phaser";

import { NINJA_COLORS, type NinjaColor } from "../shared/ninja.js";
import {
  NINJA_ANIMATIONS,
  NINJA_ANIMATION_FRAMES,
  NINJA_FRAME_HEIGHT,
  NINJA_FRAME_WIDTH,
  buildNinjaPalette,
  type NinjaAnimation,
} from "./ninjaArt.js";

/** Each authored pixel becomes a 2 x 2 block, matching the old 32 x 48 box. */
export const NINJA_PIXEL_SCALE = 2;
export const NINJA_TEXTURE_WIDTH = NINJA_FRAME_WIDTH * NINJA_PIXEL_SCALE;
export const NINJA_TEXTURE_HEIGHT = NINJA_FRAME_HEIGHT * NINJA_PIXEL_SCALE;

const ANIMATION_FRAME_RATE: Record<NinjaAnimation, number> = {
  idle: 1.5,
  run: 10,
  jump: 1,
  fall: 1,
  dash: 16,
  hurt: 4,
};

export function ninjaTextureKey(
  ninja: NinjaColor,
  animation: NinjaAnimation,
): string {
  return `ninja-${ninja}-${animation}`;
}

export function ninjaAnimationKey(
  ninja: NinjaColor,
  animation: NinjaAnimation,
): string {
  return `ninja-anim-${ninja}-${animation}`;
}

/** Paint one animation strip and register a named frame per pose. */
function createNinjaStrip(
  scene: Phaser.Scene,
  ninja: NinjaColor,
  animation: NinjaAnimation,
): void {
  const frames = NINJA_ANIMATION_FRAMES[animation];
  const key = ninjaTextureKey(ninja, animation);
  const texture = scene.textures.createCanvas(
    key,
    NINJA_TEXTURE_WIDTH * frames.length,
    NINJA_TEXTURE_HEIGHT,
  );
  if (!texture) return;

  const context = texture.getContext();
  context.imageSmoothingEnabled = false;
  const palette = buildNinjaPalette(ninja);

  frames.forEach((frame, frameIndex) => {
    const offsetX = frameIndex * NINJA_TEXTURE_WIDTH;

    frame.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const pixel = row[x];
        if (pixel === ".") continue;
        const color = palette[pixel];
        if (!color) continue;
        context.fillStyle = color;
        context.fillRect(
          offsetX + x * NINJA_PIXEL_SCALE,
          y * NINJA_PIXEL_SCALE,
          NINJA_PIXEL_SCALE,
          NINJA_PIXEL_SCALE,
        );
      }
    });

    texture.add(
      `${frameIndex}`,
      0,
      offsetX,
      0,
      NINJA_TEXTURE_WIDTH,
      NINJA_TEXTURE_HEIGHT,
    );
  });

  texture.refresh();
}

/**
 * Create every colour/animation texture and Phaser animation once per game.
 * Textures and the animation manager live outside the scene, so restarting
 * GameScene reuses the same generated assets.
 */
export function ensureNinjaAnimations(scene: Phaser.Scene): void {
  for (const ninja of NINJA_COLORS) {
    for (const animation of NINJA_ANIMATIONS) {
      const textureKey = ninjaTextureKey(ninja, animation);
      if (!scene.textures.exists(textureKey)) {
        createNinjaStrip(scene, ninja, animation);
      }

      const animationKey = ninjaAnimationKey(ninja, animation);
      if (scene.anims.exists(animationKey)) continue;

      const frames = NINJA_ANIMATION_FRAMES[animation];
      scene.anims.create({
        key: animationKey,
        frames: frames.map((_, index) => ({
          key: textureKey,
          frame: `${index}`,
        })),
        frameRate: ANIMATION_FRAME_RATE[animation],
        repeat: -1,
      });
    }
  }
}
