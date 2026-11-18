/** Heights are whole numbers from 0 to MAX_HEIGHT; anything under SEA_LEVEL is under water. */
export const MAX_HEIGHT = 100;
export const SEA_LEVEL = 30;

/**
 * Positions of everything that moves are whole numbers of points, never fractions, so the
 * simulation gives identical results on every device. A position of `tile * POINTS_PER_TILE`
 * is the middle of that tile. A hundred points to the tile is fine enough for people to walk
 * in a straight line at any angle without visible stepping.
 */
export const POINTS_PER_TILE = 100;

export const Terrain = {
  Sea: 0,
  Shore: 1,
  Grass: 2,
  Forest: 3,
  Hill: 4,
  Rock: 5,
  River: 6,
  /** Ground set aside for a house, built on or not. Nobody walks across it. */
  Plot: 7,
} as const;
export type Terrain = (typeof Terrain)[keyof typeof Terrain];

export const TERRAIN_NAMES: Record<Terrain, string> = {
  [Terrain.Sea]: 'sea',
  [Terrain.Shore]: 'shore',
  [Terrain.Grass]: 'grassland',
  [Terrain.Forest]: 'forest',
  [Terrain.Hill]: 'hill',
  [Terrain.Rock]: 'rock',
  [Terrain.River]: 'river',
  [Terrain.Plot]: 'house plot',
};

/**
 * How many trees stand on a tile of forest. Each can be felled for its wood; when the last has
 * gone, the tile is open grassland.
 */
export const TREES_PER_TILE = 2;

export interface World {
  /** Tiles along each side of the square map. */
  size: number;
  /** Height of every tile corner, row by row: (size + 1) x (size + 1) values. */
  heights: number[];
  /** Terrain of every tile, row by row: size x size values. */
  terrain: Terrain[];
}

export function inBounds(world: World, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < world.size && y < world.size;
}

export function cornerHeight(world: World, x: number, y: number): number {
  return world.heights[y * (world.size + 1) + x]!;
}

export function terrainAt(world: World, x: number, y: number): Terrain {
  return world.terrain[y * world.size + x]!;
}

/** Sum of a tile's four corner heights: four times its average height, kept whole. */
export function tileLevel(world: World, x: number, y: number): number {
  return (
    cornerHeight(world, x, y) +
    cornerHeight(world, x + 1, y) +
    cornerHeight(world, x, y + 1) +
    cornerHeight(world, x + 1, y + 1)
  );
}

/** How far a tile's highest corner stands above its lowest: a measure of its slope. */
export function tileStep(world: World, x: number, y: number): number {
  const a = cornerHeight(world, x, y);
  const b = cornerHeight(world, x + 1, y);
  const c = cornerHeight(world, x, y + 1);
  const d = cornerHeight(world, x + 1, y + 1);
  return Math.max(a, b, c, d) - Math.min(a, b, c, d);
}

/** Rock, sea and house plots cannot be crossed on foot. */
export function isWalkable(terrain: Terrain): boolean {
  return terrain !== Terrain.Sea && terrain !== Terrain.Rock && terrain !== Terrain.Plot;
}

/** Terrain under a position given in points, or null outside the map. */
export function terrainAtPoint(world: World, x: number, y: number): Terrain | null {
  const tileX = Math.floor((x + POINTS_PER_TILE / 2) / POINTS_PER_TILE);
  const tileY = Math.floor((y + POINTS_PER_TILE / 2) / POINTS_PER_TILE);
  return inBounds(world, tileX, tileY) ? terrainAt(world, tileX, tileY) : null;
}
