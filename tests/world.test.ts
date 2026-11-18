import { describe, expect, it } from 'vitest';
import { createRng } from '../src/sim/rng';
import { generateWorld } from '../src/sim/world/generate';
import {
  MAX_HEIGHT,
  SEA_LEVEL,
  Terrain,
  terrainAt,
  tileLevel,
  type World,
} from '../src/sim/world/world';

const SIZE = 128;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 2024, -77];

function island(seed: number): World {
  return generateWorld(createRng(seed), SIZE);
}

function count(world: World, terrain: Terrain): number {
  return world.terrain.filter((tile) => tile === terrain).length;
}

/** Terrain of the outermost ring of tiles, where the block is cut off. */
function borderTiles(world: World): Terrain[] {
  const tiles: Terrain[] = [];
  for (let i = 0; i < SIZE; i++) {
    tiles.push(
      terrainAt(world, i, 0),
      terrainAt(world, i, SIZE - 1),
      terrainAt(world, 0, i),
      terrainAt(world, SIZE - 1, i),
    );
  }
  return tiles;
}

describe('island generation', () => {
  it('gives the same island for the same seed', () => {
    expect(island(42)).toEqual(island(42));
  });

  it('gives a different island for a different seed', () => {
    expect(island(42).heights).not.toEqual(island(43).heights);
  });

  it.each(SEEDS)('seed %i: fills the whole map with valid heights and terrain', (seed) => {
    const world = island(seed);
    expect(world.heights).toHaveLength((SIZE + 1) * (SIZE + 1));
    expect(world.terrain).toHaveLength(SIZE * SIZE);
    for (const height of world.heights) {
      expect(Number.isInteger(height)).toBe(true);
      expect(height).toBeGreaterThanOrEqual(0);
      expect(height).toBeLessThanOrEqual(MAX_HEIGHT);
    }
    const known = new Set<number>(Object.values(Terrain));
    for (const tile of world.terrain) expect(known.has(tile)).toBe(true);
  });

  it.each(SEEDS)('seed %i: reaches the edge of the map with both land and sea', (seed) => {
    const edge = borderTiles(island(seed));
    const land = edge.filter((terrain) => terrain !== Terrain.Sea).length;
    expect(land / edge.length).toBeGreaterThan(0.08);
    expect(land / edge.length).toBeLessThan(0.6);
  });

  it('cuts hills off at the edge on most islands', () => {
    const withHighEdge = SEEDS.filter((seed) =>
      borderTiles(island(seed)).some((terrain) => terrain === Terrain.Hill || terrain === Terrain.Rock),
    );
    expect(withHighEdge.length).toBeGreaterThan(SEEDS.length * 0.6);
  });

  it.each(SEEDS)('seed %i: has a sensible share of land, with lowland and high ground', (seed) => {
    const world = island(seed);
    const land = SIZE * SIZE - count(world, Terrain.Sea);
    expect(land / (SIZE * SIZE)).toBeGreaterThan(0.3);
    expect(land / (SIZE * SIZE)).toBeLessThan(0.7);
    expect(count(world, Terrain.Grass)).toBeGreaterThan(200);
    expect(count(world, Terrain.Forest)).toBeGreaterThan(200);
    expect(count(world, Terrain.Hill) + count(world, Terrain.Rock)).toBeGreaterThan(50);
  });

  it.each(SEEDS)('seed %i: calls a tile sea exactly when it lies under the sea level', (seed) => {
    const world = island(seed);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const underWater = tileLevel(world, x, y) < SEA_LEVEL * 4;
        expect(terrainAt(world, x, y) === Terrain.Sea).toBe(underWater);
      }
    }
  });

  it('runs rivers on most islands', () => {
    const withRivers = SEEDS.filter((seed) => count(island(seed), Terrain.River) > 0);
    expect(withRivers.length).toBeGreaterThan(SEEDS.length / 2);
  });
});
