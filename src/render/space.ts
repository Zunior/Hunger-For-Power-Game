import { SEA_LEVEL, cornerHeight, type World } from '../sim/world/world';

/**
 * How the simulation's map sits in the scene: one tile is one scene unit across, the map is
 * centred on the origin, and the sea surface lies at height zero.
 */

/** Scene units per height step. */
export const HEIGHT_SCALE = 0.2;

export function heightToY(height: number): number {
  return (height - SEA_LEVEL) * HEIGHT_SCALE;
}

/**
 * Which way a tile's square is cut into two triangles. Alternating the cut from tile to tile
 * keeps the terrain from showing a grain in one direction.
 */
export function cutsFromOrigin(x: number, y: number): boolean {
  return ((x + y) & 1) === 1;
}

/**
 * Height of the land surface, in scene units, at a position measured in tiles from the map's
 * corner (fractions allowed). It follows the triangles of the terrain mesh exactly, so things
 * placed with it stand on the ground instead of floating or sinking.
 */
export function surfaceY(world: World, x: number, y: number): number {
  const tileX = Math.max(0, Math.min(world.size - 1, Math.floor(x)));
  const tileY = Math.max(0, Math.min(world.size - 1, Math.floor(y)));
  const u = Math.max(0, Math.min(1, x - tileX));
  const v = Math.max(0, Math.min(1, y - tileY));
  const a = cornerHeight(world, tileX, tileY);
  const b = cornerHeight(world, tileX + 1, tileY);
  const c = cornerHeight(world, tileX, tileY + 1);
  const d = cornerHeight(world, tileX + 1, tileY + 1);
  let height: number;
  if (cutsFromOrigin(tileX, tileY)) {
    height = v >= u ? a + (d - c) * u + (c - a) * v : a + (b - a) * u + (d - b) * v;
  } else {
    height = u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  return heightToY(height);
}

/** A repeatable 32-bit scramble of a tile and a counter, for small variations in how things look. */
export function scramble(x: number, y: number, n = 0): number {
  let h = Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495) ^ Math.imul(n + 1, 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
