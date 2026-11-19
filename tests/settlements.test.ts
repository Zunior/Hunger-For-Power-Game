import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY, TICKS_PER_YEAR } from '../src/sim/calendar';
import { SiteKind, capacity, feedsAPerson, houseCount, sizeName } from '../src/sim/settlements';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { Phase, countJobs } from '../src/sim/villagers';
import {
  POINTS_PER_TILE,
  SEA_LEVEL,
  Terrain,
  cornerHeight,
  isWalkable,
  terrainAt,
  terrainAtPoint,
  tileLevel,
} from '../src/sim/world/world';

const SEEDS = [1, 2, 3, 123];

function run(state: GameState, ticks: number): GameState {
  for (let n = 0; n < ticks; n++) step(state, []);
  return state;
}

function livingIn(state: GameState, settlementId: number): number {
  return state.villagers.filter((villager) => villager.home === settlementId).length;
}

describe('founding settlements', () => {
  it.each(SEEDS)('seed %i: founds several, with their own names, well apart', (seed) => {
    const { settlements } = createGame(seed);
    expect(settlements.length).toBeGreaterThanOrEqual(6);
    expect(new Set(settlements.map((s) => s.name)).size).toBe(settlements.length);
    settlements.forEach((s, index) => expect(s.id).toBe(index));
    for (const a of settlements) {
      for (const b of settlements) {
        if (a === b) continue;
        expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThanOrEqual(14);
      }
    }
  });

  it.each(SEEDS)('seed %i: gives every tile to one settlement at most', (seed) => {
    const { settlements, world } = createGame(seed);
    const used = new Set<number>();
    for (const s of settlements) {
      const tiles = [s.y * world.size + s.x, s.hall, ...s.houseTiles, ...s.sites.map((site) => site.path.at(-1)!)];
      for (const tile of tiles) {
        expect(used.has(tile)).toBe(false);
        used.add(tile);
      }
    }
  });

  it.each(SEEDS)('seed %i: lays every way to work over ground people can walk', (seed) => {
    const { settlements, world } = createGame(seed);
    for (const s of settlements) {
      expect(s.sites.length).toBeGreaterThanOrEqual(8);
      for (const site of s.sites) {
        expect(site.path[0]).toBe(s.y * world.size + s.x);
        expect(site.path.length).toBeGreaterThanOrEqual(2);
        for (let i = 0; i < site.path.length; i++) {
          const x = site.path[i]! % world.size;
          const y = Math.floor(site.path[i]! / world.size);
          expect(isWalkable(terrainAt(world, x, y))).toBe(true);
          if (i === 0) continue;
          const px = site.path[i - 1]! % world.size;
          const py = Math.floor(site.path[i - 1]! / world.size);
          expect(Math.abs(px - x) + Math.abs(py - y)).toBe(1);
        }
      }
    }
  });

  it.each(SEEDS)('seed %i: gives every settlement a town hall on a corner of its square', (seed) => {
    const { settlements, world } = createGame(seed);
    for (const s of settlements) {
      const x = s.hall % world.size;
      const y = Math.floor(s.hall / world.size);
      expect(world.terrain[s.hall]).toBe(Terrain.Plot);
      expect(s.houseTiles).not.toContain(s.hall);
      // Next to the centre, but not on the lanes that run through it.
      expect(Math.abs(x - s.x)).toBeGreaterThanOrEqual(1);
      expect(Math.abs(y - s.y)).toBeGreaterThanOrEqual(1);
      expect(Math.max(Math.abs(x - s.x), Math.abs(y - s.y))).toBeLessThanOrEqual(2);
    }
  });

  it.each(SEEDS)('seed %i: keeps house plots off every way to work and leaves a way out', (seed) => {
    const { settlements, world } = createGame(seed);
    for (const s of settlements) {
      const plots = new Set([s.hall, ...s.houseTiles]);
      for (const tile of [s.hall, ...s.houseTiles]) {
        expect(world.terrain[tile]).toBe(Terrain.Plot);
        // The row and the column through the centre are the lanes; no house stands on them.
        expect(tile % world.size).not.toBe(s.x);
        expect(Math.floor(tile / world.size)).not.toBe(s.y);
      }
      for (const site of s.sites) {
        for (const tile of site.path) expect(plots.has(tile)).toBe(false);
      }
    }
  });

  it.each(SEEDS)('seed %i: levels the ground the houses stand on', (seed) => {
    const { settlements, world } = createGame(seed);
    let plots = 0;
    let level = 0;
    for (const s of settlements) {
      for (const tile of [s.y * world.size + s.x, ...s.houseTiles]) {
        const x = tile % world.size;
        const y = Math.floor(tile / world.size);
        const corners = [
          cornerHeight(world, x, y),
          cornerHeight(world, x + 1, y),
          cornerHeight(world, x, y + 1),
          cornerHeight(world, x + 1, y + 1),
        ];
        plots += 1;
        if (Math.max(...corners) === Math.min(...corners)) level += 1;
      }
    }
    // Plots beside a shore, a river or rock keep the slope of that edge; the rest are dead level.
    expect(level / plots).toBeGreaterThan(0.85);
  });

  it.each(SEEDS)('seed %i: leaves the coastline where it was when levelling', (seed) => {
    const { world } = createGame(seed);
    let misplaced = 0;
    for (let y = 0; y < world.size; y++) {
      for (let x = 0; x < world.size; x++) {
        const underWater = tileLevel(world, x, y) < SEA_LEVEL * 4;
        if ((terrainAt(world, x, y) === Terrain.Sea) !== underWater) misplaced += 1;
      }
    }
    expect(misplaced).toBe(0);
  });

  it.each(SEEDS)('seed %i: starts with as many villagers as each settlement counts', (seed) => {
    const state = createGame(seed);
    for (const s of state.settlements) {
      expect(livingIn(state, s.id)).toBe(s.population);
      expect(s.population).toBeLessThanOrEqual(capacity(s));
      expect(houseCount(s)).toBe(Math.ceil(s.population / 4));
    }
  });

  it('founds hamlets and villages, and the best land grows towns within a year', () => {
    const games = SEEDS.map((seed) => createGame(seed));
    const founded = new Set(games.flatMap((game) => game.settlements.map((s) => sizeName(s.population))));
    expect(founded.has('hamlet')).toBe(true);
    expect(founded.has('village')).toBe(true);
    for (const game of games) run(game, TICKS_PER_YEAR);
    const grown = new Set(games.flatMap((game) => game.settlements.map((s) => sizeName(s.population))));
    expect(grown).toEqual(new Set(['hamlet', 'village', 'town']));
  }, 30_000);

  it.each(SEEDS)('seed %i: counts only work that feeds a person toward a settlement\'s size', (seed) => {
    for (const s of createGame(seed).settlements) {
      const good = s.sites.filter(feedsAPerson).length;
      expect(good).toBeGreaterThanOrEqual(8);
      expect(capacity(s)).toBe(Math.min(s.houseTiles.length * 4, good));
      // The nearest site always pays for the walk; a site further away than any real one never does.
      expect(feedsAPerson(s.sites[0]!)).toBe(true);
      const farAway = { ...s.sites[0]!, path: new Array<number>(40).fill(0) };
      expect(feedsAPerson(farAway)).toBe(false);
    }
  });
});

describe('villagers at work', () => {
  it('bring food home', () => {
    const state = createGame(123);
    const before = state.settlements.map((s) => s.food);
    run(state, TICKS_PER_DAY * 4);
    state.settlements.forEach((s, index) => {
      // Nobody is born or dies this early, so everything beyond four days of meals was carried in.
      const carriedIn = s.food - before[index]! + s.population * 4;
      expect(carriedIn).toBeGreaterThan(0);
    });
  });

  it('stay on ground people can walk and never share a site', () => {
    const state = createGame(123);
    // Problems are counted and checked once at the end; asserting inside the loop is far too slow.
    let offGround = 0;
    let wrongOwner = 0;
    let shared = 0;
    for (let tick = 0; tick < 3000; tick++) {
      step(state, []);
      for (const villager of state.villagers) {
        const under = terrainAtPoint(state.world, villager.x, villager.y);
        if (under === null || !isWalkable(under)) offGround += 1;
      }
      if (tick % 50 !== 0) continue;
      const byId = new Map(state.villagers.map((villager) => [villager.id, villager]));
      for (const s of state.settlements) {
        s.sites.forEach((site, index) => {
          if (site.worker === -1) return;
          const worker = byId.get(site.worker);
          if (!worker || worker.home !== s.id || worker.site !== index) wrongOwner += 1;
        });
        const out = state.villagers.filter((villager) => villager.home === s.id && villager.site >= 0);
        if (new Set(out.map((villager) => villager.site)).size !== out.length) shared += 1;
      }
    }
    expect({ offGround, wrongOwner, shared }).toEqual({ offGround: 0, wrongOwner: 0, shared: 0 });
  });

  it('walk lines of their own, at any angle, instead of from one tile middle to the next', () => {
    const state = createGame(123);
    let walking = 0;
    let onGridLine = 0;
    const strides = new Set<string>();
    for (let tick = 0; tick < 1500; tick++) {
      const before = new Map(state.villagers.map((villager) => [villager.id, villager.x * 65536 + villager.y]));
      step(state, []);
      for (const villager of state.villagers) {
        if (villager.phase !== Phase.WalkingOut && villager.phase !== Phase.WalkingBack) continue;
        walking += 1;
        // A route through tile middles keeps one coordinate on a whole tile the entire way.
        if (villager.x % POINTS_PER_TILE === 0 || villager.y % POINTS_PER_TILE === 0) onGridLine += 1;
        const was = before.get(villager.id);
        if (was === undefined) continue;
        strides.add(`${villager.x - Math.floor(was / 65536)},${villager.y - (was % 65536)}`);
      }
    }
    expect(walking).toBeGreaterThan(10_000);
    expect(onGridLine / walking).toBeLessThan(0.1);
    // Walking only along the grid allows four different strides; free walking has a great many.
    expect(strides.size).toBeGreaterThan(100);
  });

  it('move about inside their site while they work', () => {
    const state = createGame(123);
    const spots = new Map<number, Set<string>>();
    let outsideSite = 0;
    for (let tick = 0; tick < 1200; tick++) {
      step(state, []);
      for (const villager of state.villagers) {
        if (villager.phase !== Phase.Working) continue;
        const site = state.settlements[villager.home]!.sites[villager.site]!;
        const tile = site.path.at(-1)!;
        const tileX = Math.floor((villager.x + POINTS_PER_TILE / 2) / POINTS_PER_TILE);
        const tileY = Math.floor((villager.y + POINTS_PER_TILE / 2) / POINTS_PER_TILE);
        if (tileY * state.world.size + tileX !== tile) outsideSite += 1;
        if (!spots.has(villager.id)) spots.set(villager.id, new Set());
        spots.get(villager.id)!.add(`${villager.x},${villager.y}`);
      }
    }
    expect(outsideSite).toBe(0);
    const movers = [...spots.values()].filter((seen) => seen.size >= 10).length;
    expect(movers / spots.size).toBeGreaterThan(0.9);
  });

  it('leave the fields alone in winter', () => {
    const state = createGame(123);
    run(state, TICKS_PER_DAY * 60);
    const summerFarmers = state.settlements.reduce((sum, s) => sum + countJobs(state, s).byKind[SiteKind.Farm], 0);
    expect(summerFarmers).toBeGreaterThan(0);
    run(state, TICKS_PER_DAY * 40);
    const winterFarmers = state.settlements.reduce((sum, s) => sum + countJobs(state, s).byKind[SiteKind.Farm], 0);
    expect(winterFarmers).toBe(0);
  });
});

describe('a settlement over time', () => {
  it('grows while it has food to spare and room, and no further', () => {
    const state = createGame(123);
    const settlement = state.settlements.find((s) => s.population + 5 <= capacity(s))!;
    const before = settlement.population;
    settlement.food = 1_000_000;
    run(state, TICKS_PER_DAY * 400);
    expect(settlement.population).toBeGreaterThan(before);
    expect(settlement.population).toBe(capacity(settlement));
    expect(livingIn(state, settlement.id)).toBe(settlement.population);
  });

  it('loses people when the store is empty and nothing comes in', () => {
    const state = createGame(123);
    const settlement = state.settlements[0]!;
    const before = settlement.population;
    // Nobody has left home yet, so the places to work can simply be taken away.
    settlement.sites = [];
    settlement.food = 0;
    run(state, TICKS_PER_DAY * 5);
    expect(settlement.population).toBeLessThan(before);
    expect(settlement.population).toBeGreaterThan(0);
    run(state, TICKS_PER_DAY * 200);
    expect(settlement.population).toBe(0);
    expect(sizeName(settlement.population)).toBe('abandoned');
    expect(livingIn(state, settlement.id)).toBe(0);
    expect(settlement.food).toBe(0);
  });

  it.each(SEEDS)('seed %i: after a year, growth has followed the land', (seed) => {
    const state = createGame(seed);
    const before = state.settlements.map((s) => s.population);
    run(state, TICKS_PER_YEAR);
    let grew = 0;
    state.settlements.forEach((s, index) => {
      expect(s.food).toBeGreaterThanOrEqual(0);
      expect(livingIn(state, s.id)).toBe(s.population);
      expect(s.population).toBeLessThanOrEqual(Math.max(before[index]!, capacity(s)));
      if (s.population > before[index]!) grew += 1;
      // A settlement that was already as large as its land allows cannot have grown.
      if (before[index]! >= capacity(s)) expect(s.population).toBeLessThanOrEqual(before[index]!);
    });
    expect(grew).toBeGreaterThanOrEqual(3);
  });

  it.each([123, 7])('seed %i: left alone for three years, no settlement outgrows its land and starves', (seed) => {
    const state = createGame(seed);
    run(state, TICKS_PER_YEAR);
    const afterOneYear = state.settlements.map((s) => s.population);
    run(state, TICKS_PER_YEAR * 2);
    state.settlements.forEach((s, index) => {
      expect(s.population).toBeGreaterThanOrEqual(afterOneYear[index]!);
      expect(s.population).toBeLessThanOrEqual(capacity(s));
      // Stores never grow without limit either: 120 days is all they hold.
      expect(s.food).toBeLessThanOrEqual(s.population * 120 + 200);
    });
  }, 60_000);
});
