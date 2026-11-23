import { describe, expect, it } from 'vitest';
import { PLAYER, armyTile, createArmy, isMarching, stride, type Army } from '../src/sim/armies';
import { TICKS_PER_YEAR, seasonIndexOf } from '../src/sim/calendar';
import { messengerTicks } from '../src/sim/messengers';
import type { Report } from '../src/sim/reports';
import { createRng } from '../src/sim/rng';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { PACE, SKY_NAMES, Sky, createWeather, paceOf, type Weather } from '../src/sim/weather';
import { POINTS_PER_TILE, SEA_LEVEL, Terrain, type World } from '../src/sim/world/world';
import { noSheep } from '../src/sim/sheep';

const SPRING = 0;
const SUMMER = 1;
const AUTUMN = 2;
const WINTER = 3;

/** Level ground of one kind. */
function plain(size: number, terrain: Terrain = Terrain.Grass): World {
  return {
    size,
    heights: new Array<number>((size + 1) * (size + 1)).fill(SEA_LEVEL + 10),
    terrain: new Array<Terrain>(size * size).fill(terrain),
  };
}

/** A sky that stays as it is. */
function fixed(sky: Sky): Weather {
  return { sky, until: Number.MAX_SAFE_INTEGER, rng: createRng(1) };
}

function gameOf(world: World, armies: Army[], weather: Weather): GameState {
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
    weather,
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

function weatherReports(state: GameState): Report[] {
  return state.reports.filter((report) => report.kind === 'weather');
}

describe('the weather', () => {
  it('a game has none unless it is asked for: the sky stays clear', () => {
    const state = createGame(5);
    expect(state.weather).toMatchObject({ sky: Sky.Clear, until: Number.MAX_SAFE_INTEGER });
    for (let tick = 0; tick < 3000; tick++) {
      step(state, []);
      expect(state.weather.sky).toBe(Sky.Clear);
    }
    expect(weatherReports(state)).toEqual([]);
    expect(paceOf(state)).toBe(100);
  });

  it.each([1, 7, 123])('seed %i: rain and snow come and go by the season', (seed) => {
    // An empty stretch of land is enough for the sky to turn over.
    const state = gameOf(plain(8), [], createWeather(seed, true));
    expect(state.weather.sky).toBe(Sky.Clear);
    const ticks = [SPRING, SUMMER, AUTUMN, WINTER].map(() => ({ [Sky.Clear]: 0, [Sky.Rain]: 0, [Sky.Snow]: 0 }));
    let turns = 0;
    let heard = 0;
    let last: Sky = state.weather.sky;
    const years = 10;
    for (let tick = 0; tick < years * TICKS_PER_YEAR; tick++) {
      const season = seasonIndexOf(state.tick);
      step(state, []);
      ticks[season]![state.weather.sky] += 1;
      if (state.weather.sky !== last) {
        turns += 1;
        // Every turn of the weather is reported, and the report names the sky there is.
        expect(state.nextReportId).toBe(heard + 1);
        expect(state.reports.at(-1)).toMatchObject({ kind: 'weather', amount: state.weather.sky, army: -1, owner: -1 });
      }
      heard = state.nextReportId;
      last = state.weather.sky;
    }
    const share = (season: number, sky: Sky): number => {
      const all = ticks[season]![Sky.Clear] + ticks[season]![Sky.Rain] + ticks[season]![Sky.Snow];
      return (ticks[season]![sky] * 100) / all;
    };
    // Snow belongs to winter; a fall that began there may last a day or two into spring.
    expect(ticks[SUMMER]![Sky.Snow]).toBe(0);
    expect(ticks[AUTUMN]![Sky.Snow]).toBe(0);
    expect(share(SPRING, Sky.Snow)).toBeLessThan(3);
    expect(share(WINTER, Sky.Snow)).toBeGreaterThan(20);
    expect(share(WINTER, Sky.Snow)).toBeLessThan(45);
    // Showers in spring, a storm now and then in summer, a wet autumn.
    expect(share(SPRING, Sky.Rain)).toBeGreaterThan(8);
    expect(share(SPRING, Sky.Rain)).toBeLessThan(32);
    expect(share(SUMMER, Sky.Rain)).toBeGreaterThan(2);
    expect(share(SUMMER, Sky.Rain)).toBeLessThan(16);
    expect(share(AUTUMN, Sky.Rain)).toBeGreaterThan(22);
    expect(share(AUTUMN, Sky.Rain)).toBeLessThan(48);
    expect(share(AUTUMN, Sky.Rain)).toBeGreaterThan(share(SPRING, Sky.Rain));
    expect(share(SPRING, Sky.Rain)).toBeGreaterThan(share(SUMMER, Sky.Rain));
    // On most days of every season the sky is clear, and it turns every few days.
    for (const season of [SPRING, SUMMER, AUTUMN, WINTER]) expect(share(season, Sky.Clear)).toBeGreaterThan(50);
    expect(turns / years).toBeGreaterThan(15);
    expect(turns / years).toBeLessThan(45);
  });

  it('is the same for the same seed, and another for another', () => {
    const turnsOf = (seed: number): string => {
      const state = gameOf(plain(8), [], createWeather(seed, true));
      const turns: string[] = [];
      let last: Sky = state.weather.sky;
      for (let tick = 0; tick < TICKS_PER_YEAR; tick++) {
        step(state, []);
        if (state.weather.sky !== last) turns.push(`${state.tick}:${SKY_NAMES[state.weather.sky]}`);
        last = state.weather.sky;
      }
      return turns.join(' ');
    };
    expect(turnsOf(42)).toBe(turnsOf(42));
    expect(turnsOf(42)).not.toBe(turnsOf(43));
    expect(turnsOf(42).split(' ').length).toBeGreaterThan(10);
  });

  it('touches nothing but marching: the island lives the same with it or without', () => {
    const still = (state: GameState): string => JSON.stringify({ ...state, weather: null, reports: null, nextReportId: 0 });
    const dry = createGame(77);
    const wet = createGame(77, { weather: true });
    expect(still(wet)).toBe(still(dry));
    // Thirty days in which nobody marches: villagers work, eat and are born alike.
    for (let tick = 0; tick < 3000; tick++) {
      step(dry, []);
      step(wet, []);
    }
    expect(still(wet)).toBe(still(dry));
    expect(weatherReports(wet).length).toBeGreaterThan(0);
    expect(weatherReports(dry)).toEqual([]);
  });
});

/** The player's army on a plain forty tiles across, ordered thirty tiles east; returns the ticks it takes. */
function marchUnder(sky: Sky, terrain: Terrain): number {
  const world = plain(40, terrain);
  const army = createArmy(world, 0, PLAYER, 20 * world.size + 5, 20, 30);
  const state = gameOf(world, [army], fixed(sky));
  step(state, [{ type: 'move', army: army.id, x: 35, y: 20 }]);
  while (isMarching(army) && state.tick < 5000) step(state, []);
  expect(armyTile(world, army)).toBe(20 * world.size + 35);
  return state.tick;
}

describe('marching in the weather', () => {
  it('rain leaves a march three quarters of its pace, and snow three fifths', () => {
    expect(PACE).toEqual({ [Sky.Clear]: 100, [Sky.Rain]: 75, [Sky.Snow]: 60 });
    for (const terrain of [Terrain.Grass, Terrain.Forest, Terrain.River]) {
      const clear = marchUnder(Sky.Clear, terrain);
      const rain = marchUnder(Sky.Rain, terrain);
      const snow = marchUnder(Sky.Snow, terrain);
      // Thirty tiles at the pace of the ground, to within the odd tick lost where the march turns.
      expect(Math.abs(rain - (clear * 100) / 75)).toBeLessThanOrEqual(4);
      expect(Math.abs(snow - (clear * 100) / 60)).toBeLessThanOrEqual(4);
      expect(rain).toBeGreaterThan(clear);
      expect(snow).toBeGreaterThan(rain);
    }
    // Over grass: 375 ticks in the clear, 500 in rain, 625 in snow.
    expect(marchUnder(Sky.Clear, Terrain.Grass)).toBeGreaterThanOrEqual(375);
    expect(marchUnder(Sky.Clear, Terrain.Grass)).toBeLessThanOrEqual(378);
  });

  it('the points lost to the weather are spread evenly, and come out exactly', () => {
    // Wide enough that nobody walks off the edge of it in a hundred ticks.
    const world = plain(16, Terrain.Forest);
    const walker = (): Army => {
      const army = createArmy(world, 0, PLAYER, 0, 20, 30);
      // One long stretch straight ahead, far longer than it will get.
      army.toX = 100_000;
      army.length = 100_000;
      return army;
    };
    // A wood is crossed at five points a tick: three and three quarters in rain.
    const inRain = walker();
    let before = 0;
    for (let tick = 0; tick < 100; tick++) {
      stride(world, inRain, 1, undefined, 75, tick);
      expect([3, 4]).toContain(inRain.done - before);
      before = inRain.done;
    }
    expect(inRain.done).toBe(375);
    expect(inRain.x).toBe(375);
    // A messenger, three times as fast, in snow: nine points a tick.
    const runner = walker();
    for (let tick = 0; tick < 100; tick++) stride(world, runner, 3, undefined, 60, tick);
    expect(runner.done).toBe(900);
    // And under a clear sky nothing is lost at all.
    const clear = walker();
    for (let tick = 0; tick < 100; tick++) stride(world, clear, 1, undefined, 100, tick + 7);
    expect(clear.done).toBe(500);
    const asBefore = walker();
    for (let tick = 0; tick < 100; tick++) stride(world, asBefore, 1);
    expect(asBefore.done).toBe(500);
  });

  it('a messenger is slowed with everybody else, and is foretold to be', () => {
    const delivered = (sky: Sky): { foretold: number; took: number } => {
      const world = plain(40);
      const lead = createArmy(world, 0, PLAYER, 20 * world.size + 4, 20, 30);
      const captain = createArmy(world, 1, PLAYER, 20 * world.size + 34, 10, 30, 'Edda');
      const state = gameOf(world, [lead, captain], fixed(sky));
      const foretold = messengerTicks(state, lead, captain)!;
      step(state, [{ type: 'move', army: captain.id, x: 34, y: 25 }]);
      expect(state.messengers).toHaveLength(1);
      while (state.messengers.length > 0 && state.tick < 2000) step(state, []);
      expect(isMarching(captain)).toBe(true);
      return { foretold, took: state.tick };
    };
    const clear = delivered(Sky.Clear);
    const rain = delivered(Sky.Rain);
    const snow = delivered(Sky.Snow);
    // What is foretold is what the sky makes of the usual time.
    expect(Math.abs(rain.foretold - (clear.foretold * 100) / 75)).toBeLessThanOrEqual(1);
    expect(Math.abs(snow.foretold - (clear.foretold * 100) / 60)).toBeLessThanOrEqual(1);
    // And he takes about as long as was foretold, under every sky.
    for (const run of [clear, rain, snow]) {
      expect(run.took).toBeGreaterThanOrEqual(run.foretold * 0.85);
      expect(run.took).toBeLessThanOrEqual(run.foretold * 1.1 + 3);
    }
    expect(rain.took).toBeGreaterThan(clear.took);
    expect(snow.took).toBeGreaterThan(rain.took);
  });

  it('nobody stands still for it: an army in the snow still gets where it is going', () => {
    const world = plain(20, Terrain.River);
    const army = createArmy(world, 0, PLAYER, 10 * world.size + 2, 20, 30);
    const state = gameOf(world, [army], fixed(Sky.Snow));
    step(state, [{ type: 'move', army: army.id, x: 6, y: 10 }]);
    let x = army.x;
    while (isMarching(army) && state.tick < 2000) {
      step(state, []);
      // A river in the snow is the slowest going there is, and still every tick is a step.
      if (isMarching(army)) expect(army.x).toBeGreaterThan(x);
      x = army.x;
    }
    expect(army.x).toBe(6 * POINTS_PER_TILE);
  });
});

describe('a game with weather', () => {
  const play = (state: GameState, until: number): GameState => {
    while (state.tick < until) step(state, []);
    return state;
  };

  it('is the same game for the same seed', () => {
    const a = play(createGame(77, { weather: true, rivals: 2 }), 3000);
    const b = play(createGame(77, { weather: true, rivals: 2 }), 3000);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.weather.until).toBeLessThan(Number.MAX_SAFE_INTEGER);
    expect(a.weather.until).toBeGreaterThan(3000 - 1);
  });

  it('is another game than the one without it, once somebody has marched in the rain', () => {
    const wet = play(createGame(77, { weather: true, rivals: 2 }), 3000);
    const dry = play(createGame(77, { rivals: 2 }), 3000);
    expect(weatherReports(wet).length + wet.nextReportId).toBeGreaterThan(0);
    const places = (state: GameState): string => JSON.stringify(state.armies.map((army) => [army.id, army.x, army.y]));
    expect(places(wet)).not.toBe(places(dry));
  });

  it('goes on identically after a save and load in the middle of a spell', () => {
    const straight = play(createGame(77, { weather: true, rivals: 2 }), 3000);
    const half = play(createGame(77, { weather: true, rivals: 2 }), 1234);
    const resumed = play(JSON.parse(JSON.stringify(half)) as GameState, 3000);
    expect(JSON.stringify(resumed)).toBe(JSON.stringify(straight));
  });
});
