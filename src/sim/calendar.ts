export const TICKS_PER_SECOND = 10;
/** One game day lasts 10 seconds at normal speed. */
export const TICKS_PER_DAY = 100;
export const DAYS_PER_SEASON = 30;
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export const DAYS_PER_YEAR = DAYS_PER_SEASON * SEASONS.length;
export const TICKS_PER_YEAR = TICKS_PER_DAY * DAYS_PER_YEAR;

/** Days since the start of the game, counting from 0. */
export function dayOf(tick: number): number {
  return Math.floor(tick / TICKS_PER_DAY);
}

/** 0 for spring, 1 for summer, 2 for autumn, 3 for winter. */
export function seasonIndexOf(tick: number): number {
  return Math.floor(dayOf(tick) / DAYS_PER_SEASON) % SEASONS.length;
}

export function seasonOf(tick: number): Season {
  return SEASONS[seasonIndexOf(tick)]!;
}

export function yearOf(tick: number): number {
  return Math.floor(tick / TICKS_PER_YEAR);
}

/** Day within the current season, counting from 0. */
export function dayOfSeason(tick: number): number {
  return dayOf(tick) % DAYS_PER_SEASON;
}
