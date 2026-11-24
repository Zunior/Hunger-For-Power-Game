import { PLAYER, STARTING_SOLDIERS, type Army } from './armies';
import type { Veteran } from './captains';
import type { Item } from './kit';
import { createGame, type GameOptions, type GameState } from './state';

/**
 * The campaign: a row of islands played one after another, each a little bigger, harder and
 * more complex than the one before. An island opens when the one before it is won. Every
 * island begins as any game does, with twenty soldiers in a village of the player's own; all
 * that is carried from one to the next is stripes. A captain has one for every island he has
 * helped to win, and the player has one for every island won.
 */

/** One island of the campaign, as it is asked of the rules. */
export interface IslandPlan {
  /** Every island is always the same island. */
  seed: number;
  /** Tiles along each side of the map. */
  size: number;
  settlements: number;
  rivals: number;
  /** How many days a rival rests after he has taken a place, and how many soldiers he starts with. */
  rest: number;
  band: number;
  /** What can be made on it, and in how many of its settlements at most; null for as many as the land gives. */
  items: readonly Item[];
  places: number | null;
  weather: boolean;
  /** What is new on it, in a few words. */
  about: string;
}

const ALL: readonly Item[] = ['bows', 'swords', 'boats', 'cannon'];

/**
 * The islands, the first first. The seeds were picked by trying: on an island without boats
 * every settlement can be marched to from the player's own, and each has as many settlements,
 * and as many that make something, as it is meant to.
 */
export const ISLANDS: readonly IslandPlan[] = [
  { seed: 1, size: 64, settlements: 5, rivals: 0, rest: 10, band: STARTING_SOLDIERS, items: [], places: 0, weather: false, about: 'Marching, food, recruiting, taking a village' },
  { seed: 2, size: 72, settlements: 6, rivals: 1, rest: 20, band: STARTING_SOLDIERS, items: [], places: 0, weather: false, about: 'The first rival' },
  { seed: 9, size: 80, settlements: 7, rivals: 1, rest: 15, band: STARTING_SOLDIERS, items: ['bows'], places: 2, weather: false, about: 'Making things, archers' },
  { seed: 5, size: 88, settlements: 8, rivals: 1, rest: 10, band: STARTING_SOLDIERS, items: ['bows', 'swords'], places: 3, weather: true, about: 'A mine, weather' },
  { seed: 24, size: 96, settlements: 9, rivals: 2, rest: 10, band: STARTING_SOLDIERS, items: ['bows', 'swords'], places: 4, weather: true, about: 'Two rivals' },
  { seed: 23, size: 104, settlements: 10, rivals: 2, rest: 10, band: STARTING_SOLDIERS, items: ['bows', 'swords', 'boats'], places: 6, weather: true, about: 'Land in several pieces, boats' },
  { seed: 6, size: 112, settlements: 11, rivals: 2, rest: 10, band: STARTING_SOLDIERS, items: ALL, places: null, weather: true, about: 'The cannon' },
  { seed: 12, size: 120, settlements: 12, rivals: 2, rest: 7, band: STARTING_SOLDIERS, items: ALL, places: null, weather: true, about: 'Rivals who rest less' },
  { seed: 4, size: 128, settlements: 12, rivals: 3, rest: 7, band: STARTING_SOLDIERS, items: ALL, places: null, weather: true, about: 'Three rivals' },
  { seed: 7, size: 128, settlements: 12, rivals: 3, rest: 5, band: 30, items: ALL, places: null, weather: true, about: 'Rivals who start with thirty soldiers' },
];

/** The plan of an island by its number, counted from 1, or null where there is no such island. */
export function islandPlan(island: number): IslandPlan | null {
  return Number.isInteger(island) ? (ISLANDS[island - 1] ?? null) : null;
}

/** How far the player has got: how many islands he has won, and the captains he has kept. */
export interface Progress {
  /** The islands from the first to this one are won; the next is open. */
  won: number;
  /** Every captain who was alive on an island when it was first won, with his stripes. */
  captains: Veteran[];
}

export const NO_PROGRESS: Progress = { won: 0, captains: [] };

/** Whether an island can be played with what has been won so far. */
export function isOpen(progress: Progress, island: number): boolean {
  return islandPlan(island) !== null && island <= progress.won + 1;
}

/**
 * The game of one island of the campaign, for a player who has got as far as `progress` says.
 * He has a stripe for every island won, and his kept captains wait to come forward. `more`
 * adds to what is asked of the rules, for looking at an island: see `GameOptions`.
 */
export function createIsland(island: number, progress: Progress, more: GameOptions = {}): GameState {
  const plan = islandPlan(island);
  if (!plan) throw new Error(`The campaign has no island ${island}.`);
  return createGame(plan.seed, {
    ...more,
    size: plan.size,
    settlements: plan.settlements,
    rivals: plan.rivals,
    rest: plan.rest,
    rivalBand: plan.band,
    crafts: { items: plan.items, places: plan.places },
    weather: plan.weather,
    island,
    stripes: progress.won,
    veterans: progress.captains,
  });
}

/** The captains of the player's who are alive on an island: every army of his that he does not lead himself. */
export function survivors(state: GameState): Army[] {
  return state.armies.filter((army) => army.owner === PLAYER && !army.lead && army.follows < 0 && army.name !== '');
}

/**
 * Who the player keeps when the island of a game is won: every captain of his who is alive on
 * it, with a stripe more than he had, and those who never came forward on it, as they were.
 * A captain whose army was destroyed on the way is not among them: he is gone for good. The
 * one with the most stripes comes first.
 */
export function keptAfter(state: GameState): Veteran[] {
  const alive = survivors(state).map((army): Veteran => ({ name: army.name, stripes: army.stripes + 1 }));
  const waiting = state.veterans.map((veteran): Veteran => ({ ...veteran }));
  return [...alive, ...waiting].sort((a, b) => b.stripes - a.stripes);
}

/**
 * How far the player has got once a game is counted. Nothing changes unless the game is the
 * island that was open, and is won: an island that is lost, left, or won again after it was
 * won gives no stripe and changes nothing in who is kept.
 */
export function progressAfter(progress: Progress, state: GameState): Progress {
  if (state.outcome?.result !== 'won' || state.island !== progress.won + 1) return progress;
  if (islandPlan(state.island) === null) return progress;
  return { won: state.island, captains: keptAfter(state) };
}
