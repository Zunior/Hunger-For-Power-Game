import { describe, expect, it } from 'vitest';
import { PLAYER, armyTile, carryLimit, isMarching, type Army } from '../src/sim/armies';
import { TICKS_PER_DAY } from '../src/sim/calendar';
import { HOSTILE_BELOW, loyaltyCost, moodOf } from '../src/sim/loyalty';
import { foresee, type OrderKind } from '../src/sim/orders';
import { Posture, shareOf } from '../src/sim/posture';
import {
  INDEPENDENT_LOYALTY,
  NOBODY,
  OWNED_LOYALTY,
  REGROW_DAYS,
  SiteKind,
  ableAdults,
  countFields,
  isField,
  stripFields,
  type Settlement,
} from '../src/sim/settlements';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { countJobs } from '../src/sim/villagers';
import { POINTS_PER_TILE } from '../src/sim/world/world';

const SEEDS = [1, 2, 3, 123];
const POSTURES = [Posture.Passive, Posture.Neutral, Posture.Aggressive] as const;

function days(state: GameState, count: number): void {
  for (let tick = 0; tick < count * TICKS_PER_DAY; tick++) step(state, []);
}

function homeOf(state: GameState): Settlement {
  return state.settlements.find((settlement) => settlement.owner === PLAYER)!;
}

function strangerTo(state: GameState): Settlement {
  return state.settlements.find((settlement) => settlement.owner === NOBODY)!;
}

/** Puts the player's army on a settlement's square without the march there. */
function standAt(state: GameState, settlement: Settlement): Army {
  const army = state.armies[0]!;
  army.x = army.fromX = army.toX = settlement.x * POINTS_PER_TILE;
  army.y = army.fromY = army.toY = settlement.y * POINTS_PER_TILE;
  army.route = [];
  army.length = 0;
  army.done = 0;
  return army;
}

/** Gives an order; an army already standing on the square carries it out in the same tick. */
function order(state: GameState, kind: OrderKind, settlement: Settlement, posture: Posture): void {
  step(state, [{ type: 'order', army: state.armies[0]!.id, order: kind, settlement: settlement.id, posture }]);
}

function lastReport(state: GameState): { kind: string; amount: number; fields: number; settlement: number } {
  return state.reports.at(-1)!;
}

/**
 * A game some weeks in, by when the farms around the player's settlement have become fields.
 * The army, which has gone hungry in the meantime, is put back to its full strength.
 */
function gameWithFields(): GameState {
  for (const seed of SEEDS) {
    const state = createGame(seed);
    days(state, 45);
    const army = state.armies[0]!;
    army.soldiers = 20;
    army.morale = 100;
    if (countFields(homeOf(state), state.tick).all >= 4) return state;
  }
  throw new Error('no seed gives the home settlement four fields');
}

describe('a new game', () => {
  it.each(SEEDS)('seed %i: the settlement the army comes from is the player\'s, the rest are independent', (seed) => {
    const state = createGame(seed);
    const owned = state.settlements.filter((settlement) => settlement.owner === PLAYER);
    expect(owned).toHaveLength(1);
    const home = owned[0]!;
    expect(home.loyalty).toBe(OWNED_LOYALTY);
    expect(home.sites.some((site) => site.path.at(-1) === armyTile(state.world, state.armies[0]!))).toBe(true);
    for (const settlement of state.settlements) {
      expect(settlement.garrison).toBe(0);
      expect(settlement.sites.every((site) => site.bare === 0)).toBe(true);
      if (settlement === home) continue;
      expect(settlement.owner).toBe(NOBODY);
      expect(settlement.loyalty).toBe(INDEPENDENT_LOYALTY);
    }
    expect(state.armies[0]!.posture).toBe(Posture.Neutral);
    expect(state.armies[0]!.order).toBeNull();
    expect(state.reports).toEqual([]);
  });
});

describe('the cost in loyalty', () => {
  it('rises faster than the share taken', () => {
    expect(loyaltyCost(0, 100)).toBe(0);
    expect(loyaltyCost(1, 100)).toBe(1);
    expect(loyaltyCost(25, 100)).toBe(3);
    expect(loyaltyCost(50, 100)).toBe(10);
    expect(loyaltyCost(75, 100)).toBe(20);
    expect(loyaltyCost(100, 100)).toBe(30);
    expect(loyaltyCost(500, 100)).toBe(30);
    expect(loyaltyCost(5, 0)).toBe(0);
  });

  it('has a word for every loyalty', () => {
    expect([0, 19, 20, 39, 40, 59, 60, 79, 80, 100].map(moodOf)).toEqual([
      'hostile', 'hostile', 'resentful', 'resentful', 'wary', 'wary', 'content', 'content', 'loyal', 'loyal',
    ]);
  });
});

describe('gathering food', () => {
  it('takes a quarter, half or all of the store by posture, and costs loyalty to match', () => {
    const taken = [250, 500, 1000];
    const cost = [3, 10, 30];
    POSTURES.forEach((posture, index) => {
      const state = createGame(123);
      const home = homeOf(state);
      const army = standAt(state, home);
      home.food = 1000;
      army.food = 0;
      expect(foresee(state, army, home, 'gather', posture)).toEqual({
        verdict: 'ok',
        amount: taken[index],
        loyalty: cost[index],
        fields: 0,
      });
      order(state, 'gather', home, posture);
      expect(army.food).toBe(taken[index]);
      expect(home.food).toBe(1000 - taken[index]!);
      expect(home.loyalty).toBe(OWNED_LOYALTY - cost[index]!);
      expect(army.order).toBeNull();
      expect(army.posture).toBe(posture);
      expect(lastReport(state)).toMatchObject({ kind: 'gathered', amount: taken[index], settlement: home.id });
    });
  });

  it('takes no more than the army can carry, and is resented no more than that', () => {
    const state = createGame(123);
    const home = homeOf(state);
    const army = standAt(state, home);
    home.food = 10_000;
    army.food = carryLimit(army) - 100;
    order(state, 'gather', home, Posture.Aggressive);
    expect(army.food).toBe(carryLimit(army));
    expect(home.food).toBe(9_900);
    expect(home.loyalty).toBe(OWNED_LOYALTY - 1);
    order(state, 'gather', home, Posture.Aggressive);
    expect(lastReport(state)).toMatchObject({ kind: 'gathered', amount: 0, fields: 0 });
    expect(home.loyalty).toBe(OWNED_LOYALTY - 1);
  });

  it('counts the last scraps of an empty store as a small loss', () => {
    const state = gameWithFields();
    const home = homeOf(state);
    const army = standAt(state, home);
    const fields = countFields(home, state.tick).all;
    home.loyalty = OWNED_LOYALTY;
    home.food = home.population;
    army.food = 0;
    order(state, 'gather', home, Posture.Aggressive);
    // One day of food is a tenth of what a lean store holds: a tenth of the cost and the fields.
    expect(army.food).toBe(home.population);
    expect(home.food).toBe(0);
    expect(home.loyalty).toBe(OWNED_LOYALTY - 2);
    expect(lastReport(state).fields).toBe(Math.ceil(fields / 10));
  });

  it('strips the nearest fields, as large a share of them as of the food', () => {
    const fieldsStripped: number[] = [];
    for (const posture of POSTURES) {
      const state = gameWithFields();
      const home = homeOf(state);
      const army = standAt(state, home);
      const fields = home.sites.filter((site) => isField(site, state.tick));
      home.food = 1000;
      army.food = 0;
      order(state, 'gather', home, posture);
      const expected = Math.ceil((fields.length * shareOf(1000, posture)) / 1000);
      expect(lastReport(state).fields).toBe(expected);
      // Sites are listed nearest first, so the stripped ones are the first of the fields.
      fields.forEach((site, index) => expect(site.bare).toBe(index < expected ? REGROW_DAYS : 0));
      expect(countFields(home, state.tick)).toEqual({ all: fields.length, standing: fields.length - expected });
      // Only fields are stripped: fishing spots, pastures and unworked land are left as they were.
      for (const site of home.sites) if (!isField(site, state.tick)) expect(site.bare).toBe(0);
      fieldsStripped.push(expected);
    }
    expect(fieldsStripped[0]!).toBeLessThan(fieldsStripped[1]!);
    expect(fieldsStripped[1]!).toBeLessThan(fieldsStripped[2]!);
  });

  it('leaves stripped fields unworked until the crop has grown back', () => {
    const state = gameWithFields();
    const home = homeOf(state);
    // Every field stripped, but the store well filled: nobody has to go hungry meanwhile.
    home.food = home.population * 100;
    stripFields(home, state.tick, 99);
    const stripped = home.sites.filter((site) => site.bare > 0);
    expect(stripped.length).toBeGreaterThanOrEqual(4);

    // Anyone already out there finishes the day's walk; after that nobody goes near them,
    // and nobody ploughs up new land in their place.
    const fields = countFields(home, state.tick).all;
    days(state, 3);
    let workedBare = 0;
    let farming = 0;
    for (let tick = 0; tick < TICKS_PER_DAY * (REGROW_DAYS - 4); tick++) {
      step(state, []);
      for (const site of stripped) if (site.bare > 0 && site.worker !== -1) workedBare += 1;
      if (tick % TICKS_PER_DAY === 0) farming += countJobs(state, home).byKind[SiteKind.Farm];
    }
    expect(workedBare).toBe(0);
    expect(farming).toBe(0);
    expect(countFields(home, state.tick).all).toBe(fields);
    expect(stripped.every((site) => site.bare === 1)).toBe(true);
    days(state, 1);
    expect(stripped.every((site) => site.bare === 0)).toBe(true);
    days(state, 3);
    expect(countJobs(state, home).byKind[SiteKind.Farm]).toBeGreaterThan(0);
  });

  it('drives hungry people to plough new land while their fields are bare', () => {
    const state = gameWithFields();
    const home = homeOf(state);
    const farms = home.sites.filter((site) => site.kind === SiteKind.Farm).length;
    const fields = countFields(home, state.tick).all;
    // This needs a settlement with farmland it has not worked yet.
    expect(farms).toBeGreaterThan(fields);
    home.food = 0;
    stripFields(home, state.tick, 99);
    days(state, 5);
    expect(countFields(home, state.tick).all).toBeGreaterThan(fields);
    expect(home.population).toBeGreaterThan(0);
  });

  it('grows nothing back in winter', () => {
    const state = gameWithFields();
    const home = homeOf(state);
    days(state, 50);
    // Day 95: the fifth day of winter.
    const stripped = stripFields(home, state.tick, 99);
    expect(stripped).toBeGreaterThanOrEqual(4);
    const bare = home.sites.filter((site) => site.bare > 0);
    days(state, 20);
    expect(bare.every((site) => site.bare === REGROW_DAYS)).toBe(true);
    // Spring comes on day 120; by the end of day 125 the fields have had six days of growth.
    days(state, 10);
    expect(bare.every((site) => site.bare === REGROW_DAYS - 6)).toBe(true);
  }, 30_000);

  it('is put up with by an independent settlement until it turns hostile', () => {
    const state = createGame(123);
    const village = strangerTo(state);
    const army = standAt(state, village);
    village.food = 1000;
    army.food = 0;
    order(state, 'gather', village, Posture.Neutral);
    expect(army.food).toBe(500);
    expect(village.loyalty).toBe(INDEPENDENT_LOYALTY - 10);
    expect(village.owner).toBe(NOBODY);

    village.loyalty = HOSTILE_BELOW - 1;
    expect(foresee(state, army, village, 'gather', Posture.Passive).verdict).toBe('refused');
    order(state, 'gather', village, Posture.Passive);
    expect(army.food).toBe(500);
    expect(village.food).toBe(500);
    expect(lastReport(state)).toMatchObject({ kind: 'refused', settlement: village.id });
  });

  it('is never refused by a settlement of the player\'s own', () => {
    const state = createGame(123);
    const home = homeOf(state);
    const army = standAt(state, home);
    home.food = 1000;
    home.loyalty = 5;
    army.food = 0;
    order(state, 'gather', home, Posture.Passive);
    expect(army.food).toBe(250);
    expect(home.loyalty).toBe(2);
  });
});

describe('recruiting', () => {
  it('takes a quarter, half or all of the able adults by posture', () => {
    const joined: number[] = [];
    for (const posture of POSTURES) {
      const state = createGame(123);
      const home = homeOf(state);
      const army = standAt(state, home);
      const people = home.population;
      const able = ableAdults(home);
      const soldiers = army.soldiers;
      expect(able).toBe(Math.floor(people / 2));
      order(state, 'recruit', home, posture);
      const count = shareOf(able, posture);
      expect(army.soldiers).toBe(soldiers + count);
      expect(home.population).toBe(people - count);
      expect(state.villagers.filter((villager) => villager.home === home.id)).toHaveLength(people - count);
      expect(home.loyalty).toBe(OWNED_LOYALTY - loyaltyCost(count, able));
      expect(lastReport(state)).toMatchObject({ kind: 'recruited', amount: count });
      // Nobody who left for the army still holds a place to work.
      const living = new Set(state.villagers.map((villager) => villager.id));
      for (const site of home.sites) if (site.worker !== -1) expect(living.has(site.worker)).toBe(true);
      joined.push(count);
    }
    expect(joined[0]!).toBeGreaterThan(0);
    expect(joined[0]!).toBeLessThan(joined[1]!);
    expect(joined[1]!).toBeLessThan(joined[2]!);
  });

  it.each(['recruit', 'supply', 'garrison', 'recall'] as const)(
    'an order to %s is only carried out in a settlement of the player\'s own',
    (kind) => {
      const state = createGame(123);
      const village = strangerTo(state);
      const army = standAt(state, village);
      village.garrison = 4;
      const before = JSON.stringify([army, village, state.villagers.length]);
      expect(foresee(state, army, village, kind, Posture.Aggressive).verdict).toBe('notYours');
      order(state, kind, village, Posture.Aggressive);
      expect(lastReport(state)).toMatchObject({ kind: 'notYours', settlement: village.id });
      army.posture = Posture.Neutral;
      expect(JSON.stringify([army, village, state.villagers.length])).toBe(before.replace('"posture":2', '"posture":1'));
    },
  );
});

describe('a garrison', () => {
  it('stays behind with its rations, and comes back when called', () => {
    const state = createGame(123);
    const home = homeOf(state);
    const army = standAt(state, home);
    const store = home.food;
    expect(army.soldiers).toBe(20);
    expect(army.food).toBe(630);
    order(state, 'garrison', home, Posture.Neutral);
    expect(army.soldiers).toBe(10);
    expect(home.garrison).toBe(10);
    // Ten of twenty-one mouths take ten twenty-firsts of the food with them.
    expect(army.food).toBe(330);
    expect(home.food).toBe(store + 300);
    expect(home.loyalty).toBe(OWNED_LOYALTY);

    order(state, 'recall', home, Posture.Passive);
    expect(home.garrison).toBe(7);
    expect(army.soldiers).toBe(13);
    order(state, 'recall', home, Posture.Aggressive);
    expect(home.garrison).toBe(0);
    expect(army.soldiers).toBe(20);
    expect(army.food).toBe(330);
  });

  it('eats from the settlement\'s store', () => {
    const state = createGame(123);
    const home = homeOf(state);
    // Nobody has left home yet, so the places to work can simply be taken away.
    home.sites = [];
    home.food = 1000;
    home.garrison = 10;
    days(state, 1);
    expect(home.food).toBe(1000 - home.population - 10);
  });

  it('melts away when the store is empty', () => {
    const state = createGame(123);
    const home = homeOf(state);
    home.sites = [];
    home.food = 0;
    home.garrison = 25;
    days(state, 1);
    expect(home.garrison).toBe(22);
  });

  it('supplies the store from the army\'s packs', () => {
    const state = createGame(123);
    const home = homeOf(state);
    const army = standAt(state, home);
    home.food = 100;
    order(state, 'supply', home, Posture.Passive);
    expect(army.food).toBe(630 - 158);
    expect(home.food).toBe(258);
    expect(home.loyalty).toBe(OWNED_LOYALTY);
    expect(lastReport(state)).toMatchObject({ kind: 'supplied', amount: 158 });
  });
});

describe('loyalty over time', () => {
  it('mends by one a day while people eat: fully for a lord, half-way for a passing army', () => {
    const state = createGame(123);
    const home = homeOf(state);
    const village = strangerTo(state);
    village.loyalty = 30;
    days(state, 5);
    expect(home.loyalty).toBe(OWNED_LOYALTY + 5);
    expect(village.loyalty).toBe(35);
    home.loyalty = 99;
    village.loyalty = INDEPENDENT_LOYALTY - 1;
    days(state, 4);
    expect(home.loyalty).toBe(100);
    expect(village.loyalty).toBe(INDEPENDENT_LOYALTY);
  });

  it('falls by five on every day people go hungry', () => {
    const state = createGame(123);
    const home = homeOf(state);
    home.sites = [];
    home.food = 0;
    days(state, 3);
    expect(home.loyalty).toBe(OWNED_LOYALTY - 15);
  });

  it('does not cost him the place when there is none left and nobody holds it', () => {
    const state = createGame(123);
    const home = homeOf(state);
    const army = standAt(state, home);
    home.loyalty = 25;
    home.food = 1000;
    army.food = 0;
    order(state, 'gather', home, Posture.Aggressive);
    expect(home.loyalty).toBe(0);
    expect(home.garrison).toBe(0);
    // Hostile, and with nobody to hold it down, it is his all the same: day after day.
    days(state, 12);
    expect(home.owner).toBe(PLAYER);
    expect(state.reports.some((report) => report.kind === 'revolt')).toBe(false);
    // It is still his to give orders in.
    expect(foresee(state, army, home, 'recruit', Posture.Passive).verdict).not.toBe('notYours');
    // With enough to eat, the anger wears off in time.
    home.food = 100_000;
    days(state, HOSTILE_BELOW);
    expect(home.loyalty).toBeGreaterThanOrEqual(HOSTILE_BELOW);
    expect(home.owner).toBe(PLAYER);
  });

  it('is held down by a garrison, whose soldiers slip away while the place is hostile', () => {
    const state = createGame(123);
    const home = homeOf(state);
    home.loyalty = 0;
    home.garrison = 10;
    home.food = 100_000;
    days(state, 1);
    expect(home.owner).toBe(PLAYER);
    expect(home.garrison).toBe(8);
    expect(home.loyalty).toBe(1);
    expect(state.reports.map((report) => report.kind)).toEqual(['deserted']);
    days(state, 1);
    expect(home.garrison).toBe(6);
    // Once the people are merely resentful, the soldiers stay.
    home.loyalty = HOSTILE_BELOW;
    days(state, 3);
    expect(home.garrison).toBe(6);
    expect(home.owner).toBe(PLAYER);
  });

  it('is his still when the last soldier has gone from a starving settlement', () => {
    const state = createGame(123);
    const home = homeOf(state);
    home.sites = [];
    home.food = 0;
    home.loyalty = 0;
    home.garrison = 3;
    // The soldiers slip away, one after another; the place has no other lord for it.
    for (let waited = 0; waited < 20; waited++) {
      days(state, 1);
      expect(home.owner).toBe(PLAYER);
    }
    expect(home.garrison).toBe(0);
    expect(home.loyalty).toBe(0);
    expect(state.reports.some((report) => report.kind === 'revolt')).toBe(false);
  });
});

describe('an order on the march', () => {
  it.each(SEEDS)('seed %i: is carried out on arrival and not before', (seed) => {
    const state = createGame(seed);
    const home = homeOf(state);
    const army = state.armies[0]!;
    const start = army.food;
    step(state, [{ type: 'order', army: army.id, order: 'gather', settlement: home.id, posture: Posture.Passive }]);
    expect(isMarching(army)).toBe(true);
    expect(army.order).toEqual({ kind: 'gather', settlement: home.id, army: -1, goal: -1, posture: Posture.Passive });
    expect(army.food).toBe(start);
    let ticks = 0;
    while (army.order && ticks < 5000) {
      step(state, []);
      ticks += 1;
    }
    expect(isMarching(army)).toBe(false);
    expect(armyTile(state.world, army)).toBe(home.y * state.world.size + home.x);
    expect(lastReport(state)).toMatchObject({ kind: 'gathered', settlement: home.id });
    expect(lastReport(state).amount).toBeGreaterThan(0);
  });

  it('is forgotten when the army is sent somewhere else', () => {
    const state = createGame(123);
    const home = homeOf(state);
    const army = state.armies[0]!;
    const start = armyTile(state.world, army);
    step(state, [{ type: 'order', army: army.id, order: 'recruit', settlement: home.id, posture: Posture.Aggressive }]);
    for (let tick = 0; tick < 20; tick++) step(state, []);
    step(state, [{ type: 'move', army: army.id, x: start % state.world.size, y: Math.floor(start / state.world.size) }]);
    expect(army.order).toBeNull();
    for (let tick = 0; tick < 1000; tick++) step(state, []);
    expect(army.soldiers).toBe(20);
    expect(state.reports).toEqual([]);
    // The posture it was given with is still the one the army remembers.
    expect(army.posture).toBe(Posture.Aggressive);
  });

  it('changes posture on its own when told to', () => {
    const state = createGame(123);
    const army = state.armies[0]!;
    step(state, [{ type: 'posture', army: army.id, posture: Posture.Passive }]);
    expect(army.posture).toBe(Posture.Passive);
    expect(isMarching(army)).toBe(false);
  });

  it('ignores an order for a settlement that does not exist', () => {
    const state = createGame(123);
    const army = state.armies[0]!;
    const before = JSON.stringify(army);
    step(state, [{ type: 'order', army: army.id, order: 'gather', settlement: 999, posture: Posture.Neutral }]);
    expect(JSON.stringify(army)).toBe(before);
  });
});

describe('the three postures on one settlement', () => {
  it('give three different results in food, people, fields and loyalty', () => {
    const results = POSTURES.map((posture) => {
      const state = gameWithFields();
      const home = homeOf(state);
      const army = standAt(state, home);
      home.loyalty = OWNED_LOYALTY;
      home.food = 1000;
      army.food = 0;
      order(state, 'gather', home, posture);
      order(state, 'recruit', home, posture);
      return {
        packs: army.food,
        soldiers: army.soldiers,
        store: home.food,
        people: home.population,
        standing: countFields(home, state.tick).standing,
        loyalty: home.loyalty,
      };
    });
    for (const measure of ['packs', 'soldiers', 'store', 'people', 'standing', 'loyalty'] as const) {
      expect(new Set(results.map((result) => result[measure])).size, measure).toBe(3);
    }
    // Harder postures bring more into the army and leave the settlement worse off.
    expect(results[0]!.packs).toBeLessThan(results[2]!.packs);
    expect(results[0]!.soldiers).toBeLessThan(results[2]!.soldiers);
    expect(results[0]!.loyalty).toBeGreaterThan(results[2]!.loyalty);
    expect(results[0]!.standing).toBeGreaterThan(results[2]!.standing);
  });
});
