/**
 * Identificadores únicos para cada mapa seleccionable.
 * Se envían como opción de room al crear/unir una sala y también aparecen
 * en los metadatos de matchmaking para separar a los jugadores por mapa.
 */
import { PLATFORMS, type Platform } from "./constants.js";

// Keep a single source of truth for the default (SAKURA) geometry. Physics,
// rendering, boxes and sushi all resolve their platform list through this
// module, so they can never drift apart again.
export { PLATFORMS };

export const MAP_IDS = {
  TEMPLOS: "templos-japoneses",
  SAKURA: "bosque-sakura",
  MINA: "mina-oro",
  MUSICA: "mundo-musical",
} as const;

export type MapId = typeof MAP_IDS[keyof typeof MAP_IDS];

/**
 * Etiquetas humanas para mostrar en el menú.
 */
export const MAP_LABELS: Record<MapId, string> = {
  [MAP_IDS.TEMPLOS]: "TEMPLOS JAPONÉSES",
  [MAP_IDS.SAKURA]: "BOSQUE SAKURA",
  [MAP_IDS.MINA]: "MINA DE ORO",
  [MAP_IDS.MUSICA]: "MUNDO MUSICAL",
};

/**
 * Breve descripción de la mecánica especial de cada mapa.
 */
export const MAP_DESCRIPTIONS: Record<MapId, string> = {
  [MAP_IDS.TEMPLOS]: "Tejados y edificios de madera a distintas alturas, separados por patios sin suelo. Cae en un pozo para perder un sushi y reaparecer aturdido entre lluvias de shurikens.",
  [MAP_IDS.SAKURA]: "Ramas de cerezo de distintos tamaños. Sube y baja por el bosque entre flores y hojas.",
  [MAP_IDS.MINA]: "Galerías y pasarelas de madera en una mina más densa, con rutas altas opcionales.",
  [MAP_IDS.MUSICA]: "Escenario vertical de teclas y notas. Encadena plataformas intermedias hasta los escenarios más altos.",
};

/**
 * Mapea un modo/juego con un mapa por defecto.
 * Si el cliente no envía ninguna opción, el servidor usará este mapa.
 */
export const DEFAULT_MAP_ID = MAP_IDS.SAKURA;

/**
 * Configuraciones de plataformas por mapa.
 * Cada mapa tiene su propia distribución de plataformas.
 * El mapa SAKURA usa PLATFORMS por compatibilidad.
 */
export const MAP_PLATFORMS: Record<MapId, Platform[]> = {
  [MAP_IDS.SAKURA]: PLATFORMS,
  // TEMPLOS: every raised platform is a temple roof. The facades below are
  // scenery, so the floor stays walkable and the rooftops form a climbing
  // route from the left courtyard up to the central pagoda and back down.
  [MAP_IDS.TEMPLOS]: [
    // Suelo partido en cuatro patios sólidos con tres pozos reales entre ellos.
    // Cada segmento lleva `floor: true` para que las cajas no se generen aquí.
    { x: 230, y: 696, width: 460, height: 48, floor: true },
    { x: 880, y: 696, width: 520, height: 48, floor: true },
    { x: 1490, y: 696, width: 380, height: 48, floor: true },
    { x: 1850, y: 696, width: 140, height: 48, floor: true },
    // Small shrine roof (left courtyard)
    { x: 220, y: 597, width: 180, height: 18 },
    // Gatehouse roof
    { x: 480, y: 521, width: 150, height: 18 },
    // Tiny wooden shrine between the gatehouse and the main hall
    { x: 615, y: 610, width: 90, height: 18 },
    // Main hall roof
    { x: 760, y: 471, width: 170, height: 18 },
    // Central pagoda (tallest temple)
    { x: 1000, y: 392, width: 200, height: 20 },
    // East hall roof
    { x: 1250, y: 461, width: 170, height: 18 },
    // Bell tower roof
    { x: 1500, y: 541, width: 190, height: 18 },
    // Low storehouse roof (right courtyard)
    { x: 1740, y: 601, width: 160, height: 18 },
  ],
  // MINA: a chain of low wooden walkways. The route alternates small climbs
  // and drops, so the whole tunnel can be explored without a single very high
  // jump. Two upper catwalks are optional lookouts.
  [MAP_IDS.MINA]: [
    // Suelo
    { x: 960, y: 696, width: 1920, height: 48 },
    // Left tunnel ledge
    { x: 200, y: 610, width: 170, height: 16 },
    // Left gallery
    { x: 430, y: 540, width: 150, height: 16 },
    // Lower walkway
    { x: 640, y: 600, width: 170, height: 16 },
    // Mid tunnel gallery
    { x: 860, y: 520, width: 150, height: 16 },
    // Right walkway
    { x: 1080, y: 590, width: 160, height: 16 },
    // Right gallery
    { x: 1300, y: 500, width: 150, height: 16 },
    // Far right walkway
    { x: 1530, y: 580, width: 160, height: 16 },
    // Right tunnel ledge
    { x: 1740, y: 620, width: 150, height: 16 },
    // Upper catwalk (optional lookout)
    { x: 1030, y: 460, width: 160, height: 16 },
    // Highest timber platform (optional lookout)
    { x: 800, y: 380, width: 160, height: 16 },
  ],
  // MUSICA: deliberately vertical. The route climbs the left staircase to the
  // high left stage, crosses the central bridge, then climbs the right side to
  // the highest stage before descending. Every platform is reachable with a
  // normal jump, so the verticality stays playable without any bounce mechanic.
  [MAP_IDS.MUSICA]: [
    // Suelo
    { x: 960, y: 696, width: 1920, height: 48 },
    // Left staircase (floor -> high left stage)
    { x: 800, y: 610, width: 150, height: 16 },
    { x: 640, y: 520, width: 140, height: 16 },
    { x: 480, y: 430, width: 130, height: 16 },
    { x: 320, y: 340, width: 140, height: 16 },
    // High bridge between the left stage and the central stage
    { x: 600, y: 360, width: 160, height: 16 },
    // Central floating stage
    { x: 960, y: 400, width: 250, height: 16 },
    // Right connector
    { x: 1180, y: 470, width: 160, height: 16 },
    // Right ascent to the highest stage
    { x: 1340, y: 390, width: 120, height: 16 },
    { x: 1520, y: 320, width: 140, height: 16 },
    // Right descent
    { x: 1660, y: 410, width: 130, height: 16 },
    { x: 1800, y: 500, width: 120, height: 16 },
  ],
};

/**
 * Valida que el valor sea un MapId conocido.
 * Devuelve el mapa por defecto si el valor es inválido.
 */
export function validateMapId(value: unknown): MapId {
  if (value && typeof value === "string" && Object.values(MAP_IDS).includes(value as MapId)) {
    return value as MapId;
  }
  return DEFAULT_MAP_ID;
}

/**
 * Devuelve las plataformas configuradas para el mapa seleccionado.
 * Si el mapa no tiene configuración propia, usa las PLATFORMS por defecto.
 */
export function getPlatformsForMap(map: MapId): Platform[] {
  return MAP_PLATFORMS[map] ?? PLATFORMS;
}