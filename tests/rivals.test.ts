import { describe, expect, it } from 'vitest';
import { FIRST_RIVAL, PLAYER, RAIDERS, armyTile, createArmy, landOf, speedFor, type Army } from '../src/sim/armies';
import { TICKS_PER_DAY } from '../src/sim/calendar';
import type { Command } from '../src/sim/commands';
import { foresee } from '../src/sim/orders';
import { Posture } from '../src/sim/posture';
import { WIN_SHARE, hasWon, powerOf, shareOf, type Power } from '../src/sim/power';
import type { Report } from '../src/sim/reports';
import { REST_DAYS, THINK_TICKS, leaderCommands } from '../src/sim/rivals';
import { NOBODY, OWNED_LOYALTY, type Settlement } from '../src/sim/settlements';
import { MOST_RIVALS, createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { removeVillagers } from '../src/sim/villagers';
import { POINTS_PER_TILE, Terrain } from '../src/sim/world/world';

const SEEDS = [1, 7, 14, 42, 50, 123];
const RIVAL = FIRST_RIVAL;

function run(state: GameState, ticks: number): void {
  for (let tick = 0; tick < ticks; tick++) step(state, []);
}

function reportsOf(state: GameState, kind: Report['kind']): Report[] {
  return state.reports.filter((report) => report.kind === kind);
}

function tilesApart(state: GameState, a: number, b: number): number {
  const { size } = state.world;
  return Math.max(Math.abs((a % size) - (b % size)), Math.abs(Math.floor(a / size) - Math.floor(b / size)));
}

function squareOf(state: GameState, place: Settlement): number {
  return place.y * state.world.size + place.x;
}

function seatOf(state: GameState, leader: number): Settlement {
  return state.settlements.find((place) => place.owner === leader)!;
}

function armyOf(state: GameState, leader: number): Army {
  return state.armies.find((army) => army.owner === leader)!;
}

/** Puts an army on a tile without the march there. */
function standOn(state: GameState, army: Army, tile: number): Army {
  army.x = army.fromX = army.toX = (tile % state.world.size) * POINTS_PER_TILE;
  army.y = army.fromY = army.toY = Math.floor(tile / state.world.size) * POINTS_PER_TILE;
  army.route = [];
  army.length = 0;
  army.done = 0;
  return army;
}

describe('rival leaders at the start of a game', () => {
  it.each(SEEDS)('seed %i: each starts as the player does, in a settlement of his own', (seed) => {
    const state = createGame(seed, { rivals: 3 });
    expect(state.leaders).toEqual([PLAYER, RIVAL, RIVAL + 1, RIVAL + 2]);
    expect(state.beaten).toEqual([]);
    expect(state.outcome).toBeNull();
    const seats = state.leaders.map((leader) => state.settlements.filter((place) => place.owner === leader));
    state.leaders.forEach((leader, index) => {
      expect(seats[index]).toHaveLength(1);
      const seat = seats[index]![0]!;
      expect(seat.loyalty).toBe(OWNED_LOYALTY);
      const armies = state.armies.filter((army) => army.owner === leader);
      expect(armies).toHaveLength(1);
      // Himself, twenty soldiers and food for thirty days, in the fields of his village.
      expect(armies[0]).toMatchObject({ lead: true, name: '', soldiers: 20, food: 21 * 30, morale: 100, order: null });
      expect(tilesApart(state, armyTile(state.world, armies[0]!), squareOf(state, seat))).toBeLessThanOrEqual(10);
    });
    // No two leaders start in sight of one another, and everybody else is free.
    const homes = seats.map((list) => list[0]!);
    for (const a of homes) {
      for (const b of homes) {
        if (a !== b) expect(tilesApart(state, squareOf(state, a), squareOf(state, b))).toBeGreaterThanOrEqual(14);
      }
    }
    expect(state.settlements.filter((place) => place.owner === NOBODY)).toHaveLength(state.settlements.length - 4);
    expect(new Set(state.armies.map((army) => army.id)).size).toBe(state.armies.length);
  });

  it.each(SEEDS)('seed %i: the island and the player are the same with or without them', (seed) => {
    const alone = createGame(seed);
    const shared = createGame(seed, { rivals: 2 });
    expect(alone.leaders).toEqual([PLAYER]);
    expect(alone.armies).toHaveLength(1);
    expect(shared.world).toEqual(alone.world);
    expect(shared.rng).toEqual(alone.rng);
    expect(shared.villagers).toEqual(alone.villagers);
    expect(shared.armies[0]).toEqual(alone.armies[0]);
    const lordless = (place: Settlement): Settlement => ({ ...place, owner: NOBODY, loyalty: 0 });
    expect(shared.settlements.map(lordless)).toEqual(alone.settlements.map(lordless));
    expect(seatOf(shared, PLAYER).id).toBe(seatOf(alone, PLAYER).id);
  });

  it.each(SEEDS)('seed %i: a rival starts where he can march out to other settlements', (seed) => {
    const state = createGame(seed, { rivals: 3 });
    const land = landOf(state.world);
    for (const leader of state.leaders.slice(1)) {
      const seat = seatOf(state, leader);
      const inReach = state.settlements.filter(
        (place) => place !== seat && land[squareOf(state, place)] === land[squareOf(state, seat)],
      );
      expect(inReach.length).toBeGreaterThanOrEqual(3);
      // His own army stands on that land too.
      expect(land[armyTile(state.world, armyOf(state, leader))]).toBe(land[squareOf(state, seat)]);
    }
  });

  it('there are none unless they are asked for, and three at most', () => {
    expect(createGame(1).leaders).toEqual([PLAYER]);
    expect(createGame(1, { rivals: -2 }).leaders).toEqual([PLAYER]);
    expect(createGame(1, { rivals: 1 }).leaders).toEqual([PLAYER, RIVAL]);
    expect(MOST_RIVALS).toBe(3);
    expect(createGame(1, { rivals: 9 }).leaders).toHaveLength(1 + MOST_RIVALS);
  });
});

describe('the balance of power', () => {
  it('counts the villagers of a leader, the soldiers who hold his settlements, and his armies', () => {
    const state = createGame(123, { rivals: 2 });
    const villagers = state.settlements.reduce((sum, place) => sum + place.population, 0);
    const power = powerOf(state);
    expect(power.total).toBe(villagers + 3 * 20);
    for (const leader of state.leaders) {
      expect(power.of[leader]).toBe(seatOf(state, leader).population + 20);
      expect(shareOf(power, leader)).toBe(Math.floor((power.of[leader]! * 100) / power.total));
      expect(hasWon(power, leader)).toBe(false);
    }
    // Everybody else is nobody's.
    expect(power.free).toBe(power.total - state.leaders.reduce((sum, leader) => sum + power.of[leader]!, 0));
    // A garrison counts for its lord, and the captain of an army does not count at all.
    seatOf(state, PLAYER).garrison = 5;
    armyOf(state, RIVAL).soldiers = 0;
    const after = powerOf(state);
    expect(after.of[PLAYER]).toBe(power.of[PLAYER]! + 5);
    expect(after.of[RIVAL]).toBe(power.of[RIVAL]! - 20);
    expect(after.total).toBe(power.total + 5 - 20);
  });

  it('is won with two thirds of the people, and not with one fewer', () => {
    expect(WIN_SHARE).toEqual({ of: 2, outOf: 3 });
    const power = (mine: number): Power => ({ total: 300, of: { [PLAYER]: mine, [RIVAL]: 50 }, free: 250 - mine });
    expect(hasWon(power(199), PLAYER)).toBe(false);
    expect(hasWon(power(200), PLAYER)).toBe(true);
    expect(hasWon(power(200), RIVAL)).toBe(false);
    expect(shareOf(power(199), PLAYER)).toBe(66);
    expect(hasWon({ total: 0, of: { [PLAYER]: 0 }, free: 0 }, PLAYER)).toBe(false);
  });
});

/**
 * Hands a leader settlements until he holds two thirds of the island: the free ones first,
 * the biggest first, and then other leaders'.
 */
function crown(state: GameState, leader: number): void {
  const others = state.settlements
    .filter((place) => place.owner !== leader)
    .sort((a, b) => Math.min(a.owner, 0) - Math.min(b.owner, 0) || b.population - a.population);
  for (const place of others) {
    if (hasWon(powerOf(state), leader)) break;
    place.owner = leader;
  }
  expect(hasWon(powerOf(state), leader)).toBe(true);
}

describe('how a game is decided', () => {
  it('the player wins once he holds two thirds of the island, and that stands', () => {
    const state = createGame(123, { rivals: 1 });
    step(state, []);
    expect(state.outcome).toBeNull();
    crown(state, PLAYER);
    step(state, []);
    expect(state.outcome).toEqual({ result: 'won', how: 'power', leader: PLAYER, tick: 2 });
    // It is decided once: the island lives on, whatever becomes of it.
    for (const place of state.settlements) if (place.owner === PLAYER) place.owner = RIVAL;
    run(state, 5);
    expect(state.outcome).toEqual({ result: 'won', how: 'power', leader: PLAYER, tick: 2 });
  });

  it('a rival who holds two thirds has the island, and the player has lost it', () => {
    const state = createGame(123, { rivals: 2 });
    crown(state, RIVAL + 1);
    step(state, []);
    expect(state.outcome).toEqual({ result: 'lost', how: 'power', leader: RIVAL + 1, tick: 1 });
    expect(state.beaten).toEqual([]);
  });

  it('the player is beaten when he has no soldier left and no settlement', () => {
    const state = createGame(123, { rivals: 1 });
    seatOf(state, PLAYER).owner = NOBODY;
    step(state, []);
    // He still has his army.
    expect(state.beaten).toEqual([]);
    expect(state.outcome).toBeNull();
    armyOf(state, PLAYER).soldiers = 0;
    step(state, []);
    expect(state.beaten).toEqual([PLAYER]);
    expect(state.outcome).toEqual({ result: 'lost', how: 'fallen', leader: RIVAL, tick: 2 });
    // A captain left alone has nobody to lead and nowhere to raise anybody: he is gone too.
    expect(state.armies.some((army) => army.owner === PLAYER)).toBe(false);
    expect(reportsOf(state, 'beaten')).toHaveLength(1);
    expect(reportsOf(state, 'beaten')[0]).toMatchObject({ owner: PLAYER, army: -1, settlement: -1 });
    run(state, 5);
    expect(reportsOf(state, 'beaten')).toHaveLength(1);
  });

  it('a rival who is beaten is out of it, and the game goes on', () => {
    const state = createGame(123, { rivals: 2 });
    seatOf(state, RIVAL).owner = NOBODY;
    armyOf(state, RIVAL).soldiers = 0;
    step(state, []);
    expect(state.beaten).toEqual([RIVAL]);
    expect(state.outcome).toBeNull();
    expect(state.armies.some((army) => army.owner === RIVAL)).toBe(false);
    expect(state.reports.at(-1)).toMatchObject({ kind: 'beaten', owner: RIVAL });
    expect(leaderCommands(state, RIVAL)).toEqual([]);
    // The other rival is still at it.
    run(state, 3 * TICKS_PER_DAY);
    expect(armyOf(state, RIVAL + 1).soldiers).toBeGreaterThan(0);
    expect(state.beaten).toEqual([RIVAL]);
  });

  it('a place nobody lives in is nothing to lead from', () => {
    const state = createGame(123, { rivals: 1 });
    const seat = seatOf(state, RIVAL);
    removeVillagers(state, seat, seat.population);
    armyOf(state, RIVAL).soldiers = 0;
    step(state, []);
    expect(state.beaten).toEqual([RIVAL]);
    // The empty place he held is nobody's.
    expect(seat.owner).toBe(NOBODY);
    expect(state.outcome).toBeNull();
  });

  it('a leader who has lost every army comes forward again in his biggest settlement, alone', () => {
    const state = createGame(123, { rivals: 1 });
    const home = seatOf(state, PLAYER);
    state.armies.splice(state.armies.indexOf(armyOf(state, PLAYER)), 1);
    step(state, []);
    expect(state.beaten).toEqual([]);
    expect(state.outcome).toBeNull();
    // Not before the turn of the day.
    while (state.tick % TICKS_PER_DAY !== TICKS_PER_DAY - 1) {
      expect(state.armies.some((army) => army.owner === PLAYER)).toBe(false);
      step(state, []);
    }
    step(state, []);
    const back = armyOf(state, PLAYER);
    expect(back).toMatchObject({ lead: true, name: '', soldiers: 0, food: 20, follows: -1 });
    expect(tilesApart(state, armyTile(state.world, back), squareOf(state, home))).toBeLessThanOrEqual(4);
    expect(reportsOf(state, 'returned').at(-1)).toMatchObject({ army: back.id, settlement: home.id, owner: PLAYER });
    // He is his own army again: his orders reach it at once, and it can raise soldiers.
    step(state, [{ type: 'order', army: back.id, order: 'recruit', settlement: home.id, posture: Posture.Neutral }]);
    expect(state.messengers.filter((messenger) => messenger.owner === PLAYER)).toEqual([]);
    for (let ticks = 0; ticks < TICKS_PER_DAY && back.soldiers === 0; ticks++) step(state, []);
    expect(back.soldiers).toBeGreaterThan(0);
    expect(reportsOf(state, 'recruited').at(-1)).toMatchObject({ army: back.id, settlement: home.id, owner: PLAYER });
    // And nobody else comes forward while he has it.
    run(state, TICKS_PER_DAY);
    expect(state.armies.filter((army) => army.owner === PLAYER)).toHaveLength(1);
  });
});

describe('what belongs to another leader', () => {
  it('his settlements hand over no food', () => {
    const state = createGame(123, { rivals: 1 });
    const seat = seatOf(state, RIVAL);
    const army = armyOf(state, PLAYER);
    const food = army.food;
    const store = seat.food;
    expect(foresee(state, army, seat, 'gather', Posture.Neutral)).toMatchObject({ verdict: 'held', amount: 0 });
    // And his army gets none in the player's.
    expect(foresee(state, armyOf(state, RIVAL), seatOf(state, PLAYER), 'gather', Posture.Passive).verdict).toBe('held');
    standOn(state, army, squareOf(state, seat));
    step(state, [{ type: 'order', army: army.id, order: 'gather', settlement: seat.id, posture: Posture.Aggressive }]);
    expect(reportsOf(state, 'held').at(-1)).toMatchObject({ army: army.id, settlement: seat.id, owner: PLAYER });
    expect(army.food).toBe(food);
    expect(seat.food).toBe(store);
    expect(army.order).toBeNull();
  });

  it('when a place is taken, anybody else who was fighting for it has to begin again', () => {
    const state = createGame(123);
    const place = state.settlements.find((other) => other.owner === NOBODY && other.population >= 10)!;
    const mine = standOn(state, armyOf(state, PLAYER), squareOf(state, place));
    const theirs = createArmy(state.world, state.nextArmyId, RAIDERS, squareOf(state, place), 20, 30);
    state.armies.push(theirs);
    state.nextArmyId += 1;
    const attack = (army: Army, posture: Posture): Command => ({
      type: 'order',
      army: army.id,
      order: 'attack',
      settlement: place.id,
      posture,
    });
    step(state, [attack(mine, Posture.Passive), attack(theirs, Posture.Aggressive)]);
    expect(state.battles.filter((battle) => battle.settlement === place.id)).toHaveLength(2);
    expect(place.takenAt).toBe(-1);
    for (let ticks = 0; ticks < 20_000 && place.owner === NOBODY; ticks++) step(state, []);
    expect([PLAYER, RAIDERS]).toContain(place.owner);
    expect(place.takenAt).toBe(state.tick - 1);
    // Nobody is fighting for it any more, and nobody is still under orders to.
    expect(state.battles.filter((battle) => battle.settlement === place.id)).toEqual([]);
    expect(mine.order).toBeNull();
    expect(theirs.order).toBeNull();
    expect(reportsOf(state, 'captured')).toHaveLength(1);
  });

  it('a place with no loyalty left keeps the lord it has, a rival as much as the player', () => {
    const state = createGame(123, { rivals: 1 });
    const seat = seatOf(state, RIVAL);
    seat.loyalty = 0;
    seat.garrison = 0;
    run(state, 5 * TICKS_PER_DAY);
    expect(seat.owner).toBe(RIVAL);
    expect(reportsOf(state, 'revolt')).toEqual([]);
  });
});

describe('what a rival does', () => {
  it.each(SEEDS)('seed %i: left alone he takes the free settlements around him, and takes his time', (seed) => {
    const state = createGame(seed, { rivals: 1 });
    const rival = armyOf(state, RIVAL);
    const captures: { day: number; report: Report }[] = [];
    let heard = 0;
    for (let day = 1; day <= 60; day++) {
      run(state, TICKS_PER_DAY);
      for (const report of state.reports) {
        if (report.id >= heard && report.kind === 'captured') captures.push({ day, report });
      }
      heard = state.nextReportId;
      // He does not let his army starve while his villages have food.
      expect(rival.morale).toBeGreaterThan(0);
    }
    // His first place within the first ten days, and more by the end of the second month.
    expect(captures.length).toBeGreaterThanOrEqual(2);
    expect(captures[0]!.day).toBeLessThanOrEqual(10);
    expect(state.settlements.filter((place) => place.owner === RIVAL).length).toBeGreaterThanOrEqual(3);
    for (const { report } of captures) {
      // While there are free places in reach he leaves the player's alone.
      expect(report).toMatchObject({ by: RIVAL, against: NOBODY, owner: RIVAL });
    }
    // After each he rests before he sets out again.
    for (let n = 1; n < captures.length; n++) {
      expect(captures[n]!.day - captures[n - 1]!.day).toBeGreaterThanOrEqual(REST_DAYS);
    }
    expect(seatOf(state, PLAYER).owner).toBe(PLAYER);
    expect(state.outcome).toBeNull();
  });

  it('does not set out for another place while one he has just taken is settling', () => {
    const eager = createGame(123, { rivals: 1 });
    run(eager, 2 * THINK_TICKS);
    expect(armyOf(eager, RIVAL).order).toMatchObject({ kind: 'attack' });

    const resting = createGame(123, { rivals: 1 });
    seatOf(resting, RIVAL).takenAt = 0;
    const army = armyOf(resting, RIVAL);
    for (let tick = 0; tick < REST_DAYS * TICKS_PER_DAY - 1; tick++) {
      step(resting, []);
      expect(army.order?.kind).not.toBe('attack');
    }
    expect(resting.settlements.filter((place) => place.owner === RIVAL)).toHaveLength(1);
    run(resting, 3 * THINK_TICKS);
    expect(army.order).toMatchObject({ kind: 'attack' });
  });

  it('goes for food in a settlement of his own when his packs run low', () => {
    const state = createGame(123, { rivals: 1 });
    const army = armyOf(state, RIVAL);
    const seat = seatOf(state, RIVAL);
    army.food = (army.soldiers + 1) * 3;
    run(state, 2 * THINK_TICKS);
    expect(army.order).toMatchObject({ kind: 'gather', settlement: seat.id });
    const store = seat.food;
    for (let ticks = 0; ticks < 600 && army.order?.kind === 'gather'; ticks++) step(state, []);
    expect(army.food).toBeGreaterThan((army.soldiers + 1) * 3);
    // He takes what the village can spare: it keeps some three weeks of food.
    expect(store - seat.food).toBeGreaterThan(0);
    expect(seat.food).toBeGreaterThanOrEqual(seat.population * 19);
    expect(reportsOf(state, 'gathered').at(-1)).toMatchObject({ owner: RIVAL, settlement: seat.id });
  });

  it('his captains get their orders by messenger, and one without soldiers raises a band first', () => {
    const state = createGame(123, { rivals: 1 });
    const seat = seatOf(state, RIVAL);
    const captain = createArmy(state.world, state.nextArmyId, RIVAL, squareOf(state, seat), 0, 20, 'Bram');
    state.armies.push(captain);
    state.nextArmyId += 1;
    for (let ticks = 0; ticks < 5 * TICKS_PER_DAY && captain.soldiers === 0; ticks++) step(state, []);
    expect(captain.soldiers).toBeGreaterThan(0);
    const sent = reportsOf(state, 'dispatched').filter((report) => report.army === captain.id);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent[0]).toMatchObject({ owner: RIVAL });
    expect(reportsOf(state, 'recruited').at(-1)).toMatchObject({ army: captain.id, settlement: seat.id, owner: RIVAL });
  });

  it('falls on a weaker army that comes onto his ground, and leaves a stronger one be', () => {
    const weak = createGame(123, { rivals: 1 });
    const prey = standOn(weak, armyOf(weak, PLAYER), armyTile(weak.world, armyOf(weak, RIVAL)));
    prey.soldiers = 6;
    run(weak, 2 * THINK_TICKS);
    expect(armyOf(weak, RIVAL).order).toMatchObject({ kind: 'attack', army: prey.id });

    const strong = createGame(123, { rivals: 1 });
    const host = standOn(strong, armyOf(strong, PLAYER), armyTile(strong.world, armyOf(strong, RIVAL)));
    host.soldiers = 80;
    host.food = 81 * 30;
    for (let tick = 0; tick < 4 * THINK_TICKS; tick++) {
      step(strong, []);
      expect(armyOf(strong, RIVAL).order?.army ?? -1).toBe(-1);
    }
    expect(strong.battles).toEqual([]);
  });

  it('leaves an army alone that keeps off his ground', () => {
    const state = createGame(123, { rivals: 1 });
    const mine = armyOf(state, PLAYER);
    mine.soldiers = 6;
    // Two days at home, far from any place of his: nobody comes for it.
    run(state, 2 * TICKS_PER_DAY);
    expect(state.battles.filter((battle) => battle.army === mine.id)).toEqual([]);
    expect(armyOf(state, RIVAL).order?.army ?? -1).toBe(-1);
  });
});

describe('a game with rivals', () => {
  const play = (state: GameState, until: number): GameState => {
    while (state.tick < until) step(state, []);
    return state;
  };

  it('is the same game for the same seed', () => {
    const a = play(createGame(77, { rivals: 2 }), 3000);
    const b = play(createGame(77, { rivals: 2 }), 3000);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    // And the rivals have been busy in it.
    expect(a.settlements.filter((place) => place.owner >= RIVAL).length).toBeGreaterThan(2);
  });

  it('goes on identically after a save and load', () => {
    const straight = play(createGame(77, { rivals: 2 }), 3000);
    const half = play(createGame(77, { rivals: 2 }), 1430);
    const resumed = play(JSON.parse(JSON.stringify(half)) as GameState, 3000);
    expect(JSON.stringify(resumed)).toBe(JSON.stringify(straight));
  });

  it('against one rival can be won, and can be lost', () => {
    // The computer leads the player too, by the same rules as his rival: on some islands that
    // is enough to win, on others not.
    const results = new Set<string>();
    for (const seed of [19, 1, 12, 7]) {
      // Two islands are enough as the rules stand; the others are there in case they change.
      if (results.size === 2) break;
      const state = createGame(seed, { rivals: 1 });
      while (state.outcome === null && state.tick < 260 * TICKS_PER_DAY) step(state, leaderCommands(state, PLAYER));
      const outcome = state.outcome;
      if (!outcome) continue;
      results.add(outcome.result);
      // Whoever has it holds two thirds of everyone alive, and the other is not yet beaten.
      expect(outcome.how).toBe('power');
      expect(outcome.leader).toBe(outcome.result === 'won' ? PLAYER : RIVAL);
      expect(hasWon(powerOf(state), outcome.leader)).toBe(true);
    }
    expect([...results].sort()).toEqual(['lost', 'won']);
  }, 120_000);
});

describe('a rival and the water', () => {
  /** Which piece of land a settlement lies on. */
  const landAt = (state: GameState, place: Settlement): number => landOf(state.world)[squareOf(state, place)]!;

  it('makes boats for all of an army where there is a shore to win, and then crosses', { timeout: 60_000 }, () => {
    // On this island six settlements lie on the land the rival starts on, three of them build
    // boats, and six more lie across the water.
    const state = createGame(29, { rivals: 1 });
    const home = landAt(state, seatOf(state, RIVAL));
    expect(state.settlements.filter((place) => landAt(state, place) !== home).length).toBeGreaterThan(0);
    let boatsOn = -1;
    let crossing: Report | null = null;
    let heard = 0;
    // Since the people of a place run rather than die, he takes his side of the water with all
    // their people alive, raises an army of sixty there and arms it before the boats: he takes
    // a place across the water on day 244. Before, it was within 110 days.
    for (let day = 1; day <= 260 && crossing === null; day++) {
      for (let tick = 0; tick < TICKS_PER_DAY; tick++) {
        step(state, []);
        // He does not put out before everyone has a boat: nobody of his is left on a shore.
        expect(state.armies.some((army) => army.owner === RIVAL && army.follows >= 0)).toBe(false);
      }
      const army = armyOf(state, RIVAL);
      if (boatsOn < 0 && army.kit.boat && army.soldiers > 0 && army.kit.boats >= army.soldiers) boatsOn = day;
      for (const report of state.reports) {
        if (report.id < heard || report.kind !== 'captured' || report.by !== RIVAL) continue;
        if (landAt(state, state.settlements[report.settlement]!) !== home) crossing = report;
      }
      heard = state.nextReportId;
    }
    // First the boats, then the place across the water.
    expect(boatsOn).toBeGreaterThan(0);
    expect(crossing).not.toBeNull();
    expect(Math.floor(crossing!.tick / TICKS_PER_DAY)).toBeGreaterThanOrEqual(boatsOn - 1);
    const taken = state.settlements[crossing!.settlement]!;
    expect(taken.owner).toBe(RIVAL);
    // And he has taken what there was to take at home before he went.
    expect(state.settlements.filter((place) => place.owner === RIVAL && landAt(state, place) === home).length).toBeGreaterThan(1);
  });

  it('keeps to the land with boats for some of his soldiers only, where the player would put out', () => {
    const state = createGame(29, { rivals: 1 });
    const { world } = state;
    const sea = world.terrain.findIndex((terrain) => terrain === Terrain.Sea);
    const onSea = (army: Army): number => speedFor(world, army)(sea % world.size, Math.floor(sea / world.size));
    const rival = armyOf(state, RIVAL);
    const mine = armyOf(state, PLAYER);
    for (const army of [rival, mine]) {
      army.kit.boat = true;
      army.kit.boats = army.soldiers - 5;
    }
    // The player may leave men on the shore if he likes; a rival does not.
    expect(onSea(mine)).toBeGreaterThan(0);
    expect(onSea(rival)).toBe(0);
    rival.kit.boats = rival.soldiers;
    expect(onSea(rival)).toBeGreaterThan(0);
    // And without a boat of his own no captain puts out, whatever his soldiers have.
    rival.kit.boat = false;
    expect(onSea(rival)).toBe(0);
  });

  it('makes no boats where there is nowhere to go in them', { timeout: 60_000 }, () => {
    // This island is one piece of land, and every place on it that builds boats is his.
    const state = createGame(7, { rivals: 1 });
    expect(new Set(state.settlements.map((place) => landAt(state, place))).size).toBe(1);
    const yards = state.settlements.filter((place) => place.makes === 'boats' && place.owner === NOBODY);
    expect(yards.length).toBeGreaterThan(0);
    for (const yard of yards) {
      yard.owner = RIVAL;
      yard.loyalty = OWNED_LOYALTY;
    }
    for (let day = 0; day < 80; day++) {
      run(state, TICKS_PER_DAY);
      for (const army of state.armies) {
        if (army.owner === RIVAL) expect(army.kit.boat || army.kit.boats > 0).toBe(false);
      }
    }
  });
});
