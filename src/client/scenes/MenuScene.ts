import Phaser from "phaser";
import {
  GAME_MODE_CAREER,
  GAME_MODE_LABEL,
  GAME_MODE_TIME,
  type GameMode,
} from "../../shared/gameModes.js";
import { CAREER_TARGET_SUSHI } from "../../shared/careerMode.js";
import {
  PRIVATE_CODE_ALPHABET,
  PRIVATE_CODE_LENGTH,
  isValidPrivateCode,
  normalizePrivateCode,
} from "../../shared/privateRoom.js";
import {
  connectToGameRoom,
  createPrivateGameRoom,
  joinPrivateGameRoom,
  PrivateJoinError,
  PublicJoinTimeoutError,
  type PrivateJoinFailure,
} from "../net/connection.js";
import { MAX_PLAYER_NAME_LENGTH } from "../../shared/playerName.js";
import {
  getSessionPlayerName,
  setSessionPlayerName,
} from "../playerName.js";
import {
  MapId,
  MAP_IDS,
  MAP_LABELS,
  MAP_DESCRIPTIONS,
} from "../../shared/maps.js";

const INK = "#1b3a24";
const INK_HEX = 0x1b3a24;
const CREAM = 0xfff8e7;
const GOLD = 0xffd24e;
const GOLD_DARK = 0xc79b1a;
const VERMILION = 0xb8442f;
const VERMILION_LIGHT = 0xd05a3e;
const GREEN = 0x2e7d32;
const DARK_GREEN = 0x1b5a2a;
const PANEL_GREEN = 0x16331f;
const MUTED = "#3a5f3a";
const ERROR = "#a3271d";

interface ModeButton {
  background: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
  hint: Phaser.GameObjects.Text;
  marker: Phaser.GameObjects.Text;
  mode: GameMode;
}

const PRIVATE_ERROR_TEXT: Record<PrivateJoinFailure, string> = {
  "invalid-code": "CÓDIGO NO VÁLIDO.\nREVISA LOS 6 CARACTERES.",
  "not-found": "NO EXISTE NINGUNA PARTIDA\nCON ESE CÓDIGO.",
  full: "LA SALA ESTÁ LLENA (4/4).",
  "in-progress": "ESA PARTIDA YA HA COMENZADO.",
  network: "NO SE PUDO CONECTAR AL SERVIDOR.\nINTÉNTALO DE NUEVO.",
};

/**
 * Pixel-art mode picker shown before the arena. It chooses the game mode and
 * the matchmaking flow: public room, new private room, or join a private room
 * with a shareable code. All match rules stay on the server.
 */
export class MenuScene extends Phaser.Scene {
  private selectedMode?: GameMode;
  private selectedMap?: MapId;
  private statusText?: Phaser.GameObjects.Text;
  private codeText?: Phaser.GameObjects.Text;
  private codeInput = "";
  private nameText?: Phaser.GameObjects.Text;
  private nameField?: Phaser.GameObjects.Rectangle;
  private nameCaret?: Phaser.GameObjects.Rectangle;
  private codeField?: Phaser.GameObjects.Rectangle;
  private codeCaret?: Phaser.GameObjects.Rectangle;
  private nameInput = "";
  /** The canvas has no DOM inputs, so the scene tracks which field has focus. */
  private nameFocused = false;
  private busy = false;

  private readonly modeButtons: ModeButton[] = [];
  private readonly mapButtons: {
    background: Phaser.GameObjects.Rectangle;
    label: Phaser.GameObjects.Text;
    description: Phaser.GameObjects.Text;
    marker: Phaser.GameObjects.Text;
    map: MapId;
  }[] = [];
  private readonly actionButtons: Phaser.GameObjects.Rectangle[] = [];
  private joinButton?: Phaser.GameObjects.Rectangle;
  /** Single graphics layer holding the whole pixel-art sunset scene. */
  private backgroundGraphics?: Phaser.GameObjects.Graphics;

  /**
   * Fixed layout calibrated for the 960×540 canvas (see src/client/main.ts).
   * Every section keeps at least a 4 px visual gap from the next one.
   */

  private static readonly TITLE_FONT_SIZE = "40px";
  private static readonly SUBTITLE_FONT_SIZE = "11px";
  private static readonly LABEL_FONT_SIZE = "13px";
  private static readonly CARD_TITLE_FONT_SIZE = "11px";
  private static readonly CARD_DESC_FONT_SIZE = "7px";
  private static readonly BUTTON_FONT_SIZE = "16px";
  private static readonly INPUT_FONT_SIZE = "14px";
  private static readonly CODE_FONT_SIZE = "22px";
  private static readonly STATUS_FONT_SIZE = "9px";
  private static readonly INSTRUCTION_FONT_SIZE = "8px";

  constructor() {
    super("MenuScene");
  }

  /**
   * Pixel-art Japanese sunset drawn behind the cream panel: posterized sky,
   * stars, thin clouds, a setting sun, layered mountains, pagodas, sakura
   * trees and a grassy foreground. Nothing here intercepts input.
   */
  private drawPixelArtBackdrop(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    // One scenery "pixel" grows with the canvas so the art keeps its chunky
    // proportions on larger windows while staying crisp at 960×540.
    const u = Math.max(3, Math.round(width / 240));
    const horizon = Math.round(height * 0.64);

    const g = this.add.graphics().setDepth(-100);
    this.backgroundGraphics = g;

    let seed = 0x5eed1234;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    // --- Sky: posterized sunset ramp made of flat pixel bands ---
    const skyStops: Array<[number, number]> = [
      [0, 0x1d1636],
      [0.28, 0x3b1f52],
      [0.5, 0x6c2b58],
      [0.68, 0xa63d51],
      [0.84, 0xd96743],
      [0.94, 0xf29340],
      [1, 0xffc45f],
    ];
    const mix = (a: number, b: number, t: number): number => {
      const ar = (a >> 16) & 0xff;
      const ag = (a >> 8) & 0xff;
      const ab = a & 0xff;
      const br = (b >> 16) & 0xff;
      const bg = (b >> 8) & 0xff;
      const bb = b & 0xff;
      return (
        (Math.round(ar + (br - ar) * t) << 16) |
        (Math.round(ag + (bg - ag) * t) << 8) |
        Math.round(ab + (bb - ab) * t)
      );
    };
    const skyAt = (t: number): number => {
      for (let i = 1; i < skyStops.length; i += 1) {
        if (t <= skyStops[i][0]) {
          const [t0, c0] = skyStops[i - 1];
          const [t1, c1] = skyStops[i];
          return mix(c0, c1, (t - t0) / (t1 - t0));
        }
      }
      return skyStops[skyStops.length - 1][1];
    };

    const band = Math.max(4, u * 2);
    const bandCount = Math.ceil(horizon / band);
    for (let i = 0; i < bandCount; i += 1) {
      const t = i / Math.max(1, bandCount - 1);
      g.fillStyle(skyAt(t), 1);
      g.fillRect(0, i * band, width, band + 1);
    }

    // --- Stars, fading towards the warm horizon ---
    for (let i = 0; i < 34; i += 1) {
      const starX = Math.round(rand() * width);
      const starY = Math.round(rand() * horizon * 0.55);
      const size = rand() > 0.75 ? u : Math.max(2, u - 1);
      g.fillStyle(rand() > 0.6 ? 0xfff3cf : 0xf6d9a8, 0.5 + rand() * 0.4);
      g.fillRect(starX, starY, size, size);
    }

    // --- Thin sunset clouds ---
    const cloud = (cx: number, cy: number, scale: number, color: number): void => {
      g.fillStyle(color, 0.5);
      g.fillRect(cx, cy, 9 * scale, 2 * scale);
      g.fillRect(cx + 2 * scale, cy - scale, 5 * scale, scale);
      g.fillRect(cx + 4 * scale, cy - 2 * scale, 3 * scale, scale);
      g.fillRect(cx + scale, cy + 2 * scale, 7 * scale, scale);
    };
    cloud(Math.round(width * 0.03), Math.round(horizon * 0.2), u, 0xf3a08a);
    cloud(Math.round(width * 0.08), Math.round(horizon * 0.3), Math.max(2, u - 1), 0xffc9a0);
    cloud(Math.round(width * 0.78), Math.round(horizon * 0.22), u, 0xf3a08a);
    cloud(Math.round(width * 0.9), Math.round(horizon * 0.34), Math.max(2, u - 1), 0xffc9a0);

    // --- Setting sun clipped by the left edge, behind the panel ---
    const disc = (cx: number, cy: number, radius: number, color: number, alpha: number): void => {
      g.fillStyle(color, alpha);
      for (let dy = -radius; dy < radius; dy += u) {
        const span = Math.sqrt(Math.max(0, radius * radius - dy * dy));
        const half = Math.round(span / u) * u;
        g.fillRect(cx - half, cy + dy, half * 2, u);
      }
    };
    const sunX = -u * 2;
    const sunY = horizon - Math.round(height * 0.14);
    const sunR = Math.round(height * 0.11);
    disc(sunX, sunY, sunR + u * 3, 0xff9d57, 0.12);
    disc(sunX, sunY, sunR + u * 2, 0xffb35f, 0.16);
    disc(sunX, sunY, sunR + u, 0xffd074, 0.32);
    disc(sunX, sunY, sunR, 0xffd36b, 1);
    disc(sunX, sunY - Math.round(sunR * 0.28), Math.round(sunR * 0.62), 0xffeaa6, 1);
    disc(sunX, sunY + Math.round(sunR * 0.62), Math.round(sunR * 0.5), 0xff9d57, 0.85);

    // --- Pixel mountains built from stepped rows ---
    const mountain = (
      cx: number,
      baseY: number,
      halfWidth: number,
      peakHeight: number,
      color: number,
    ): void => {
      g.fillStyle(color, 1);
      const step = u;
      for (let y = 0; y < peakHeight; y += step) {
        const t = y / peakHeight;
        const half = Math.max(step, Math.round((t * halfWidth) / step) * step);
        g.fillRect(
          Math.round(cx - half),
          Math.round(baseY - y - step),
          half * 2,
          step,
        );
      }
    };

    // Far range, softened by a warm haze near the horizon.
    mountain(width * 0.02, horizon + u * 4, width * 0.24, horizon * 0.5, 0x6b3f6f);
    mountain(width * 0.28, horizon + u * 2, width * 0.2, horizon * 0.42, 0x5c3768);
    mountain(width * 0.52, horizon + u * 4, width * 0.26, horizon * 0.52, 0x6b3f6f);
    mountain(width * 0.78, horizon + u * 3, width * 0.22, horizon * 0.38, 0x5c3768);
    mountain(width * 1.02, horizon + u * 5, width * 0.24, horizon * 0.46, 0x6b3f6f);
    g.fillStyle(0xffb877, 0.14);
    g.fillRect(0, horizon - u * 12, width, u * 12);

    // Mid range.
    mountain(width * 0.12, horizon + u * 8, width * 0.3, horizon * 0.26, 0x3e2a55);
    mountain(width * 0.45, horizon + u * 10, width * 0.34, horizon * 0.3, 0x37264c);
    mountain(width * 0.82, horizon + u * 8, width * 0.3, horizon * 0.24, 0x3e2a55);

    // Ground and soft rolling hills above it.
    mountain(width * 0.2, horizon + u * 3, width * 0.34, u * 10, 0x2a4a30);
    mountain(width * 0.7, horizon + u * 2, width * 0.3, u * 8, 0x2a4a30);
    g.fillStyle(0x1e3326, 1);
    g.fillRect(0, horizon, width, height - horizon);
    g.fillStyle(0x28452e, 1);
    g.fillRect(0, horizon, width, u * 2);
    g.fillStyle(0x223b29, 1);
    g.fillRect(0, horizon + u * 2, width, u * 2);

    // --- Pagoda silhouettes on the right side and in the distance ---
    const pagoda = (cx: number, baseY: number, p: number, color: number): void => {
      g.fillStyle(color, 1);
      g.fillRect(Math.round(cx - p * 5), Math.round(baseY - p * 2), p * 10, p * 2);
      let y = baseY - p * 2;
      let widthUnits = 9;
      for (let tier = 0; tier < 4; tier += 1) {
        const bodyH = p * 3;
        const bodyW = (widthUnits - 2) * p;
        g.fillRect(Math.round(cx - bodyW / 2), Math.round(y - bodyH), bodyW, bodyH);
        y -= bodyH;
        const roofW = widthUnits * p;
        const roofX = Math.round(cx - roofW / 2);
        g.fillRect(roofX - p, Math.round(y - p), p * 2, p);
        g.fillRect(roofX, Math.round(y - p), roofW, p);
        g.fillRect(roofX + p, Math.round(y - 2 * p), roofW - 2 * p, p);
        g.fillRect(roofX + 3 * p, Math.round(y - 3 * p), roofW - 6 * p, p);
        g.fillRect(roofX + roofW - p, Math.round(y - p), p * 2, p);
        y -= 3 * p;
        widthUnits -= 2;
      }
      g.fillRect(Math.round(cx - p / 2), Math.round(y - 4 * p), p, 4 * p);
      g.fillRect(Math.round(cx - p), Math.round(y - 5 * p), p * 2, p);
    };
    pagoda(width - u * 7, horizon + u * 8, u, 0x2a2036);
    pagoda(width * 0.36, horizon + u * 2, Math.max(2, u - 2), 0x3a2b45);

    // Grass tufts breaking the horizon line.
    for (let x = -u; x < width + u; x += u * 3) {
      const offset = Math.round(rand() * u * 2);
      const blade = u * (1 + Math.round(rand() * 2));
      g.fillStyle(rand() > 0.5 ? 0x3f7a4a : 0x2f5d3a, 0.9);
      g.fillRect(x + offset, horizon - blade, Math.max(2, u - 1), blade + u);
    }

    // --- Sakura trees framing both sides of the panel ---
    const blob = (
      cx: number,
      cy: number,
      radius: number,
      color: number,
      holeChance: number,
    ): void => {
      g.fillStyle(color, 1);
      for (let yy = -radius; yy < radius; yy += u) {
        for (let xx = -radius; xx < radius; xx += u) {
          const dist = (xx * xx + yy * yy) / (radius * radius);
          if (dist > 1) continue;
          if (dist > 0.68 && rand() < holeChance) continue;
          g.fillRect(Math.round(cx + xx), Math.round(cy + yy), u, u);
        }
      }
    };
    const sakura = (
      sx: number,
      canopyX: number,
      canopyY: number,
      radius: number,
      direction: number,
    ): void => {
      g.fillStyle(0x35222f, 1);
      g.fillRect(
        Math.round(sx - u),
        Math.round(canopyY),
        u * 2,
        Math.round(height - canopyY),
      );
      for (let i = 0; i < 7; i += 1) {
        const t = i / 7;
        const branchX = Math.round(sx + direction * t * radius * 0.75);
        const branchY = Math.round(canopyY + (height - canopyY) * 0.22 - i * u);
        g.fillRect(branchX, branchY, u * 2, u * 2);
      }
      blob(canopyX, canopyY, radius, 0xa94c77, 0.35);
      blob(
        canopyX - direction * radius * 0.12,
        canopyY - radius * 0.18,
        radius * 0.78,
        0xd96f9d,
        0.4,
      );
      blob(
        canopyX + direction * radius * 0.18,
        canopyY - radius * 0.3,
        radius * 0.48,
        0xf7a8c4,
        0.45,
      );
      g.fillStyle(0xffd6e4, 0.9);
      for (let i = 0; i < 10; i += 1) {
        const ax = canopyX + (rand() - 0.5) * radius * 1.4;
        const ay = canopyY + (rand() - 0.5) * radius * 1.1;
        g.fillRect(Math.round(ax), Math.round(ay), u, u);
      }
    };
    const treeRadius = u * 12;
    sakura(u * 2.5, u * 4.5, Math.round(height * 0.3), treeRadius, 1);
    sakura(
      width - u * 2.5,
      width - u * 4.5,
      Math.round(height * 0.3),
      treeRadius,
      -1,
    );

    // --- Foreground grass, petals and a few fireflies ---
    for (let i = 0; i < Math.ceil(width / (u * 2)); i += 1) {
      const x = i * u * 2 + Math.round(rand() * u);
      const blade = u * (2 + Math.round(rand() * 3));
      g.fillStyle(rand() > 0.6 ? 0x2f5d3a : 0x3f7a4a, 0.95);
      g.fillRect(x, height - blade, Math.max(2, u - 1), blade);
    }
    g.fillStyle(0xf4a6c6, 0.85);
    for (let i = 0; i < 40; i += 1) {
      g.fillRect(
        Math.round(rand() * width),
        Math.round(horizon + rand() * (height - horizon)),
        2,
        2,
      );
    }
    for (let i = 0; i < 16; i += 1) {
      const side = rand() > 0.5;
      const petalX = side
        ? Math.round(rand() * u * 12)
        : Math.round(width - rand() * u * 12);
      const petalY = Math.round(height * 0.2 + rand() * height * 0.7);
      g.fillStyle(rand() > 0.4 ? 0xf7a8c4 : 0xffd6e4, 0.9);
      g.fillRect(petalX, petalY, Math.max(2, u - 1), Math.max(2, u - 1));
    }
    for (let i = 0; i < 10; i += 1) {
      const fireflyX = rand() > 0.5
        ? Math.round(rand() * u * 14)
        : Math.round(width - rand() * u * 14);
      const fireflyY = Math.round(horizon - rand() * u * 16);
      g.fillStyle(0xffe28a, 0.9);
      g.fillRect(fireflyX, fireflyY, 2, 2);
    }

    // --- Extra landmarks kept in the outer margins of the panel ---
    // Paper lanterns hanging from the top corners of the screen.
    const hangingLantern = (cx: number, cy: number): void => {
      g.fillStyle(0x2a2036, 1);
      g.fillRect(cx - u, 0, u * 2, cy - u * 7);
      g.fillStyle(0x3a2433, 1);
      g.fillRect(cx - u * 5, cy - u * 7, u * 10, u * 2);
      g.fillRect(cx - u * 4, cy + u * 6, u * 8, u * 2);
      g.fillStyle(0xc8462f, 1);
      const lanternRows = [5, 7, 8, 8, 7, 5];
      lanternRows.forEach((halfUnits, index) => {
        g.fillRect(
          cx - halfUnits * u,
          cy - u * 5 + index * u * 2,
          halfUnits * u * 2,
          u * 2,
        );
      });
      g.fillStyle(0xffb46a, 0.5);
      for (let index = 1; index < lanternRows.length; index += 1) {
        g.fillRect(cx - u * 4, cy - u * 5 + index * u * 2, u * 8, u);
      }
      g.fillStyle(0xffe08a, 0.9);
      g.fillRect(cx - u, cy - u, u * 2, u * 2);
    };
    hangingLantern(Math.round(u * 8), Math.round(height * 0.14));
    hangingLantern(Math.round(width - u * 8), Math.round(height * 0.14));

    // Torii gate silhouette on the left margin.
    const toriiX = Math.round(u * 9);
    const toriiBase = horizon + u * 22;
    g.fillStyle(0x3a2433, 1);
    g.fillRect(toriiX - u * 5, toriiBase - u * 12, u * 10, u * 2);
    g.fillRect(toriiX - u * 6, toriiBase - u * 14, u * 12, u * 2);
    g.fillRect(toriiX - u * 4, toriiBase - u * 10, u * 8, u);
    g.fillRect(toriiX - u * 4, toriiBase - u * 12, u * 2, u * 12);
    g.fillRect(toriiX + u * 2, toriiBase - u * 12, u * 2, u * 12);
    g.fillStyle(0xb8442f, 0.85);
    g.fillRect(toriiX - u * 6, toriiBase - u * 15, u * 12, u);

    // A tiny ninja watching from the pagoda roof.
    const ninjaX = Math.round(width - u * 7);
    const ninjaY = horizon + u * 8 - u * 34;
    g.fillStyle(0x1a1420, 1);
    g.fillRect(ninjaX - u, ninjaY, u * 2, u * 3);
    g.fillRect(ninjaX - u * 3, ninjaY + u, u * 6, u);
    g.fillRect(ninjaX - u * 2, ninjaY + u * 3, u, u * 2);
    g.fillRect(ninjaX + u, ninjaY + u * 3, u, u * 2);
    g.fillStyle(0xb8442f, 1);
    g.fillRect(ninjaX - u, ninjaY + u, u * 3, u);

    // A small sushi picnic on the grass of the left margin.
    const picnicX = Math.round(u * 9);
    const picnicY = Math.round(height * 0.94);
    g.fillStyle(0xe9e1cc, 1);
    g.fillRect(picnicX - u * 3, picnicY - u, u * 6, u * 2);
    g.fillStyle(0xf08a7a, 1);
    g.fillRect(picnicX - u * 3, picnicY - u * 2, u * 6, u);
    g.fillStyle(0x1b3a24, 1);
    g.fillRect(picnicX - u, picnicY - u * 2, u * 2, u * 3);
  }

  /** Framed cream board that keeps every menu control legible. */
  private drawMenuBackdrop(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    const centerX = width / 2;
    const centerY = height / 2;

    // A slightly smaller board than the canvas leaves the pixel scenery and
    // its lanterns/sakura visible around the edges.
    const panelWidth = Math.min(820, width - 40);
    const panelHeight = Math.min(512, height - 24);
    const left = centerX - panelWidth / 2;
    const right = centerX + panelWidth / 2;
    const top = centerY - panelHeight / 2;
    const bottom = centerY + panelHeight / 2;

    this.add
      .rectangle(centerX + 10, centerY + 10, panelWidth, panelHeight, 0x0d0716, 0.5)
      .setDepth(-60);

    this.add
      .rectangle(centerX, centerY, panelWidth, panelHeight, CREAM)
      .setStrokeStyle(6, PANEL_GREEN)
      .setDepth(-50);

    // Inner gold rule, like the frame of a Japanese screen.
    this.add
      .rectangle(centerX, centerY, panelWidth - 16, panelHeight - 16, 0x000000, 0)
      .setStrokeStyle(2, GOLD_DARK)
      .setDepth(-45);

    const frame = this.add.graphics().setDepth(-44);
    const inset = 8;
    const corner = 20;
    frame.fillStyle(GOLD, 1);
    frame.fillRect(left + inset, top + inset, corner, 3);
    frame.fillRect(left + inset, top + inset, 3, corner);
    frame.fillRect(right - inset - corner, top + inset, corner, 3);
    frame.fillRect(right - inset - 3, top + inset, 3, corner);
    frame.fillRect(left + inset, bottom - inset - 3, corner, 3);
    frame.fillRect(left + inset, bottom - inset - corner, 3, corner);
    frame.fillRect(right - inset - corner, bottom - inset - 3, corner, 3);
    frame.fillRect(right - inset - 3, bottom - inset - corner, 3, corner);
    frame.fillStyle(VERMILION, 1);
    frame.fillRect(left + inset + 8, top + inset + 8, 5, 5);
    frame.fillRect(right - inset - 13, top + inset + 8, 5, 5);
    frame.fillRect(left + inset + 8, bottom - inset - 13, 5, 5);
    frame.fillRect(right - inset - 13, bottom - inset - 13, 5, 5);
  }

  create(): void {
    this.selectedMode = undefined;
    this.selectedMap = undefined;
    this.codeInput = "";
    this.nameInput = getSessionPlayerName();
    this.nameFocused = false;
    this.busy = false;
    this.modeButtons.length = 0;
    this.mapButtons.length = 0;
    this.actionButtons.length = 0;
    this.statusText = undefined;
    this.codeText = undefined;
    this.nameText = undefined;
    this.nameField = undefined;
    this.nameCaret = undefined;
    this.codeField = undefined;
    this.codeCaret = undefined;
    this.joinButton = undefined;

    // Sunset scenery sits behind the cream board.
    this.cameras.main.setBackgroundColor("#1d1636");
    this.drawPixelArtBackdrop();
    this.drawMenuBackdrop();

    const centerX = this.scale.width / 2;

    // ---- Header: a lacquered signboard for the game title ----
    this.add
      .rectangle(centerX, 54, 400, 56, PANEL_GREEN)
      .setStrokeStyle(4, GOLD);
    this.add
      .rectangle(centerX, 54, 388, 44, 0x000000, 0)
      .setStrokeStyle(1, 0x2f6b3a);

    const title = this.add
      .text(centerX, 54, "NINJA SUSHI", {
        fontFamily: "monospace",
        fontSize: MenuScene.TITLE_FONT_SIZE,
        color: "#fff8e7",
        fontStyle: "bold",
        letterSpacing: 3,
      })
      .setOrigin(0.5);
    title.setShadow(0, 3, "#0b1f13", 0, true, true);

    // Small vermilion seal on the signboard.
    const seal = this.add.graphics();
    seal.fillStyle(VERMILION, 1);
    seal.fillRect(centerX + 160, 45, 18, 18);
    seal.fillStyle(GOLD, 1);
    seal.fillRect(centerX + 164, 49, 10, 10);
    seal.fillStyle(VERMILION, 1);
    seal.fillRect(centerX + 167, 52, 4, 4);

    this.add
      .text(centerX, 92, "ELIGE TU NINJA, MODO Y ESCENARIO", {
        fontFamily: "monospace",
        fontSize: MenuScene.SUBTITLE_FONT_SIZE,
        color: MUTED,
        letterSpacing: 2,
      })
      .setOrigin(0.5);

    this.addHeaderDivider(centerX, 102, 620);

    // ---- Player name: a small nameplate tucked under the header ----
    const nameIcon = this.add.graphics();
    this.drawShurikenIcon(nameIcon, centerX - 216, 120, 1.1);
    this.add
      .text(centerX - 198, 120, "NINJA", {
        fontFamily: "monospace",
        fontSize: MenuScene.LABEL_FONT_SIZE,
        color: INK,
        fontStyle: "bold",
        letterSpacing: 1,
      })
      .setOrigin(0, 0.5);
    this.add.rectangle(centerX + 3, 123, 300, 28, 0x120a1f, 0.18);
    this.nameField = this.add
      .rectangle(centerX, 120, 300, 28, 0xfffdf5)
      .setStrokeStyle(4, INK_HEX)
      .setInteractive({ useHandCursor: true });
    this.nameField.on("pointerdown", () => {
      if (this.busy) return;
      this.nameFocused = true;
      this.refreshFocusDisplay();
    });
    this.nameText = this.add
      .text(centerX - 135, 120, "", {
        fontFamily: "monospace",
        fontSize: MenuScene.INPUT_FONT_SIZE,
        color: INK,
        fontStyle: "bold",
      })
      .setOrigin(0, 0.5);
    this.nameCaret = this.add
      .rectangle(0, 120, 2, 16, INK_HEX)
      .setVisible(false);
    this.tweens.add({
      targets: this.nameCaret,
      alpha: 0,
      duration: 460,
      yoyo: true,
      repeat: -1,
    });

    // ---- Body: modes on the left, scenarios on the right ----
    this.addSectionLabel(centerX - 384, 144, "MODO DE JUEGO");
    this.addSectionLabel(centerX - 8, 144, "ELIGE ESCENARIO");

    const modeColumn = centerX - 214;
    this.createModeButton(
      modeColumn,
      192,
      GAME_MODE_CAREER,
      `META: ${CAREER_TARGET_SUSHI} PIEZAS`,
    );
    this.createModeButton(
      modeColumn,
      272,
      GAME_MODE_TIME,
      "3:00 · MÁS SUSHI GANA",
    );

    this.createMapButtons(centerX + 87, 192);

    this.addHeaderDivider(centerX, 320, 740);

    // ---- Entry points ----
    this.createActionButton(
      centerX - 190,
      348,
      "PARTIDA PÚBLICA",
      GREEN,
      0x3f9a43,
      () => void this.startPublicMatch(),
      "public",
    );
    this.createActionButton(
      centerX + 190,
      348,
      "CREAR PARTIDA PRIVADA",
      DARK_GREEN,
      0x2a7a3a,
      () => void this.startPrivateMatch(),
      "private",
    );

    this.add
      .text(centerX, 390, "O ÚNETE CON UN CÓDIGO", {
        fontFamily: "monospace",
        fontSize: "11px",
        color: MUTED,
        letterSpacing: 1,
      })
      .setOrigin(0.5);

    this.createCodeEntryArea(centerX, 418);

    // ---- Status line (single instance for the whole scene) ----
    this.statusText = this.add
      .text(centerX, 444, "SELECCIONA UN MODO PARA EMPEZAR", {
        fontFamily: "monospace",
        fontSize: MenuScene.STATUS_FONT_SIZE,
        color: MUTED,
        align: "center",
        lineSpacing: 1,
      })
      .setOrigin(0.5, 0);

    // ---- Bottom bar with the controls reminder ----
    this.add
      .rectangle(centerX, 506, 700, 18, PANEL_GREEN)
      .setStrokeStyle(2, GOLD_DARK);
    this.add
      .text(
        centerX,
        506,
        "A / D MOVER · ESPACIO SALTAR · SHIFT DASH · F LANZAR",
        {
          fontFamily: "monospace",
          fontSize: MenuScene.INSTRUCTION_FONT_SIZE,
          color: "#fff8e7",
          letterSpacing: 1,
        },
      )
      .setOrigin(0.5);

    // Tiny thematic props in the free corners of the footer.
    const cornerDecor = this.add.graphics();
    this.drawSushiIcon(cornerDecor, centerX - 374, 506, 1);
    this.drawShurikenIcon(cornerDecor, centerX + 374, 506, 0.8);

    this.createFallingPetals();

    this.refreshCodeDisplay();
    this.refreshNameDisplay();
    this.refreshFocusDisplay();

    this.input.keyboard?.on("keydown", this.handleKeyDown);
    this.events.once("shutdown", () => {
      this.input.keyboard?.off("keydown", this.handleKeyDown);
      this.tweens.killAll();
    });
  }

  /** Chunky filled circle drawn with pixel rows. */
  private pixelDisc(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    radius: number,
    color: number,
    step = 2,
  ): void {
    g.fillStyle(color, 1);
    for (let dy = -radius; dy < radius; dy += step) {
      const span = Math.sqrt(Math.max(0, radius * radius - dy * dy));
      const half = Math.round(span / step) * step;
      g.fillRect(cx - half, cy + dy, half * 2, step);
    }
  }

  /** Nigiri sushi used on mode cards and as a footer ornament. */
  private drawSushiIcon(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    scale = 1,
  ): void {
    const s = scale;
    g.fillStyle(0xe9e1cc, 1);
    g.fillRect(cx - 9 * s, cy - 3 * s, 18 * s, 10 * s);
    g.fillStyle(0xfffaf0, 1);
    g.fillRect(cx - 8 * s, cy - 1 * s, 16 * s, 7 * s);
    g.fillStyle(0xf08a7a, 1);
    g.fillRect(cx - 9 * s, cy - 7 * s, 18 * s, 5 * s);
    g.fillStyle(0xffb0a0, 1);
    g.fillRect(cx - 5 * s, cy - 6 * s, 4 * s, s);
    g.fillRect(cx + 2 * s, cy - 6 * s, 3 * s, s);
    g.fillStyle(INK_HEX, 1);
    g.fillRect(cx - 2 * s, cy - 6 * s, 3 * s, 12 * s);
    g.fillStyle(0xc9bfa6, 1);
    g.fillRect(cx - 9 * s, cy + 5 * s, 18 * s, 2 * s);
  }

  /** Four-pointed ninja star. */
  private drawShurikenIcon(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    scale = 1,
  ): void {
    const s = scale;
    g.fillStyle(INK_HEX, 1);
    g.fillRect(cx - 2 * s, cy - 10 * s, 4 * s, 20 * s);
    g.fillRect(cx - 10 * s, cy - 2 * s, 20 * s, 4 * s);
    g.fillRect(cx - 6 * s, cy - 6 * s, 4 * s, 4 * s);
    g.fillRect(cx + 2 * s, cy - 6 * s, 4 * s, 4 * s);
    g.fillRect(cx - 6 * s, cy + 2 * s, 4 * s, 4 * s);
    g.fillRect(cx + 2 * s, cy + 2 * s, 4 * s, 4 * s);
    g.fillStyle(GOLD, 1);
    g.fillRect(cx - 2 * s, cy - 2 * s, 4 * s, 4 * s);
  }

  /** Round timer for the Contrarreloj mode. */
  private drawClockIcon(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    scale = 1,
  ): void {
    this.pixelDisc(g, cx, cy, 13 * scale, INK_HEX, 2);
    this.pixelDisc(g, cx, cy, 10 * scale, GOLD, 2);
    g.fillStyle(INK_HEX, 1);
    g.fillRect(cx - scale, cy - 6 * scale, 2 * scale, 7 * scale);
    g.fillRect(cx, cy, 6 * scale, 2 * scale);
  }

  /** Small illustration for each selectable scenario. */
  private drawMapIcon(
    g: Phaser.GameObjects.Graphics,
    map: MapId,
    cx: number,
    cy: number,
  ): void {
    if (map === MAP_IDS.TEMPLOS) {
      g.fillStyle(0x1b3a24, 1);
      g.fillRect(cx - 12, cy + 12, 24, 3);
      g.fillStyle(VERMILION, 1);
      g.fillRect(cx - 18, cy - 12, 36, 5);
      g.fillRect(cx - 15, cy - 6, 30, 4);
      g.fillRect(cx - 13, cy - 12, 5, 26);
      g.fillRect(cx + 8, cy - 12, 5, 26);
      g.fillStyle(GOLD, 1);
      g.fillRect(cx - 18, cy - 16, 36, 3);
      g.fillRect(cx - 6, cy - 6, 12, 3);
      return;
    }

    if (map === MAP_IDS.SAKURA) {
      g.fillStyle(0x3a2430, 1);
      g.fillRect(cx - 2, cy - 2, 4, 17);
      g.fillRect(cx - 8, cy + 3, 7, 3);
      g.fillStyle(0xa94c77, 1);
      g.fillRect(cx - 17, cy - 15, 16, 11);
      g.fillRect(cx + 1, cy - 18, 16, 11);
      g.fillRect(cx - 9, cy - 9, 19, 10);
      g.fillStyle(0xd96f9d, 1);
      g.fillRect(cx - 14, cy - 12, 10, 7);
      g.fillRect(cx + 3, cy - 15, 10, 7);
      g.fillRect(cx - 5, cy - 7, 12, 7);
      g.fillStyle(0xffd6e4, 1);
      g.fillRect(cx - 11, cy - 11, 4, 3);
      g.fillRect(cx + 8, cy - 14, 3, 3);
      return;
    }

    if (map === MAP_IDS.MINA) {
      g.fillStyle(0x1b3a24, 1);
      g.fillRect(cx - 18, cy + 14, 36, 2);
      g.fillStyle(0x3a2430, 1);
      g.fillRect(cx - 15, cy + 1, 30, 9);
      g.fillRect(cx - 10, cy - 5, 20, 7);
      g.fillStyle(GOLD, 1);
      g.fillRect(cx - 8, cy - 9, 16, 5);
      g.fillRect(cx - 6, cy - 12, 5, 4);
      g.fillRect(cx + 2, cy - 13, 4, 5);
      this.pixelDisc(g, cx - 10, cy + 12, 5, INK_HEX, 2);
      this.pixelDisc(g, cx + 10, cy + 12, 5, INK_HEX, 2);
      g.fillStyle(GOLD_DARK, 1);
      g.fillRect(cx - 2, cy + 11, 4, 2);
      return;
    }

    g.fillStyle(INK_HEX, 1);
    g.fillRect(cx + 3, cy - 16, 4, 24);
    g.fillRect(cx + 3, cy - 16, 13, 4);
    g.fillRect(cx + 11, cy - 12, 5, 4);
    this.pixelDisc(g, cx - 5, cy + 8, 7, GOLD, 2);
    g.fillStyle(GOLD_DARK, 1);
    g.fillRect(cx - 8, cy + 5, 6, 3);
  }

  /** Section heading with a tiny gold-and-vermilion marker. */
  private addSectionLabel(x: number, y: number, label: string): void {
    const g = this.add.graphics().setDepth(-30);
    g.fillStyle(GOLD_DARK, 1);
    g.fillRect(x, y - 4, 8, 8);
    g.fillStyle(VERMILION, 1);
    g.fillRect(x + 2, y - 2, 4, 4);
    this.add
      .text(x + 16, y, label, {
        fontFamily: "monospace",
        fontSize: "12px",
        color: INK,
        fontStyle: "bold",
        letterSpacing: 2,
      })
      .setOrigin(0, 0.5);
  }

  /** Gold rule with a sakura blossom at its center. */
  private addHeaderDivider(centerX: number, y: number, width: number): void {
    const g = this.add.graphics().setDepth(-30);
    g.fillStyle(GOLD_DARK, 0.9);
    g.fillRect(centerX - width / 2, y - 1, width, 2);
    g.fillStyle(PANEL_GREEN, 1);
    g.fillRect(centerX - width / 2 - 6, y - 3, 8, 6);
    g.fillRect(centerX + width / 2 - 2, y - 3, 8, 6);
    this.drawSakuraFlower(g, centerX, y, 1);
  }

  /** Five-petal pixel blossom. */
  private drawSakuraFlower(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    scale = 1,
  ): void {
    const s = scale;
    const petals: Array<[number, number]> = [
      [-2, -8],
      [-9, -3],
      [5, -3],
      [-6, 4],
      [2, 4],
    ];
    g.fillStyle(0xf7a8c4, 1);
    for (const [px, py] of petals) {
      g.fillRect(cx + px * s, cy + py * s, 4 * s, 4 * s);
    }
    g.fillStyle(GOLD, 1);
    g.fillRect(cx - 2 * s, cy - 2 * s, 4 * s, 4 * s);
  }

  /** Small globe icon for the public match button. */
  private drawGlobeIcon(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
  ): void {
    this.pixelDisc(g, cx, cy, 14, GOLD, 2);
    g.fillStyle(INK_HEX, 1);
    g.fillRect(cx - 10, cy - 6, 7, 4);
    g.fillRect(cx + 2, cy - 8, 6, 5);
    g.fillRect(cx - 4, cy + 3, 9, 4);
    g.fillRect(cx - 14, cy, 28, 2);
  }

  /** Small padlock icon for the private match button. */
  private drawLockIcon(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
  ): void {
    g.fillStyle(GOLD, 1);
    g.fillRect(cx - 8, cy - 10, 4, 8);
    g.fillRect(cx + 4, cy - 10, 4, 8);
    g.fillRect(cx - 8, cy - 12, 16, 3);
    g.fillRect(cx - 9, cy - 2, 18, 12);
    g.fillStyle(INK_HEX, 1);
    g.fillRect(cx - 9, cy - 2, 18, 2);
    g.fillRect(cx - 1, cy + 1, 2, 5);
  }

  /** Slow ambient sakura petals; they sit behind the UI but over the board. */
  private createFallingPetals(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    const colors = [0xf7a8c4, 0xffd6e4, 0xe87fa6];

    for (let i = 0; i < 14; i += 1) {
      const size = i % 4 === 0 ? 4 : 3;
      const petal = this.add
        .rectangle(
          Phaser.Math.Between(0, width),
          Phaser.Math.Between(-height, height),
          size,
          size,
          colors[i % colors.length],
          0.85,
        )
        .setDepth(-35)
        .setAngle(Phaser.Math.Between(0, 180));

      this.tweens.add({
        targets: petal,
        y: height + 20,
        x: petal.x + Phaser.Math.Between(-36, 36),
        angle: petal.angle + Phaser.Math.Between(120, 300),
        duration: Phaser.Math.Between(10000, 16000),
        delay: Phaser.Math.Between(0, 6000),
        repeat: -1,
        ease: "Linear",
      });
    }
  }

  /** Create a mode button */
  private createModeButton(x: number, y: number, mode: GameMode, hint: string): void {
    const width = 340;
    const height = 72;

    this.add.rectangle(x + 4, y + 4, width, height, 0x120a1f, 0.18);

    const background = this.add
      .rectangle(x, y, width, height, CREAM)
      .setStrokeStyle(3, INK_HEX)
      .setInteractive({ useHandCursor: true });

    const icon = this.add.graphics();
    if (mode === GAME_MODE_CAREER) {
      this.drawSushiIcon(icon, x - 138, y, 1.5);
    } else {
      this.drawClockIcon(icon, x - 138, y, 1.15);
    }

    const label = this.add
      .text(x - 108, y - 11, GAME_MODE_LABEL[mode], {
        fontFamily: "monospace",
        fontSize: "18px",
        color: INK,
        fontStyle: "bold",
      })
      .setOrigin(0, 0.5);

    const hintText = this.add
      .text(x - 108, y + 11, hint, {
        fontFamily: "monospace",
        fontSize: "9px",
        color: MUTED,
      })
      .setOrigin(0, 0.5);

    const marker = this.add
      .text(x + 150, y, "◆", {
        fontFamily: "monospace",
        fontSize: "20px",
        color: "#b8442f",
      })
      .setOrigin(0.5)
      .setVisible(false);

    background.on("pointerover", () => {
      if (!this.busy && this.selectedMode !== mode) {
        background.setFillStyle(0xfff3c4);
        background.setStrokeStyle(3, GOLD_DARK);
      }
    });
    background.on("pointerout", () => {
      if (this.selectedMode !== mode) {
        background.setFillStyle(CREAM);
        background.setStrokeStyle(3, INK_HEX);
      }
    });
    background.on("pointerdown", () => this.pickMode(mode));

    this.modeButtons.push({ background, label, hint: hintText, marker, mode });
  }

  /** Four scenario cards arranged as a 2×2 level-select grid. */
  private createMapButtons(x: number, y: number): void {
    const buttonWidth = 190;
    const buttonHeight = 72;
    const columnGap = 12;
    const rowGap = 8;

    const maps: MapId[] = [
      MAP_IDS.TEMPLOS,
      MAP_IDS.SAKURA,
      MAP_IDS.MINA,
      MAP_IDS.MUSICA,
    ];

    maps.forEach((map, index) => {
      const column = index % 2;
      const row = Math.floor(index / 2);
      const bx = x + column * (buttonWidth + columnGap);
      const by = y + row * (buttonHeight + rowGap);

      this.add.rectangle(bx + 4, by + 4, buttonWidth, buttonHeight, 0x120a1f, 0.16);

      const background = this.add
        .rectangle(bx, by, buttonWidth, buttonHeight, CREAM)
        .setStrokeStyle(3, INK_HEX)
        .setInteractive({ useHandCursor: true });

      const icon = this.add.graphics();
      this.drawMapIcon(icon, map, bx - 66, by);

      const label = this.add
        .text(bx - 38, by - 25, MAP_LABELS[map], {
          fontFamily: "monospace",
          fontSize: MenuScene.CARD_TITLE_FONT_SIZE,
          color: INK,
          fontStyle: "bold",
          wordWrap: { width: 118 },
        })
        .setOrigin(0, 0);

      const description = this.add
        .text(bx - 38, by - 9, MAP_DESCRIPTIONS[map], {
          fontFamily: "monospace",
          fontSize: MenuScene.CARD_DESC_FONT_SIZE,
          color: MUTED,
          lineSpacing: 0,
          wordWrap: { width: 118 },
        })
        .setOrigin(0, 0);

      const marker = this.add
        .text(bx + 80, by - 27, "◆", {
          fontFamily: "monospace",
          fontSize: "12px",
          color: "#b8442f",
        })
        .setOrigin(0.5)
        .setVisible(false);

      background.on("pointerover", () => {
        if (!this.busy && this.selectedMap !== map) {
          background.setFillStyle(0xfff3c4);
          background.setStrokeStyle(3, GOLD_DARK);
        }
      });
      background.on("pointerout", () => {
        if (this.selectedMap !== map) {
          background.setFillStyle(CREAM);
          background.setStrokeStyle(3, INK_HEX);
        }
      });
      background.on("pointerdown", () => this.pickMap(map));

      this.mapButtons.push({ background, label, description, marker, map });
    });
  }

  /** Create a public/private entry button with a themed icon. */
  private createActionButton(
    x: number,
    y: number,
    label: string,
    fill: number,
    hoverFill: number,
    onClick: () => void,
    kind: "public" | "private",
  ): Phaser.GameObjects.Rectangle {
    const width = 360;
    const height = 44;

    this.add.rectangle(x + 4, y + 4, width, height, 0x120a1f, 0.3);

    const background = this.add
      .rectangle(x, y, width, height, fill)
      .setStrokeStyle(3, INK_HEX)
      .setInteractive({ useHandCursor: true });

    // Thin top highlight to give the banner some lacquer.
    this.add.rectangle(x, y - 19, width - 20, 2, 0xffffff, 0.16);

    const icon = this.add.graphics();
    if (kind === "public") {
      this.drawGlobeIcon(icon, x - 152, y);
    } else {
      this.drawLockIcon(icon, x - 152, y);
    }

    this.add
      .text(x + 4, y, label, {
        fontFamily: "monospace",
        fontSize: MenuScene.BUTTON_FONT_SIZE,
        color: "#fff8e7",
        fontStyle: "bold",
        align: "center",
      })
      .setOrigin(0.5);

    this.add
      .text(x + 156, y, "▶", {
        fontFamily: "monospace",
        fontSize: "12px",
        color: "#fff8e7",
      })
      .setOrigin(0.5);

    background.on("pointerover", () => {
      if (!this.busy) {
        background.setFillStyle(hoverFill);
        background.setStrokeStyle(3, GOLD);
      }
    });
    background.on("pointerout", () => {
      background.setFillStyle(fill);
      background.setStrokeStyle(3, INK_HEX);
    });
    background.on("pointerdown", () => {
      if (!this.busy) onClick();
    });

    this.actionButtons.push(background);
    return background;
  }

  /** Code field and Join button styled as a matching pair of plaques. */
  private createCodeEntryArea(centerX: number, startY: number): void {
    const fieldX = centerX - 92;
    const joinX = centerX + 154;

    this.add.rectangle(fieldX + 3, startY + 3, 292, 36, 0x120a1f, 0.18);

    this.codeField = this.add
      .rectangle(fieldX, startY, 292, 36, 0xfffdf5)
      .setStrokeStyle(4, INK_HEX)
      .setInteractive({ useHandCursor: true });
    this.codeField.on("pointerdown", () => {
      if (this.busy) return;
      this.nameFocused = false;
      this.refreshFocusDisplay();
    });
    this.codeText = this.add
      .text(fieldX, startY, "", {
        fontFamily: "monospace",
        fontSize: MenuScene.CODE_FONT_SIZE,
        color: INK,
        fontStyle: "bold",
        letterSpacing: 8,
      })
      .setOrigin(0.5);
    this.codeCaret = this.add
      .rectangle(fieldX, startY, 2, 22, INK_HEX)
      .setVisible(false);
    this.tweens.add({
      targets: this.codeCaret,
      alpha: 0,
      duration: 460,
      yoyo: true,
      repeat: -1,
    });

    this.add.rectangle(joinX + 4, startY + 4, 168, 36, 0x120a1f, 0.3);

    this.joinButton = this.add
      .rectangle(joinX, startY, 168, 36, VERMILION)
      .setStrokeStyle(3, INK_HEX)
      .setInteractive({ useHandCursor: true });
    this.add
      .text(joinX, startY, "UNIRSE", {
        fontFamily: "monospace",
        fontSize: "16px",
        color: "#fff8e7",
        fontStyle: "bold",
      })
      .setOrigin(0.5);
    this.add
      .text(joinX - 58, startY, "▶", {
        fontFamily: "monospace",
        fontSize: "11px",
        color: "#fff8e7",
      })
      .setOrigin(0.5);

    this.joinButton.on("pointerover", () => {
      if (this.busy) return;
      this.joinButton?.setFillStyle(VERMILION_LIGHT);
      this.joinButton?.setStrokeStyle(3, GOLD);
    });
    this.joinButton.on("pointerout", () => {
      this.joinButton?.setFillStyle(VERMILION);
      this.joinButton?.setStrokeStyle(3, INK_HEX);
    });
    this.joinButton.on("pointerdown", () => {
      void this.startJoinByCode();
    });
  }

  private pickMode(mode: GameMode): void {
    if (this.busy) return;

    this.selectedMode = mode;
    for (const button of this.modeButtons) {
      const selected = button.mode === mode;
      button.background.setFillStyle(selected ? GOLD : CREAM);
      button.background.setStrokeStyle(3, INK_HEX);
      button.marker.setVisible(selected);
    }

    this.showStatus(
      `MODO: ${GAME_MODE_LABEL[mode]}\nELIGE PARTIDA PÚBLICA O CREAR UNA PRIVADA`,
    );
  }

  private pickMap(map: MapId): void {
    if (this.busy) return;

    this.selectedMap = map;
    for (const button of this.mapButtons) {
      const selected = button.map === map;
      button.background.setFillStyle(selected ? GOLD : CREAM);
      button.background.setStrokeStyle(3, INK_HEX);
      button.marker.setVisible(selected);
    }

    this.showStatus(
      `MAPA: ${MAP_LABELS[map]}\nELIGE PARTIDA PÚBLICA O CREAR UNA PRIVADA`,
    );
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (this.busy) return;

    if (event.key === "Backspace") {
      event.preventDefault();
      if (this.nameFocused) {
        this.nameInput = this.nameInput.slice(0, -1);
        this.refreshNameDisplay();
      } else if (this.codeInput.length > 0) {
        this.codeInput = this.codeInput.slice(0, -1);
        this.refreshCodeDisplay();
      }
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      if (event.repeat) return;
      if (this.nameFocused) {
        this.commitName();
        this.nameFocused = false;
        this.refreshFocusDisplay();
        return;
      }
      void this.startJoinByCode();
      return;
    }

    if (event.key === "Escape") {
      if (this.nameFocused) {
        this.nameInput = getSessionPlayerName();
        this.nameFocused = false;
        this.refreshFocusDisplay();
      } else {
        this.codeInput = "";
        this.refreshCodeDisplay();
      }
      return;
    }

    if (event.repeat || event.key.length !== 1) return;

    if (this.nameFocused) {
      if (this.nameInput.length >= MAX_PLAYER_NAME_LENGTH) return;
      this.nameInput += event.key;
      this.refreshNameDisplay();
      return;
    }

    const character = normalizePrivateCode(event.key);
    if (
      character.length !== 1 ||
      !PRIVATE_CODE_ALPHABET.includes(character) ||
      this.codeInput.length >= PRIVATE_CODE_LENGTH
    ) {
      return;
    }

    this.codeInput += character;
    this.refreshCodeDisplay();
  };

  private refreshCodeDisplay(): void {
    this.codeText?.setText(
      this.codeInput.padEnd(PRIVATE_CODE_LENGTH, "_"),
    );
    this.codeText?.setColor(this.codeInput ? INK : "#7a8a7a");
    this.updateCarets();
  }

  /** Show the typed name, or the default as a grey placeholder. */
  private refreshNameDisplay(): void {
    this.nameText?.setText(this.nameInput || "Ninja");
    this.nameText?.setColor(this.nameInput ? INK : "#7a8a7a");
    this.updateCarets();
  }

  /** Keep the blinking caret glued to the end of the active field. */
  private updateCarets(): void {
    if (this.nameCaret && this.nameText) {
      const bounds = this.nameText.getBounds();
      this.nameCaret.setPosition(
        this.nameInput ? bounds.right + 3 : bounds.left,
        bounds.centerY,
      );
      this.nameCaret.setVisible(this.nameFocused && !this.busy);
    }

    if (this.codeCaret && this.codeText) {
      const bounds = this.codeText.getBounds();
      const cell = bounds.width / PRIVATE_CODE_LENGTH;
      this.codeCaret.setPosition(
        bounds.left + cell * this.codeInput.length - 1,
        bounds.centerY,
      );
      this.codeCaret.setVisible(!this.nameFocused && !this.busy);
    }
  }

  /** Highlight the field that will receive the next key. */
  private refreshFocusDisplay(): void {
    this.nameField?.setStrokeStyle(
      4,
      this.nameFocused ? GOLD_DARK : INK_HEX,
    );
    this.codeField?.setStrokeStyle(
      4,
      this.nameFocused ? INK_HEX : GOLD_DARK,
    );
    this.updateCarets();
  }

  /** Normalize the field, remember it for the session and refresh the UI. */
  private commitName(): string {
    const name = setSessionPlayerName(this.nameInput);
    this.nameInput = name;
    this.refreshNameDisplay();
    return name;
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;

    for (const button of this.modeButtons) {
      if (busy) {
        button.background.disableInteractive();
      } else {
        button.background.setInteractive({ useHandCursor: true });
        button.background.setStrokeStyle(3, INK_HEX);
      }
      button.background.setAlpha(busy ? 0.55 : 1);
      button.label.setAlpha(busy ? 0.6 : 1);
      button.hint.setAlpha(busy ? 0.6 : 1);
      button.marker.setAlpha(busy ? 0.6 : 1);
    }

    for (const button of this.actionButtons) {
      if (busy) {
        button.disableInteractive();
      } else {
        button.setInteractive({ useHandCursor: true });
        button.setFillStyle(
          button === this.actionButtons[0] ? GREEN : DARK_GREEN,
        );
        button.setStrokeStyle(3, INK_HEX);
      }
      button.setAlpha(busy ? 0.55 : 1);
    }

    if (this.joinButton) {
      if (busy) {
        this.joinButton.disableInteractive();
      } else {
        this.joinButton.setInteractive({ useHandCursor: true });
        this.joinButton.setFillStyle(VERMILION);
        this.joinButton.setStrokeStyle(3, INK_HEX);
      }
      this.joinButton.setAlpha(busy ? 0.55 : 1);
    }

    this.updateCarets();
  }

  private showStatus(text: string, isError = false): void {
    this.statusText?.setText(text);
    this.statusText?.setColor(isError ? ERROR : "#3a5f3a");
  }

  private startGame(room: any, mode: GameMode): void {
    this.scene.start("GameScene", { mode, map: this.selectedMap, room });
  }

  private async startPublicMatch(): Promise<void> {
    if (this.busy) return;

    if (!this.selectedMode) {
      this.showStatus("ELIGE UN MODO PRIMERO.", true);
      return;
    }

    if (this.selectedMap === undefined) {
      this.showStatus("SELECCIONA UN MAPA PRIMERO.", true);
      return;
    }

    const mode = this.selectedMode;
    const map = this.selectedMap;
    const name = this.commitName();
    this.nameFocused = false;
    this.refreshFocusDisplay();
    this.setBusy(true);
    this.showStatus(
      `CONECTANDO PARTIDA PÚBLICA…\nMODO: ${GAME_MODE_LABEL[mode]}\nMAPA: ${MAP_LABELS[map]}\nJUGADOR: ${name}`,
    );

    try {
      const { room } = await connectToGameRoom(mode, map, name);
      this.startGame(room, mode);
    } catch (error) {
      // Never swallow the reason: the status explains it to the player and the
      // console keeps the exact failure available for diagnosis.
      console.warn("public match connection failed", error);
      this.setBusy(false);
      this.showStatus(
        error instanceof PublicJoinTimeoutError
          ? "EL SERVIDOR NO RESPONDIÓ A TIEMPO.\nINTÉNTALO DE NUEVO."
          : "NO SE PUDO CONECTAR A LA PARTIDA PÚBLICA.\nINTÉNTALO DE NUEVO.",
        true,
      );
    }
  }

  private async startPrivateMatch(): Promise<void> {
    if (this.busy) return;

    if (!this.selectedMode) {
      this.showStatus("ELIGE UN MODO PRIMERO.", true);
      return;
    }

    if (this.selectedMap === undefined) {
      this.showStatus("SELECCIONA UN MAPA PRIMERO.", true);
      return;
    }

    const mode = this.selectedMode;
    const map = this.selectedMap;
    const name = this.commitName();
    this.nameFocused = false;
    this.refreshFocusDisplay();
    this.setBusy(true);
    this.showStatus(
      `CREANDO PARTIDA PRIVADA…\nMODO: ${GAME_MODE_LABEL[mode]}\nMAPA: ${MAP_LABELS[map]}\nJUGADOR: ${name}`,
    );

    try {
      const { room } = await createPrivateGameRoom(mode, map, name);
      this.startGame(room, mode);
    } catch {
      this.setBusy(false);
      this.showStatus(
        "NO SE PUDO CREAR LA PARTIDA PRIVADA.\nINTÉNTALO DE NUEVO.",
        true,
      );
    }
  }

  private async startJoinByCode(): Promise<void> {
    if (this.busy) return;

    const code = normalizePrivateCode(this.codeInput);
    if (!isValidPrivateCode(code)) {
      this.showStatus(
        `CÓDIGO INCOMPLETO.\nESCRIBE 6 CARACTERES.`,
        true,
      );
      return;
    }

    if (this.selectedMap === undefined) {
      this.showStatus("SELECCIONA UN MAPA PRIMERO.", true);
      return;
    }

    const name = this.commitName();
    this.nameFocused = false;
    this.refreshFocusDisplay();
    this.setBusy(true);
    this.showStatus(
      `BUSCANDO PARTIDA…\nCÓDIGO: ${code}\nMAPA: ${MAP_LABELS[this.selectedMap]}\nJUGADOR: ${name}`,
    );

    try {
      const { room, mode } = await joinPrivateGameRoom(code, name);
      this.startGame(room, mode);
    } catch (error) {
      const reason: PrivateJoinFailure =
        error instanceof PrivateJoinError ? error.reason : "network";
      this.setBusy(false);
      this.showStatus(PRIVATE_ERROR_TEXT[reason], true);
    }
  }
}