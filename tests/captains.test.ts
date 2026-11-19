import { describe, expect, it } from 'vitest';
import {
  CARRY_DAYS,
  PLAYER,
  RAIDERS,
  armyTile,
  createArmy,
  isMarching,
  orderMove,
  type Army,
} from '../src/sim/armies';
import { CAPTAIN_FROM } from '../src/sim/captains';
import type { Command } from '../src/sim/commands';
import { MESSENGER_HASTE, leadArmy, messengerFor, messengerTicks } from '../src/sim/messengers';
import { giveAttack } from '../src/sim/orders';
import { Posture } from '../src/sim/posture';
import type { Report } from '../src/sim/reports';
import { createRng } from '../src/sim/rng';
import { NOBODY, type Settlement } from '../src/sim/settlements';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { POINTS_PER_TILE, SEA_LEVEL, Terrain, type World } from '../src/sim/world/world';
import { createWeather } from '../src/sim/weather';
import { noSheep } from '../src/sim/sheep';

/** Enough islands to tell a chance of one in two from one of one in three. */
const ISLANDS = Array.from({ length: 48 }, (_, index) => index + 1);

/** Puts an army on a settlement's square without the march there. */
function standAt(army: Army, settlement: Settlement): Army {
  army.x = army.fromX = army.toX = settlement.x * POINTS_PER_TILE;
  army.y = army.fromY = army.toY = settlement.y * POINTS_PER_TILE;
  army.route = [];
  army.length = 0;
  army.done = 0;
  return army;
}

function assault(army: Army, settlement: Settlement, posture: Posture): Command {
  return { type: 'order', army: army.id, order: 'attack', settlement: settlement.id, posture };
}

/** Fights an attack that has been ordered out to its end. */
function fightOut(state: GameState, army: Army): void {
  for (let ticks = 0; ticks < 20_000 && (army.order !== null || state.battles.length > 0); ticks++) step(state, []);
  expect(state.battles).toEqual([]);
}

/** The biggest settlement that is nobody's, if `fits` allows it; the biggest that does, otherwise. */
function biggestFree(state: GameState, fits: (settlement: Settlement) => boolean): Settlement | null {
  const free = state.settlements.filter((settlement) => settlement.owner === NOBODY && fits(settlement));
  return free.length > 0 ? free.reduce((a, b) => (b.population > a.population ? b : a)) : null;
}

/** Takes people out of a settlement until this many are left. */
function thin(state: GameState, settlement: Settlement, people: number): void {
  while (settlement.population > people) {
    const index = state.villagers.findIndex((villager) => villager.home === settlement.id);
    state.villagers.splice(index, 1);
    settlement.population -= 1;
  }
}

interface Taking {
  state: GameState;
  army: Army;
  place: Settlement;
  people: number;
  /** The armies there are besides the player's own, once the place is taken. */
  captains: Army[];
}

/**
 * A new game in which the player's army, made strong enough for anything, takes a settlement
 * in the given way. Null where the island has no settlement that fits.
 */
function take(
  seed: number,
  posture: Posture,
  fits: (settlement: Settlement) => boolean,
  prepare: (state: GameState, place: Settlement) => void = () => {},
): Taking | null {
  const state = createGame(seed);
  const place = biggestFree(state, fits);
  if (!place) return null;
  prepare(state, place);
  const army = standAt(state.armies[0]!, place);
  army.soldiers = 90;
  const people = place.population;
  step(state, [assault(army, place, posture)]);
  fightOut(state, army);
  expect(place.owner).toBe(PLAYER);
  return { state, army, place, people, captains: state.armies.slice(1) };
}

const isBigger = (settlement: Settlement): boolean => settlement.population >= CAPTAIN_FROM;

// Each of these plays out a fight on dozens of islands, which takes a few seconds on a busy machine.
describe('captains from the settlements taken', { timeout: 60_000 }, () => {
  it('a bigger settlement gives a captain about every second time', () => {
    let asked = 0;
    let given = 0;
    for (const seed of ISLANDS) {
      const taking = take(seed, Posture.Passive, isBigger);
      if (!taking) continue;
      // Taken without killing, the place is as big afterwards as it was.
      expect(taking.place.population).toBe(taking.people);
      expect(taking.place.captainAsked).toBe(true);
      asked += 1;
      given += taking.captains.length;
      expect(taking.captains.length).toBeLessThanOrEqual(1);
    }
    // Most islands have a place that size from the start.
    expect(asked).toBeGreaterThanOrEqual(30);
    expect(given * 100).toBeGreaterThan(asked * 33);
    expect(given * 100).toBeLessThan(asked * 67);
  });

  it('a smaller settlement gives none, however often', () => {
    let taken = 0;
    for (const seed of ISLANDS) {
      const taking = take(seed, Posture.Passive, (settlement) => settlement.population < CAPTAIN_FROM);
      if (!taking) continue;
      taken += 1;
      expect(taking.captains).toEqual([]);
      // Nobody was asked: the place may still have a captain in it when it has grown.
      expect(taking.place.captainAsked).toBe(false);
    }
    expect(taken).toBe(ISLANDS.length);
  });

  it('a place cut down below that size in the taking gives none', () => {
    let taken = 0;
    for (const seed of ISLANDS) {
      // Just big enough before the fight; until they yield, some of its people are killed.
      const taking = take(seed, Posture.Neutral, isBigger, (state, place) => thin(state, place, CAPTAIN_FROM));
      if (!taking) continue;
      taken += 1;
      expect(taking.people).toBe(CAPTAIN_FROM);
      expect(taking.place.population).toBeLessThan(CAPTAIN_FROM);
      expect(taking.captains).toEqual([]);
    }
    expect(taken).toBeGreaterThanOrEqual(30);
  });

  it('the captain comes forward on the square, alone, and is the leader\'s to command', () => {
    const taking = ISLANDS.map((seed) => take(seed, Posture.Passive, isBigger)).find(
      (candidate) => candidate !== null && candidate.captains.length === 1,
    )!;
    const { state, army, place } = taking;
    const captain = taking.captains[0]!;
    expect(captain).toMatchObject({ owner: PLAYER, lead: false, soldiers: 0, food: 20, morale: 100, order: null });
    expect(captain.name).not.toBe('');
    expect(captain.id).toBe(1);
    expect(state.nextArmyId).toBe(2);
    // He is the leader's man; the leader's own army is the one orders are sent from.
    expect(army).toMatchObject({ lead: true, name: '' });
    expect(leadArmy(state, PLAYER)).toBe(army);
    // He stands by the square, on ground of his own.
    const { world } = state;
    const tile = armyTile(world, captain);
    expect(tile).not.toBe(armyTile(world, army));
    const away = Math.max(Math.abs((tile % world.size) - place.x), Math.abs(Math.floor(tile / world.size) - place.y));
    expect(away).toBeLessThanOrEqual(4);
    expect(isMarching(captain)).toBe(false);
    expect(state.reports.at(-1)).toMatchObject({ kind: 'captain', army: captain.id, settlement: place.id });
    expect(state.reports.at(-2)).toMatchObject({ kind: 'captured', settlement: place.id });
  });

  it('a settlement is asked once: taken again, it has nobody more to give', () => {
    let retaken = 0;
    for (const seed of ISLANDS) {
      const taking = take(seed, Posture.Passive, isBigger);
      // Those that gave nobody the first time: asked again, half of them would now.
      if (!taking || taking.captains.length > 0) continue;
      const { state, army, place } = taking;
      // The place throws off its lord, and is taken a second time.
      place.owner = NOBODY;
      place.loyalty = 50;
      standAt(army, place);
      army.morale = 100;
      step(state, [assault(army, place, Posture.Passive)]);
      fightOut(state, army);
      expect(place.owner).toBe(PLAYER);
      expect(place.population).toBeGreaterThanOrEqual(CAPTAIN_FROM);
      expect(state.armies).toEqual([army]);
      retaken += 1;
    }
    expect(retaken).toBeGreaterThanOrEqual(10);
  });

  it('gives each captain a name of his own', () => {
    const state = createGame(3, { captains: 6 });
    const names = state.armies.slice(1).map((army) => army.name);
    expect(names).toHaveLength(6);
    expect(new Set(names).size).toBe(6);
    for (const name of names) expect(name).toMatch(/^[A-Z][a-z]+$/);
  });
});

/** Open level grassland. */
function plain(size: number): World {
  return {
    size,
    heights: new Array<number>((size + 1) * (size + 1)).fill(SEA_LEVEL + 10),
    terrain: new Array<Terrain>(size * size).fill(Terrain.Grass),
  };
}

/** The leader's own army in the west of a field, and a captain of his for each of the tiles given. */
function field(world: World, ...captainsAt: { x: number; y: number }[]): { state: GameState; lead: Army; captains: Army[] } {
  const lead = createArmy(world, 0, PLAYER, 10 * world.size + 3, 20, CARRY_DAYS);
  const captains = captainsAt.map((at, index) =>
    createArmy(world, index + 1, PLAYER, at.y * world.size + at.x, 10, CARRY_DAYS, `Captain${index + 1}`),
  );
  const state: GameState = {
    seed: 0,
    tick: 0,
    rng: createRng(1),
    world,
    settlements: [],
    villagers: [],
    nextVillagerId: 0,
    armies: [lead, ...captains],
    nextArmyId: 1 + captains.length,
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
  return { state, lead, captains };
}

function move(army: Army, x: number, y: number): Command {
  return { type: 'move', army: army.id, x, y };
}

function reportsOf(state: GameState, kind: Report['kind']): Report[] {
  return state.reports.filter((report) => report.kind === kind);
}

/**
 * Whether a messenger took about as long as was foretold: within a few ticks, or a fifth. He
 * cuts corners over open ground that the reckoning goes around.
 */
function isAbout(taken: number, foretold: number): boolean {
  return taken <= foretold + 3 && taken >= foretold - Math.max(3, foretold / 5);
}

/** Runs until an army is on the march, and returns the tick in which it set off. */
function setsOffAt(state: GameState, army: Army, limit = 5000): number {
  while (!isMarching(army) && state.tick < limit) step(state, []);
  expect(isMarching(army)).toBe(true);
  return state.tick;
}

describe('orders to captains', () => {
  it('reach the leader\'s own army at once', () => {
    const { state, lead } = field(plain(40), { x: 20, y: 10 });
    step(state, [move(lead, 3, 20)]);
    expect(isMarching(lead)).toBe(true);
    expect(state.messengers).toEqual([]);
    expect(state.reports).toEqual([]);
  });

  it('are carried to any other captain by a messenger, and take effect when he arrives', () => {
    const { state, lead, captains } = field(plain(40), { x: 20, y: 10 });
    const captain = captains[0]!;
    const expected = messengerTicks(state, lead, captain)!;
    step(state, [move(captain, 20, 30)]);
    // Nothing has reached the captain yet.
    expect(isMarching(captain)).toBe(false);
    expect(captain.route).toEqual([]);
    expect(state.messengers).toHaveLength(1);
    const messenger = state.messengers[0]!;
    expect(messenger).toMatchObject({ id: 0, owner: PLAYER, to: captain.id, sent: 0, command: move(captain, 20, 30) });
    expect(messengerFor(state, captain.id)).toBe(messenger);
    expect(messengerFor(state, lead.id)).toBeNull();
    expect(state.reports.at(-1)).toMatchObject({ kind: 'dispatched', army: captain.id, amount: expected });
    // The messenger set out from where the leader stands.
    expect(armyTile(state.world, messenger)).toBe(armyTile(state.world, lead));

    const setOff = setsOffAt(state, captain);
    expect(state.messengers).toEqual([]);
    const delivered = reportsOf(state, 'delivered');
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({ army: captain.id });
    // It took about as long as was foretold, and the captain set off in the tick it arrived.
    expect(isAbout(delivered[0]!.amount, expected)).toBe(true);
    expect(setOff).toBe(delivered[0]!.tick + 1);
    while (isMarching(captain)) step(state, []);
    expect(armyTile(state.world, captain)).toBe(30 * state.world.size + 20);
  });

  it('a distant captain acts later than a near one for the same order', () => {
    const { state, captains } = field(plain(60), { x: 12, y: 10 }, { x: 45, y: 10 });
    const [near, far] = captains as [Army, Army];
    step(state, [move(near, 12, 30), move(far, 45, 30)]);
    expect(state.messengers).toHaveLength(2);
    const nearAt = setsOffAt(state, near);
    expect(isMarching(far)).toBe(false);
    const farAt = setsOffAt(state, far);
    expect(nearAt).toBeGreaterThan(5);
    expect(farAt).toBeGreaterThan(nearAt * 3);
  });

  it.each([1, 2, 3, 123])('seed %i: the same holds on an island, over hill and wood', (seed) => {
    const state = createGame(seed, { captains: 2 });
    expect(state.armies).toHaveLength(3);
    const [lead, near, far] = state.armies as [Army, Army, Army];
    const nearTicks = messengerTicks(state, lead, near)!;
    const farTicks = messengerTicks(state, lead, far)!;
    expect(farTicks).toBeGreaterThan(nearTicks);
    const home = state.settlements.find((settlement) => settlement.owner === PLAYER)!;
    step(state, [move(near, home.x, home.y), move(far, home.x, home.y)]);
    const nearAt = setsOffAt(state, near);
    expect(isMarching(far)).toBe(false);
    const farAt = setsOffAt(state, far);
    expect(farAt).toBeGreaterThan(nearAt);
    expect(isAbout(nearAt, nearTicks)).toBe(true);
    expect(isAbout(farAt, farTicks)).toBe(true);
  });

  it('a messenger covers ground three times as fast as an army', () => {
    const { state, lead, captains } = field(plain(60), { x: 43, y: 10 });
    const captain = captains[0]!;
    // Forty tiles apart; the messenger hands the order over one tile short of the captain.
    step(state, [move(captain, 43, 30)]);
    setsOffAt(state, captain);
    const taken = reportsOf(state, 'delivered')[0]!.amount;
    // An army covers eight hundredths of a tile in a tick on grass.
    const armyTicks = (39 * POINTS_PER_TILE) / 8;
    expect(MESSENGER_HASTE).toBe(3);
    expect(Math.abs(taken - armyTicks / MESSENGER_HASTE)).toBeLessThanOrEqual(3);
    expect(lead.x).toBe(3 * POINTS_PER_TILE);
  });

  it('a messenger sets out from where the leader is, wherever that has got to', () => {
    const { state, lead, captains } = field(plain(60), { x: 45, y: 10 });
    const captain = captains[0]!;
    const fromAfar = messengerTicks(state, lead, captain)!;
    // The leader marches most of the way over first.
    step(state, [move(lead, 40, 10)]);
    while (isMarching(lead)) step(state, []);
    const fromNear = messengerTicks(state, lead, captain)!;
    expect(fromNear * 5).toBeLessThan(fromAfar);
    const sent = state.tick;
    step(state, [move(captain, 45, 30)]);
    expect(setsOffAt(state, captain) - sent).toBeLessThanOrEqual(fromNear + 3);
  });

  it('a captain beside the leader has his order in the same tick', () => {
    const { state, lead, captains } = field(plain(40), { x: 4, y: 10 });
    const captain = captains[0]!;
    expect(messengerTicks(state, lead, captain)).toBe(0);
    step(state, [move(captain, 4, 30)]);
    expect(isMarching(captain)).toBe(true);
    expect(state.messengers).toEqual([]);
    expect(state.reports.map((report) => report.kind)).toEqual(['dispatched', 'delivered']);
  });

  it('a messenger follows a captain who has marched on, and catches him', () => {
    const { state, captains } = field(plain(60), { x: 20, y: 10 });
    const captain = captains[0]!;
    // The captain is already on his way east when the order is sent after him.
    expect(orderMove(state, captain, 55, 10)).toBe(true);
    step(state, [{ type: 'posture', army: captain.id, posture: Posture.Aggressive }]);
    const stood = armyTile(state.world, captain);
    while (state.messengers.length > 0 && state.tick < 5000) step(state, []);
    expect(reportsOf(state, 'delivered')).toHaveLength(1);
    expect(captain.posture).toBe(Posture.Aggressive);
    // He was caught on the march, well past where he stood when the messenger set out.
    expect(isMarching(captain)).toBe(true);
    expect((armyTile(state.world, captain) % state.world.size) - (stood % state.world.size)).toBeGreaterThan(3);
  });

  it('orders arrive in the order they were given, and the later one stands', () => {
    const { state, captains } = field(plain(60), { x: 30, y: 10 });
    const captain = captains[0]!;
    step(state, [move(captain, 30, 40)]);
    step(state, [move(captain, 30, 2)]);
    expect(state.messengers).toHaveLength(2);
    while (state.messengers.length > 0) step(state, []);
    while (isMarching(captain)) step(state, []);
    expect(armyTile(state.world, captain)).toBe(2 * state.world.size + 30);
  });

  it('a change of posture reaches a captain in a fight only when the messenger does', () => {
    const world = plain(60);
    const { state, captains } = field(world, { x: 40, y: 10 });
    const captain = captains[0]!;
    captain.soldiers = 30;
    const foe = createArmy(world, 9, RAIDERS, 10 * world.size + 42, 20, CARRY_DAYS);
    state.armies.push(foe);
    // The captain is set on the enemy beside him, to fight without mercy.
    expect(giveAttack(state, captain, foe.id, Posture.Aggressive)).toBe(true);
    while (state.battles.length === 0) step(state, []);
    const sent = state.tick;
    step(state, [{ type: 'posture', army: captain.id, posture: Posture.Passive }]);
    expect(state.battles[0]!.posture).toBe(Posture.Aggressive);
    const killedBy = (): number => state.battles[0]?.defendersLost ?? 20;
    while (state.messengers.length > 0) {
      expect(state.battles[0]?.posture ?? Posture.Aggressive).toBe(Posture.Aggressive);
      step(state, []);
    }
    // A messenger takes a while over thirty-seven tiles, and the killing went on meanwhile.
    expect(state.tick - sent).toBeGreaterThan(30);
    expect(killedBy()).toBeGreaterThan(0);
    if (state.battles.length > 0) expect(state.battles[0]!.posture).toBe(Posture.Passive);
    expect(captain.posture).toBe(Posture.Passive);
  });

  it('a messenger whose captain is gone gives up', () => {
    const { state, captains } = field(plain(60), { x: 40, y: 10 });
    const captain = captains[0]!;
    step(state, [move(captain, 40, 30)]);
    expect(state.messengers).toHaveLength(1);
    state.armies.splice(state.armies.indexOf(captain), 1);
    step(state, []);
    expect(state.messengers).toEqual([]);
    expect(reportsOf(state, 'delivered')).toEqual([]);
  });

  it('says so when there is no way to the captain, and sends nobody', () => {
    // A wall of rock from edge to edge. Water would not do: a messenger has a boat.
    const parted = plain(40);
    for (let y = 0; y < parted.size; y++) parted.terrain[y * parted.size + 12] = Terrain.Rock;
    const { state, lead, captains } = field(parted, { x: 20, y: 10 });
    const captain = captains[0]!;
    expect(messengerTicks(state, lead, captain)).toBeNull();
    step(state, [move(captain, 20, 30)]);
    expect(state.messengers).toEqual([]);
    expect(isMarching(captain)).toBe(false);
    expect(state.reports.at(-1)).toMatchObject({ kind: 'undelivered', army: captain.id });
  });

  it('sends nobody with an order that says nothing', () => {
    const { state, captains } = field(plain(40), { x: 20, y: 10 });
    const captain = captains[0]!;
    step(state, [
      { type: 'order', army: captain.id, order: 'dance' as never, settlement: 0, posture: Posture.Neutral },
      { type: 'posture', army: captain.id, posture: 7 as never },
      { type: 'move', army: 55, x: 1, y: 1 },
    ]);
    expect(state.messengers).toEqual([]);
    expect(state.reports).toEqual([]);
  });

  it('a leader with no army of his own left is obeyed at once', () => {
    const { state, lead, captains } = field(plain(40), { x: 20, y: 10 });
    const captain = captains[0]!;
    state.armies.splice(state.armies.indexOf(lead), 1);
    expect(leadArmy(state, PLAYER)).toBeNull();
    step(state, [move(captain, 20, 30)]);
    expect(isMarching(captain)).toBe(true);
    expect(state.messengers).toEqual([]);
  });

  it('goes on identically after a save and load while a messenger is on his way', () => {
    const run = (state: GameState, until: number): GameState => {
      while (state.tick < until) step(state, []);
      return state;
    };
    const state = createGame(2, { captains: 2 });
    const [, near, far] = state.armies as [Army, Army, Army];
    const home = state.settlements.find((settlement) => settlement.owner === PLAYER)!;
    step(state, [
      { type: 'order', army: far.id, order: 'gather', settlement: home.id, posture: Posture.Neutral },
      move(near, home.x, home.y),
    ]);
    run(state, 8);
    expect(state.messengers.length).toBeGreaterThan(0);
    const copy = JSON.parse(JSON.stringify(state)) as GameState;
    expect(JSON.stringify(run(copy, 3000))).toBe(JSON.stringify(run(state, 3000)));
    expect(state.messengers).toEqual([]);
  });
});

describe('a game started with captains', () => {
  it.each([1, 2, 3, 123])('seed %i: has the same island, and captains camped further and further off', (seed) => {
    const plainGame = createGame(seed);
    const state = createGame(seed, { captains: 3 });
    expect(state.armies).toHaveLength(4);
    expect(state.nextArmyId).toBe(4);
    expect(JSON.stringify(state.world)).toBe(JSON.stringify(plainGame.world));
    expect(JSON.stringify(state.settlements)).toBe(JSON.stringify(plainGame.settlements));
    expect(JSON.stringify(state.villagers)).toBe(JSON.stringify(plainGame.villagers));
    expect(JSON.stringify(state.armies[0])).toBe(JSON.stringify(plainGame.armies[0]));
    expect(state.rng).toEqual(plainGame.rng);

    const [lead, ...captains] = state.armies as [Army, ...Army[]];
    const { world } = state;
    const apart = (army: Army): number => {
      const a = armyTile(world, lead);
      const b = armyTile(world, army);
      return Math.max(Math.abs((a % world.size) - (b % world.size)), Math.abs(Math.floor(a / world.size) - Math.floor(b / world.size)));
    };
    let last = 0;
    for (const captain of captains) {
      expect(captain).toMatchObject({ owner: PLAYER, lead: false, soldiers: 12, morale: 100 });
      expect(captain.name).not.toBe('');
      expect(apart(captain)).toBeGreaterThan(last);
      last = apart(captain);
      expect(messengerTicks(state, lead, captain)).not.toBeNull();
    }
  });

  it('has none unless asked for', () => {
    expect(createGame(1).armies).toHaveLength(1);
    expect(createGame(1, { captains: 0 }).armies).toHaveLength(1);
    expect(createGame(1).messengers).toEqual([]);
  });

  it('can have raiders as well', () => {
    const state = createGame(123, { raiders: 10, captains: 1 });
    expect(state.armies.map((army) => army.owner)).toEqual([PLAYER, RAIDERS, PLAYER]);
    expect(state.armies.map((army) => army.lead)).toEqual([true, true, false]);
    const tiles = state.armies.map((army) => armyTile(state.world, army));
    expect(new Set(tiles).size).toBe(3);
  });
});
