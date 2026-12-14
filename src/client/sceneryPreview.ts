import Phaser from "phaser";
import { drawMapScenery } from "./mapScenery";
import { getPlatformsForMap, validateMapId } from "../shared/maps.js";

const params = new URLSearchParams(window.location.search);
const map = validateMapId(params.get("map"));

class SceneryPreviewScene extends Phaser.Scene {
  constructor() {
    super("SceneryPreviewScene");
  }

  create(): void {
    // The arena is 1920x720; at 0.75 zoom the 960x540 frame shows the full
    // height and the central 1280 units, matching the game's camera framing.
    const camera = this.cameras.main;
    camera.setZoom(0.75);
    camera.centerOn(960, 360);
    drawMapScenery(this, map, getPlatformsForMap(map));
  }
}

new Phaser.Game({
  type: Phaser.CANVAS,
  parent: "game",
  width: 960,
  height: 540,
  backgroundColor: "#000000",
  pixelArt: true,
  scene: [SceneryPreviewScene],
});
