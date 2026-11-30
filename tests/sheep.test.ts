import { describe, expect, it } from 'vitest';
import { CARRY_DAYS, PLAYER, STARTING_DAYS, createArmy, carryLimit, type Army } from '../src/sim/armies';
import { TICKS_PER_DAY } from '../src/sim/calendar';
import { createRng } from '../src/sim/rng';
import { fromSave, toSave } from '../src/sim/save';
import { SHEEP_FOOD, USUAL_SHEEP, type Flock } from '../src/sim/sheep';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { createWeather } from '../src/sim/weather';
import { POINTS_PER_TILE, SEA_LEVEL, Terrain, type World } from '../src/sim/world/world';
import { describeReport } from '../src/ui/feed';

/** Open level grassland. */
function plain(size: number): World {
  return {
    size,
    heights: new Array<number>((size + 1) * (size + 1)).fill(SEA_LEVEL + 10),
    terrain: new Array<Terrain>(size * size).fill(Terrain.Grass),
  };
}

/** One pasture at a tile, with so many sheep standing at its middle, of so many the island has. */
function flockAt(world: World, x: number, y: number, sheep: number, most = sheep): Flock {
  const at = { x: x * POINTS_PER_TILE, y: y * POINTS_PER_TILE };
  return {
    pastures: [y * world.size + x],
    sheep: Array.from({ length: sheep }, (_, id) => ({ id, pasture: 0, x: at.x, y: at.y, toX: at.x, toY: at.y })),
    nextId: sheep,
    most,
    rng: createRng(5),
  };
}

/** The player's army on open ground, alone with a flock. */
function meadow(flock: (world: World) => Flock, days = STARTING_DAYS): { state: GameState; army: Army } {
  const world = plain(40);
  const army = createArmy(world, 0, PLAYER, 20 * world.size + 10, 20, days);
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
    flock: flock(world),
    weather: createWeather(0, false),
    leaders: [PLAYER],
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

/**
 * Goes after the nearest sheep as a player would, sent again to where it is every few ticks,
 * until the army has killed one or so many ticks have gone by. Returns how many sheep were
 * left after each tick.
 */
function chase(state: GameState, army: Army, ticks: number): number[] {
  const left: number[] = [];
  const told = (): boolean => state.reports.some((one) => one.kind === 'sheep');
  for (let tick = 0; tick < ticks && !told(); tick++) {
    const commands = [];
    if (tick % 10 === 0 && state.flock.sheep.length > 0) {
      const nearest = [...state.flock.sheep].sort(
        (a, b) => Math.hypot(a.x - army.x, a.y - army.y) - Math.hypot(b.x - army.x, b.y - army.y),
      )[0]!;
      const x = Math.round(nearest.x / POINTS_PER_TILE);
      const y = Math.round(nearest.y / POINTS_PER_TILE);
      if (x !== Math.round(army.x / POINTS_PER_TILE) || y !== Math.round(army.y / POINTS_PER_TILE)) {
        commands.push({ type: 'move' as const, army: army.id, x, y });
      }
    }
    step(state, commands);
    left.push(state.flock.sheep.length);
  }
  return left;
}

describe('the sheep of an island', () => {
  it('are a dozen on an island of the usual size, a few to a pasture, out on open land away from every settlement', () => {
    for (const seed of [1, 19, 77, 123]) {
      const state = createGame(seed, { rivals: 2 });
      const { flock, world } = state;
      expect(flock.most).toBe(USUAL_SHEEP);
      expect(flock.sheep).toHaveLength(USUAL_SHEEP);
      expect(flock.pastures.length).toBeGreaterThanOrEqual(3);
      for (const pasture of flock.pastures) {
        const x = pasture % world.size;
        const y = (pasture - x) / world.size;
        for (const settlement of state.settlements) {
          expect(Math.max(Math.abs(settlement.x - x), Math.abs(settlement.y - y))).toBeGreaterThanOrEqual(7);
        }
        expect([Terrain.Grass, Terrain.Hill, Terrain.Shore]).toContain(world.terrain[pasture]);
      }
      // No pasture has all of them.
      const most = Math.max(...flock.pastures.map((_, n) => flock.sheep.filter((sheep) => sheep.pasture === n).length));
      expect(most).toBeLessThanOrEqual(4);
    }
  });

  it('leave the island and all else on it as it was without them', () => {
    const without = (state: GameState): string => JSON.stringify({ ...state, flock: null });
    const none = createGame(77, { rivals: 2, sheep: 0 });
    expect(none.flock.sheep).toHaveLength(0);
    expect(without(createGame(77, { rivals: 2 }))).toBe(without(none));
  });

  it('amble slowly about their pastures and stay there', () => {
    const state = createGame(19, { sheep: 12 });
    const { flock, world } = state;
    let moved = 0;
    for (let tick = 0; tick < 20 * TICKS_PER_DAY; tick++) {
      const before = new Map(flock.sheep.map((sheep) => [sheep.id, { x: sheep.x, y: sheep.y }]));
      step(state, []);
      for (const sheep of flock.sheep) {
        const was = before.get(sheep.id);
        if (!was) continue;
        const pace = Math.hypot(sheep.x - was.x, sheep.y - was.y);
        expect(pace).toBeLessThanOrEqual(2.0001);
        if (pace > 0) moved += 1;
        const tile = flock.pastures[sheep.pasture]!;
        const middleX = (tile % world.size) * POINTS_PER_TILE;
        const middleY = Math.floor(tile / world.size) * POINTS_PER_TILE;
        expect(Math.max(Math.abs(sheep.x - middleX), Math.abs(sheep.y - middleY))).toBeLessThanOrEqual(130);
      }
    }
    // They do move, now and then.
    expect(moved).toBeGreaterThan(100);
  });
});

describe('an army that comes upon a sheep', () => {
  it('kills it and has its meat, and the player is told', () => {
    const { state, army } = meadow((world) => flockAt(world, 14, 20, 1));
    const food = army.food;
    chase(state, army, 300);
    expect(state.flock.sheep).toHaveLength(0);
    expect(army.food).toBe(food + SHEEP_FOOD);
    const report = state.reports.find((one) => one.kind === 'sheep')!;
    expect(report).toMatchObject({ army: army.id, owner: PLAYER, amount: SHEEP_FOOD });
    expect(describeReport(state, report)).toBe(`Your army has killed a sheep: ${SHEEP_FOOD} food.`);
  });

  it('takes one sheep at a time, not the flock', () => {
    const { state, army } = meadow((world) => flockAt(world, 14, 20, 3));
    const left = chase(state, army, 300);
    expect(left[left.length - 1]).toBe(2);
    // And no more than one in any tick after, though it stands among them.
    for (let tick = 0; tick < 50; tick++) {
      const before = state.flock.sheep.length;
      step(state, []);
      expect(before - state.flock.sheep.length).toBeLessThanOrEqual(1);
    }
    const told = state.reports.filter((one) => one.kind === 'sheep');
    expect(told.length).toBe(3 - state.flock.sheep.length);
    expect(army.food).toBeLessThanOrEqual(carryLimit(army));
  });

  it('with its packs full, lets them be; with little room, takes no more than it can carry', () => {
    // Before the first meal of the day, which would make room.
    const full = meadow((world) => flockAt(world, 14, 20, 1), CARRY_DAYS);
    chase(full.state, full.army, TICKS_PER_DAY - 5);
    expect(full.state.flock.sheep).toHaveLength(1);
    expect(full.army.food).toBe(carryLimit(full.army));

    const nearly = meadow((world) => flockAt(world, 14, 20, 1), CARRY_DAYS);
    nearly.army.food = carryLimit(nearly.army) - 15;
    chase(nearly.state, nearly.army, TICKS_PER_DAY - 5);
    expect(nearly.state.flock.sheep).toHaveLength(0);
    expect(nearly.army.food).toBe(carryLimit(nearly.army));
    expect(nearly.state.reports.find((one) => one.kind === 'sheep')?.amount).toBe(15);
  });
});

describe('an island short of sheep', () => {
  it('has them back slowly, a sheep at a time, up to its number', () => {
    const { state } = meadow((world) => flockAt(world, 34, 34, 0, 3));
    const counts: number[] = [];
    for (let day = 0; day < 60; day++) {
      for (let tick = 0; tick < TICKS_PER_DAY; tick++) step(state, []);
      counts.push(state.flock.sheep.length);
    }
    // Not all at once: one a day at most, and none on most days.
    for (let day = 1; day < counts.length; day++) expect(counts[day]! - counts[day - 1]!).toBeLessThanOrEqual(1);
    expect(counts[4]).toBeLessThan(3);
    expect(counts[counts.length - 1]).toBe(3);
  });

  it('has none come back to a pasture an army is near', () => {
    // With food enough to stay where it is the whole time.
    const { state, army } = meadow((world) => flockAt(world, 12, 20, 0, 3), CARRY_DAYS);
    for (let tick = 0; tick < 50 * TICKS_PER_DAY; tick++) step(state, []);
    expect(state.armies).toContain(army);
    expect(state.flock.sheep).toHaveLength(0);
    expect(state.flock.nextId).toBe(0);
  });
});

describe('a game saved before there were sheep', () => {
  it('is read with the sheep a new game on that island has', () => {
    const state = createGame(123, { rivals: 2 });
    const old = JSON.parse(JSON.stringify(toSave(state))) as { format: number; state: Record<string, unknown> };
    delete old.state.flock;
    // The shape of state before there were sheep.
    old.format = 3;
    const restored = fromSave(old);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.state.flock).toEqual(createGame(123, { rivals: 2 }).flock);
  });

  it('cannot be read in the shape of today without a flock', () => {
    const state = createGame(123);
    const saved = JSON.parse(JSON.stringify(toSave(state))) as { format: number; state: Record<string, unknown> };
    delete saved.state.flock;
    expect(fromSave(saved)).toEqual({ ok: false, trouble: 'damaged' });
  });
});
