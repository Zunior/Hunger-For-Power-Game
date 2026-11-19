import { describe, expect, it } from 'vitest';
import {
  CARRY_DAYS,
  STARTING_DAYS,
  armySpeed,
  armyTile,
  carryLimit,
  createPlayerArmy,
  isMarching,
  orderMove,
  type Army,
} from '../src/sim/armies';
import { TICKS_PER_DAY } from '../src/sim/calendar';
import { findPath } from '../src/sim/pathfinding';
import { createRng } from '../src/sim/rng';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { POINTS_PER_TILE, SEA_LEVEL, Terrain, type World } from '../src/sim/world/world';
import { createWeather } from '../src/sim/weather';
import { noSheep } from '../src/sim/sheep';

const GLYPHS: Record<string, Terrain> = {
  '.': Terrain.Grass,
  f: Terrain.Forest,
  h: Terrain.Hill,
  r: Terrain.River,
  '#': Terrain.Rock,
  '~': Terrain.Sea,
};

/** A small flat world drawn with one character per tile; see GLYPHS. */
function sketch(rows: string[]): World {
  const size = rows.length;
  for (const row of rows) expect(row).toHaveLength(size);
  return {
    size,
    heights: new Array<number>((size + 1) * (size + 1)).fill(SEA_LEVEL + 10),
    terrain: rows.flatMap((row) => [...row].map((glyph) => GLYPHS[glyph]!)),
  };
}

/** A game with nothing in it but one army standing on the given tile. */
function gameWith(world: World, x: number, y: number): { state: GameState; army: Army } {
  const army = createPlayerArmy(world, null, { x, y });
  const state: GameState = {
    seed: 0,
    tick: 0,
    rng: createRng(1),
    world,
    settlements: [],
    villagers: [],
    nextVillagerId: 0,
    armies: [army],
    nextArmyId: 1,
    messengers: [],
    nextMessengerId: 0,
    battles: [],
    nextBattleId: 0,
    felled: [],
    flock: noSheep(),
    weather: createWeather(0, false),
    leaders: [],
    beaten: [],
    outcome: null,
    island: 0,
    rest: 10,
    stripes: 0,
    veterans: [],
    reports: [],
    nextReportId: 0,
  };
  return { state, army };
}

function route(world: World, from: [number, number], to: [number, number]): number[] | null {
  const speedOf = (x: number, y: number): number => armySpeed(world, x, y);
  return findPath(world, from[1] * world.size + from[0], to[1] * world.size + to[0], speedOf, 8);
}

function tileAt(world: World, x: number, y: number): number {
  return y * world.size + x;
}

/** Runs until the army stands still, and returns how many ticks that took. */
function marchUntilArrived(state: GameState, army: Army, limit = 5000): number {
  let ticks = 0;
  do {
    step(state, []);
    ticks += 1;
  } while (isMarching(army) && ticks < limit);
  return ticks;
}

describe('finding a route', () => {
  const walled = sketch([
    '....#....',
    '....#....',
    '....#....',
    '....#....',
    '....#....',
    '....#....',
    '....#....',
    '....#....',
    '.........',
  ]);

  it('goes around an obstacle through the only gap', () => {
    const path = route(walled, [1, 4], [7, 4])!;
    expect(path.at(-1)).toBe(tileAt(walled, 7, 4));
    expect(path).toContain(tileAt(walled, 4, 8));
    let x = 1;
    let y = 4;
    for (const tile of path) {
      const nx = tile % walled.size;
      const ny = Math.floor(tile / walled.size);
      expect(Math.max(Math.abs(nx - x), Math.abs(ny - y))).toBe(1);
      expect(armySpeed(walled, nx, ny)).toBeGreaterThan(0);
      x = nx;
      y = ny;
    }
  });

  it('never squeezes diagonally between two blocked tiles', () => {
    const pinched = sketch(['.#', '#.']);
    expect(route(pinched, [0, 0], [1, 1])).toBeNull();
  });

  it('takes a longer way over open ground when wading would be slower', () => {
    const ford = sketch([
      '.......',
      '..rrr..',
      '..rrr..',
      '..rrr..',
      '..rrr..',
      '..rrr..',
      '..rrr..',
    ]);
    const path = route(ford, [0, 3], [6, 3])!;
    for (const tile of path) expect(ford.terrain[tile]).not.toBe(Terrain.River);
  });

  it('crosses slow ground when going around would take longer', () => {
    const wood = sketch([
      '...f...',
      '...f...',
      '...f...',
      '...f...',
      '...f...',
      '...f...',
      '...f...',
    ]);
    const path = route(wood, [0, 3], [6, 3])!;
    expect(path).toHaveLength(6);
  });

  it('reports that there is no way across water', () => {
    const parted = sketch(['..~..', '..~..', '..~..', '..~..', '..~..']);
    expect(route(parted, [0, 2], [4, 2])).toBeNull();
  });

  it('needs no steps to stay where it is', () => {
    expect(route(walled, [1, 4], [1, 4])).toEqual([]);
  });
});

describe('an army on the march', () => {
  const open = sketch(new Array<string>(14).fill('..............'));

  it('goes where it is sent and stops there', () => {
    const { state, army } = gameWith(open, 1, 1);
    expect(isMarching(army)).toBe(false);
    step(state, [{ type: 'move', army: army.id, x: 11, y: 8 }]);
    expect(isMarching(army)).toBe(true);
    marchUntilArrived(state, army);
    expect(army.x).toBe(11 * POINTS_PER_TILE);
    expect(army.y).toBe(8 * POINTS_PER_TILE);
    expect(army.route).toEqual([]);
    const settled = { x: army.x, y: army.y };
    for (let tick = 0; tick < 50; tick++) step(state, []);
    expect({ x: army.x, y: army.y }).toEqual(settled);
  });

  it('crosses open country in a few straight lines, not tile by tile', () => {
    const { state, army } = gameWith(open, 1, 1);
    step(state, [{ type: 'move', army: army.id, x: 12, y: 6 }]);
    const stretches = new Set<string>();
    let offGrid = 0;
    let ticks = 0;
    while (isMarching(army) && ticks < 2000) {
      stretches.add(`${army.toX},${army.toY}`);
      const before = { x: army.x, y: army.y };
      step(state, []);
      ticks += 1;
      const dx = Math.abs(army.x - before.x);
      const dy = Math.abs(army.y - before.y);
      // A stride along the grid or an exact diagonal has one part zero or both equal.
      if (dx !== 0 && dy !== 0 && dx !== dy) offGrid += 1;
    }
    expect(army.x).toBe(12 * POINTS_PER_TILE);
    expect(stretches.size).toBeLessThanOrEqual(3);
    expect(offGrid / ticks).toBeGreaterThan(0.5);
  });

  it('never sets foot on ground it cannot cross', () => {
    const rough = sketch([
      '..............',
      '..####........',
      '..#..#...~~~..',
      '..#..#...~~~..',
      '.....#...~~~..',
      '..####........',
      '........##....',
      '...~~...##....',
      '...~~.........',
      '........f.....',
      '..rrrrrrrrrr..',
      '..............',
      '......##......',
      '..............',
    ]);
    const { state, army } = gameWith(rough, 0, 0);
    let wrong = 0;
    for (const [x, y] of [[13, 13], [3, 3], [12, 0], [0, 13], [13, 4], [0, 0]] as const) {
      step(state, [{ type: 'move', army: army.id, x, y }]);
      let ticks = 0;
      while (isMarching(army) && ticks < 5000) {
        step(state, []);
        ticks += 1;
        const tile = armyTile(rough, army);
        if (armySpeed(rough, tile % rough.size, Math.floor(tile / rough.size)) === 0) wrong += 1;
      }
      expect(armyTile(rough, army)).toBe(tileAt(rough, x, y));
    }
    expect(wrong).toBe(0);
  });

  it('is slowed by a wood and more by a river', () => {
    const time = (middle: string): number => {
      const corridor = sketch(new Array<string>(12).fill(`....${middle}....`));
      const { state, army } = gameWith(corridor, 0, 5);
      step(state, [{ type: 'move', army: army.id, x: 11, y: 5 }]);
      return marchUntilArrived(state, army);
    };
    const overGrass = time('....');
    const throughWood = time('ffff');
    const throughRiver = time('rrrr');
    expect(throughWood).toBeGreaterThan(overGrass);
    expect(throughRiver).toBeGreaterThan(throughWood);
  });

  it('takes an order for water as an order for the shore beside it', () => {
    const coast = sketch(new Array<string>(10).fill('......~~~~'));
    const { state, army } = gameWith(coast, 1, 4);
    step(state, [{ type: 'move', army: army.id, x: 7, y: 4 }]);
    marchUntilArrived(state, army);
    expect(armyTile(coast, army)).toBe(tileAt(coast, 5, 4));
  });

  it('says so when it is sent where there is no way', () => {
    const parted = sketch(new Array<string>(15).fill('..~~~~~~~~~~~..'));
    const { state, army } = gameWith(parted, 0, 5);
    step(state, [{ type: 'move', army: army.id, x: 14, y: 5 }]);
    expect(isMarching(army)).toBe(false);
    expect(state.reports.map((report) => report.kind)).toEqual(['noWay']);
    step(state, [{ type: 'move', army: army.id, x: 1, y: 9 }]);
    expect(isMarching(army)).toBe(true);
    expect(state.reports).toHaveLength(1);
  });

  it('stays put when there is no way to where it is sent', () => {
    const parted = sketch(new Array<string>(15).fill('..~~~~~~~~~~~..'));
    const { state, army } = gameWith(parted, 0, 5);
    // The far shore cannot be walked to, and the open sea has no ground anywhere near it.
    expect(orderMove(state, army, 14, 5)).toBe(false);
    expect(orderMove(state, army, 7, 5)).toBe(false);
    for (let tick = 0; tick < 50; tick++) step(state, []);
    expect(isMarching(army)).toBe(false);
    expect(armyTile(parted, army)).toBe(tileAt(parted, 0, 5));
  });

  it('turns to a new destination in the middle of a march', () => {
    const { state, army } = gameWith(open, 1, 1);
    step(state, [{ type: 'move', army: army.id, x: 12, y: 12 }]);
    for (let tick = 0; tick < 40; tick++) step(state, []);
    step(state, [{ type: 'move', army: army.id, x: 1, y: 12 }]);
    marchUntilArrived(state, army);
    expect(armyTile(open, army)).toBe(tileAt(open, 1, 12));
  });
});

describe('feeding an army', () => {
  const open = sketch(new Array<string>(6).fill('......'));

  it('eats once a day, one food for the captain and one for each soldier', () => {
    const { state, army } = gameWith(open, 2, 2);
    expect(army.food).toBe((army.soldiers + 1) * STARTING_DAYS);
    expect(carryLimit(army)).toBe((army.soldiers + 1) * CARRY_DAYS);
    const before = army.food;
    for (let tick = 0; tick < TICKS_PER_DAY * 3; tick++) step(state, []);
    expect(army.food).toBe(before - 3 * (army.soldiers + 1));
    expect(army.morale).toBe(100);
  });

  it('starves in stages: morale goes first, then the soldiers', () => {
    const { state, army } = gameWith(open, 2, 2);
    const soldiers = army.soldiers;
    army.food = 0;
    const day = (): void => {
      for (let tick = 0; tick < TICKS_PER_DAY; tick++) step(state, []);
    };
    for (let n = 1; n <= 5; n++) {
      day();
      expect(army.morale).toBe(100 - n * 20);
      expect(army.soldiers).toBe(soldiers);
    }
    day();
    expect(army.soldiers).toBe(soldiers - 2);
    let last = army.soldiers;
    for (let n = 0; n < 200 && army.soldiers > 0; n++) {
      day();
      expect(army.soldiers).toBeLessThan(last);
      last = army.soldiers;
    }
    expect(army.soldiers).toBe(0);
    day();
    // The captain is left alone, but the army is still there to be ordered about.
    expect(army.soldiers).toBe(0);
    expect(state.armies).toContain(army);
  });

  it('recovers its morale once there is food again', () => {
    const { state, army } = gameWith(open, 2, 2);
    army.morale = 40;
    for (let tick = 0; tick < TICKS_PER_DAY * 4; tick++) step(state, []);
    expect(army.morale).toBe(60);
  });
});

describe("the player's army in a new game", () => {
  it.each([1, 2, 3, 123])('seed %i: starts on firm ground beside a settlement, with food for a month', (seed) => {
    const state = createGame(seed);
    expect(state.armies).toHaveLength(1);
    const army = state.armies[0]!;
    const tile = armyTile(state.world, army);
    expect(armySpeed(state.world, tile % state.world.size, Math.floor(tile / state.world.size))).toBeGreaterThan(0);
    expect(army.food).toBe((army.soldiers + 1) * STARTING_DAYS);
    expect(army.food).toBeLessThan(carryLimit(army));
    expect(isMarching(army)).toBe(false);
    const home = state.settlements.find((s) => s.sites.some((site) => site.path.at(-1) === tile));
    expect(home).toBeDefined();
  });

  it.each([1, 2, 3, 123])('seed %i: can march into the settlement it starts beside', (seed) => {
    const state = createGame(seed);
    const army = state.armies[0]!;
    const start = armyTile(state.world, army);
    const home = state.settlements.find((s) => s.sites.some((site) => site.path.at(-1) === start))!;
    step(state, [{ type: 'move', army: army.id, x: home.x, y: home.y }]);
    expect(isMarching(army)).toBe(true);
    let wrong = 0;
    let ticks = 0;
    while (isMarching(army) && ticks < 5000) {
      step(state, []);
      ticks += 1;
      const tile = armyTile(state.world, army);
      if (armySpeed(state.world, tile % state.world.size, Math.floor(tile / state.world.size)) === 0) wrong += 1;
    }
    expect(wrong).toBe(0);
    expect(armyTile(state.world, army)).toBe(home.y * state.world.size + home.x);
  });
});
