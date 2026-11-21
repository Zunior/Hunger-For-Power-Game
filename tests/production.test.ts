import { describe, expect, it } from 'vitest';
import {
  AFLOAT,
  CARRY_DAYS,
  PLAYER,
  RAIDERS,
  armySpeed,
  armyTile,
  createArmy,
  isMarching,
  landOf,
  type Army,
} from '../src/sim/armies';
import { foreseeClash } from '../src/sim/battles';
import { TICKS_PER_DAY } from '../src/sim/calendar';
import type { Command } from '../src/sim/commands';
import {
  GATHER_TICKS,
  LAND_PER,
  MAKE_TICKS,
  PER_LOAD,
  craftTicks,
  fetchTicks,
  isSpent,
  oreShares,
  treesOn,
} from '../src/sim/crafts';
import { ITEMS, dismiss, issue, wanted, type Item } from '../src/sim/kit';
import { foresee } from '../src/sim/orders';
import { Posture } from '../src/sim/posture';
import type { Report } from '../src/sim/reports';
import { createRng } from '../src/sim/rng';
import { NOBODY, SiteKind, type Settlement } from '../src/sim/settlements';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { POINTS_PER_TILE, SEA_LEVEL, TREES_PER_TILE, Terrain, type World } from '../src/sim/world/world';
import { createWeather } from '../src/sim/weather';
import { noSheep } from '../src/sim/sheep';

const SEEDS = [1, 2, 3, 7, 42, 123];
/** What the mine of the village the tests make things in holds, by what is made there. */
const MINE_HOLDS = { swords: 60, cannon: 3 } as const;
const POSTURES = [Posture.Passive, Posture.Neutral, Posture.Aggressive] as const;

function reportsOf(state: GameState, kind: Report['kind']): Report[] {
  return state.reports.filter((report) => report.kind === kind);
}

function days(state: GameState, count: number): void {
  for (let tick = 0; tick < count * TICKS_PER_DAY; tick++) step(state, []);
}

function run(state: GameState, ticks: number): void {
  for (let tick = 0; tick < ticks; tick++) step(state, []);
}

describe('what a settlement can make', () => {
  it.each(SEEDS)('seed %i: follows from its land, and every island has all four', (seed) => {
    const state = createGame(seed);
    const { world } = state;
    // Every tree stands, and nothing has been fetched yet.
    expect(state.felled).toEqual([]);
    const neighbours = (a: number, b: number): boolean =>
      Math.max(Math.abs((a % world.size) - (b % world.size)), Math.abs(Math.floor(a / world.size) - Math.floor(b / world.size))) === 1;
    const made = new Set<Item>();
    let makers = 0;
    for (const place of state.settlements) {
      expect(place.stock).toBe(0);
      expect(place.lode).toBe(place.ore);
      if (place.makes === null) {
        expect(place.fetch).toEqual([]);
        expect(place.mine).toBe(-1);
        expect(place.ore).toBe(0);
        continue;
      }
      makers += 1;
      made.add(place.makes);
      expect(ITEMS).toContain(place.makes);
      // The way to fetch the makings starts on the square and goes tile by tile over ground
      // that can be walked.
      expect(place.fetch[0]).toBe(place.y * world.size + place.x);
      expect(place.fetch.length).toBeGreaterThan(1);
      for (let n = 1; n < place.fetch.length; n++) {
        expect(neighbours(place.fetch[n - 1]!, place.fetch[n]!)).toBe(true);
        expect(armySpeed(world, place.fetch[n]! % world.size, Math.floor(place.fetch[n]! / world.size))).toBeGreaterThan(0);
      }
      const source = place.fetch.at(-1)!;
      const x = source % world.size;
      const y = Math.floor(source / world.size);
      if (place.makes === 'bows' || place.makes === 'boats') {
        // Wood for these: the way ends in a forest, and there is no mine.
        expect(world.terrain[source]).toBe(Terrain.Forest);
        expect(place.mine).toBe(-1);
        expect(place.ore).toBe(0);
        expect(treesOn(state, source)).toBe(TREES_PER_TILE);
      } else {
        // Ore for swords and the cannon: the way ends at the mine, at the foot of rock, and
        // there is ore in it.
        expect(place.mine).toBe(source);
        expect(place.ore).toBeGreaterThan(0);
        const besideRock = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(
          ([dx, dy]) => world.terrain[(y + dy!) * world.size + x + dx!] === Terrain.Rock,
        );
        expect(besideRock).toBe(true);
      }
      // Boats are made on the coast; inland only by the one place that makes them on its piece
      // of land, where the land is in more than one piece and none on its coast could.
      if (place.makes === 'boats' && !place.sites.some((site) => site.kind === SiteKind.Fishing)) {
        const land = landOf(world);
        const pieceOf = (other: Settlement): number => land[other.y * world.size + other.x]!;
        expect(new Set(state.settlements.map(pieceOf)).size).toBeGreaterThan(1);
        const yards = state.settlements.filter((other) => other.makes === 'boats' && pieceOf(other) === pieceOf(place));
        expect(yards).toEqual([place]);
      }
    }
    // Most settlements make something, and some make nothing or the same as another.
    expect(makers * 2).toBeGreaterThan(state.settlements.length);
    expect([...made].sort()).toEqual([...ITEMS].sort());
    // What the mines hold follows from the size of the island, shared out among them.
    const land = world.terrain.filter((terrain) => terrain !== Terrain.Sea).length;
    for (const item of ['swords', 'cannon'] as const) {
      const mines = state.settlements.filter((place) => place.makes === item);
      const held = mines.map((place) => place.ore);
      expect(held).toEqual(oreShares(item, land, mines.length));
      const whole = held.reduce((sum, ore) => sum + ore, 0);
      expect(whole).toBe(Math.max(mines.length, Math.round(land / LAND_PER[item])));
      expect(Math.max(...held) - Math.min(...held)).toBeLessThanOrEqual(1);
    }
  });

  it('a bigger island can give more swords and more cannon, shared out among its mines', () => {
    expect(LAND_PER).toEqual({ swords: 60, cannon: 2500 });
    // One sword to every sixty tiles of land.
    expect(oreShares('swords', 7200, 1)).toEqual([120]);
    expect(oreShares('swords', 7200, 2)).toEqual([60, 60]);
    expect(oreShares('swords', 7300, 3)).toEqual([41, 41, 40]);
    // Twice the island, twice the swords; more mines do not make more of them.
    expect(oreShares('swords', 14400, 2)).toEqual([120, 120]);
    expect(oreShares('swords', 7200, 6)).toEqual([20, 20, 20, 20, 20, 20]);
    // One cannon to every 2500 tiles.
    expect(oreShares('cannon', 6200, 1)).toEqual([2]);
    expect(oreShares('cannon', 7200, 1)).toEqual([3]);
    expect(oreShares('cannon', 9800, 1)).toEqual([4]);
    expect(oreShares('cannon', 7200, 2)).toEqual([2, 1]);
    // No mine is empty, however small the island.
    expect(oreShares('cannon', 1000, 2)).toEqual([1, 1]);
    expect(oreShares('swords', 100, 3)).toEqual([1, 1, 1]);
    expect(oreShares('swords', 7200, 0)).toEqual([]);
    // On the island of seed 123: 122 swords in two mines, and three cannon.
    const state = createGame(123);
    const held = (item: Item): number[] =>
      state.settlements.filter((place) => place.makes === item).map((place) => place.ore);
    expect(held('swords')).toEqual([61, 61]);
    expect(held('cannon')).toEqual([3]);
  });

  it('is the same for the same seed, and leaves the island as it was', () => {
    const a = createGame(123);
    const b = createGame(123);
    expect(a.settlements.map((place) => [place.makes, place.fetch, place.mine])).toEqual(
      b.settlements.map((place) => [place.makes, place.fetch, place.mine]),
    );
    // The player's village and army are where they have always been on this island.
    expect(a.settlements.find((place) => place.owner === PLAYER)!.name).toBe('Corholm');
    expect(a.settlements.map((place) => place.population).sort((x, y) => y - x).slice(0, 3)).toEqual([50, 41, 33]);
  });

  it('takes longer to make things the further the wood or the mine is', () => {
    const state = createGame(1);
    const place = state.settlements.find((candidate) => candidate.makes !== null)!;
    const near = craftTicks(place);
    const load = PER_LOAD[place.makes!];
    // A tile is walked in ten ticks, there and back, with three seconds at the tree or in the
    // mine between; one load is enough for three items, and the cannon takes one to itself.
    expect(fetchTicks(place)).toBe((place.fetch.length - 1) * 20 + GATHER_TICKS);
    expect(PER_LOAD).toEqual({ bows: 3, swords: 3, boats: 3, cannon: 1 });
    expect(near).toBe(Math.ceil(fetchTicks(place) / load) + MAKE_TICKS[place.makes!]);
    place.fetch = [...place.fetch, ...new Array<number>(3).fill(place.fetch.at(-1)!)];
    expect(craftTicks(place)).toBe(near + 60 / load);
    place.makes = null;
    expect(craftTicks(place)).toBe(0);
    // The cannon takes much longer than anything else.
    expect(MAKE_TICKS.cannon).toBeGreaterThanOrEqual(10 * MAKE_TICKS.swords);
  });
});

describe('who carries what', () => {
  const band = (soldiers: number): Army => createArmy(plain(8), 0, PLAYER, 9, soldiers, 10);

  it('gives the captain a sword first, then his soldiers one by one, and never two weapons to one man', () => {
    const army = band(3);
    expect(wanted(army, 'swords')).toBe(4);
    expect(issue(army, 'swords')).toBe(true);
    expect(army.kit).toMatchObject({ sword: true, swords: 0 });
    for (let n = 0; n < 3; n++) expect(issue(army, 'swords')).toBe(true);
    expect(army.kit).toMatchObject({ sword: true, swords: 3 });
    expect(wanted(army, 'swords')).toBe(0);
    expect(issue(army, 'swords')).toBe(false);
    // Whoever has a sword is not given a bow as well.
    expect(wanted(army, 'bows')).toBe(0);
    expect(issue(army, 'bows')).toBe(false);
    expect(army.kit.bows).toBe(0);
  });

  it('never gives the captain a bow', () => {
    const army = band(3);
    expect(wanted(army, 'bows')).toBe(3);
    for (let n = 0; n < 3; n++) expect(issue(army, 'bows')).toBe(true);
    expect(issue(army, 'bows')).toBe(false);
    expect(army.kit).toMatchObject({ bows: 3, swords: 0, sword: false });
    // His soldiers have bows, so in a place that makes swords there is one to make: his own.
    expect(wanted(army, 'swords')).toBe(1);
    expect(issue(army, 'swords')).toBe(true);
    expect(army.kit).toMatchObject({ bows: 3, swords: 0, sword: true });
  });

  it('gives everyone a boat, the captain first, whatever else he carries', () => {
    const army = band(4);
    for (let n = 0; n < 2; n++) issue(army, 'bows');
    for (let n = 0; n < 3; n++) issue(army, 'swords');
    expect(army.kit).toMatchObject({ bows: 2, swords: 2, sword: true });
    expect(wanted(army, 'boats')).toBe(5);
    issue(army, 'boats');
    expect(army.kit).toMatchObject({ boat: true, boats: 0 });
    for (let n = 0; n < 4; n++) expect(issue(army, 'boats')).toBe(true);
    expect(army.kit).toMatchObject({ boat: true, boats: 4, bows: 2, swords: 2 });
    expect(issue(army, 'boats')).toBe(false);
  });

  it('has one cannon to an army, and it is the captain\'s', () => {
    const army = band(5);
    expect(wanted(army, 'cannon')).toBe(1);
    expect(issue(army, 'cannon')).toBe(true);
    expect(army.kit.cannon).toBe(true);
    expect(wanted(army, 'cannon')).toBe(0);
    expect(issue(army, 'cannon')).toBe(false);
    // A captain with no soldiers at all can still have it.
    const alone = band(0);
    expect(issue(alone, 'cannon')).toBe(true);
  });

  it('loses the items of soldiers who leave, armed and unarmed in proportion', () => {
    const army = band(40);
    army.kit.swords = 20;
    army.kit.bows = 10;
    army.kit.boats = 20;
    dismiss(army, 20);
    expect(army.soldiers).toBe(20);
    // About half of each is left; nobody carries two and nobody's is left over.
    expect(army.kit.swords).toBeGreaterThanOrEqual(7);
    expect(army.kit.swords).toBeLessThanOrEqual(13);
    expect(army.kit.bows).toBeGreaterThanOrEqual(3);
    expect(army.kit.bows).toBeLessThanOrEqual(7);
    expect(army.kit.boats).toBeGreaterThanOrEqual(7);
    expect(army.kit.boats).toBeLessThanOrEqual(13);
    dismiss(army, 20);
    expect(army.soldiers).toBe(0);
    expect(army.kit).toMatchObject({ swords: 0, bows: 0, boats: 0 });
    dismiss(army, 5);
    expect(army.soldiers).toBe(0);
  });
});

/** Puts an army on a settlement's square without the march there. */
function standAt(army: Army, settlement: Settlement): Army {
  army.x = army.fromX = army.toX = settlement.x * POINTS_PER_TILE;
  army.y = army.fromY = army.toY = settlement.y * POINTS_PER_TILE;
  army.route = [];
  army.length = 0;
  army.done = 0;
  return army;
}

function produce(army: Army, settlement: Settlement): Command {
  return { type: 'order', army: army.id, order: 'produce', settlement: settlement.id, posture: Posture.Neutral };
}

/**
 * A game with the player's army on the square of his own village, which makes `item` from
 * close by: three tiles out, where its nearest field is, stands a wood of one tile, or a mine.
 * There is no other wood within reach.
 */
function workshop(
  item: Item | null,
  soldiers = 5,
): { state: GameState; army: Army; home: Settlement; source: number; trip: number; make: number } {
  const state = createGame(1);
  const { world } = state;
  const home = state.settlements.find((place) => place.owner === PLAYER)!;
  // Whatever wood grows near the village is cleared away: the only trees are those put here.
  for (let y = Math.max(0, home.y - 10); y <= Math.min(world.size - 1, home.y + 10); y++) {
    for (let x = Math.max(0, home.x - 10); x <= Math.min(world.size - 1, home.x + 10); x++) {
      if (world.terrain[y * world.size + x] === Terrain.Forest) world.terrain[y * world.size + x] = Terrain.Grass;
    }
  }
  home.makes = item;
  home.fetch = item === null ? [] : home.sites[0]!.path.slice(0, 4);
  const source = home.fetch.at(-1) ?? -1;
  home.mine = item === 'swords' || item === 'cannon' ? source : -1;
  home.ore = item === 'swords' || item === 'cannon' ? MINE_HOLDS[item] : 0;
  home.lode = home.ore;
  home.stock = 0;
  if (item === 'bows' || item === 'boats') world.terrain[source] = Terrain.Forest;
  const army = standAt(state.armies[0]!, home);
  army.soldiers = soldiers;
  return { state, army, home, source, trip: fetchTicks(home), make: item === null ? 0 : MAKE_TICKS[item] };
}

describe('producing', () => {
  it('sends a party for wood first: out, three seconds at the tree, and home with enough for three', () => {
    const { state, army, home, source, trip, make } = workshop('bows');
    const reach = (home.fetch.length - 1) * 10;
    expect(GATHER_TICKS).toBe(30);
    expect(trip).toBe(2 * reach + GATHER_TICKS);
    expect(foresee(state, army, home, 'produce', Posture.Neutral)).toMatchObject({ verdict: 'ok', amount: 5 });
    step(state, [produce(army, home)]);
    expect(army.order).toMatchObject({ kind: 'produce', settlement: home.id });
    for (let tick = 1; tick < trip; tick++) {
      expect(army.fetching).toBe(tick);
      // The tree comes down when the stop at it is over, and its wood is the village's from then on.
      const down = tick >= reach + GATHER_TICKS;
      expect(state.felled).toEqual(down ? [source] : []);
      expect(home.stock).toBe(down ? 3 : 0);
      // Nothing is made while the party is out.
      expect(army).toMatchObject({ making: 0, made: 0 });
      expect(army.kit.bows).toBe(0);
      step(state, []);
    }
    expect(army.fetching).toBe(0);
    expect(state.tick).toBe(trip);
    // One tree of the two is left, and the tile is still a wood.
    expect(treesOn(state, source)).toBe(TREES_PER_TILE - 1);
    expect(state.world.terrain[source]).toBe(Terrain.Forest);
    // Then one bow after another, each handed over as soon as it is done.
    for (let made = 1; made <= 3; made++) {
      for (let tick = 0; tick < make; tick++) {
        expect(army.kit.bows).toBe(made - 1);
        step(state, []);
      }
      expect(army.kit.bows).toBe(made);
      expect(army).toMatchObject({ made, fetching: 0 });
      expect(home.stock).toBe(3 - made);
    }
    expect(state.tick).toBe(trip + 3 * make);
  });

  it('goes for another load when the first is used up, and stops when everyone has one', () => {
    const { state, army, home, source, trip, make } = workshop('bows');
    step(state, [produce(army, home)]);
    run(state, 2 * trip + 5 * make - 2);
    expect(army.kit.bows).toBe(4);
    step(state, []);
    expect(state.tick).toBe(2 * trip + 5 * make);
    expect(army.kit.bows).toBe(5);
    expect(state.felled).toEqual([source, source]);
    // Everyone has one: the work is over.
    step(state, []);
    expect(army.order).toBeNull();
    expect(state.reports.at(-1)).toMatchObject({ kind: 'produced', army: army.id, settlement: home.id, amount: 5 });
    step(state, []);
    expect(army).toMatchObject({ making: 0, made: 0, fetching: 0 });
    // What was fetched and not used lies ready for whoever comes next.
    expect(home.stock).toBe(1);
    expect(foresee(state, army, home, 'produce', Posture.Neutral)).toMatchObject({ verdict: 'ok', amount: 0 });
  });

  it('serves the captain first with a sword, and with a boat', () => {
    for (const item of ['swords', 'boats'] as const) {
      const { state, army, home, trip, make } = workshop(item, 2);
      step(state, [produce(army, home)]);
      run(state, trip + make - 1);
      expect(item === 'swords' ? army.kit.sword : army.kit.boat).toBe(true);
      expect(army.kit[item]).toBe(0);
      run(state, 2 * make);
      expect(army.kit[item]).toBe(2);
      step(state, []);
      expect(reportsOf(state, 'produced').at(-1)).toMatchObject({ amount: 3 });
    }
  });

  it('makes one cannon only, takes much longer over it, and a whole load of ore', () => {
    const { state, army, home, trip, make } = workshop('cannon');
    expect(make).toBeGreaterThanOrEqual(10 * MAKE_TICKS.swords);
    expect(craftTicks(home)).toBe(trip + make);
    expect(foresee(state, army, home, 'produce', Posture.Neutral).amount).toBe(1);
    step(state, [produce(army, home)]);
    for (let tick = 1; tick < trip + make; tick++) {
      expect(army.kit.cannon).toBe(false);
      step(state, []);
    }
    expect(army.kit.cannon).toBe(true);
    expect(home).toMatchObject({ ore: MINE_HOLDS.cannon - 1, stock: 0 });
    step(state, []);
    expect(army.order).toBeNull();
    expect(state.reports.at(-1)).toMatchObject({ kind: 'produced', amount: 1 });
    // A second one is not to be had.
    step(state, [produce(army, home)]);
    step(state, []);
    expect(army.order).toBeNull();
    expect(state.reports.at(-1)).toMatchObject({ kind: 'produced', amount: 0 });
  });

  it('goes on only while the army does not move: marching off ends it, and the item in hand is lost', () => {
    const { state, army, home, trip, make } = workshop('swords');
    step(state, [produce(army, home)]);
    run(state, trip + make + make / 2 - 1);
    expect(army.kit).toMatchObject({ sword: true, swords: 0 });
    expect(army.making).toBeGreaterThan(0);
    step(state, [{ type: 'move', army: army.id, x: home.x + 2, y: home.y }]);
    expect(army.order).toBeNull();
    step(state, []);
    expect(army).toMatchObject({ making: 0, made: 0, fetching: 0 });
    // Nothing is made on the march, nor while it stands somewhere else.
    run(state, 3 * make);
    expect(army.kit).toMatchObject({ sword: true, swords: 0 });
    // The ore of the sword that was left off is lost with it; the rest of what was fetched
    // stays in the village. Back there, the work begins again with a new sword, and no party
    // has to go first.
    expect(home).toMatchObject({ ore: MINE_HOLDS.swords - 3, stock: 1 });
    step(state, [produce(army, home)]);
    while (isMarching(army)) step(state, []);
    const back = state.tick;
    while (army.kit.swords === 0) {
      expect(army.fetching).toBe(0);
      step(state, []);
    }
    expect(state.tick - back).toBeGreaterThanOrEqual(make - 1);
    expect(state.tick - back).toBeLessThanOrEqual(make + 1);
  });

  it('a party called away before its stop in the mine is over brings nothing; after it, the ore is the village\'s', () => {
    const { state, army, home, make } = workshop('swords');
    const reach = (home.fetch.length - 1) * 10;
    const away: Command = { type: 'move', army: army.id, x: home.x + 2, y: home.y };
    step(state, [produce(army, home)]);
    run(state, reach + GATHER_TICKS - 2);
    expect(army.fetching).toBe(reach + GATHER_TICKS - 1);
    step(state, [away]);
    step(state, []);
    expect(army.fetching).toBe(0);
    expect(home).toMatchObject({ ore: MINE_HOLDS.swords, stock: 0 });
    // One tick more, and the ore is out of the mine.
    standAt(army, home);
    step(state, [produce(army, home)]);
    run(state, reach + GATHER_TICKS - 1);
    expect(home).toMatchObject({ ore: MINE_HOLDS.swords - 3, stock: 3 });
    step(state, [away]);
    run(state, make);
    expect(home).toMatchObject({ ore: MINE_HOLDS.swords - 3, stock: 3 });
    expect(army.kit).toMatchObject({ sword: false, swords: 0 });
  });

  it('begins once the army has marched to the middle of the settlement', () => {
    const { state, army, home } = workshop('bows');
    const out = home.sites.at(-1)!.path.at(-1)!;
    army.x = army.fromX = army.toX = (out % state.world.size) * POINTS_PER_TILE;
    army.y = army.fromY = army.toY = Math.floor(out / state.world.size) * POINTS_PER_TILE;
    step(state, [produce(army, home)]);
    expect(isMarching(army)).toBe(true);
    while (isMarching(army)) {
      expect(army).toMatchObject({ making: 0, fetching: 0 });
      step(state, []);
    }
    const away = Math.max(
      Math.abs((armyTile(state.world, army) % state.world.size) - home.x),
      Math.abs(Math.floor(armyTile(state.world, army) / state.world.size) - home.y),
    );
    expect(away).toBeLessThanOrEqual(1);
    step(state, []);
    expect(army.fetching).toBeGreaterThan(0);
  });

  it('is possible only in a settlement of one\'s own that makes something', () => {
    const { state, army, home } = workshop(null);
    expect(foresee(state, army, home, 'produce', Posture.Neutral).verdict).toBe('nothingMade');
    step(state, [produce(army, home)]);
    step(state, []);
    expect(army.order).toBeNull();
    expect(state.reports.at(-1)).toMatchObject({ kind: 'nothingMade', settlement: home.id });

    const other = state.settlements.find((place) => place.owner === NOBODY && place.makes !== null)!;
    standAt(army, other);
    expect(foresee(state, army, other, 'produce', Posture.Neutral).verdict).toBe('notYours');
    step(state, [produce(army, other)]);
    step(state, []);
    expect(army.order).toBeNull();
    expect(state.reports.at(-1)).toMatchObject({ kind: 'notYours', settlement: other.id });
    expect(army.kit).toMatchObject({ bows: 0, swords: 0, boats: 0, sword: false, boat: false, cannon: false });
  });

  it('does not give a sword to a soldier who has a bow', () => {
    const { state, army, home, trip, make } = workshop('swords', 4);
    army.kit.bows = 4;
    expect(foresee(state, army, home, 'produce', Posture.Neutral).amount).toBe(1);
    step(state, [produce(army, home)]);
    run(state, trip + make + 1);
    expect(army.kit).toMatchObject({ sword: true, swords: 0, bows: 4 });
    expect(state.reports.at(-1)).toMatchObject({ kind: 'produced', amount: 1 });
  });

  it('leaves a garrison with what its soldiers carry', () => {
    const { state, army, home } = workshop('swords', 20);
    army.kit.swords = 20;
    army.kit.boats = 20;
    step(state, [{ type: 'order', army: army.id, order: 'garrison', settlement: home.id, posture: Posture.Neutral }]);
    expect(home.garrison).toBe(10);
    expect(army.soldiers).toBe(10);
    expect(army.kit.swords).toBe(10);
    expect(army.kit.boats).toBeLessThanOrEqual(10);
    // Called back, they come as they are: the swords stayed with the garrison's own.
    step(state, [{ type: 'order', army: army.id, order: 'recall', settlement: home.id, posture: Posture.Aggressive }]);
    expect(army.soldiers).toBe(20);
    expect(army.kit.swords).toBe(10);
  });
});

describe('wood and ore run out', () => {
  it('when the trees of a tile are gone it is grassland, and the party goes to the nearest wood that is left', () => {
    const { state, army, home, source, trip, make } = workshop('bows', 9);
    const { world } = state;
    // A second wood, further out, where another of the village's fields is.
    const within = (tile: number, reach: number): boolean =>
      Math.max(Math.abs((tile % world.size) - home.x), Math.abs(Math.floor(tile / world.size) - home.y)) <= reach;
    const second = home.sites
      .map((site) => site.path.at(-1)!)
      .filter((tile) => tile !== source && within(tile, 6))
      .at(-1)!;
    world.terrain[second] = Terrain.Forest;
    step(state, [produce(army, home)]);
    // Two loads fell the two trees of the first tile.
    run(state, 2 * trip + 6 * make - 1);
    expect(army.kit.bows).toBe(6);
    expect(state.felled).toEqual([source, source]);
    expect(world.terrain[source]).toBe(Terrain.Grass);
    expect(treesOn(state, source)).toBe(0);
    // The way now leads to the second wood, and the third load comes from there.
    expect(home.fetch[0]).toBe(home.y * world.size + home.x);
    expect(home.fetch.at(-1)).toBe(second);
    run(state, fetchTicks(home) + 3 * make);
    expect(army.kit.bows).toBe(9);
    expect(state.felled).toEqual([source, source, second]);
    expect(world.terrain[second]).toBe(Terrain.Forest);
    step(state, []);
    expect(state.reports.at(-1)).toMatchObject({ kind: 'produced', amount: 9 });
  });

  it('with no wood left within reach the work stops, and says how far it got', () => {
    const { state, army, home, trip, make } = workshop('bows', 9);
    expect(isSpent(home)).toBe(false);
    step(state, [produce(army, home)]);
    run(state, 2 * trip + 6 * make - 1);
    expect(army.kit.bows).toBe(6);
    expect(home.fetch).toEqual([]);
    expect(isSpent(home)).toBe(true);
    step(state, []);
    expect(army.order).toBeNull();
    expect(state.reports.at(-1)).toMatchObject({ kind: 'spent', army: army.id, settlement: home.id, amount: 6 });
    expect(foresee(state, army, home, 'produce', Posture.Neutral)).toMatchObject({ verdict: 'spent', amount: 0 });
    // Asked again, it says so at once.
    step(state, [produce(army, home)]);
    expect(army.order).toBeNull();
    expect(state.reports.at(-1)).toMatchObject({ kind: 'spent', amount: 0 });
  });

  it('a party that finds its tree gone comes home with nothing', () => {
    const { state, army, home, source, trip } = workshop('bows');
    step(state, [produce(army, home)]);
    run(state, 5);
    // Somebody else has had the trees in the meantime.
    state.world.terrain[source] = Terrain.Grass;
    run(state, trip - 6);
    expect(army.fetching).toBe(0);
    expect(state.felled).toEqual([]);
    expect(home.stock).toBe(0);
    // With no other wood in reach, that is the end of it.
    expect(home.fetch).toEqual([]);
    step(state, []);
    expect(army.order).toBeNull();
    expect(state.reports.at(-1)).toMatchObject({ kind: 'spent', amount: 0 });
  });

  it('a mine holds only so much ore, and is worked out when it is gone', () => {
    const { state, army, home, trip, make } = workshop('swords', 9);
    home.ore = 4;
    // Ten could carry a sword, and there is ore for four.
    expect(foresee(state, army, home, 'produce', Posture.Neutral)).toMatchObject({ verdict: 'ok', amount: 4 });
    step(state, [produce(army, home)]);
    run(state, trip + 3 * make - 1);
    expect(home).toMatchObject({ ore: 1, stock: 0 });
    expect(army.kit).toMatchObject({ sword: true, swords: 2 });
    // The second party brings what is left: enough for one.
    run(state, trip + make);
    expect(home).toMatchObject({ ore: 0, stock: 0 });
    expect(army.kit.swords).toBe(3);
    expect(isSpent(home)).toBe(true);
    step(state, []);
    expect(army.order).toBeNull();
    expect(state.reports.at(-1)).toMatchObject({ kind: 'spent', settlement: home.id, amount: 4 });
    expect(foresee(state, army, home, 'produce', Posture.Neutral)).toMatchObject({ verdict: 'spent', amount: 0 });
    // The mine itself is still there.
    expect(home.mine).toBeGreaterThanOrEqual(0);
    expect(home.makes).toBe('swords');
  });

  it('two armies at work in one village each use their own ore: nothing is used twice', () => {
    const { state, army, home, trip, make } = workshop('cannon');
    const square = home.y * state.world.size + home.x;
    const other = standAt(createArmy(state.world, state.nextArmyId, PLAYER, square, 5, 30, 'Edda'), home);
    state.armies.push(other);
    state.nextArmyId += 1;
    step(state, [produce(army, home), produce(other, home)]);
    for (let tick = 0; tick < 2 * (trip + make) + 50; tick++) {
      expect(home.stock).toBeGreaterThanOrEqual(0);
      step(state, []);
    }
    expect(army.kit.cannon).toBe(true);
    expect(other.kit.cannon).toBe(true);
    expect(home).toMatchObject({ ore: MINE_HOLDS.cannon - 2, stock: 0 });
    expect(reportsOf(state, 'produced')).toHaveLength(2);
  });

  it('goes on identically after a save and load while a party is out', () => {
    const { state, army, home, trip, make } = workshop('bows', 9);
    step(state, [produce(army, home)]);
    run(state, 20);
    expect(army.fetching).toBe(21);
    const copy = JSON.parse(JSON.stringify(state)) as GameState;
    const until = state.tick + 2 * trip + 6 * make + 50;
    while (state.tick < until) step(state, []);
    while (copy.tick < until) step(copy, []);
    expect(JSON.stringify(copy)).toBe(JSON.stringify(state));
    expect(state.felled).toHaveLength(2);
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

function gameOf(world: World, armies: Army[]): GameState {
  return {
    seed: 0,
    tick: 0,
    rng: createRng(1),
    world,
    settlements: [],
    villagers: [],
    nextVillagerId: 0,
    armies,
    nextArmyId: armies.length,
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
}

/** Two armies a few tiles apart on a plain, the player's to the west. */
function field(mine: number, theirs: number): { state: GameState; army: Army; foe: Army } {
  const world = plain(20);
  const army = createArmy(world, 0, PLAYER, 10 * world.size + 3, mine, CARRY_DAYS);
  const foe = createArmy(world, 1, RAIDERS, 10 * world.size + 10, theirs, CARRY_DAYS);
  return { state: gameOf(world, [army, foe]), army, foe };
}

function attack(army: Army, foe: Army, posture: Posture): Command {
  return { type: 'attack', army: army.id, target: foe.id, posture };
}

/** Fights an attack that has been ordered out, and returns the report it ended with. */
function fightOut(state: GameState, army: Army): Report {
  for (let ticks = 0; ticks < 20_000 && (army.order !== null || state.battles.length > 0); ticks++) step(state, []);
  expect(state.battles).toEqual([]);
  return state.reports.at(-1)!;
}

describe('weapons in a fight', () => {
  it('soldiers with swords beat the same number without', () => {
    const bare = field(20, 20);
    expect(foreseeClash(bare.state, bare.army, bare.foe, Posture.Neutral).end).toBe('repulsed');
    const armed = field(20, 20);
    armed.army.kit.swords = 20;
    expect(foreseeClash(armed.state, armed.army, armed.foe, Posture.Neutral).end).toBe('surrendered');
    step(armed.state, [attack(armed.army, armed.foe, Posture.Neutral)]);
    expect(fightOut(armed.state, armed.army).kind).toBe('surrendered');
    // And the other way round: an enemy with swords beats off an attack that would have won.
    const even = field(24, 20);
    expect(foreseeClash(even.state, even.army, even.foe, Posture.Neutral).end).toBe('surrendered');
    even.foe.kit.swords = 20;
    expect(foreseeClash(even.state, even.army, even.foe, Posture.Neutral).end).toBe('repulsed');
  });

  it('a sword counts for half a soldier more: twenty with swords are a match for thirty without', () => {
    const lost = (swords: number, soldiers: number): number => {
      const { state, army, foe } = field(soldiers, 20);
      army.kit.swords = swords;
      return foreseeClash(state, army, foe, Posture.Aggressive).lost;
    };
    expect(lost(20, 20)).toBeLessThan(lost(0, 20));
    expect(Math.abs(lost(20, 20) - lost(0, 30))).toBeLessThanOrEqual(2);
    // The captain's own sword counts too, for a little: somewhere between a few against a
    // few more it is what wins the fight.
    let turned = 0;
    for (let mine = 2; mine <= 12; mine++) {
      for (let theirs = mine; theirs <= mine + 3; theirs++) {
        const { state, army, foe } = field(mine, theirs);
        const before = foreseeClash(state, army, foe, Posture.Aggressive);
        army.kit.sword = true;
        const after = foreseeClash(state, army, foe, Posture.Aggressive);
        // It never makes a fight worse.
        expect(before.end === 'repulsed' || after.end !== 'repulsed').toBe(true);
        if (before.end === 'repulsed' && after.end !== 'repulsed') turned += 1;
      }
    }
    expect(turned).toBeGreaterThan(0);
  });

  it('archers loose a volley before the two sides meet, which nobody answers', () => {
    const { state, army, foe } = field(20, 20);
    army.kit.bows = 20;
    step(state, [attack(army, foe, Posture.Aggressive)]);
    while (state.battles.length === 0) step(state, []);
    // The fight is one tick old: the volley has told, and nothing else could have yet.
    const battle = state.battles[0]!;
    expect(battle.ticks).toBe(1);
    expect(battle.defendersLost).toBeGreaterThanOrEqual(1);
    expect(battle.attackersLost).toBe(0);
    expect(foe.soldiers).toBe(20 - battle.defendersLost);
    // It turns a fight between equals.
    const bare = field(20, 20);
    expect(foreseeClash(bare.state, bare.army, bare.foe, Posture.Neutral).end).toBe('repulsed');
    const bowmen = field(20, 20);
    bowmen.army.kit.bows = 20;
    expect(foreseeClash(bowmen.state, bowmen.army, bowmen.foe, Posture.Neutral).end).toBe('surrendered');
  });

  it('archers stand behind the others, and are struck only when nobody else is left', () => {
    const { state, army, foe } = field(20, 30);
    army.kit.bows = 8;
    step(state, [attack(army, foe, Posture.Aggressive)]);
    while (state.battles.length === 0) step(state, []);
    while (state.battles.length > 0 && army.soldiers > 8) {
      expect(army.kit.bows).toBe(8);
      step(state, []);
    }
    // Twelve stood in front, and it was they who fell.
    expect(army.kit.bows).toBeLessThanOrEqual(8);
    expect(army.kit.bows).toBe(Math.min(8, army.soldiers));
  });

  it('a cannon fires every five seconds, and every shot kills three at once', () => {
    const { state, army, foe } = field(100, 100);
    army.kit.cannon = true;
    step(state, [attack(army, foe, Posture.Neutral)]);
    while (state.battles.length === 0) step(state, []);
    const battle = state.battles[0]!;
    let shots = 0;
    while (state.battles.length > 0 && battle.ticks < 160) {
      const dead = battle.defendersLost;
      const fired = battle.ticks % 50 === 49;
      step(state, []);
      if (state.battles.length === 0) break;
      if (fired) {
        // Three dead in one tick, though this attack spares every second man it strikes down.
        expect(battle.defendersLost - dead).toBeGreaterThanOrEqual(3);
        shots += 1;
      } else {
        expect(battle.defendersLost - dead).toBeLessThanOrEqual(1);
      }
    }
    expect(shots).toBeGreaterThanOrEqual(2);
  });

  it('a cannon stays silent in an attack fought without killing', () => {
    const forecast = (cannon: boolean, posture: Posture) => {
      const { state, army, foe } = field(30, 20);
      army.kit.cannon = cannon;
      return foreseeClash(state, army, foe, posture);
    };
    expect(forecast(true, Posture.Passive)).toEqual(forecast(false, Posture.Passive));
    expect(forecast(true, Posture.Passive).fallen).toBe(0);
    // In the other two it kills, and saves the attacker men.
    expect(forecast(true, Posture.Neutral).fallen).toBeGreaterThan(forecast(false, Posture.Neutral).fallen);
    expect(forecast(true, Posture.Aggressive).lost).toBeLessThan(forecast(false, Posture.Aggressive).lost);
  });

  it.each([
    [20, 20, { swords: 20 }],
    [20, 24, { swords: 10, bows: 6 }],
    [30, 30, { bows: 12, cannon: true }],
    [16, 20, { swords: 8, bows: 8, sword: true, cannon: true }],
    [12, 20, { bows: 12 }],
  ] as const)('%i against %i with weapons: goes as it was foretold', (mine, theirs, kit) => {
    for (const posture of POSTURES) {
      const { state, army, foe } = field(mine, theirs);
      Object.assign(army.kit, kit);
      const forecast = foreseeClash(state, army, foe, posture);
      step(state, [attack(army, foe, posture)]);
      const end = fightOut(state, army);
      expect({ end: end.kind, lost: end.lost, fallen: end.fallen, joined: end.amount }).toEqual({
        end: forecast.end,
        lost: forecast.lost,
        fallen: forecast.fallen,
        joined: forecast.joined,
      });
      // Nobody is left carrying two weapons, and nobody's weapon is left over.
      expect(army.kit.bows + army.kit.swords).toBeLessThanOrEqual(army.soldiers);
      expect(army.kit.bows).toBeGreaterThanOrEqual(0);
      expect(army.kit.swords).toBeGreaterThanOrEqual(0);
    }
  });

  it('the dead take their weapons and boats with them; those who come over bring none', () => {
    const { state, army, foe } = field(30, 20);
    army.kit.swords = 30;
    army.kit.boats = 30;
    foe.kit.swords = 20;
    step(state, [attack(army, foe, Posture.Neutral)]);
    const end = fightOut(state, army);
    expect(end.kind).toBe('surrendered');
    expect(end.lost).toBeGreaterThan(0);
    const mine = 30 - end.lost;
    expect(army.soldiers).toBe(mine + end.amount);
    expect(army.kit.swords).toBe(mine);
    expect(army.kit.boats).toBeLessThanOrEqual(mine);
    expect(army.kit.boats).toBeGreaterThanOrEqual(mine - 2);
  });

  it('a spared soldier keeps his sword, and has it back when the attack is beaten off', () => {
    const { state, army, foe } = field(24, 20);
    foe.kit.swords = 20;
    step(state, [attack(army, foe, Posture.Passive)]);
    while (state.battles.length === 0) step(state, []);
    while ((state.battles[0]?.spared ?? 9) < 2) step(state, []);
    if (state.battles.length > 0) {
      expect(state.battles[0]).toMatchObject({ sparedSoldiers: 2, sparedSwords: 2 });
      expect(foe.kit.swords).toBe(20);
    }
    expect(fightOut(state, army).kind).toBe('repulsed');
    expect(foe).toMatchObject({ soldiers: 20 });
    expect(foe.kit.swords).toBe(20);
  });
});

/** A plain cut in two by a strip of sea three tiles wide, with or without a way round it in the north. */
function strait(bridge: boolean): World {
  const world = plain(40);
  for (let y = bridge ? 4 : 0; y < world.size; y++) {
    for (let x = 18; x <= 20; x++) world.terrain[y * world.size + x] = Terrain.Sea;
  }
  return world;
}

/** The player's army west of the strait, with boats for so many of its twenty soldiers. */
function shore(world: World, boats: number, captainBoat = true): { state: GameState; army: Army } {
  const army = createArmy(world, 0, PLAYER, 20 * world.size + 12, 20, CARRY_DAYS);
  army.kit.boats = boats;
  army.kit.boat = captainBoat;
  return { state: gameOf(world, [army]), army };
}

const across: Command = { type: 'move', army: 0, x: 28, y: 20 };

describe('boats', () => {
  it('an army whose captain has no boat cannot cross water', () => {
    const { state, army } = shore(strait(false), 20, false);
    step(state, [across]);
    expect(isMarching(army)).toBe(false);
    expect(state.reports.at(-1)?.kind).toBe('noWay');
    // With a way round by land it goes round.
    const round = shore(strait(true), 0, false);
    step(round.state, [across]);
    expect(isMarching(round.army)).toBe(true);
    while (isMarching(round.army)) {
      expect(round.state.world.terrain[armyTile(round.state.world, round.army)]).not.toBe(Terrain.Sea);
      step(round.state, []);
    }
    expect(armyTile(round.state.world, round.army)).toBe(20 * 40 + 28);
  });

  it('with a boat for everyone the whole army crosses, at a boat\'s pace', () => {
    const { state, army } = shore(strait(true), 20);
    step(state, [across]);
    let afloat = 0;
    while (isMarching(army)) {
      if (state.world.terrain[armyTile(state.world, army)] === Terrain.Sea) afloat += 1;
      step(state, []);
    }
    expect(armyTile(state.world, army)).toBe(20 * 40 + 28);
    expect(state.armies).toEqual([army]);
    expect(army.soldiers).toBe(20);
    // Three tiles of water, straight across, at five points a tick.
    expect(afloat).toBeGreaterThanOrEqual((3 * POINTS_PER_TILE) / AFLOAT - 10);
    expect(afloat).toBeLessThanOrEqual((3 * POINTS_PER_TILE) / AFLOAT + 10);
    expect(reportsOf(state, 'leftBehind')).toEqual([]);
  });

  it('soldiers without boats stay on the shore, with their share of the food and the weapons', () => {
    const { state, army } = shore(strait(false), 8);
    army.kit.swords = 10;
    army.kit.bows = 5;
    const food = army.food;
    step(state, [across]);
    while (state.armies.length === 1) step(state, []);
    const band = state.armies[1]!;
    expect(band).toMatchObject({ id: 1, owner: PLAYER, lead: false, name: '', follows: army.id, soldiers: 12, order: null });
    expect(army.soldiers).toBe(8);
    expect(state.nextArmyId).toBe(2);
    expect(state.reports.at(-1)).toMatchObject({ kind: 'leftBehind', army: army.id, amount: 12 });
    // Food by heads, the captain counted with those who sail.
    expect(band.food).toBe(Math.floor((food * 12) / 21));
    expect(army.food + band.food).toBe(food);
    // Weapons in proportion, and they have no boats.
    expect(band.kit).toMatchObject({ boats: 0, boat: false, sword: false, cannon: false });
    expect(band.kit.swords + army.kit.swords).toBe(10);
    expect(band.kit.bows + army.kit.bows).toBe(5);
    expect(band.kit.swords).toBe(6);
    expect(band.kit.bows).toBe(3);
    expect(army.kit.swords + army.kit.bows).toBeLessThanOrEqual(8);
    expect(army.kit.boats).toBe(8);
    // They stand on the shore the army left from, on dry land.
    expect(state.world.terrain[armyTile(state.world, band)]).not.toBe(Terrain.Sea);
    expect(armyTile(state.world, band) % 40).toBe(17);
    expect(state.world.terrain[armyTile(state.world, army)]).toBe(Terrain.Sea);
  });

  it('those left behind go round by land where there is a way, and are one army with it again', () => {
    const { state, army } = shore(strait(true), 8);
    const food = army.food;
    step(state, [across]);
    while (state.armies.length === 1) step(state, []);
    const band = state.armies[1]!;
    while (isMarching(army)) step(state, []);
    expect(armyTile(state.world, army)).toBe(20 * 40 + 28);
    // The band is on its way round, over land all the way.
    let ticks = 0;
    while (state.armies.length === 2 && ticks < 5000) {
      expect(state.world.terrain[armyTile(state.world, band)]).not.toBe(Terrain.Sea);
      step(state, []);
      ticks += 1;
    }
    expect(state.armies).toEqual([army]);
    expect(army.soldiers).toBe(20);
    // Their food is together again: all that is gone is what twenty-one ate on the way.
    const eaten = Math.floor(state.tick / TICKS_PER_DAY) * 21;
    expect(army.food).toBe(food - eaten);
    expect(state.reports.at(-1)).toMatchObject({ kind: 'rejoined', army: army.id, amount: 12 });
    // It took them far longer than the crossing took the army.
    expect(ticks).toBeGreaterThan(200);
  });

  it('where there is no way they wait on the shore, eat what they have, and then melt away', () => {
    const { state, army } = shore(strait(false), 8);
    army.food = 21 * 4;
    step(state, [across]);
    while (state.armies.length === 1) step(state, []);
    const band = state.armies[1]!;
    const stood = armyTile(state.world, band);
    expect(band.food).toBe(48);
    // Those who sailed find plenty to eat on the other side.
    army.food = 5000;
    // Four days of food for twelve: they wait, and do not stir.
    days(state, 3);
    expect(state.armies).toContain(band);
    expect(armyTile(state.world, band)).toBe(stood);
    expect(isMarching(band)).toBe(false);
    expect(band.soldiers).toBe(12);
    expect(band.morale).toBe(100);
    // Then they go hungry: five days take their heart, and after that they leave one in ten a day.
    days(state, 3);
    expect(band.food).toBe(0);
    expect(band.morale).toBeLessThan(100);
    expect(band.soldiers).toBe(12);
    days(state, 6);
    expect(band.soldiers).toBeLessThan(12);
    days(state, 40);
    expect(state.armies.every((other) => other.follows < 0)).toBe(true);
    expect(army.soldiers).toBe(8);
  });

  it('those left behind take no orders, and are gone when their army is', () => {
    const { state, army } = shore(strait(false), 8);
    step(state, [across]);
    while (state.armies.length === 1) step(state, []);
    const band = state.armies[1]!;
    step(state, [{ type: 'move', army: band.id, x: 5, y: 5 }]);
    expect(isMarching(band)).toBe(false);
    expect(state.messengers).toEqual([]);
    state.armies.splice(state.armies.indexOf(army), 1);
    step(state, []);
    expect(state.armies).toEqual([]);
  });

  it('when the army comes back to their shore they are with it again', () => {
    const { state, army } = shore(strait(false), 8);
    step(state, [across]);
    while (isMarching(army)) step(state, []);
    expect(state.armies).toHaveLength(2);
    const band = state.armies[1]!;
    const shoreTile = armyTile(state.world, band);
    step(state, [{ type: 'move', army: army.id, x: shoreTile % 40, y: Math.floor(shoreTile / 40) }]);
    while (state.armies.length === 2) step(state, []);
    expect(army.soldiers).toBe(20);
    expect(army.kit.boats).toBe(8);
    expect(state.world.terrain[armyTile(state.world, army)]).not.toBe(Terrain.Sea);
  });

  it('a messenger has a boat of his own: an order reaches a captain across the water', () => {
    const world = strait(false);
    const lead = createArmy(world, 0, PLAYER, 20 * world.size + 12, 20, CARRY_DAYS);
    const captain = createArmy(world, 1, PLAYER, 20 * world.size + 28, 10, CARRY_DAYS, 'Edda');
    const state = gameOf(world, [lead, captain]);
    step(state, [{ type: 'move', army: captain.id, x: 30, y: 30 }]);
    expect(state.messengers).toHaveLength(1);
    let wet = 0;
    while (state.messengers.length > 0) {
      if (world.terrain[armyTile(world, state.messengers[0]!)] === Terrain.Sea) wet += 1;
      step(state, []);
    }
    expect(wet).toBeGreaterThan(10);
    expect(isMarching(captain)).toBe(true);
    expect(reportsOf(state, 'delivered')).toHaveLength(1);
  });

  it('goes on identically after a save and load in the middle of a crossing', () => {
    const run = (state: GameState, until: number): GameState => {
      while (state.tick < until) step(state, []);
      return state;
    };
    const { state } = shore(strait(true), 8);
    step(state, [across]);
    while (state.armies.length === 1) step(state, []);
    run(state, state.tick + 20);
    const copy = JSON.parse(JSON.stringify(state)) as GameState;
    expect(JSON.stringify(run(copy, 4000))).toBe(JSON.stringify(run(state, 4000)));
    expect(state.armies).toHaveLength(1);
  });
});
