import { seasonIndexOf } from './calendar';
import { addReport } from './reports';
import { createRng, nextInt, type RngState } from './rng';
import type { GameState } from './state';

/**
 * The weather. It is the same over the whole island, and comes in spells: clear for a few days,
 * then perhaps rain, or snow in winter, for a day or so. Rain and snow slow whoever is on the
 * march: armies, the soldiers they left behind, and messengers. Nothing else is touched by it.
 */

/** What is falling from the sky. */
export const Sky = { Clear: 0, Rain: 1, Snow: 2 } as const;
export type Sky = (typeof Sky)[keyof typeof Sky];

export const SKY_NAMES: Record<Sky, string> = {
  [Sky.Clear]: 'clear',
  [Sky.Rain]: 'rain',
  [Sky.Snow]: 'snow',
};

/** How much of its usual pace a march keeps under each sky, in hundredths. */
export const PACE: Record<Sky, number> = {
  [Sky.Clear]: 100,
  [Sky.Rain]: 75,
  [Sky.Snow]: 60,
};

export interface Weather {
  sky: Sky;
  /** The tick at which this spell is over and the sky is drawn again. */
  until: number;
  /**
   * The weather's own run of chances, apart from the game's: the island and all that happens
   * on it are the same with weather or without, but for how fast people march.
   */
  rng: RngState;
}

/**
 * Of a hundred spells in each season, spring first, how many bring rain and how many snow:
 * showers in spring, a storm now and then in summer, a wet autumn, and a winter of snow.
 */
const WET: readonly { rain: number; snow: number }[] = [
  { rain: 35, snow: 0 },
  { rain: 15, snow: 0 },
  { rain: 50, snow: 0 },
  { rain: 10, snow: 50 },
];
/** How long a spell lasts, in ticks: rain or snow half a day to two days, clear sky one to four. */
const WET_TICKS = { least: 50, most: 200 } as const;
const CLEAR_TICKS = { least: 100, most: 400 } as const;
/** A sky that never changes: the weather of a game that has none. */
const NEVER = Number.MAX_SAFE_INTEGER;

function spell(rng: RngState, span: { least: number; most: number }): number {
  return span.least + nextInt(rng, span.most - span.least + 1);
}

/**
 * The weather at the start of a game: a clear sky, for a first spell. Where `changing` is
 * false it stays clear for good.
 */
export function createWeather(seed: number, changing: boolean): Weather {
  const rng = createRng(seed ^ 0x736b79);
  return { sky: Sky.Clear, until: changing ? spell(rng, CLEAR_TICKS) : NEVER, rng };
}

/** How much of its usual pace a march keeps as the sky stands, in hundredths. */
export function paceOf(state: GameState): number {
  return PACE[state.weather.sky];
}

/**
 * A tick of the weather: when the spell is over the sky is drawn again, by the odds of the
 * season, and a report says so where it has changed.
 */
export function updateWeather(state: GameState): void {
  const { weather } = state;
  if (state.tick < weather.until) return;
  const odds = WET[seasonIndexOf(state.tick)]!;
  const draw = nextInt(weather.rng, 100);
  const sky = draw < odds.snow ? Sky.Snow : draw < odds.snow + odds.rain ? Sky.Rain : Sky.Clear;
  weather.until = state.tick + spell(weather.rng, sky === Sky.Clear ? CLEAR_TICKS : WET_TICKS);
  if (sky === weather.sky) return;
  weather.sky = sky;
  addReport(state, 'weather', -1, -1, sky);
}
