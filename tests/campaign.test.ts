import { describe, expect, it } from 'vitest';
import { FIRST_RIVAL, PLAYER, STARTING_SOLDIERS, armyTile, createArmy, landOf, removeArmy } from '../src/sim/armies';
import { TICKS_PER_DAY } from '../src/sim/calendar';
import {
  ISLANDS,
  NO_PROGRESS,
  createIsland,
  isOpen,
  islandPlan,
  keptAfter,
  progressAfter,
  type Progress,
} from '../src/sim/campaign';
import { CAPTAIN_FROM, raiseCaptain, type Veteran } from '../src/sim/captains';
import { updateLeadersDaily } from '../src/sim/power';
import { THINK_TICKS, leaderCommands } from '../src/sim/rivals';
import { fromSave, toSave } from '../src/sim/save';
import { NOBODY } from '../src/sim/settlements';
import { WORLD_SIZE, createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { Sky } from '../src/sim/weather';
import { Terrain } from '../src/sim/world/world';
import { openGame, startFromAddress } from '../src/start';
import { createCampaign } from '../src/storage/campaign';
import { createSaves } from '../src/storage/saves';
import type { Store } from '../src/storage/store';
import { describeReport } from '../src/ui/feed';

/** A store that keeps things for as long as the test runs; `full` makes it refuse everything. */
function memory(): Store & { full: boolean; kept: Map<string, string> } {
  const kept = new Map<string, string>();
  return {
    full: false,
    kept,
    getItem: (key) => kept.get(key) ?? null,
    setItem(key, value) {
      if (this.full) throw new Error('no room');
      kept.set(key, value);
    },
    removeItem: (key) => void kept.delete(key),
  };
}

const NUMBERS = ISLANDS.map((_, index) => index + 1);
const BRAM: Veteran = { name: 'Bram', stripes: 1 };
const EDDA: Veteran = { name: 'Edda', stripes: 3 };

/** Says a game is won, as the rules do when the player holds two thirds of the island. */
function win(state: GameState): GameState {
  state.outcome = { result: 'won', how: 'power', leader: PLAYER, tick: state.tick };
  return state;
}

/** A captain of the player's, standing where his own army stands. */
function addCaptain(state: GameState, name: string, stripes = 0): void {
  const tile = armyTile(state.world, state.armies[0]!);
  state.armies.push(createArmy(state.world, state.nextArmyId, PLAYER, tile, 5, 30, name, stripes));
  state.nextArmyId += 1;
}

/** The player's own army takes a place big enough to have a captain in it, until one comes forward. */
function callForward(state: GameState, taker = state.armies[0]!): ReturnType<typeof raiseCaptain> {
  for (const place of state.settlements) {
    place.population = Math.max(place.population, CAPTAIN_FROM);
    place.captainAsked = false;
    const captain = raiseCaptain(state, taker, place);
    if (captain) return captain;
  }
  return null;
}

describe('an island of another size', () => {
  it('is as big as it is asked for, with as many settlements', () => {
    const small = createGame(1, { size: 64, settlements: 5 });
    expect(small.world.size).toBe(64);
    expect(small.world.terrain).toHaveLength(64 * 64);
    expect(small.world.heights).toHaveLength(65 * 65);
    expect(small.settlements).toHaveLength(5);
    for (const place of small.settlements) {
      expect(place.x).toBeLessThan(64);
      expect(place.y).toBeLessThan(64);
    }
    // Everyone has a home on it, and the player his band.
    expect(small.villagers).toHaveLength(small.settlements.reduce((sum, place) => sum + place.population, 0));
    expect(small.armies[0]).toMatchObject({ owner: PLAYER, soldiers: STARTING_SOLDIERS, stripes: 0 });
  });

  it('is the usual size, with twelve settlements, unless asked for', () => {
    const usual = createGame(123);
    expect(usual.world.size).toBe(WORLD_SIZE);
    expect(usual.settlements).toHaveLength(12);
    expect(usual).toMatchObject({ island: 0, rest: 10, stripes: 0, veterans: [] });
    // Asking for what is usual anyway changes nothing.
    expect(createGame(123, { size: WORLD_SIZE, settlements: 12, rest: 10, rivalBand: STARTING_SOLDIERS })).toStrictEqual(usual);
  });

  it('is a smaller island, not the same one drawn small: its slopes are no steeper', () => {
    const cliffs = (state: GameState): number =>
      state.world.terrain.filter((terrain) => terrain === Terrain.Rock).length /
      state.world.terrain.filter((terrain) => terrain !== Terrain.Sea).length;
    let small = 0;
    let usual = 0;
    for (let seed = 1; seed <= 12; seed++) {
      small += cliffs(createGame(seed, { size: 64 }));
      usual += cliffs(createGame(seed));
    }
    // About as much of the land is rock on the one as on the other.
    expect(small).toBeLessThan(usual * 1.5);
    expect(small).toBeGreaterThan(usual * 0.5);
  });

  it('plays: a year on the smallest goes by, and its people live', () => {
    const state = createGame(1, { size: 64, settlements: 5 });
    for (let tick = 0; tick < 100 * TICKS_PER_DAY; tick++) step(state, []);
    expect(state.settlements.reduce((sum, place) => sum + place.population, 0)).toBeGreaterThan(40);
  });
});

describe('what is made on an island that is asked for with limits', () => {
  it('is nothing at all where nothing is allowed', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const state = createGame(seed, { crafts: { items: [], places: 0 } });
      for (const place of state.settlements) {
        expect(place).toMatchObject({ makes: null, fetch: [], mine: -1, ore: 0, lode: 0, stock: 0 });
      }
    }
  });

  it('is only what is allowed, in no more places than allowed', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const state = createGame(seed, { crafts: { items: ['bows', 'swords'], places: 3 } });
      const makers = state.settlements.filter((place) => place.makes !== null);
      expect(makers.length).toBeLessThanOrEqual(3);
      for (const place of makers) {
        expect(['bows', 'swords']).toContain(place.makes);
        expect(place.fetch.length).toBeGreaterThan(1);
      }
      // A mine that is left has its ore; a place that makes nothing has none.
      for (const place of state.settlements) {
        if (place.makes === 'swords') expect(place.ore).toBeGreaterThan(0);
        else expect(place.ore).toBe(0);
      }
    }
  });

  it('keeps one place for every item before a second for any', () => {
    let both = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const free = createGame(seed, { crafts: { items: ['bows', 'swords'], places: null } });
      const kinds = new Set(free.settlements.map((place) => place.makes).filter((item) => item !== null));
      const two = createGame(seed, { crafts: { items: ['bows', 'swords'], places: 2 } });
      const left = two.settlements.map((place) => place.makes).filter((item) => item !== null);
      if (kinds.size < 2) continue;
      both += 1;
      expect([...left].sort()).toEqual(['bows', 'swords']);
    }
    expect(both).toBeGreaterThan(6);
  });

  it('leaves the island and its people as they are', () => {
    const plain = createGame(7);
    const bare = createGame(7, { crafts: { items: [], places: 0 } });
    expect(bare.world).toStrictEqual(plain.world);
    expect(bare.settlements.map((place) => [place.name, place.x, place.y, place.population])).toEqual(
      plain.settlements.map((place) => [place.name, place.x, place.y, place.population]),
    );
    expect(bare.rng).toEqual(plain.rng);
  });
});

describe('how long a rival rests', () => {
  it('is what the island is asked for with', () => {
    for (const rest of [3, 20]) {
      const state = createGame(123, { rivals: 1, rest });
      expect(state.rest).toBe(rest);
      const seat = state.settlements.find((place) => place.owner === FIRST_RIVAL)!;
      const army = state.armies.find((other) => other.owner === FIRST_RIVAL)!;
      seat.takenAt = 0;
      for (let tick = 0; tick < rest * TICKS_PER_DAY - 1; tick++) {
        step(state, []);
        expect(army.order?.kind).not.toBe('attack');
      }
      for (let tick = 0; tick < 3 * THINK_TICKS; tick++) step(state, []);
      expect(army.order).toMatchObject({ kind: 'attack' });
    }
  });

  it('and he starts with as many soldiers as the island says', () => {
    const state = createGame(123, { rivals: 2, rivalBand: 30 });
    expect(state.armies.filter((army) => army.owner >= FIRST_RIVAL).map((army) => army.soldiers)).toEqual([30, 30]);
    expect(state.armies[0]!.soldiers).toBe(STARTING_SOLDIERS);
  });
});

describe('the islands of the campaign', () => {
  const made = NUMBERS.map((island) => createIsland(island, NO_PROGRESS));

  it('are ten, each as big as the one before or bigger, and no two the same island', () => {
    expect(ISLANDS).toHaveLength(10);
    for (let n = 1; n < ISLANDS.length; n++) {
      expect(ISLANDS[n]!.size).toBeGreaterThanOrEqual(ISLANDS[n - 1]!.size);
      expect(ISLANDS[n]!.rivals).toBeGreaterThanOrEqual(ISLANDS[n - 1]!.rivals);
      expect(ISLANDS[n]!.items.length).toBeGreaterThanOrEqual(ISLANDS[n - 1]!.items.length);
    }
    expect(new Set(ISLANDS.map((plan) => plan.seed)).size).toBe(ISLANDS.length);
    expect(islandPlan(0)).toBeNull();
    expect(islandPlan(11)).toBeNull();
    expect(islandPlan(1.5)).toBeNull();
  });

  it.each(NUMBERS)('island %i is made as its plan says', (island) => {
    const plan = ISLANDS[island - 1]!;
    const state = made[island - 1]!;
    expect(state).toMatchObject({ island, seed: plan.seed, rest: plan.rest, stripes: 0, veterans: [] });
    expect(state.world.size).toBe(plan.size);
    expect(state.settlements).toHaveLength(plan.settlements);
    expect(state.leaders).toHaveLength(plan.rivals + 1);
    // Only what the plan allows is made, and in no more places than it allows.
    const makers = state.settlements.filter((place) => place.makes !== null);
    for (const place of makers) expect(plan.items).toContain(place.makes);
    for (const item of plan.items) expect(makers.some((place) => place.makes === item), item).toBe(true);
    if (plan.places !== null) expect(makers).toHaveLength(plan.places);
    // The player starts as he does in any game; a rival with what the plan gives him.
    const own = state.armies.filter((army) => army.owner === PLAYER);
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ lead: true, soldiers: STARTING_SOLDIERS });
    for (const army of state.armies) if (army.owner >= FIRST_RIVAL) expect(army.soldiers).toBe(plan.band);
    expect(state.settlements.filter((place) => place.owner === PLAYER)).toHaveLength(1);
    // Weather only where the plan has it: the sky of an island without it never turns.
    expect(state.weather.sky).toBe(Sky.Clear);
    expect(state.weather.until < Number.MAX_SAFE_INTEGER).toBe(plan.weather);
  });

  it('the sky of an island without weather stays clear, and that of one with it turns', () => {
    const turns = (island: number): boolean => {
      const state = createIsland(island, NO_PROGRESS);
      for (let tick = 0; tick < 30 * TICKS_PER_DAY; tick++) step(state, []);
      return state.reports.some((report) => report.kind === 'weather');
    };
    expect(turns(1)).toBe(false);
    expect(turns(4)).toBe(true);
  });

  it.each(NUMBERS)('island %i can be won on foot, or has boats to be made where the player starts', (island) => {
    const state = createIsland(island, NO_PROGRESS);
    const { world } = state;
    const lands = landOf(world);
    const mine = lands[armyTile(world, state.armies[0]!)]!;
    const landAt = (place: { x: number; y: number }): number => lands[place.y * world.size + place.x]!;
    const across = state.settlements.filter((place) => landAt(place) !== mine);
    expect(mine).toBeGreaterThan(0);
    if (!ISLANDS[island - 1]!.items.includes('boats')) {
      expect(across).toEqual([]);
    } else if (across.length > 0) {
      expect(state.settlements.some((place) => place.makes === 'boats' && landAt(place) === mine)).toBe(true);
    }
  });

  it('the first is the smallest, nothing is made on it and nobody else is after it', () => {
    const first = createIsland(1, NO_PROGRESS);
    expect(first.world.size).toBe(Math.min(...ISLANDS.map((plan) => plan.size)));
    expect(first.settlements.every((place) => place.makes === null)).toBe(true);
    expect(first.leaders).toEqual([PLAYER]);
    expect(first.armies).toHaveLength(1);
    expect(first.settlements.filter((place) => place.owner === NOBODY)).toHaveLength(first.settlements.length - 1);
  });

  it('the sixth has land in more than one piece', () => {
    const sixth = createIsland(6, NO_PROGRESS);
    const lands = landOf(sixth.world);
    const pieces = new Set(sixth.settlements.map((place) => lands[place.y * sixth.world.size + place.x]));
    expect(pieces.size).toBeGreaterThan(1);
  });

  it('every island is always the same island', () => {
    expect(createIsland(4, NO_PROGRESS)).toStrictEqual(createIsland(4, NO_PROGRESS));
    // And the same whoever the player brings: only who waits to come forward differs.
    const alone = createIsland(4, { won: 3, captains: [] });
    const withCaptains = createIsland(4, { won: 3, captains: [BRAM, EDDA] });
    expect({ ...withCaptains, veterans: [] }).toStrictEqual(alone);
  });

  it('the first can be won by the computer leading the player', { timeout: 60_000 }, () => {
    const state = createIsland(1, NO_PROGRESS);
    for (let tick = 0; tick < 100 * TICKS_PER_DAY && state.outcome === null; tick++) {
      step(state, leaderCommands(state, PLAYER));
    }
    expect(state.outcome).toMatchObject({ result: 'won', how: 'power', leader: PLAYER });
    expect(progressAfter(NO_PROGRESS, state)).toMatchObject({ won: 1 });
  });
});

describe('stripes', () => {
  it('the player has one for every island won, and his captains wait to come forward', () => {
    const state = createIsland(5, { won: 4, captains: [BRAM, EDDA] });
    expect(state.stripes).toBe(4);
    // The island is no easier at its start: he has his own army and no other.
    expect(state.armies.filter((army) => army.owner === PLAYER)).toHaveLength(1);
    expect(state.armies[0]).toMatchObject({ lead: true, stripes: 4, soldiers: STARTING_SOLDIERS });
    // The one with the most stripes is the first to come.
    expect(state.veterans).toEqual([EDDA, BRAM]);
    for (const army of state.armies) if (army.owner !== PLAYER) expect(army.stripes).toBe(0);
  });

  it('a kept captain comes forward before any new man, the one with the most stripes first', () => {
    const state = createIsland(5, { won: 4, captains: [BRAM, EDDA] });
    const first = callForward(state)!;
    expect(first).toMatchObject({ owner: PLAYER, lead: false, name: 'Edda', stripes: 3, soldiers: 0 });
    expect(state.veterans).toEqual([BRAM]);
    expect(describeReport(state, state.reports.at(-1)!)).toContain('Edda, with 3 stripes');
    const second = callForward(state)!;
    expect(second).toMatchObject({ name: 'Bram', stripes: 1 });
    expect(state.veterans).toEqual([]);
    // After them a new man, with a name none of them has, and no stripe.
    const third = callForward(state)!;
    expect(third.stripes).toBe(0);
    expect(['Edda', 'Bram', '']).not.toContain(third.name);
    expect(describeReport(state, state.reports.at(-1)!)).toContain('comes forward to lead an army for you.');
  });

  it('a rival is given none of the player\'s captains, and no new man is called what one of them is', () => {
    const state = createIsland(5, { won: 4, captains: [BRAM, EDDA] });
    const rival = state.armies.find((army) => army.owner === FIRST_RIVAL)!;
    for (let n = 0; n < 12; n++) {
      const captain = callForward(state, rival)!;
      expect(captain.owner).toBe(FIRST_RIVAL);
      expect(captain.stripes).toBe(0);
      expect(['Edda', 'Bram']).not.toContain(captain.name);
    }
    expect(state.veterans).toEqual([EDDA, BRAM]);
  });

  it('the island runs the same course whoever comes forward', () => {
    const alone = createIsland(5, { won: 4, captains: [] });
    const withCaptains = createIsland(5, { won: 4, captains: [BRAM] });
    callForward(alone);
    callForward(withCaptains);
    expect(withCaptains.rng).toEqual(alone.rng);
    expect(withCaptains.armies.at(-1)!.name).toBe('Bram');
    expect(alone.armies.at(-1)!.name).not.toBe('Bram');
  });

  it('the player who has lost every army comes back with the stripes he had', () => {
    const state = createIsland(3, { won: 2, captains: [] });
    removeArmy(state, state.armies[0]!);
    updateLeadersDaily(state);
    const back = state.armies.find((army) => army.owner === PLAYER)!;
    expect(back).toMatchObject({ lead: true, stripes: 2, soldiers: 0 });
    // A rival who comes back has none.
    const rival = state.armies.find((army) => army.owner === FIRST_RIVAL)!;
    removeArmy(state, rival);
    updateLeadersDaily(state);
    expect(state.armies.find((army) => army.owner === FIRST_RIVAL)).toMatchObject({ lead: true, stripes: 0 });
  });

  it('are in a saved game, with the captains who wait', () => {
    const state = createIsland(5, { won: 4, captains: [BRAM, EDDA] });
    callForward(state);
    for (let tick = 0; tick < TICKS_PER_DAY; tick++) step(state, []);
    const read = fromSave(JSON.parse(JSON.stringify(toSave(state))));
    expect(read.ok && read.state).toStrictEqual(state);
  });
});

describe('how far the player has got', () => {
  it('an island opens when the one before it is won', () => {
    expect(isOpen(NO_PROGRESS, 1)).toBe(true);
    expect(isOpen(NO_PROGRESS, 2)).toBe(false);
    expect(isOpen({ won: 3, captains: [] }, 2)).toBe(true);
    expect(isOpen({ won: 3, captains: [] }, 4)).toBe(true);
    expect(isOpen({ won: 3, captains: [] }, 5)).toBe(false);
    expect(isOpen({ won: 10, captains: [] }, 10)).toBe(true);
    expect(isOpen({ won: 10, captains: [] }, 11)).toBe(false);
    expect(isOpen(NO_PROGRESS, 0)).toBe(false);
  });

  it('winning the island that was open gives every captain alive on it a stripe, and keeps him', () => {
    const before: Progress = { won: 2, captains: [BRAM, EDDA] };
    const state = createIsland(3, before);
    // Edda comes forward and lives; a new man comes forward and lives; Bram never comes.
    const edda = callForward(state)!;
    expect(edda.name).toBe('Edda');
    addCaptain(state, 'Sten');
    const after = progressAfter(before, win(state));
    expect(after.won).toBe(3);
    expect(after.captains).toEqual([
      { name: 'Edda', stripes: 4 },
      { name: 'Sten', stripes: 1 },
      { name: 'Bram', stripes: 1 },
    ]);
    expect(keptAfter(state)).toEqual(after.captains);
    // What it was worked out from is left as it was.
    expect(before).toEqual({ won: 2, captains: [BRAM, EDDA] });
    expect(state.veterans).toEqual([BRAM]);
  });

  it('a captain whose army was destroyed on the way is gone for good', () => {
    const before: Progress = { won: 2, captains: [EDDA] };
    const state = createIsland(3, before);
    const edda = callForward(state)!;
    removeArmy(state, edda);
    expect(progressAfter(before, win(state))).toEqual({ won: 3, captains: [] });
  });

  it('soldiers left behind at the water are no captain', () => {
    const state = createIsland(1, NO_PROGRESS);
    addCaptain(state, 'Sten');
    const band = createArmy(state.world, state.nextArmyId, PLAYER, armyTile(state.world, state.armies[0]!), 4, 10, '');
    band.lead = false;
    band.follows = state.armies[0]!.id;
    state.armies.push(band);
    expect(progressAfter(NO_PROGRESS, win(state)).captains).toEqual([{ name: 'Sten', stripes: 1 }]);
  });

  it('an island that is lost, left, or won again changes nothing', () => {
    const before: Progress = { won: 2, captains: [BRAM] };
    const lost = createIsland(3, before);
    addCaptain(lost, 'Sten');
    lost.outcome = { result: 'lost', how: 'power', leader: FIRST_RIVAL, tick: 5 };
    expect(progressAfter(before, lost)).toBe(before);
    const left = createIsland(3, before);
    addCaptain(left, 'Sten');
    expect(progressAfter(before, left)).toBe(before);
    // Won again after it was won, with a captain who was not there the first time.
    const again = createIsland(2, before);
    addCaptain(again, 'Sten');
    expect(progressAfter(before, win(again))).toBe(before);
    // An island further on, looked at before it was open, opens nothing either.
    const ahead = createIsland(6, before);
    expect(progressAfter(before, win(ahead))).toBe(before);
    // Nor does a game that is none of the campaign's islands.
    expect(progressAfter(NO_PROGRESS, win(createGame(5)))).toBe(NO_PROGRESS);
  });

  it('the ten can be won in order, each opening the next, and the stripes show on the next', () => {
    let progress: Progress = NO_PROGRESS;
    for (const island of NUMBERS) {
      expect(isOpen(progress, island)).toBe(true);
      expect(isOpen(progress, island + 1)).toBe(false);
      const state = createIsland(island, progress);
      // The stripes of the islands before show on this one.
      expect(state.armies[0]!.stripes).toBe(island - 1);
      expect(state.veterans).toEqual(island === 1 ? [] : [{ name: 'Sten', stripes: island - 1 }]);
      // His one captain comes forward again, or is found on the first island, and lives.
      if (island === 1) addCaptain(state, 'Sten');
      else expect(callForward(state)).toMatchObject({ name: 'Sten', stripes: island - 1 });
      progress = progressAfter(progress, win(state));
      expect(progress.won).toBe(island);
    }
    expect(progress).toEqual({ won: 10, captains: [{ name: 'Sten', stripes: 10 }] });
    // An island played again shows all of them.
    expect(createIsland(1, progress).armies[0]!.stripes).toBe(10);
  });
});

describe('the campaign as it is kept on a device', () => {
  it('begins with nothing won, and keeps what is won', () => {
    const store = memory();
    const campaign = createCampaign(store);
    expect(campaign.read()).toEqual(NO_PROGRESS);
    const first = createIsland(1, campaign.read());
    addCaptain(first, 'Sten');
    // Not won yet: nothing comes of it.
    expect(campaign.record(first)).toEqual({ progress: NO_PROGRESS, further: false });
    const counted = campaign.record(win(first));
    expect(counted).toEqual({ progress: { won: 1, captains: [{ name: 'Sten', stripes: 1 }] }, further: true });
    // It is counted once, however often it is looked at.
    expect(campaign.record(first)).toEqual({ progress: counted.progress, further: false });
    // And another visit finds it.
    expect(createCampaign(store).read()).toEqual(counted.progress);
  });

  it('can be begun all over', () => {
    const store = memory();
    const campaign = createCampaign(store);
    campaign.record(win(createIsland(1, NO_PROGRESS)));
    expect(campaign.read().won).toBe(1);
    campaign.forget();
    expect(campaign.read()).toEqual(NO_PROGRESS);
  });

  it('takes nothing that makes no sense, and works without a device that keeps things', () => {
    const store = memory();
    const campaign = createCampaign(store);
    store.setItem('hfp.campaign', 'not a campaign');
    expect(campaign.read()).toEqual(NO_PROGRESS);
    store.setItem('hfp.campaign', JSON.stringify({ won: 99, captains: [BRAM, { name: '', stripes: 1 }, 7, { name: 'X' }] }));
    expect(campaign.read()).toEqual({ won: 10, captains: [BRAM] });
    store.setItem('hfp.campaign', JSON.stringify({ won: -1 }));
    expect(campaign.read()).toEqual(NO_PROGRESS);
    // A device that will not keep it: the island is won for this visit, and nothing breaks.
    store.kept.clear();
    store.full = true;
    expect(campaign.record(win(createIsland(1, NO_PROGRESS))).further).toBe(true);
    expect(campaign.read()).toEqual(NO_PROGRESS);
    const none = createCampaign(null);
    expect(none.read()).toEqual(NO_PROGRESS);
    expect(none.record(win(createIsland(1, NO_PROGRESS))).progress.won).toBe(1);
    none.forget();
  });

  it('is told in the list of saved games which island a game is', () => {
    const saves = createSaves(memory());
    saves.write('1', createIsland(2, { won: 1, captains: [] }), null, 100);
    saves.write('2', createGame(9), null, 200);
    expect(saves.list().map((about) => [about.slot, about.island])).toEqual([
      ['2', 0],
      ['1', 2],
    ]);
  });

  it('a list of saved games from before the campaign is still read', () => {
    const store = memory();
    store.setItem('hfp.saves', JSON.stringify([{ slot: '1', savedAt: 100, seed: 9, tick: 250, rivals: 1 }]));
    expect(createSaves(store).list()).toEqual([{ slot: '1', savedAt: 100, seed: 9, island: 0, tick: 250, rivals: 1 }]);
  });
});

describe('how an island of the campaign is begun', () => {
  it('by the menus only when it is open', () => {
    const saves = createSaves(memory());
    const campaign = createCampaign(memory());
    expect(openGame({ kind: 'island', island: 2 }, saves, campaign)).toEqual({ ok: false, trouble: 'locked' });
    expect(openGame({ kind: 'island', island: 11 }, saves, campaign)).toEqual({ ok: false, trouble: 'locked' });
    const first = openGame({ kind: 'island', island: 1 }, saves, campaign);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.opening).toMatchObject({ loaded: false, watching: false, view: null });
    expect(first.opening.state).toStrictEqual(createIsland(1, NO_PROGRESS));
    campaign.record(win(first.opening.state));
    const second = openGame({ kind: 'island', island: 2 }, saves, campaign);
    expect(second.ok && second.opening.state.island).toBe(2);
    expect(second.ok && second.opening.state.armies[0]!.stripes).toBe(1);
  });

  it('by the address whether it is open or not', () => {
    expect(startFromAddress('?island=6', 1)).toMatchObject({ kind: 'island', island: 6 });
    expect(startFromAddress('?island=99', 1)).toMatchObject({ kind: 'island', island: 10 });
    expect(startFromAddress('?island=0', 1)).toMatchObject({ kind: 'island', island: 1 });
    const made = openGame(startFromAddress('?island=6&day=1', 1)!, createSaves(null), createCampaign(null));
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.opening.state).toMatchObject({ island: 6, tick: TICKS_PER_DAY });
    expect(made.opening.state.world.size).toBe(ISLANDS[5]!.size);
  });
});
