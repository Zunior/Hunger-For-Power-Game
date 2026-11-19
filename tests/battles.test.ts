import { describe, expect, it } from 'vitest';
import {
  CARRY_DAYS,
  FIRST_RIVAL,
  PLAYER,
  RAIDERS,
  armySpeed,
  armyTile,
  createArmy,
  isMarching,
  isSea,
  type Army,
} from '../src/sim/armies';
import {
  BREAK_BELOW,
  defendersOf,
  foreseeAssault,
  foreseeClash,
  isFighting,
  militiaOf,
  siegeOf,
  standingAgainst,
  type Forecast,
} from '../src/sim/battles';
import { TICKS_PER_DAY } from '../src/sim/calendar';
import type { Command } from '../src/sim/commands';
import { foresee } from '../src/sim/orders';
import { findPath } from '../src/sim/pathfinding';
import { Posture } from '../src/sim/posture';
import type { Report } from '../src/sim/reports';
import { createRng } from '../src/sim/rng';
import {
  MUSTER_REACH,
  NOBODY,
  houseCount,
  tilesFromHouses,
  type Settlement,
} from '../src/sim/settlements';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { callHome } from '../src/sim/villagers';
import { POINTS_PER_TILE, SEA_LEVEL, Terrain, type World } from '../src/sim/world/world';
import { createWeather } from '../src/sim/weather';
import { noSheep } from '../src/sim/sheep';

const POSTURES = [Posture.Passive, Posture.Neutral, Posture.Aggressive] as const;
const SEEDS = [1, 2, 3, 123];
/** Where the two armies of a field stand at the start: the player's to the west. */
const MINE = { x: 3, y: 10 };
const THEIRS = { x: 10, y: 10 };

/** Open level grassland. */
function plain(size: number): World {
  return {
    size,
    heights: new Array<number>((size + 1) * (size + 1)).fill(SEA_LEVEL + 10),
    terrain: new Array<Terrain>(size * size).fill(Terrain.Grass),
  };
}

/** Lifts every tile corner whose column passes the test, which makes a step across the map. */
function raise(world: World, by: number, where: (cornerX: number) => boolean): void {
  for (let y = 0; y <= world.size; y++) {
    for (let x = 0; x <= world.size; x++) {
      if (where(x)) world.heights[y * (world.size + 1) + x]! += by;
    }
  }
}

interface Field {
  state: GameState;
  army: Army;
  foe: Army;
}

/** Two armies facing each other across a few tiles, the player's with `mine` soldiers. */
function field(mine: number, theirs: number, world: World = plain(20)): Field {
  const army = createArmy(world, 0, PLAYER, MINE.y * world.size + MINE.x, mine, CARRY_DAYS);
  const foe = createArmy(world, 1, RAIDERS, THEIRS.y * world.size + THEIRS.x, theirs, CARRY_DAYS);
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

function attack(army: Army, foe: Army, posture: Posture): Command {
  return { type: 'attack', army: army.id, target: foe.id, posture };
}

/**
 * Runs until the army has nothing more to do and nobody is fighting; returns the report the
 * fight ended with. A captain who comes forward in a place just taken is another story.
 */
function fightOut(state: GameState, army: Army, limit = 20_000): Report {
  for (let ticks = 0; ticks < limit && (army.order !== null || state.battles.length > 0); ticks++) step(state, []);
  expect(state.battles).toEqual([]);
  return state.reports.filter((report) => report.kind !== 'captain').at(-1)!;
}

/** Orders the attack and fights it out. */
function clash(mine: number, theirs: number, posture: Posture, world?: World): Field & { end: Report } {
  const all = field(mine, theirs, world);
  step(all.state, [attack(all.army, all.foe, posture)]);
  return { ...all, end: fightOut(all.state, all.army) };
}

function tilesApart(world: World, a: Army, b: Army): number {
  const from = armyTile(world, a);
  const to = armyTile(world, b);
  return Math.max(
    Math.abs((from % world.size) - (to % world.size)),
    Math.abs(Math.floor(from / world.size) - Math.floor(to / world.size)),
  );
}

function days(state: GameState, count: number): void {
  for (let tick = 0; tick < count * TICKS_PER_DAY; tick++) step(state, []);
}

describe('a fight between two armies', () => {
  it('begins when the attacker reaches its enemy, and holds both where they stand', () => {
    const { state, army, foe } = field(30, 20);
    step(state, [attack(army, foe, Posture.Neutral)]);
    expect(isMarching(army)).toBe(true);
    expect(army.order).toMatchObject({ kind: 'attack', army: foe.id, settlement: -1 });
    expect(state.battles).toEqual([]);
    let ticks = 0;
    while (state.battles.length === 0 && ticks < 2000) {
      step(state, []);
      ticks += 1;
    }
    expect(tilesApart(state.world, army, foe)).toBe(1);
    expect(isMarching(army)).toBe(false);
    expect(isMarching(foe)).toBe(false);
    expect(isFighting(state, army.id)).toBe(true);
    expect(isFighting(state, foe.id)).toBe(true);
    expect(state.battles[0]).toMatchObject({ attacker: army.id, army: foe.id, settlement: -1, attackers: 30, defenders: 20 });
    expect(state.reports.at(-1)).toMatchObject({ kind: 'attacked', army: army.id, amount: 20, by: PLAYER, against: RAIDERS });
  });

  it.each([
    [30, 20],
    [34, 20],
    [40, 20],
    [20, 10],
    [150, 80],
  ])('%i against %i: an army half as strong again wins whichever way it fights', (mine, theirs) => {
    const ends = ['surrendered', 'surrendered', 'destroyed'];
    for (const posture of POSTURES) {
      const { state, army, end } = clash(mine, theirs, posture);
      expect(end.kind).toBe(ends[posture]);
      expect(army.soldiers).toBeGreaterThan(mine / 2);
      expect(army.morale).toBeGreaterThanOrEqual(BREAK_BELOW);
      expect(army.order).toBeNull();
      expect(state.armies).toEqual([army]);
    }
  });

  it.each([
    [24, 20],
    [26, 20],
    [100, 80],
  ])('%i against %i: an army only a little stronger wins only if it kills', (mine, theirs) => {
    // Soldiers who must not kill fight with one hand tied.
    const spare = clash(mine, theirs, Posture.Passive);
    expect(spare.end).toMatchObject({ kind: 'repulsed', fallen: 0 });
    expect(spare.foe.soldiers).toBe(theirs);
    expect(clash(mine, theirs, Posture.Neutral).end.kind).toBe('surrendered');
    expect(clash(mine, theirs, Posture.Aggressive).end.kind).toBe('destroyed');
  });

  it.each([
    [20, 30],
    [10, 20],
    [50, 100],
  ])('%i against %i: the weaker army is beaten back at every posture', (mine, theirs) => {
    for (const posture of POSTURES) {
      const { state, foe, end } = clash(mine, theirs, posture);
      expect(end.kind).toBe('repulsed');
      expect(end.lost).toBeGreaterThan(end.fallen);
      expect(state.armies).toContain(foe);
      expect(foe.soldiers).toBe(theirs - end.fallen);
    }
  });

  it('fails between equals: to win, the attacker has to be the stronger', () => {
    const { end } = clash(20, 20, Posture.Neutral);
    expect(end.kind).toBe('repulsed');
  });

  it('sends a beaten attacker running, and leaves it with no heart for another attack', () => {
    const { state, army, foe } = field(20, 30);
    step(state, [attack(army, foe, Posture.Neutral)]);
    while (state.reports.at(-1)?.kind !== 'repulsed') step(state, []);
    expect(army.morale).toBeLessThan(BREAK_BELOW);
    expect(army.order).toBeNull();
    expect(isMarching(army)).toBe(true);
    while (isMarching(army)) step(state, []);
    expect(tilesApart(state.world, army, foe)).toBeGreaterThanOrEqual(6);

    const reports = state.nextReportId;
    step(state, [attack(army, foe, Posture.Aggressive)]);
    expect(state.reports.at(-1)).toMatchObject({ kind: 'unwilling', army: army.id });
    expect(state.nextReportId).toBe(reports + 1);
    expect(army.order).toBeNull();
    expect(isMarching(army)).toBe(false);
    // Some quiet days with food put the heart back.
    days(state, 3);
    step(state, [attack(army, foe, Posture.Aggressive)]);
    expect(army.order).not.toBeNull();
  });

  it('will not be led into a fight by a captain with no soldiers', () => {
    const { state, army, foe } = field(0, 5);
    step(state, [attack(army, foe, Posture.Neutral)]);
    expect(state.reports.at(-1)?.kind).toBe('unwilling');
    expect(army.order).toBeNull();
  });

  it('is decided by higher ground', () => {
    // On the level, 24 beat 20.
    expect(clash(24, 20, Posture.Neutral).end.kind).toBe('surrendered');
    // The same enemy on a rise holds.
    const rise = plain(20);
    raise(rise, 12, (x) => x >= THEIRS.x);
    expect(clash(24, 20, Posture.Neutral, rise).end.kind).toBe('repulsed');
    // Equals: the attack fails on the level, and succeeds coming down from a height.
    expect(clash(20, 20, Posture.Neutral).end.kind).toBe('repulsed');
    const height = plain(20);
    raise(height, 12, (x) => x < THEIRS.x);
    expect(clash(20, 20, Posture.Neutral, height).end.kind).toBe('surrendered');
  });

  it('is decided by hunger: an empty stomach weakens, and days of it break the heart', () => {
    // Equals, but the enemy has nothing to eat.
    const starved = field(20, 20);
    starved.foe.food = 0;
    step(starved.state, [attack(starved.army, starved.foe, Posture.Neutral)]);
    expect(fightOut(starved.state, starved.army).kind).toBe('surrendered');

    // A stronger attacker wins fed, and loses with empty packs.
    expect(clash(24, 20, Posture.Neutral).end.kind).toBe('surrendered');
    const hungry = field(24, 20);
    hungry.army.food = 0;
    step(hungry.state, [attack(hungry.army, hungry.foe, Posture.Neutral)]);
    expect(fightOut(hungry.state, hungry.army).kind).toBe('repulsed');

    // Two days without food cost 40 morale; with food found since, that alone loses the fight.
    const shaken = field(24, 20);
    shaken.army.morale = 60;
    step(shaken.state, [attack(shaken.army, shaken.foe, Posture.Neutral)]);
    expect(fightOut(shaken.state, shaken.army).kind).toBe('repulsed');
  });

  it('favours an army attacked in a wood, and goes against one standing in a river', () => {
    expect(clash(22, 20, Posture.Neutral).end.kind).toBe('surrendered');
    const wood = plain(20);
    wood.terrain[THEIRS.y * wood.size + THEIRS.x] = Terrain.Forest;
    expect(clash(22, 20, Posture.Neutral, wood).end.kind).toBe('repulsed');

    expect(clash(20, 20, Posture.Neutral).end.kind).toBe('repulsed');
    const ford = plain(20);
    ford.terrain[THEIRS.y * ford.size + THEIRS.x] = Terrain.River;
    expect(clash(20, 20, Posture.Neutral, ford).end.kind).toBe('surrendered');
  });

  it('needs a harder way of fighting the closer the two are matched', () => {
    // Going for the kill counts for more men: 20 beat 20 only with no mercy shown.
    expect(clash(20, 20, Posture.Aggressive).end.kind).toBe('destroyed');
    expect(clash(22, 20, Posture.Passive).end.kind).toBe('repulsed');
    expect(clash(22, 20, Posture.Neutral).end.kind).toBe('surrendered');
  });

  describe('the way the attack is fought decides who lives', () => {
    it('without killing: nobody of the enemy dies, and one in two of them changes sides', () => {
      const { state, army, foe, end } = clash(30, 20, Posture.Passive);
      expect(end).toMatchObject({ kind: 'surrendered', lost: 7, fallen: 0, amount: 10, by: PLAYER, against: RAIDERS });
      expect(state.armies).toEqual([army]);
      // Every one of them was alive to lay down his arms.
      expect(foe.soldiers).toBe(20);
      expect(army.soldiers).toBe(30 - 7 + 10);
      expect(isMarching(army)).toBe(false);
      // Winning puts heart into an army.
      expect(army.morale).toBeGreaterThan(70);
    });

    it('until they yield: one in two of those struck down is killed', () => {
      const before = field(30, 20);
      const packs = before.army.food;
      const { state, army, foe, end } = clash(30, 20, Posture.Neutral);
      expect(end).toMatchObject({ kind: 'surrendered', lost: 4, fallen: 4, amount: 8 });
      expect(state.armies).toEqual([army]);
      expect(army.soldiers).toBe(30 - 4 + 8);
      // Those who come over bring their rations.
      expect(army.food).toBeGreaterThan(packs - 3 * 31 + 8 * (CARRY_DAYS - 3));
      expect(foe.soldiers).toBe(16);
    });

    it('without mercy: nobody is left', () => {
      const { state, army, end } = clash(30, 20, Posture.Aggressive);
      expect(end).toMatchObject({ kind: 'destroyed', lost: 3, fallen: 20, amount: 0 });
      expect(state.armies).toEqual([army]);
      expect(army.soldiers).toBe(27);
    });

    it('the more it spares, the more of its own men it costs', () => {
      const [spare, yield_, kill] = POSTURES.map((posture) => clash(30, 20, posture).end);
      expect(spare!.lost).toBeGreaterThan(yield_!.lost);
      expect(yield_!.lost).toBeGreaterThan(kill!.lost);
      expect(spare!.fallen).toBeLessThan(yield_!.fallen);
      expect(yield_!.fallen).toBeLessThan(kill!.fallen);
      // And the more of the enemy are alive to join it afterwards.
      expect(spare!.amount).toBeGreaterThan(yield_!.amount);
    });

    it('keeps those it strikes down and spares out of the fight, but with their army', () => {
      const { state, army, foe } = field(30, 20);
      step(state, [attack(army, foe, Posture.Passive)]);
      while ((state.battles[0]?.spared ?? 0) < 3) step(state, []);
      const battle = state.battles[0]!;
      expect(battle).toMatchObject({ defendersLost: 0, spared: 3, sparedSoldiers: 3 });
      expect(foe.soldiers).toBe(20);
      expect(standingAgainst(state, battle)).toBe(17);
      // Seventeen fight on, with the heart of an army that has lost three in twenty.
      expect(foe.morale).toBe(100 - 30);
    });

    it('gives the spared back to an enemy who beats the attack off', () => {
      const { foe, end } = clash(24, 20, Posture.Passive);
      expect(end).toMatchObject({ kind: 'repulsed', fallen: 0 });
      expect(foe.soldiers).toBe(20);
    });
  });

  describe('the way of fighting can be changed while the fight lasts', () => {
    it('follows the posture the army is given, from the next tick', () => {
      const { state, army, foe } = field(30, 20);
      step(state, [attack(army, foe, Posture.Aggressive)]);
      // On the way there already, the order is to be carried out the new way.
      step(state, [{ type: 'posture', army: army.id, posture: Posture.Neutral }]);
      expect(army.order).toMatchObject({ kind: 'attack', posture: Posture.Neutral });
      while (state.battles.length === 0) step(state, []);
      expect(state.battles[0]!.posture).toBe(Posture.Neutral);
      step(state, [{ type: 'posture', army: army.id, posture: Posture.Passive }]);
      expect(state.battles[0]!.posture).toBe(Posture.Passive);
      expect(army.posture).toBe(Posture.Passive);
    });

    it('lets equals be beaten with fewer dead: no mercy first, then ease off as the enemy weakens', () => {
      // Fought one way from start to finish, twenty beat twenty only by killing them all.
      expect(clash(20, 20, Posture.Passive).end.kind).toBe('repulsed');
      expect(clash(20, 20, Posture.Neutral).end.kind).toBe('repulsed');
      expect(clash(20, 20, Posture.Aggressive).end).toMatchObject({ kind: 'destroyed', fallen: 20 });

      const { state, army, foe } = field(20, 20);
      step(state, [attack(army, foe, Posture.Aggressive)]);
      while (state.battles.length === 0) step(state, []);
      // Ease off as soon as the milder way is foretold to win.
      let eased: { tick: number; dead: number; lost: number; forecast: Forecast } | null = null;
      while (state.battles.length > 0) {
        const forecast = foreseeClash(state, army, foe, Posture.Neutral);
        if (!eased && forecast.end === 'surrendered') {
          const battle = state.battles[0]!;
          eased = { tick: state.tick, dead: battle.defendersLost, lost: battle.attackersLost, forecast };
          step(state, [{ type: 'posture', army: army.id, posture: Posture.Neutral }]);
        } else {
          step(state, []);
        }
      }
      expect(eased).not.toBeNull();
      // Some had to be killed before the enemy was weak enough.
      expect(eased!.dead).toBeGreaterThan(0);
      const end = state.reports.at(-1)!;
      // From there it went as it was foretold.
      expect(end).toMatchObject({
        kind: 'surrendered',
        lost: eased!.lost + eased!.forecast.lost,
        fallen: eased!.dead + eased!.forecast.fallen,
        amount: eased!.forecast.joined,
      });
      expect(end.fallen).toBeLessThan(20);
      expect(end.amount).toBeGreaterThan(0);
      expect(state.armies).toEqual([army]);
    });

    it('takes the surrender of an enemy who has broken as soon as mercy is shown', () => {
      const { state, army, foe } = field(30, 20);
      step(state, [attack(army, foe, Posture.Aggressive)]);
      while (state.battles.length === 0) step(state, []);
      while (foe.morale >= BREAK_BELOW) step(state, []);
      // Without mercy the fight goes on, though the enemy has no heart left for it.
      expect(state.battles).toHaveLength(1);
      const alive = foe.soldiers;
      step(state, [{ type: 'posture', army: army.id, posture: Posture.Neutral }]);
      expect(state.battles).toEqual([]);
      expect(state.reports.at(-1)).toMatchObject({ kind: 'surrendered', fallen: 20 - alive, amount: Math.floor(alive / 2) });
    });
  });

  it.each([
    [20, 20],
    [22, 20],
    [26, 20],
    [40, 20],
    [20, 30],
    [100, 80],
  ])('%i against %i: can be told in advance how it will go', (mine, theirs) => {
    for (const posture of POSTURES) {
      const { state, army, foe } = field(mine, theirs);
      const forecast = foreseeClash(state, army, foe, posture);
      step(state, [attack(army, foe, posture)]);
      const end = fightOut(state, army);
      expect({ end: end.kind, lost: end.lost, fallen: end.fallen, joined: end.amount }).toEqual({
        end: forecast.end,
        lost: forecast.lost,
        fallen: forecast.fallen,
        joined: forecast.joined,
      });
      expect(forecast.defenders).toBe(theirs);
    }
  });

  it('gives no heart back with the daily meal while the fight lasts', () => {
    // A long fight, across several turns of the day.
    const { state, army, foe } = field(20, 20);
    step(state, [attack(army, foe, Posture.Aggressive)]);
    while (state.battles.length === 0) step(state, []);
    const began = state.tick;
    let last = { mine: army.morale, theirs: foe.morale };
    while (state.battles.length > 0) {
      step(state, []);
      if (state.battles.length === 0) break;
      expect(army.morale).toBeLessThanOrEqual(last.mine);
      expect(foe.morale).toBeLessThanOrEqual(last.theirs);
      last = { mine: army.morale, theirs: foe.morale };
    }
    expect(state.tick - began).toBeGreaterThan(3 * TICKS_PER_DAY);
  });

  it('is broken off when the attacker is called away', () => {
    const { state, army, foe } = field(30, 30);
    step(state, [attack(army, foe, Posture.Aggressive)]);
    while (state.battles.length === 0) step(state, []);
    for (let tick = 0; tick < 40; tick++) step(state, []);
    expect(state.battles).toHaveLength(1);
    step(state, [{ type: 'move', army: army.id, x: 1, y: 1 }]);
    expect(state.battles).toEqual([]);
    expect(state.reports.at(-1)).toMatchObject({ kind: 'brokeOff', army: army.id });
    expect(state.armies).toHaveLength(2);
    const soldiers = { mine: army.soldiers, theirs: foe.soldiers };
    while (isMarching(army)) step(state, []);
    expect({ mine: army.soldiers, theirs: foe.soldiers }).toEqual(soldiers);
  });

  it('follows an enemy that moves off, and catches him where he stops', () => {
    const world = plain(30);
    const { state, army, foe } = field(30, 20, world);
    step(state, [attack(army, foe, Posture.Passive)]);
    step(state, [{ type: 'move', army: foe.id, x: 26, y: 24 }]);
    expect(isMarching(foe)).toBe(true);
    let ticks = 0;
    while (state.battles.length === 0 && ticks < 5000) {
      step(state, []);
      ticks += 1;
    }
    expect(state.battles).toHaveLength(1);
    expect(armyTile(world, foe)).toBe(24 * world.size + 26);
    expect(tilesApart(world, army, foe)).toBeLessThanOrEqual(1);
    expect(fightOut(state, army).kind).toBe('surrendered');
  });

  it('stops an army that is set upon, and makes it drop its errand', () => {
    const { state, army, foe } = field(30, 20);
    step(state, [
      attack(army, foe, Posture.Neutral),
      { type: 'move', army: foe.id, x: THEIRS.x, y: 2 },
    ]);
    // The enemy marches north; the attacker cuts across and catches him on the way.
    let ticks = 0;
    while (state.battles.length === 0 && ticks < 5000) {
      step(state, []);
      ticks += 1;
    }
    expect(state.battles).toHaveLength(1);
    expect(isMarching(foe)).toBe(false);
    expect(foe.route).toEqual([]);
  });

  it('is one fight even when both armies were sent at each other', () => {
    const { state, army, foe } = field(30, 20);
    step(state, [attack(army, foe, Posture.Neutral), attack(foe, army, Posture.Neutral)]);
    let most = 0;
    for (let ticks = 0; ticks < 5000 && state.armies.length === 2; ticks++) {
      step(state, []);
      most = Math.max(most, state.battles.length);
    }
    expect(most).toBe(1);
    expect(state.reports.map((report) => report.kind)).toEqual(['attacked', 'surrendered']);
    expect(state.armies).toEqual([army]);
  });

  it('says so when there is no way to the enemy', () => {
    const parted = plain(20);
    for (let y = 0; y < parted.size; y++) parted.terrain[y * parted.size + 7] = Terrain.Sea;
    const { state, army, foe } = field(30, 20, parted);
    step(state, [attack(army, foe, Posture.Neutral)]);
    expect(state.reports.at(-1)?.kind).toBe('noWay');
    expect(army.order).toBeNull();
    expect(isMarching(army)).toBe(false);
  });

  it('ignores an order to attack an army that is not there, or one of its own side', () => {
    const { state, army, foe } = field(30, 20);
    foe.owner = PLAYER;
    step(state, [attack(army, foe, Posture.Neutral), { type: 'attack', army: army.id, target: 55, posture: Posture.Neutral }]);
    expect(army.order).toBeNull();
    expect(state.reports).toEqual([]);
  });
});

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

/** Puts the player's army in the middle of a tile without the march there. */
function standOn(state: GameState, tile: number): Army {
  const army = state.armies[0]!;
  army.x = army.fromX = army.toX = (tile % state.world.size) * POINTS_PER_TILE;
  army.y = army.fromY = army.toY = Math.floor(tile / state.world.size) * POINTS_PER_TILE;
  army.route = [];
  army.length = 0;
  army.done = 0;
  return army;
}

/**
 * Lets the game run until somebody of a settlement is out of doors well out in its fields, on
 * ground an army can stand on, and returns the tile he is on.
 */
function farField(state: GameState, settlement: Settlement): number {
  const { world } = state;
  const tileOf = (points: number): number => Math.floor((points + POINTS_PER_TILE / 2) / POINTS_PER_TILE);
  for (let ticks = 0; ticks < 5000; ticks++) {
    step(state, []);
    for (const villager of state.villagers) {
      if (villager.home !== settlement.id || villager.site < 0) continue;
      const tile = tileOf(villager.y) * world.size + tileOf(villager.x);
      if (armySpeed(world, tile % world.size, Math.floor(tile / world.size)) <= 0) continue;
      if (tilesFromHouses(world, settlement, tile) > MUSTER_REACH + 2) return tile;
    }
  }
  throw new Error('nobody went far enough out to work');
}

/**
 * Lets the game run until somebody of a free settlement is out of doors near the sea, and
 * returns his settlement and a tile of water close to him that is well clear of its houses.
 */
function offShore(state: GameState): { place: Settlement; water: number } {
  const { world } = state;
  const tileOf = (points: number): number => Math.floor((points + POINTS_PER_TILE / 2) / POINTS_PER_TILE);
  for (let ticks = 0; ticks < 5000; ticks++) {
    step(state, []);
    for (const villager of state.villagers) {
      const place = state.settlements[villager.home]!;
      if (villager.site < 0 || place.owner !== NOBODY) continue;
      for (let dy = -MUSTER_REACH; dy <= MUSTER_REACH; dy++) {
        for (let dx = -MUSTER_REACH; dx <= MUSTER_REACH; dx++) {
          const x = tileOf(villager.x) + dx;
          const y = tileOf(villager.y) + dy;
          if (x < 0 || y < 0 || x >= world.size || y >= world.size) continue;
          const water = y * world.size + x;
          if (isSea(world, water) && tilesFromHouses(world, place, water) > MUSTER_REACH) return { place, water };
        }
      }
    }
  }
  throw new Error('nobody went to work near the sea');
}

function assaultOrder(army: Army, settlement: Settlement, posture: Posture): Command {
  return { type: 'order', army: army.id, order: 'attack', settlement: settlement.id, posture };
}

/** A free settlement of a size a band of twenty can take, the largest there is. */
function village(state: GameState): Settlement {
  const free = state.settlements.filter(
    (settlement) => settlement.owner === NOBODY && settlement.population >= 16 && settlement.population <= 45,
  );
  expect(free.length).toBeGreaterThan(0);
  return free.reduce((a, b) => (b.population > a.population ? b : a));
}

/** A new game with the army on the square of a village, ordered to attack it. */
function siege(
  seed: number,
  posture: Posture,
): { state: GameState; army: Army; place: Settlement; forecast: Forecast; people: number } {
  const state = createGame(seed);
  const place = village(state);
  const army = standAt(state, place);
  const forecast = foreseeAssault(state, army, place, posture);
  const people = place.population;
  step(state, [assaultOrder(army, place, posture)]);
  return { state, army, place, forecast, people };
}

describe('an attack on a settlement', () => {
  it('is met by everyone who lives there', () => {
    const state = createGame(1);
    const place = village(state);
    const army = standAt(state, place);
    expect(militiaOf(place)).toBe(place.population);
    expect(defendersOf(place)).toBe(place.population);
    expect(foresee(state, army, place, 'attack', Posture.Neutral)).toMatchObject({
      verdict: 'ok',
      amount: defendersOf(place),
    });
    step(state, [assaultOrder(army, place, Posture.Neutral)]);
    const battle = siegeOf(state, place.id)!;
    expect(battle).toMatchObject({
      attacker: army.id,
      army: -1,
      settlement: place.id,
      militia: place.population,
      mustered: place.population,
      attackers: 20,
    });
    expect(state.reports.at(-1)).toMatchObject({
      kind: 'attacked',
      settlement: place.id,
      amount: battle.militia,
      by: PLAYER,
      against: NOBODY,
    });
    expect(army.order).toMatchObject({ kind: 'attack', settlement: place.id });
  });

  it.each(SEEDS)('seed %i: begins where the army first comes up to its people or its houses, not on the square', (seed) => {
    const state = createGame(seed);
    const { world } = state;
    const place = village(state);
    const army = state.armies[0]!;
    const tileOf = (points: number): number => Math.floor((points + POINTS_PER_TILE / 2) / POINTS_PER_TILE);
    /** Everywhere the people would come out at: the square, the hall, the houses lived in, and whoever is out at work. */
    const spots = (): [number, number][] => [
      [place.x, place.y],
      ...[place.hall, ...place.houseTiles.slice(0, houseCount(place))].map(
        (tile): [number, number] => [tile % world.size, Math.floor(tile / world.size)],
      ),
      ...state.villagers
        .filter((villager) => villager.home === place.id && villager.site >= 0)
        .map((villager): [number, number] => [tileOf(villager.x), tileOf(villager.y)]),
    ];
    /** How many tiles the army stands from the nearest of them. */
    const nearest = (of: [number, number][]): number => {
      const tile = armyTile(world, army);
      return Math.min(
        ...of.map(([x, y]) => Math.max(Math.abs((tile % world.size) - x), Math.abs(Math.floor(tile / world.size) - y))),
      );
    };
    expect(nearest(spots())).toBeGreaterThan(MUSTER_REACH);
    step(state, [assaultOrder(army, place, Posture.Aggressive)]);
    expect(isMarching(army)).toBe(true);
    expect(state.battles).toEqual([]);
    let ticks = 0;
    let wentOn = 0;
    while (state.battles.length === 0 && ticks < 20_000) {
      // The army moves before it looks about, and sees people where they were a tick ago.
      const seen = spots();
      step(state, []);
      ticks += 1;
      // It marches on for as long as it is further than that from all of them, and no longer.
      if (state.battles.length === 0) {
        wentOn += 1;
        expect(nearest(seen)).toBeGreaterThan(MUSTER_REACH);
      } else {
        expect(nearest(seen)).toBe(MUSTER_REACH);
      }
    }
    expect(wentOn).toBeGreaterThan(0);
    expect(siegeOf(state, place.id)).not.toBeNull();
    expect(armyTile(world, army)).not.toBe(place.y * world.size + place.x);
    expect(isMarching(army)).toBe(false);
    expect(state.reports.at(-1)?.kind).toBe('attacked');

    // Pressing the attack differently is a new order, but not a march into the village.
    const stood = armyTile(world, army);
    step(state, [assaultOrder(army, place, Posture.Neutral)]);
    for (let tick = 0; tick < 20; tick++) step(state, []);
    expect(armyTile(world, army)).toBe(stood);
    expect(siegeOf(state, place.id)?.posture).toBe(Posture.Neutral);
    expect(fightOut(state, army).kind).toBe('captured');
    expect(armyTile(world, army)).toBe(stood);
  });

  it.each(SEEDS)('seed %i: begins at the edge of the village while nobody is out in the fields', (seed) => {
    const state = createGame(seed);
    const { world } = state;
    const place = village(state);
    const army = state.armies[0]!;
    // Everyone is kept indoors for longer than the march takes.
    callHome(state, place, 1_000_000);
    const fromHouses = (): number => tilesFromHouses(world, place, armyTile(world, army));
    expect(fromHouses()).toBeGreaterThan(MUSTER_REACH);
    step(state, [assaultOrder(army, place, Posture.Aggressive)]);
    for (let ticks = 0; state.battles.length === 0 && ticks < 20_000; ticks++) step(state, []);
    // The army was stopped as soon as it came up to the first houses, short of the square.
    expect(siegeOf(state, place.id)).not.toBeNull();
    expect(fromHouses()).toBe(MUSTER_REACH);
    expect(isMarching(army)).toBe(false);
  });

  it('begins out in the fields, at the first of its people the army comes up to, and is fought out there', () => {
    const state = createGame(1);
    const { world } = state;
    const place = village(state);
    const stood = farField(state, place);
    const army = standOn(state, stood);
    // Further out than a fight for a village ever was: it used to begin two tiles from the houses.
    expect(tilesFromHouses(world, place, stood)).toBeGreaterThan(MUSTER_REACH + 2);
    step(state, [assaultOrder(army, place, Posture.Aggressive)]);
    expect(siegeOf(state, place.id)).toMatchObject({ attacker: army.id, militia: place.population });
    expect(isMarching(army)).toBe(false);
    expect(armyTile(world, army)).toBe(stood);
    // Everyone has dropped what he was doing.
    expect(state.villagers.some((villager) => villager.home === place.id && villager.site >= 0)).toBe(false);

    // The fight is not let go for being far from the houses: it is fought to its end where it began.
    for (let tick = 0; tick < 50; tick++) step(state, []);
    expect(siegeOf(state, place.id)).not.toBeNull();
    step(state, [assaultOrder(army, place, Posture.Neutral)]);
    expect(fightOut(state, army)).toMatchObject({ kind: 'captured', settlement: place.id });
    expect(state.reports.some((report) => report.kind === 'brokeOff')).toBe(false);
    expect(armyTile(world, army)).toBe(stood);
    expect(place.owner).toBe(PLAYER);
  });

  it('is not begun on the water: whoever is out at work meets the army once it has landed', () => {
    const state = createGame(1);
    const { world } = state;
    const { place, water } = offShore(state);
    const army = standOn(state, water);
    // A boat for every soldier, and one for the captain.
    army.kit.boats = army.soldiers + 1;
    step(state, [assaultOrder(army, place, Posture.Aggressive)]);
    expect(army.order).toMatchObject({ kind: 'attack', settlement: place.id });
    // Somebody is at work within reach, but the army is in its boats: it rows on.
    expect(isSea(world, armyTile(world, army))).toBe(true);
    expect(state.battles).toEqual([]);
    expect(isMarching(army)).toBe(true);
    for (let ticks = 0; state.battles.length === 0 && ticks < 20_000; ticks++) step(state, []);
    expect(siegeOf(state, place.id)).not.toBeNull();
    // On the water a fight begins only as it always did, close under the houses.
    const stands = armyTile(world, army);
    expect(!isSea(world, stands) || tilesFromHouses(world, place, stands) <= MUSTER_REACH).toBe(true);
  });

  it('is not begun in the fields by people who will not fight for their lord', () => {
    const state = createGame(1);
    const { world } = state;
    const place = village(state);
    const field = farField(state, place);
    // The place has a lord its people resent, and a few of his soldiers on the square.
    place.owner = FIRST_RIVAL;
    place.loyalty = 10;
    place.garrison = 4;
    expect(militiaOf(place)).toBe(0);
    const army = standOn(state, field);
    step(state, [assaultOrder(army, place, Posture.Aggressive)]);
    // The army walks past the man in the field, and on toward the houses.
    expect(state.battles).toEqual([]);
    expect(isMarching(army)).toBe(true);
    expect(army.order).toMatchObject({ kind: 'attack', settlement: place.id });
    for (let ticks = 0; state.battles.length === 0 && ticks < 20_000; ticks++) step(state, []);
    expect(siegeOf(state, place.id)).not.toBeNull();
    expect(tilesFromHouses(world, place, armyTile(world, army))).toBe(MUSTER_REACH);
  });

  it.each(SEEDS)('seed %i: the edge of a village is measured from its square and the houses lived in', (seed) => {
    const state = createGame(seed);
    const { world } = state;
    for (const place of state.settlements) {
      const centre = place.y * world.size + place.x;
      const lived = place.houseTiles.slice(0, houseCount(place));
      for (const tile of [centre, place.hall, ...lived]) expect(tilesFromHouses(world, place, tile)).toBe(0);
      // An empty plot is not a house: a place with room to grow does not count it.
      const empty = place.houseTiles.slice(houseCount(place));
      for (const tile of empty) expect(tilesFromHouses(world, place, tile)).toBeGreaterThan(0);
      // Far out in the fields, the distance is the distance to the nearest of them.
      const field = place.sites.at(-1)!.path.at(-1)!;
      const far = tilesFromHouses(world, place, field);
      const apart = (a: number, b: number): number =>
        Math.max(Math.abs((a % world.size) - (b % world.size)), Math.abs(Math.floor(a / world.size) - Math.floor(b / world.size)));
      expect(far).toBe(Math.min(...[centre, place.hall, ...lived].map((tile) => apart(tile, field))));
    }
  });

  it('calls everyone in from the fields at once, and nobody works while it lasts', () => {
    const state = createGame(1);
    const place = village(state);
    const army = standAt(state, place);
    const people = (): typeof state.villagers => state.villagers.filter((villager) => villager.home === place.id);
    const out = (): number => people().filter((villager) => villager.site >= 0).length;
    // A morning's work first, so that people are out in the fields with food on their backs.
    for (let tick = 0; tick < 90; tick++) step(state, []);
    expect(out()).toBeGreaterThan(place.population / 2);
    const store = place.food;

    step(state, [assaultOrder(army, place, Posture.Passive)]);
    expect(siegeOf(state, place.id)).not.toBeNull();
    expect(out()).toBe(0);
    for (const villager of people()) {
      expect(villager.x).toBe(place.x * POINTS_PER_TILE);
      expect(villager.y).toBe(place.y * POINTS_PER_TILE);
      expect(villager.carrying).toBe(0);
    }
    // The places they worked are free for whoever comes back to them.
    expect(place.sites.every((site) => site.worker === -1)).toBe(true);
    let ticks = 0;
    while (state.battles.length > 0) {
      step(state, []);
      ticks += 1;
      expect(out()).toBe(0);
    }
    expect(ticks).toBeGreaterThan(20);
    // What was on its way home was dropped in the fields.
    expect(place.food).toBeLessThanOrEqual(store);
    // Those who are left stay in for a while, and then go back to work.
    for (let tick = 0; tick < 50; tick++) step(state, []);
    expect(out()).toBe(0);
    days(state, 1);
    expect(out()).toBeGreaterThan(0);
  });

  it.each(SEEDS)('seed %i: ends as it was foretold, at every posture', (seed) => {
    for (const posture of POSTURES) {
      const { state, army, place, forecast, people } = siege(seed, posture);
      const end = fightOut(state, army);
      expect(forecast.end).toBe('captured');
      expect(end).toMatchObject({
        kind: 'captured',
        settlement: place.id,
        lost: forecast.lost,
        fallen: forecast.fallen,
        amount: people,
      });
      expect(place.owner).toBe(PLAYER);
      expect(place.loyalty).toBe(forecast.loyalty);
      // Every defender who was killed was a villager, the spared live there still, and nobody
      // was born into the fight.
      expect(place.population).toBe(people - forecast.fallen);
      expect(forecast.alive).toBe(people - forecast.fallen);
      expect(army.soldiers).toBe(20 - forecast.lost);
      expect(army.order).toBeNull();
    }
  });

  it.each(SEEDS)('seed %i: the three ways of fighting leave three different settlements behind', (seed) => {
    const [spare, yield_, kill] = POSTURES.map((posture) => {
      const { state, army, place, people: before } = siege(seed, posture);
      const end = fightOut(state, army);
      return {
        fallen: end.fallen,
        lost: end.lost,
        loyalty: place.loyalty,
        people: place.population,
        before,
        owner: place.owner,
      };
    });
    // Without killing, everyone is alive afterwards and the place bears no grudge for its dead.
    expect(spare!.fallen).toBe(0);
    expect(spare!.people).toBe(spare!.before);
    expect(spare!.loyalty).toBe(40);
    // The harder the attack, the more of them are killed; but never more than two in three,
    // for by then the rest have run, and they live.
    expect(yield_!.fallen).toBeGreaterThan(0);
    expect(kill!.fallen).toBeGreaterThan(yield_!.fallen);
    for (const result of [yield_!, kill!]) {
      expect(result.fallen * 3).toBeLessThanOrEqual(result.before * 2);
      expect(result.people).toBe(result.before - result.fallen);
    }
    expect(spare!.loyalty).toBeGreaterThan(yield_!.loyalty);
    expect(yield_!.loyalty).toBeGreaterThanOrEqual(kill!.loyalty);
    // Sparing them costs the attacker more of his own.
    expect(spare!.lost).toBeGreaterThanOrEqual(yield_!.lost);
    expect(yield_!.lost).toBeGreaterThanOrEqual(kill!.lost);
    for (const result of [spare!, yield_!, kill!]) expect(result.owner).toBe(PLAYER);
  });

  it.each(SEEDS)('seed %i: lets every villager flee or be killed for himself, until two in three are gone and the rest run', (seed) => {
    const { state, place, people } = siege(seed, Posture.Neutral);
    let last = { ...siegeOf(state, place.id)! };
    expect(last.mustered).toBe(people);
    const before: number[] = [];
    while (siegeOf(state, place.id)) {
      const battle = siegeOf(state, place.id)!;
      // Everyone who took up arms stands, has been killed, or has run.
      expect(battle.militia + battle.defendersLost + battle.spared).toBe(people);
      // They leave one by one, never all at once, for as long as a third of them stand.
      expect((people - battle.militia) * 3).toBeLessThan(people * 2);
      before.push(battle.militia);
      last = { ...battle };
      step(state, []);
    }
    expect(before.every((standing, nth) => nth === 0 || standing <= before[nth - 1]!)).toBe(true);
    // Some of them were killed, and more of them ran.
    expect(last.defendersLost).toBeGreaterThan(0);
    expect(last.spared).toBeGreaterThan(last.defendersLost);
    // Then the rest ran too, and the place was taken; everyone who was not killed lives there still.
    const end = state.reports.filter((report) => report.kind === 'captured').at(-1)!;
    expect(end).toMatchObject({ settlement: place.id, by: PLAYER });
    expect(end.fallen * 3).toBeLessThanOrEqual(people * 2);
    expect(end.fled).toBe(people - end.fallen);
    expect(place.population).toBe(people - end.fallen);
    expect(place.owner).toBe(PLAYER);
  });

  it('sends villagers running the sooner, the more soldiers are on each of them and the harder they are attacked', () => {
    /** Ticks until a third of the people of the village have run or been killed. */
    const third = (soldiers: number, posture: Posture): number => {
      const state = createGame(1);
      const place = village(state);
      const army = standAt(state, place);
      army.soldiers = soldiers;
      step(state, [assaultOrder(army, place, posture)]);
      for (let ticks = 1; ticks < 5000; ticks++) {
        const battle = siegeOf(state, place.id);
        if (!battle || (battle.mustered - battle.militia) * 3 >= battle.mustered) return ticks;
        step(state, []);
      }
      throw new Error('nobody ran');
    };
    expect(third(40, Posture.Passive)).toBeLessThan(third(20, Posture.Passive));
    expect(third(20, Posture.Passive)).toBeLessThan(third(10, Posture.Passive));
    expect(third(20, Posture.Aggressive)).toBeLessThan(third(20, Posture.Passive));
  });

  it('lets no soldier of a garrison run by himself: it fights on when the villagers have run, and falls or yields whole', () => {
    for (const posture of [Posture.Aggressive, Posture.Neutral]) {
      const state = createGame(1);
      const place = village(state);
      const army = standAt(state, place);
      army.soldiers = 30;
      place.owner = RAIDERS;
      place.loyalty = 100;
      place.garrison = 4;
      step(state, [assaultOrder(army, place, posture)]);
      let afterThem = 0;
      while (siegeOf(state, place.id)) {
        const battle = siegeOf(state, place.id)!;
        // A soldier is out of the fight only when he is struck down: killed, or spared.
        if (posture === Posture.Aggressive) expect(battle.sparedSoldiers).toBe(0);
        if (battle.militia === 0 && place.garrison - battle.sparedSoldiers > 0) afterThem += 1;
        step(state, []);
      }
      expect(place.owner).toBe(PLAYER);
      expect(place.garrison).toBe(0);
      const end = state.reports.filter((report) => report.kind === 'captured').at(-1)!;
      if (posture === Posture.Aggressive) {
        // Without mercy the garrison fights on alone after its people have run, to the last man.
        expect(afterThem).toBeGreaterThan(0);
        expect(end.fallen).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('keeps a villager who is struck down and spared out of the fight, and in the village', () => {
    const { state, place, people } = siege(1, Posture.Passive);
    while ((siegeOf(state, place.id)?.spared ?? 0) < 2) step(state, []);
    const battle = siegeOf(state, place.id)!;
    expect(battle).toMatchObject({ defendersLost: 0, spared: 2, sparedSoldiers: 0, militia: people - 2 });
    expect(place.population).toBe(people);
    expect(standingAgainst(state, battle)).toBe(people - 2);
    // The rest lose heart as if he had fallen.
    expect(battle.morale).toBeLessThan(70);
  });

  it('is won against a stronger place with few dead by showing no mercy first and easing off', () => {
    const outset = (): { state: GameState; army: Army; place: Settlement } => {
      const state = createGame(123);
      const place = village(state);
      const army = standAt(state, place);
      // Too few to take the place by any milder way than without mercy, from start to finish.
      army.soldiers = 13;
      return { state, army, place };
    };
    const { state, army, place } = outset();
    const people = place.population;
    expect(foreseeAssault(state, army, place, Posture.Passive).end).toBe('repulsed');
    expect(foreseeAssault(state, army, place, Posture.Neutral).end).toBe('repulsed');
    const merciless = foreseeAssault(state, army, place, Posture.Aggressive);
    expect(merciless.end).toBe('captured');

    // The mildest way that is foretold to win, looked at again every tick; no mercy until one is.
    let way: Posture = Posture.Aggressive;
    const ways: Posture[] = [];
    step(state, [assaultOrder(army, place, way)]);
    while (siegeOf(state, place.id)) {
      const mildest = POSTURES.find((posture) => foreseeAssault(state, army, place, posture).end === 'captured') ?? Posture.Aggressive;
      if (mildest === way) {
        step(state, []);
        continue;
      }
      way = mildest;
      ways.push(way);
      step(state, [{ type: 'posture', army: army.id, posture: way }]);
    }
    // As the defenders grew fewer, first the middle way was enough, then the mildest.
    expect(ways).toEqual([Posture.Neutral, Posture.Passive]);
    const end = state.reports.at(-1)!;
    expect(end.kind).toBe('captured');
    expect(place.owner).toBe(PLAYER);
    expect(end.fallen).toBeGreaterThan(0);
    expect(end.fallen * 100).toBeLessThan(people * 20);
    // Far fewer than without mercy from start to finish.
    expect(end.fallen * 2).toBeLessThan(merciless.fallen);
    expect(place.population).toBe(people - end.fallen);
    // Few dead, little grudge.
    expect(place.loyalty).toBeGreaterThan(35);
  });

  it('is beaten off by a place too strong for the band, which then wants nothing to do with it', () => {
    const state = createGame(1);
    const place = village(state);
    const army = standAt(state, place);
    army.soldiers = 6;
    expect(foreseeAssault(state, army, place, Posture.Neutral).end).toBe('repulsed');
    step(state, [assaultOrder(army, place, Posture.Neutral)]);
    const end = fightOut(state, army);
    expect(end).toMatchObject({ kind: 'repulsed', settlement: place.id });
    expect(place.owner).toBe(NOBODY);
    expect(place.loyalty).toBe(0);
    expect(army.morale).toBeLessThan(BREAK_BELOW);
    expect(foresee(state, army, place, 'gather', Posture.Passive).verdict).toBe('refused');
    // The band has run from the square.
    while (isMarching(army)) step(state, []);
    expect(armyTile(state.world, army)).not.toBe(place.y * state.world.size + place.x);
  });

  it('is broken off by marching away, and is not forgiven for that', () => {
    const { state, army, place } = siege(1, Posture.Aggressive);
    for (let tick = 0; tick < 30; tick++) step(state, []);
    expect(siegeOf(state, place.id)).not.toBeNull();
    step(state, [{ type: 'move', army: army.id, x: place.x + 3, y: place.y }]);
    expect(state.battles).toEqual([]);
    expect(state.reports.at(-1)).toMatchObject({ kind: 'brokeOff', settlement: place.id });
    expect(place.owner).toBe(NOBODY);
    expect(place.loyalty).toBe(0);
  });

  it('can be eased while it lasts: from the next tick on, nobody more is killed', () => {
    for (const ease of ['order', 'posture'] as const) {
      const { state, army, place, people } = siege(1, Posture.Aggressive);
      while (siegeOf(state, place.id) && siegeOf(state, place.id)!.defendersLost === 0) step(state, []);
      const killed = siegeOf(state, place.id)!.defendersLost;
      expect(killed).toBeGreaterThan(0);
      // The order given again, or only the posture changed: either does.
      step(state, [
        ease === 'order'
          ? assaultOrder(army, place, Posture.Passive)
          : { type: 'posture', army: army.id, posture: Posture.Passive },
      ]);
      expect(fightOut(state, army).kind).toBe('captured');
      expect(place.owner).toBe(PLAYER);
      expect(place.population).toBe(people - killed);
    }
  });

  it('leaves an order that is not an attack as it was given when the posture changes', () => {
    const state = createGame(1);
    const place = village(state);
    const army = state.armies[0]!;
    step(state, [{ type: 'order', army: army.id, order: 'gather', settlement: place.id, posture: Posture.Passive }]);
    step(state, [{ type: 'posture', army: army.id, posture: Posture.Aggressive }]);
    expect(army.posture).toBe(Posture.Aggressive);
    expect(army.order).toMatchObject({ kind: 'gather', posture: Posture.Passive });
  });

  it('takes a deserted place by walking in', () => {
    const state = createGame(1);
    const place = village(state);
    const army = standAt(state, place);
    state.villagers = state.villagers.filter((villager) => villager.home !== place.id);
    place.population = 0;
    expect(defendersOf(place)).toBe(0);
    step(state, [assaultOrder(army, place, Posture.Aggressive)]);
    expect(state.battles).toEqual([]);
    expect(place.owner).toBe(PLAYER);
    expect(state.reports.at(-1)).toMatchObject({ kind: 'captured', lost: 0, fallen: 0 });
    expect(army.order).toBeNull();
  });

  it('counts four villagers under arms for one soldier', () => {
    const state = createGame(1);
    const place = village(state);
    standAt(state, place);
    // Twenty villagers, or five soldiers of another lord whose people will not fight for him:
    // the same strength, so they land the same blows on the attackers.
    place.population = 20;
    const soldiers = JSON.parse(JSON.stringify(state)) as GameState;
    const garrisoned = soldiers.settlements[place.id]!;
    garrisoned.owner = RAIDERS;
    garrisoned.loyalty = 0;
    garrisoned.garrison = 5;
    const firstBlows = (game: GameState): number => {
      const settlement = game.settlements[place.id]!;
      step(game, [assaultOrder(game.armies[0]!, settlement, Posture.Aggressive)]);
      const battle = siegeOf(game, settlement.id)!;
      expect(battle.attackersLost).toBe(0);
      return battle.attackerHurt;
    };
    expect(defendersOf(place)).toBe(20);
    expect(defendersOf(garrisoned)).toBe(5);
    const byVillagers = firstBlows(state);
    expect(byVillagers).toBeGreaterThan(0);
    expect(firstBlows(soldiers)).toBe(byVillagers);
  });

  it('is refused against a settlement of one\'s own', () => {
    const state = createGame(1);
    const home = state.settlements.find((settlement) => settlement.owner === PLAYER)!;
    const army = standAt(state, home);
    expect(foresee(state, army, home, 'attack', Posture.Neutral).verdict).toBe('ownAlready');
    step(state, [assaultOrder(army, home, Posture.Neutral)]);
    expect(state.battles).toEqual([]);
    expect(state.reports.at(-1)).toMatchObject({ kind: 'ownAlready', settlement: home.id });
    expect(army.order).toBeNull();
  });

  it('is not marched off to by an army with no heart for it', () => {
    const state = createGame(1);
    const place = village(state);
    const army = state.armies[0]!;
    army.morale = BREAK_BELOW - 1;
    expect(foresee(state, army, place, 'attack', Posture.Neutral).verdict).toBe('unwilling');
    step(state, [assaultOrder(army, place, Posture.Neutral)]);
    expect(state.reports.at(-1)?.kind).toBe('unwilling');
    expect(isMarching(army)).toBe(false);
    expect(army.order).toBeNull();
  });

  it('meets the soldiers of another lord, and the people only if they stand by him', () => {
    const state = createGame(1);
    const place = village(state);
    const army = standAt(state, place);
    place.owner = RAIDERS;
    place.garrison = 4;
    place.loyalty = 60;
    expect(defendersOf(place)).toBe(4 + place.population);
    place.loyalty = 39;
    expect(defendersOf(place)).toBe(4);

    const people = place.population;
    step(state, [assaultOrder(army, place, Posture.Aggressive)]);
    expect(siegeOf(state, place.id)).toMatchObject({ militia: 0, defenders: 4 });
    const end = fightOut(state, army);
    expect(end).toMatchObject({ kind: 'captured', fallen: 4, by: PLAYER, against: RAIDERS });
    expect(place.owner).toBe(PLAYER);
    expect(place.garrison).toBe(0);
    // No villager fought, so none fell, and nobody holds the dead soldiers against the victor.
    expect(place.population).toBe(people);
    expect(place.loyalty).toBe(39);
  });

  it('finds a garrison beside the villagers a harder fight than the villagers alone', () => {
    const state = createGame(1);
    const place = village(state);
    const army = standAt(state, place);
    const militia = place.population;
    const againstVillagers = foreseeAssault(state, army, place, Posture.Passive);
    // As many soldiers again as there are villagers: five times the strength.
    place.owner = RAIDERS;
    place.loyalty = 100;
    place.garrison = militia;
    const againstBoth = foreseeAssault(state, army, place, Posture.Passive);
    expect(againstBoth.defenders).toBe(militia * 2);
    expect(againstBoth.end === 'repulsed' || againstBoth.lost > againstVillagers.lost * 2).toBe(true);
  });

  it('goes on identically after a save and load in the middle of the fight', () => {
    const run = (state: GameState, until: number): GameState => {
      while (state.tick < until) step(state, []);
      return state;
    };
    const { state } = siege(2, Posture.Aggressive);
    run(state, 60);
    expect(state.battles).toHaveLength(1);
    const copy = JSON.parse(JSON.stringify(state)) as GameState;
    expect(JSON.stringify(run(copy, 2000))).toBe(JSON.stringify(run(state, 2000)));
    expect(state.battles).toEqual([]);
  });
});

describe('a game with raiders', () => {
  it.each(SEEDS)('seed %i: has the same island, and a band the army can reach', (seed) => {
    const plainGame = createGame(seed);
    const state = createGame(seed, { raiders: 30 });
    expect(state.armies).toHaveLength(2);
    const [army, band] = state.armies as [Army, Army];
    expect(band).toMatchObject({ id: 1, owner: RAIDERS, soldiers: 30, morale: 100, food: 31 * CARRY_DAYS });
    expect(state.nextArmyId).toBe(2);
    expect(JSON.stringify(state.world)).toBe(JSON.stringify(plainGame.world));
    expect(JSON.stringify(state.settlements)).toBe(JSON.stringify(plainGame.settlements));
    expect(JSON.stringify(state.villagers)).toBe(JSON.stringify(plainGame.villagers));
    expect(JSON.stringify(state.armies[0])).toBe(JSON.stringify(plainGame.armies[0]));

    const { world } = state;
    const apart = tilesApart(world, army, band);
    expect(apart).toBeGreaterThanOrEqual(2);
    expect(apart).toBeLessThanOrEqual(6);
    // They camp on open ground, clear of the houses.
    const camp = armyTile(world, band);
    expect([Terrain.Grass, Terrain.Shore]).toContain(world.terrain[camp]);
    for (const place of state.settlements) {
      const away = Math.max(Math.abs(place.x - (camp % world.size)), Math.abs(place.y - Math.floor(camp / world.size)));
      expect(away).toBeGreaterThan(4);
    }
    const speedOf = (x: number, y: number): number => armySpeed(world, x, y);
    expect(findPath(world, armyTile(world, army), armyTile(world, band), speedOf, 8)).not.toBeNull();
  });

  it('has none unless asked for', () => {
    expect(createGame(1).armies).toHaveLength(1);
    expect(createGame(1, { raiders: 0 }).armies).toHaveLength(1);
  });

  it.each(SEEDS)('seed %i: the band holds its camp, and can be fought', (seed) => {
    const state = createGame(seed, { raiders: 12 });
    const [army, band] = state.armies as [Army, Army];
    const camp = armyTile(state.world, band);
    days(state, 2);
    expect(armyTile(state.world, band)).toBe(camp);
    step(state, [attack(army, band, Posture.Aggressive)]);
    const end = fightOut(state, army);
    expect(end).toMatchObject({ kind: 'destroyed', fallen: 12, by: PLAYER, against: RAIDERS });
    expect(state.armies).toEqual([army]);
  });
});
