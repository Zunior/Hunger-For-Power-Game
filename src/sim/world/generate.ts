import { nextInt, type RngState } from '../rng';
import { hash, layeredNoise } from './noise';
import { MAX_HEIGHT, SEA_LEVEL, Terrain, tileLevel, type World } from './world';

/**
 * Where land lies is decided by smooth noise, nudged toward land in the middle of the map and
 * toward sea at its edges. The nudge is mild on purpose: in places the land, hills included,
 * runs off the edge of the map and is cut there, while elsewhere the sea reaches the edge.
 */
const LAND_BIAS = 0.13;
const EDGE_PULL = 0.19;
/** How quickly the ground rises inland from the waterline, and the seabed falls away from it. */
const COAST_RISE = 6;
const SEABED_FALL = 4;

/** Heights above the sea, in height steps, where the land changes character. */
const SHORE_BAND = 3;
/** A beach reaches at most this many tiles inland. */
const SHORE_REACH = 2;
const HILL_ABOVE = 26;
const ROCK_ABOVE = 42;
/** A tile whose corners differ by more than this is a cliff. */
const CLIFF_STEP = 10;
const FOREST_THRESHOLD = 0.05;

const RIVER_SOURCE_ABOVE = 22;
const RIVER_ATTEMPTS = 200;
const RIVER_MIN_LENGTH = 8;
/** Total rise, in corner-height sums, a river may cut through on its way down. */
const RIVER_MAX_CLIMB = 24;
/**
 * Random nudge, in corner-height sums, added to each neighbour when a river chooses its way.
 * Without it rivers run dead straight down even slopes; with it they wander on gentle ground
 * and still follow steep ground.
 */
const RIVER_WANDER = 5;

/**
 * The coast, the hills and the woods are as large, in tiles, as they are on a map of this many
 * tiles a side, whatever the size of the map: a smaller map is a smaller island, and not the
 * same island drawn small, with slopes twice as steep.
 */
const FULL_SIZE = 128;
/** A map of that size has three to five rivers; a smaller one fewer, by its area. */
const RIVERS = 3;
const MORE_RIVERS = 3;

export function generateWorld(rng: RngState, size: number): World {
  const world: World = { size, heights: generateHeights(rng, size), terrain: [] };
  const rivers = carveRivers(world, rng);
  world.terrain = classify(world, rivers, nextSeed(rng));
  return world;
}

function nextSeed(rng: RngState): number {
  return nextInt(rng, 0x7fffffff);
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function generateHeights(rng: RngState, size: number): number[] {
  const coastSeed = nextSeed(rng);
  const hillSeed = nextSeed(rng);
  const bedSeed = nextSeed(rng);
  const sea = SEA_LEVEL / MAX_HEIGHT;
  const heights: number[] = [];
  for (let y = 0; y <= size; y++) {
    for (let x = 0; x <= size; x++) {
      const nx = (x * 2) / size - 1;
      const ny = (y * 2) / size - 1;
      // Above zero is land, below is sea; the size of the number is the distance from the coast.
      const shape =
        LAND_BIAS -
        EDGE_PULL * (nx * nx + ny * ny) +
        layeredNoise((x * 2.5) / FULL_SIZE, (y * 2.5) / FULL_SIZE, coastSeed, 3);
      let height: number;
      if (shape > 0) {
        const relief = clamp01(
          0.5 + 1.1 * layeredNoise((x * 4.5) / FULL_SIZE, (y * 4.5) / FULL_SIZE, hillSeed, 5),
        );
        // Squaring keeps most of the land low and leaves a few real hills.
        height = sea + clamp01(shape * COAST_RISE) * (0.05 + 0.62 * relief * relief);
      } else {
        const ripple = layeredNoise((x * 8) / FULL_SIZE, (y * 8) / FULL_SIZE, bedSeed, 2);
        height = sea - 0.02 - clamp01(-shape * SEABED_FALL) * (0.2 + 0.06 * ripple);
      }
      heights.push(Math.round(clamp01(height) * MAX_HEIGHT));
    }
  }
  return heights;
}

/** Runs a few rivers from the hills to the sea, cutting their beds into the land. */
function carveRivers(world: World, rng: RngState): Set<number> {
  const { size } = world;
  const rivers = new Set<number>();
  const drawn = RIVERS + nextInt(rng, MORE_RIVERS);
  const wanted = Math.max(1, Math.round((drawn * size * size) / (FULL_SIZE * FULL_SIZE)));
  const wanderSeed = nextSeed(rng);
  let made = 0;
  for (let attempt = 0; attempt < RIVER_ATTEMPTS && made < wanted; attempt++) {
    const x = nextInt(rng, size);
    const y = nextInt(rng, size);
    if (tileLevel(world, x, y) < (SEA_LEVEL + RIVER_SOURCE_ABOVE) * 4) continue;
    const path = traceRiver(world, rivers, wanderSeed, x, y);
    if (path === null) continue;
    carveBed(world, path);
    for (const tile of path) rivers.add(tile);
    made += 1;
  }
  return rivers;
}

/**
 * Follows the lowest neighbouring tile from a source until it meets the sea or another river.
 * Returns the tiles on the way, or null when the water would have to climb too far.
 */
function traceRiver(
  world: World,
  rivers: Set<number>,
  wanderSeed: number,
  startX: number,
  startY: number,
): number[] | null {
  const { size } = world;
  const path: number[] = [];
  const visited = new Set<number>();
  let x = startX;
  let y = startY;
  let climbed = 0;
  for (let step = 0; step < size * 2; step++) {
    const tile = y * size + x;
    const level = tileLevel(world, x, y);
    if (level < SEA_LEVEL * 4 || rivers.has(tile)) {
      return path.length >= RIVER_MIN_LENGTH ? path : null;
    }
    path.push(tile);
    visited.add(tile);

    let bestX = -1;
    let bestY = -1;
    let bestLevel = 0;
    let bestScore = Infinity;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size || visited.has(ny * size + nx)) continue;
      // Next to an existing river the water simply joins it, instead of running alongside.
      if (rivers.has(ny * size + nx)) return path.length >= RIVER_MIN_LENGTH ? path : null;
      const neighbourLevel = tileLevel(world, nx, ny);
      const wander = (hash(nx, ny, wanderSeed) % (RIVER_WANDER * 2 + 1)) - RIVER_WANDER;
      // The sea always wins, so a river at the coast runs straight into it.
      const score = neighbourLevel < SEA_LEVEL * 4 ? -Infinity : neighbourLevel + wander;
      if (score < bestScore) {
        bestScore = score;
        bestLevel = neighbourLevel;
        bestX = nx;
        bestY = ny;
      }
    }
    if (bestX < 0) return null;
    if (bestLevel > level) {
      climbed += bestLevel - level;
      if (climbed > RIVER_MAX_CLIMB) return null;
    }
    x = bestX;
    y = bestY;
  }
  return null;
}

const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** Lowers the corners along a river so its bed never rises on the way to the sea. */
function carveBed(world: World, path: readonly number[]): void {
  const { size, heights } = world;
  let bed = MAX_HEIGHT;
  for (const tile of path) {
    const x = tile % size;
    const y = (tile - x) / size;
    bed = Math.max(SEA_LEVEL + 1, Math.min(bed, Math.floor(tileLevel(world, x, y) / 4)));
    for (const corner of [
      y * (size + 1) + x,
      y * (size + 1) + x + 1,
      (y + 1) * (size + 1) + x,
      (y + 1) * (size + 1) + x + 1,
    ]) {
      if (heights[corner]! > bed) heights[corner] = bed;
    }
  }
}

/** Whether any tile within `reach` tiles of this one, in any direction, lies under the sea. */
function seaWithin(world: World, x: number, y: number, reach: number): boolean {
  const { size } = world;
  for (let ny = Math.max(0, y - reach); ny <= Math.min(size - 1, y + reach); ny++) {
    for (let nx = Math.max(0, x - reach); nx <= Math.min(size - 1, x + reach); nx++) {
      if (tileLevel(world, nx, ny) < SEA_LEVEL * 4) return true;
    }
  }
  return false;
}

function classify(world: World, rivers: Set<number>, forestSeed: number): Terrain[] {
  const { size } = world;
  const terrain: Terrain[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      terrain.push(classifyTile(world, rivers, forestSeed, x, y));
    }
  }
  return terrain;
}

function classifyTile(
  world: World,
  rivers: Set<number>,
  forestSeed: number,
  x: number,
  y: number,
): Terrain {
  const { size, heights } = world;
  const row = y * (size + 1) + x;
  const a = heights[row]!;
  const b = heights[row + 1]!;
  const c = heights[row + size + 1]!;
  const d = heights[row + size + 2]!;
  const level = a + b + c + d;

  if (level < SEA_LEVEL * 4) return Terrain.Sea;
  if (rivers.has(y * size + x)) return Terrain.River;
  // Low ground is a beach only near the sea; low ground inland is ordinary land.
  if (level < (SEA_LEVEL + SHORE_BAND) * 4 && seaWithin(world, x, y, SHORE_REACH)) {
    return Terrain.Shore;
  }
  const step = Math.max(a, b, c, d) - Math.min(a, b, c, d);
  if (step > CLIFF_STEP || level > (SEA_LEVEL + ROCK_ABOVE) * 4) return Terrain.Rock;
  if (level > (SEA_LEVEL + HILL_ABOVE) * 4) return Terrain.Hill;
  const growth = layeredNoise(((x + 0.5) * 6) / FULL_SIZE, ((y + 0.5) * 6) / FULL_SIZE, forestSeed, 3);
  return growth > FOREST_THRESHOLD ? Terrain.Forest : Terrain.Grass;
}
