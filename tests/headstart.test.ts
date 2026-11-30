import { describe, expect, it } from 'vitest';
import { CARRY_DAYS, HEAD_START_TICKS, PLAYER, RAIDERS, createArmy, fleeFrom, hasGotAway, isMarching, type Army } from '../src/sim/armies';
import { BREAK_BELOW, engage } from '../src/sim/battles';
import { TICKS_PER_DAY } from '../src/sim/calendar';
import type { Command } from '../src/sim/commands';
import { Posture } from '../src/sim/posture';
import { THINK_TICKS } from '../src/sim/rivals';
import { createRng } from '../src/sim/rng';
import { SAVE_FORMAT, fromSave, toSave } from '../src/sim/save';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { createWeather } from '../src/sim/weather';
import { SEA_LEVEL, Terrain, type World } from '../src/sim/world/world';
import { noSheep } from '../src/sim/sheep';
import { attackMenu } from '../src/ui/orderMenu';

/** Open level grassland. */
function plain(size: number): World {
  return {
    size,
    heights: new Array<number>((size + 1) * (size + 1)).fill(SEA_LEVEL + 10),
    terrain: new Array<Terrain>(size * size).fill(Terrain.Grass),
  };
}

/** Two armies a few tiles apart on open ground: the player's to the west, raiders to the east, and nobody else. */
function field(mine: number, theirs: number): { state: GameState; army: Army; foe: Army } {
  const world = plain(40);
  const army = createArmy(world, 0, PLAYER, 20 * world.size + 12, mine, CARRY_DAYS);
  const foe = createArmy(world, 1, RAIDERS, 20 * world.size + 17, theirs, CARRY_DAYS);
  const state: GameState = {
    seed: 0,
    tick: 0,
    rng: createRng(1),
    world,
    settlements: [],
    villagers: [],
    nextVillagerId: 0,
    armies: [army, foe],
    nextArmyId: 2,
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
  return { state, army, foe };
}

const attack = (army: Army, foe: Army): Command => ({ type: 'attack', army: army.id, target: foe.id, posture: Posture.Neutral });

/** A shaken army falls on a stronger one and is beaten back: returns the tick in which that happened. */
function beatenBack(state: GameState, army: Army, foe: Army): number {
  army.morale = 35;
  step(state, [attack(army, foe)]);
  for (let ticks = 0; ticks < 2000 && !state.reports.some((report) => report.kind === 'repulsed'); ticks++) step(state, []);
  const report = state.reports.find((one) => one.kind === 'repulsed')!;
  expect(report).toBeDefined();
  expect(report.army).toBe(army.id);
  return report.tick;
}

describe('an army that has been beaten back', () => {
  it('runs, and has a head start: nobody can fall on it, though the one that beat it is after it at once', () => {
    const { state, army, foe } = field(20, 30);
    const lostAt = beatenBack(state, army, foe);
    // It has broken, and it runs. By the rules of before it was lost in the very next tick.
    expect(army.morale).toBeLessThan(BREAK_BELOW);
    expect(isMarching(army)).toBe(true);
    expect(army.safeUntil).toBe(lostAt + HEAD_START_TICKS);
    expect(hasGotAway(state, army)).toBe(true);
    const men = army.soldiers;
    const from = army.x;
    // The raiders are sent after it straight away, and keep after it.
    step(state, [attack(foe, army)]);
    while (state.tick < army.safeUntil - 1) {
      step(state, []);
      // No fight begins, nobody lays down his arms, and the army is all there.
      expect(state.battles).toEqual([]);
      expect(state.armies).toContain(army);
      expect(army.soldiers).toBe(men);
      expect(foe.order?.kind).toBe('attack');
    }
    expect(state.reports.some((report) => report.kind === 'surrendered')).toBe(false);
    // It ran its eight tiles in that time, and stands; the raiders have come up with it.
    expect(Math.abs(army.x - from) / 100).toBeGreaterThan(6);
    expect(isMarching(army)).toBe(false);
    expect(Math.abs(army.x - foe.x) / 100).toBeLessThanOrEqual(1);
  });

  it('is an army like any other once the time is up: caught while it is still broken, it lays down its arms', () => {
    const { state, army, foe } = field(20, 30);
    beatenBack(state, army, foe);
    // With nothing to eat it gets no heart back while it has its head start.
    army.food = 0;
    step(state, [attack(foe, army)]);
    for (let ticks = 0; ticks < HEAD_START_TICKS + 1000 && state.armies.includes(army); ticks++) step(state, []);
    const end = state.reports.find((report) => report.kind === 'surrendered')!;
    expect(end).toBeDefined();
    expect(end.tick).toBeGreaterThanOrEqual(army.safeUntil);
    expect(state.armies).not.toContain(army);
  });

  it('gets its heart back in that time where it is fed, and then stands and fights when it is caught', () => {
    const { state, army, foe } = field(20, 30);
    beatenBack(state, army, foe);
    const shaken = army.morale;
    expect(shaken).toBeGreaterThanOrEqual(BREAK_BELOW - 3 * 5);
    step(state, [attack(foe, army)]);
    let fought = 0;
    for (let ticks = 0; ticks < HEAD_START_TICKS + 1000 && state.armies.includes(army) && fought < 20; ticks++) {
      step(state, []);
      if (state.battles.length > 0) fought += 1;
    }
    // Three days of meals later it is no longer broken, and what follows is a fight, not a surrender on the spot.
    expect(fought).toBe(20);
    expect(state.armies).toContain(army);
  });

  it('is let go by whoever was fighting it when another beat it back', () => {
    const { state, army, foe } = field(20, 12);
    // The raiders have fallen on it.
    foe.x = army.x + 100;
    foe.toX = foe.fromX = foe.x;
    expect(engage(state, foe, army, Posture.Neutral)).toBe(true);
    foe.order = { kind: 'attack', settlement: -1, army: army.id, goal: -1, posture: Posture.Neutral };
    step(state, []);
    expect(state.battles).toHaveLength(1);
    // And now it is beaten back from somewhere else, broken, and runs.
    army.morale = 10;
    fleeFrom(state, army, army.x - 300, army.y);
    step(state, []);
    expect(state.battles).toEqual([]);
    expect(state.armies).toContain(army);
    expect(state.reports.some((report) => report.kind === 'surrendered')).toBe(false);
    // The raiders' order stands: they are after it still.
    expect(foe.order?.kind).toBe('attack');
  });

  it('has no head start any longer once it goes to fight again itself', () => {
    const { state, army, foe } = field(20, 5);
    fleeFrom(state, army, army.x + 500, army.y);
    expect(hasGotAway(state, army)).toBe(true);
    // Its heart is whole: it turns on the raiders.
    army.morale = 100;
    step(state, [attack(army, foe)]);
    for (let ticks = 0; ticks < 400 && state.battles.length === 0; ticks++) step(state, []);
    expect(state.battles).toHaveLength(1);
    expect(army.safeUntil).toBe(0);
    expect(hasGotAway(state, army)).toBe(false);
  });

  it('is not gone after by a rival, in a whole game, while it has its head start', () => {
    // The player's army stands beside a rival's on that rival's ground, shaken, and falls on it.
    const state = createGame(123, { rivals: 2 });
    const army = state.armies.find((one) => one.owner === PLAYER && one.lead)!;
    const rival = state.armies.find((one) => one.owner !== PLAYER)!;
    army.x = army.fromX = army.toX = rival.x + 200;
    army.y = army.fromY = army.toY = rival.y;
    army.route = [];
    army.length = 0;
    army.done = 0;
    army.morale = 35;
    rival.soldiers = Math.max(rival.soldiers, 40);
    step(state, [attack(army, rival)]);
    for (let ticks = 0; ticks < 3000 && !state.reports.some((report) => report.kind === 'repulsed' && report.army === army.id); ticks++) step(state, []);
    expect(state.reports.some((report) => report.kind === 'repulsed' && report.army === army.id)).toBe(true);
    const until = army.safeUntil;
    const lostAt = state.tick;
    expect(until).toBeGreaterThan(state.tick);
    while (state.tick < until - 1) {
      step(state, []);
      expect(state.armies).toContain(army);
      expect(state.battles.some((battle) => battle.army === army.id)).toBe(false);
      // Once the rivals have thought again, none of them has an order to go after it.
      if (state.tick <= lostAt + THINK_TICKS) continue;
      for (const other of state.armies) {
        if (other.owner !== PLAYER) expect(other.order?.kind === 'attack' && other.order.army === army.id).toBe(false);
      }
    }
  });

  it('is said to be running where the player looks at it to attack it', () => {
    const { state, army, foe } = field(20, 12);
    const usual = attackMenu(state, army, foe, Posture.Neutral).items[1]!.caption;
    expect(usual).not.toMatch(/beaten back/);
    fleeFrom(state, foe, foe.x - 300, foe.y);
    const running = attackMenu(state, army, foe, Posture.Neutral).items[1]!.caption;
    expect(running).toMatch(/beaten back and is running/);
    expect(running).toMatch(/3 more days/);
    for (let ticks = 0; ticks < 2 * TICKS_PER_DAY + 1; ticks++) step(state, []);
    expect(attackMenu(state, army, foe, Posture.Neutral).items[1]!.caption).toMatch(/1 more day\b/);
  });
});

describe('a game saved before a beaten army had a head start', () => {
  it('is still read: no army in it is running from anybody', () => {
    const state = createGame(5, { rivals: 1, captains: 1 });
    for (let n = 0; n < 3 * TICKS_PER_DAY; n++) step(state, []);
    expect(SAVE_FORMAT).toBeGreaterThan(2);
    // As such a game was written: its armies do not say until when nobody can fall on them,
    // and there were no sheep yet.
    const { flock, ...old } = JSON.parse(JSON.stringify(state)) as GameState;
    expect(flock.most).toBeGreaterThan(0);
    const armies = old.armies.map(({ safeUntil, ...army }) => {
      expect(safeUntil).toBe(0);
      return army;
    });
    const read = fromSave({ format: 2, state: { ...old, armies } });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    // Its island is given the sheep a new game on it has.
    expect(read.state).toStrictEqual({ ...state, flock: createGame(5, { rivals: 1, captains: 1 }).flock });
    // What is written today is read back as it is.
    const again = fromSave(JSON.parse(JSON.stringify(toSave(state))));
    expect(again.ok && again.state).toStrictEqual(state);
  });
});
