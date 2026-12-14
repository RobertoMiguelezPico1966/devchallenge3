import Phaser from "phaser";

import type { NinjaColor } from "../../shared/ninja.js";
import type { NinjaAnimation } from "../ninjaArt.js";
import {
  ensureNinjaAnimations,
  ninjaAnimationKey,
  ninjaTextureKey,
} from "../ninjaSprites.js";

export class Player {
  /** Pixel-art sprite. Its visual box is 32 x 48, like the old rectangle. */
  public readonly sprite: Phaser.GameObjects.Sprite;
  /** Thin status outline (dash, shield, immunity...) kept behind/over the art. */
  public readonly statusOutline: Phaser.GameObjects.Rectangle;
  /** Small flame shown above the head while the fire power-up is held. */
  public readonly fireAura: Phaser.GameObjects.Container;
  /** Ice crystal shown above the head while the ice power-up is held. */
  public readonly iceAura: Phaser.GameObjects.Container;
  /** Bubble around the body while the single-use protection shield is held. */
  public readonly shieldAura: Phaser.GameObjects.Container;
  /** Golden halo around the body while the timed immunity is active. */
  public readonly immunityAura: Phaser.GameObjects.Container;
  /** Lime chevrons under the body while the super jump is active. */
  public readonly superJumpAura: Phaser.GameObjects.Container;
  private readonly superJumpChevrons: Phaser.GameObjects.Triangle[];
  private readonly ninja: NinjaColor;
  private currentAnimation?: string;
  private statusTint?: number;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    ninja: NinjaColor = "blue",
  ) {
    this.ninja = ninja;
    ensureNinjaAnimations(scene);

    this.sprite = scene.add.sprite(
      x,
      y,
      ninjaTextureKey(ninja, "idle"),
      "0",
    );
    this.sprite.setDepth(0);

    // The old rectangle drew its status stroke directly on the body. With a
    // sprite we keep a matching outline rectangle so dash/immunity/shield
    // feedback stays readable without touching the artwork itself.
    this.statusOutline = scene.add
      .rectangle(x, y, 34, 50, 0x000000, 0)
      .setStrokeStyle(0)
      .setDepth(1)
      .setVisible(false);

    const outer = scene.add.circle(0, 0, 9, 0xff5a00, 0.9);
    const inner = scene.add.circle(0, 2, 5, 0xffb000, 1);
    const core = scene.add.circle(0, 3, 2, 0xfff3b0, 1);
    this.fireAura = scene.add
      .container(x, y - 40, [outer, inner, core])
      .setDepth(30)
      .setVisible(false);

    // Ice uses a diamond shape and a cold blue palette so it is clearly
    // distinguishable from the fire flame at a glance.
    const iceGlow = scene.add.circle(0, 0, 9, 0x57c8ff, 0.5);
    const iceOuter = scene.add.rectangle(0, 0, 12, 12, 0x8fe8ff, 0.95);
    iceOuter.setAngle(45);
    const iceCore = scene.add.circle(0, 0, 3, 0xffffff, 1);
    this.iceAura = scene.add
      .container(x, y - 40, [iceGlow, iceOuter, iceCore])
      .setDepth(30)
      .setVisible(false);

    // Protection is a translucent green bubble around the whole body.
    const shieldBubble = scene.add
      .circle(0, 0, 30, 0x39d98a, 0.12)
      .setStrokeStyle(3, 0x7bf7bc, 0.9);
    const shieldRing = scene.add
      .circle(0, 0, 24, 0x000000, 0)
      .setStrokeStyle(1, 0xcaffdf, 0.7);
    this.shieldAura = scene.add
      .container(x, y, [shieldBubble, shieldRing])
      .setDepth(28)
      .setVisible(false);

    // Immunity is a golden rotating halo with four orbiting sparks.
    const immunityBubble = scene.add
      .circle(0, 0, 34, 0xffd54a, 0.1)
      .setStrokeStyle(3, 0xffe066, 0.95);
    const immunityRing = scene.add
      .circle(0, 0, 28, 0x000000, 0)
      .setStrokeStyle(2, 0xfff3b0, 0.85);
    const sparks = [0, 90, 180, 270].map((angle) =>
      scene.add.circle(
        Math.cos((angle * Math.PI) / 180) * 34,
        Math.sin((angle * Math.PI) / 180) * 34,
        3,
        0xfff3b0,
        1,
      ),
    );
    this.immunityAura = scene.add
      .container(x, y, [immunityBubble, immunityRing, ...sparks])
      .setDepth(29)
      .setVisible(false);

    // Super jump is a pair of lime upward chevrons with a soft ground glow,
    // clearly different from the fire, ice, shield and immunity markers.
    const jumpGlow = scene.add.ellipse(0, 24, 48, 14, 0xb6ff4d, 0.18);
    this.superJumpChevrons = [-16, 16].map((offsetX) =>
      scene.add.triangle(
        offsetX,
        8,
        0,
        -7,
        7,
        7,
        -7,
        7,
        0xd4ff6a,
        0.95,
      ),
    );
    this.superJumpAura = scene.add
      .container(x, y, [jumpGlow, ...this.superJumpChevrons])
      .setDepth(27)
      .setVisible(false);
  }

  /** Switch the pixel-art animation, flipping the art to the server facing. */
  playNinja(animation: NinjaAnimation, facing: number): void {
    this.sprite.setFlipX(facing < 0);

    const key = ninjaAnimationKey(this.ninja, animation);
    if (this.currentAnimation === key) return;
    this.currentAnimation = key;
    this.sprite.play(key, true);
  }

  /** Replace the whole sprite silhouette with a solid status colour. */
  setStatusTint(color?: number): void {
    if (this.statusTint === color) return;
    this.statusTint = color;

    if (color === undefined) {
      this.sprite.clearTint();
      this.sprite.setTintMode(Phaser.TintModes.MULTIPLY);
      return;
    }

    this.sprite.setTint(color);
    this.sprite.setTintMode(Phaser.TintModes.FILL);
  }

  /** Show the current status outline, or hide it when no status needs one. */
  setOutline(color?: number, width = 0): void {
    if (color === undefined || width <= 0) {
      this.statusOutline.setVisible(false);
      return;
    }
    this.statusOutline.setVisible(true).setStrokeStyle(width, color);
  }

  /** Drop a fading copy of the current pose, used by the dash after-image. */
  spawnAfterImage(alpha = 0.3): void {
    const scene = this.sprite.scene;
    const ghost = scene.add
      .image(
        this.sprite.x,
        this.sprite.y,
        this.sprite.texture.key,
        this.sprite.frame.name,
      )
      .setFlipX(this.sprite.flipX)
      .setAlpha(alpha)
      .setDepth(-1);

    scene.tweens.add({
      targets: ghost,
      alpha: 0,
      duration: 240,
      onComplete: () => ghost.destroy(),
    });
  }

  /** Show or hide the fire indicator without touching the player state. */
  setFire(active: boolean): void {
    this.fireAura.setVisible(active);
  }

  /** Show or hide the ice indicator without touching the player state. */
  setIce(active: boolean): void {
    this.iceAura.setVisible(active);
  }

  /** Show or hide the protection bubble without touching the player state. */
  setShield(active: boolean): void {
    this.shieldAura.setVisible(active);
  }

  /** Show or hide the immunity halo without touching the player state. */
  setImmunity(active: boolean): void {
    this.immunityAura.setVisible(active);
  }

  /** Show or hide the super-jump chevrons without touching the player state. */
  setSuperJump(active: boolean): void {
    this.superJumpAura.setVisible(active);
  }

  /** Bob the super-jump chevrons upwards so the boost is easy to notice. */
  animateSuperJump(now: number): void {
    const bob = Math.sin(now * 0.012) * 3;
    this.superJumpChevrons.forEach((chevron, index) => {
      chevron.setY(8 + (index % 2) * 5 - bob);
    });
  }

  /** Keep the auras and status outline attached to the sprite. */
  syncAura(): void {
    this.fireAura.setPosition(this.sprite.x, this.sprite.y - 40);
    this.iceAura.setPosition(this.sprite.x, this.sprite.y - 40);
    this.shieldAura.setPosition(this.sprite.x, this.sprite.y);
    this.immunityAura.setPosition(this.sprite.x, this.sprite.y);
    this.superJumpAura.setPosition(this.sprite.x, this.sprite.y);
    this.statusOutline.setPosition(this.sprite.x, this.sprite.y);
  }

  /** Spin the immunity halo so the active effect is easy to notice. */
  spinImmunity(angle: number): void {
    this.immunityAura.setAngle(angle);
  }

  /**
   * Play a short expanding ring when the shield is consumed. Purely cosmetic:
   * the authoritative state already cleared the shield.
   */
  playShieldBreak(): void {
    this.spawnBurst(0x7bf7bc);
  }

  /** Play a slightly larger golden burst when the immunity expires. */
  playImmunityEnd(): void {
    this.spawnBurst(0xffe066);
  }

  private spawnBurst(color: number): void {
    const scene = this.sprite.scene;
    const ring = scene.add
      .circle(this.sprite.x, this.sprite.y, 28, color, 0.35)
      .setStrokeStyle(3, 0xffffff, 0.9)
      .setDepth(29);
    scene.tweens.add({
      targets: ring,
      scale: 1.8,
      alpha: 0,
      duration: 320,
      onComplete: () => ring.destroy(),
    });
  }

  destroy(): void {
    this.fireAura.destroy(true);
    this.iceAura.destroy(true);
    this.shieldAura.destroy(true);
    this.immunityAura.destroy(true);
    this.superJumpAura.destroy(true);
    this.statusOutline.destroy();
    this.sprite.destroy();
  }
}
