import { describe, expect, it, vi } from 'vitest';
import { CARRY_DAYS, PLAYER, RAIDERS, armySpeed, armyTile, createArmy, type Army } from '../src/sim/armies';
import { siegeOf } from '../src/sim/battles';
import { TICKS_PER_DAY } from '../src/sim/calendar';
import { Posture } from '../src/sim/posture';
import type { Report } from '../src/sim/reports';
import { SAVE_FORMAT, fromSave, toSave } from '../src/sim/save';
import { NOBODY, RESTED_MORALE, type Settlement } from '../src/sim/settlements';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { POINTS_PER_TILE } from '../src/sim/world/world';
import { orderMenu } from '../src/ui/orderMenu';

vi.setConfig({ testTimeout: 60_000 });

/** The largest free settlement of a size a band of twenty can take. */
function village(state: GameState): Settlement {
  const free = state.settlements.filter((place) => place.owner === NOBODY && place.population >= 16 && place.population <= 45);
  return free.reduce((a, b) => (b.population > a.population ? b : a));
}

/** Puts an army on a tile without the march there. */
function standOn(state: GameState, army: Army, tile: number): void {
  const { size } = state.world;
  army.x = army.fromX = army.toX = (tile % size) * POINTS_PER_TILE;
  army.y = army.fromY = army.toY = Math.floor(tile / size) * POINTS_PER_TILE;
  army.route = [];
  army.length = 0;
  army.done = 0;
  army.order = null;
}

interface Scene {
  state: GameState;
  place: Settlement;
  people: number;
  raid: Army;
  army: Army;
}

/**
 * A band of raiders falls on the largest village a band can take, `raidWay` the way it fights,
 * and the player's army of `mine` stands two tiles off them, with all the food it wants.
 */
function scene(seed: number, raiders: number, raidWay: Posture, mine: number, prepare?: (scene: Scene) => void): Scene {
  const state = createGame(seed, { sheep: 0 });
  const place = village(state);
  const { size } = state.world;
  const raid = createArmy(state.world, state.nextArmyId, RAIDERS, place.y * size + place.x, raiders, CARRY_DAYS);
  state.nextArmyId += 1;
  state.armies.push(raid);
  const army = state.armies[0]!;
  const all: Scene = { state, place, people: place.population, raid, army };
  prepare?.(all);
  step(state, [{ type: 'order', army: raid.id, order: 'attack', settlement: place.id, posture: raidWay }]);
  expect(siegeOf(state, place.id)?.attacker).toBe(raid.id);
  const at = armyTile(state.world, raid);
  const near = [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, 2], [2, -2], [-2, -2]]
    .map(([dx, dy]) => [(at % size) + dx!, Math.floor(at / size) + dy!])
    .find(([x, y]) => armySpeed(state.world, x!, y!) > 0)!;
  standOn(state, army, near[1]! * size + near[0]!);
  army.soldiers = mine;
  army.food = 10_000;
  all.people = place.population;
  return all;
}

/** Orders the player's army to fall on the raiders, and fights it all out. */
function intervene(all: Scene, way: Posture): Report[] {
  const { state, army, raid } = all;
  const from = state.nextReportId;
  step(state, [{ type: 'attack', army: army.id, target: raid.id, posture: way }]);
  for (let tick = 0; tick < 5000 && state.battles.length > 0; tick++) step(state, []);
  expect(state.battles).toEqual([]);
  return state.reports.filter((report) => report.id >= from);
}

const ends = (reports: Report[]): string[] =>
  reports.filter((report) => ['captured', 'repulsed', 'surrendered', 'destroyed'].includes(report.kind)).map((report) => `${report.kind} by ${report.by}`);

describe('an army that falls on an enemy fighting for a settlement', () => {
  it('fights both: the enemy, man for man, and with the men it has over, the people of the place', () => {
    // The raiders fight without killing: whoever of the place dies, the player's men killed.
    const all = scene(1, 10, Posture.Passive, 30);
    const { state, place, people, army, raid } = all;
    step(state, [{ type: 'attack', army: army.id, target: raid.id, posture: Posture.Neutral }]);
    let both = 0;
    let killed = 0;
    while (state.battles.length > 0) {
      const siege = siegeOf(state, place.id);
      const clash = state.battles.find((battle) => battle.attacker === army.id && battle.army === raid.id);
      if (siege && clash) {
        both += 1;
        killed = siege.defendersLost;
      }
      step(state, []);
    }
    expect(both).toBeGreaterThan(20);
    expect(killed).toBeGreaterThan(0);
    expect(place.population).toBeLessThan(people);
  });

  it('does not get the place by beating the enemy: its people go home shaken, and that is how they meet its own attack', () => {
    const all = scene(1, 20, Posture.Passive, 20);
    const { state, place, army } = all;
    expect(ends(intervene(all, Posture.Neutral))).toEqual([`surrendered by ${PLAYER}`]);
    expect(state.armies.some((one) => one.owner === RAIDERS)).toBe(false);
    // Nobody has taken it: it is free as it was.
    expect(place.owner).toBe(NOBODY);
    expect(army.order).toBeNull();
    const shaken = place.morale;
    expect(shaken).toBeLessThan(RESTED_MORALE);
    // The wheel says so.
    expect(orderMenu(state, army, place, Posture.Neutral).caption).toContain(`morale ${shaken}`);
    // To have it the army has to attack it, and its people take up arms with the heart they have left.
    standOn(state, army, place.y * state.world.size + place.x);
    step(state, [{ type: 'order', army: army.id, order: 'attack', settlement: place.id, posture: Posture.Neutral }]);
    expect(siegeOf(state, place.id)).toMatchObject({ attacker: army.id, morale: shaken });
  });

  it('does not get the place when the enemy took it first: the enemy has it, and has to be fought for it', () => {
    // So many of the player's men are over that the people of the place run before the raiders yield.
    const all = scene(1, 10, Posture.Passive, 30);
    expect(ends(intervene(all, Posture.Neutral))).toEqual([`captured by ${RAIDERS}`, `surrendered by ${PLAYER}`]);
    expect(all.place.owner).toBe(RAIDERS);
    expect(all.place.morale).toBeLessThan(RESTED_MORALE);
  });

  it('gives the place to the enemy when the enemy beats it off: the place was what he was about', () => {
    // An army on the edge of breaking: it breaks at the first man it loses.
    const all = scene(1, 30, Posture.Passive, 10, ({ army }) => {
      army.morale = 31;
    });
    const told = intervene(all, Posture.Passive);
    expect(ends(told)).toEqual([`repulsed by ${PLAYER}`, `captured by ${RAIDERS}`]);
    const [beaten, taken] = told.filter((report) => report.kind === 'repulsed' || report.kind === 'captured');
    // In the same moment: the people of the place were still standing.
    expect(taken!.tick).toBe(beaten!.tick);
    expect(all.place.owner).toBe(RAIDERS);
    expect(all.place.population).toBe(all.people);
  });

  it('is on the side of the people of a place of its own leader: it strikes none of them, and they none of it', () => {
    const all = scene(1, 10, Posture.Passive, 30, ({ place }) => {
      place.owner = PLAYER;
      place.loyalty = 100;
    });
    const { state, place, army, raid } = all;
    step(state, [{ type: 'attack', army: army.id, target: raid.id, posture: Posture.Aggressive }]);
    let both = 0;
    while (state.battles.length > 0) {
      const siege = siegeOf(state, place.id);
      if (siege && state.battles.some((battle) => battle.attacker === army.id)) {
        both += 1;
        // The raiders kill nobody, and the player's men do not touch their own people.
        expect(siege.defendersLost).toBe(0);
      }
      step(state, []);
    }
    expect(both).toBeGreaterThan(0);
    expect(place.owner).toBe(PLAYER);
    expect(place.population).toBe(all.people);
  });
});

describe('the heart of the people of a place', () => {
  it('is what the last fight left them, comes back by ten a day, and is lifted by beating an attack off', () => {
    const state = createGame(1, { sheep: 0 });
    const place = village(state);
    const army = state.armies[0]!;
    standOn(state, army, place.y * state.world.size + place.x);
    expect(place.morale).toBe(RESTED_MORALE);
    step(state, [{ type: 'order', army: army.id, order: 'attack', settlement: place.id, posture: Posture.Neutral }]);
    while ((siegeOf(state, place.id)?.morale ?? RESTED_MORALE) > 40) step(state, []);
    const left = siegeOf(state, place.id)!.morale;
    // Called away: the people go home as shaken as they are.
    step(state, [{ type: 'move', army: army.id, x: place.x + 4, y: place.y }]);
    expect(siegeOf(state, place.id)).toBeNull();
    expect(place.morale).toBe(left);
    const days: number[] = [];
    for (let day = 0; day < 8; day++) {
      for (let tick = 0; tick < TICKS_PER_DAY; tick++) step(state, []);
      days.push(place.morale);
    }
    for (let day = 1; day < days.length; day++) expect(days[day]! - days[day - 1]!).toBeLessThanOrEqual(10);
    expect(days.at(-1)).toBe(RESTED_MORALE);

    // A band too small for the place is beaten off: the people come out of it in better heart.
    army.soldiers = 3;
    standOn(state, army, place.y * state.world.size + place.x);
    step(state, [{ type: 'order', army: army.id, order: 'attack', settlement: place.id, posture: Posture.Neutral }]);
    let last = RESTED_MORALE;
    while (siegeOf(state, place.id)) {
      last = siegeOf(state, place.id)!.morale;
      step(state, []);
    }
    expect(state.reports.at(-1)?.kind).toBe('repulsed');
    expect(place.morale).toBe(Math.min(RESTED_MORALE, last + 20));
  });

  it('is rested in a game saved before it was kept', () => {
    const state = createGame(7);
    const old = JSON.parse(JSON.stringify(toSave(state))) as { format: number; state: { settlements: Record<string, unknown>[] } };
    for (const place of old.state.settlements) delete place.morale;
    old.format = 4;
    expect(SAVE_FORMAT).toBeGreaterThan(4);
    const read = fromSave(old);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.state.settlements.every((place) => place.morale === RESTED_MORALE)).toBe(true);
    expect(read.state).toStrictEqual(state);
  });
});
