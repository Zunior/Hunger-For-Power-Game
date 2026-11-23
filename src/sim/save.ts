import { boatsOnEveryLand } from './crafts';
import { REST_DAYS } from './rivals';
import { RESTED_MORALE } from './settlements';
import { createFlock, noSheep, usualSheep } from './sheep';
import type { GameState } from './state';

/**
 * A game written down to be kept, and read back. The state of a game is plain data, so it goes
 * into text and comes out of it the same. What is here is the wrapping that says which shape of
 * state it is, and the check that what is read back can be played at all.
 */

/**
 * The shape of state this version of the game writes. It goes up whenever that changes. A game
 * written in an older shape is read where it can be brought up to this one: see `upgrade`.
 */
export const SAVE_FORMAT = 6;
/** The shape before there was a campaign: no island number, no stripes, and rivals who all rest alike. */
const BEFORE_CAMPAIGN = 1;
/** The shape before a beaten army had a head start: no army says until when nobody can fall on it. */
const BEFORE_HEAD_START = 2;
/** The shape before there were sheep: the island has none. */
const BEFORE_SHEEP = 3;
/** The shape before the people of a place kept the heart a fight left them: every place is rested. */
const BEFORE_SHAKEN = 4;
/**
 * The shape before every settled piece of land had a place that makes boats: the same shape, but
 * a game in it may have somebody stuck on his land. See `fromSave`.
 */
const BEFORE_BOATYARDS = 5;

/** A game as it is kept: its state, and the shape that state is in. */
export interface SavedState {
  format: number;
  state: GameState;
}

/**
 * Why a saved game cannot be played: it is not a saved game, or not all of one ('damaged'), or
 * it was written by a version of the game with another shape of state ('otherVersion').
 */
export type SaveTrouble = 'damaged' | 'otherVersion';

export type Restored = { ok: true; state: GameState } | { ok: false; trouble: SaveTrouble };

/** A game ready to be written down. The state is not copied: write it before the game goes on. */
export function toSave(state: GameState): SavedState {
  return { format: SAVE_FORMAT, state };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** The lists a state is made of, and its counters: each has to be there for the rules to run. */
const LISTS = [
  'leaders',
  'beaten',
  'veterans',
  'settlements',
  'villagers',
  'armies',
  'messengers',
  'battles',
  'felled',
  'reports',
] as const;
const COUNTERS = [
  'island',
  'rest',
  'stripes',
  'tick',
  'nextVillagerId',
  'nextArmyId',
  'nextMessengerId',
  'nextBattleId',
  'nextReportId',
] as const;

/** Whether something read back has the outline of a game's state: enough of it to be played. */
function looksPlayable(state: unknown): state is GameState {
  if (!isRecord(state)) return false;
  if (typeof state.seed !== 'number' || !Number.isInteger(state.seed)) return false;
  if (!COUNTERS.every((counter) => isCount(state[counter]))) return false;
  if (!LISTS.every((list) => Array.isArray(state[list]))) return false;
  if (!isRecord(state.rng) || typeof state.rng.s !== 'number') return false;
  if (!isRecord(state.weather) || !isRecord(state.weather.rng) || !isCount(state.weather.until)) return false;
  const flock = state.flock;
  if (!isRecord(flock) || !Array.isArray(flock.sheep) || !Array.isArray(flock.pastures)) return false;
  if (!isCount(flock.most) || !isCount(flock.nextId) || !isRecord(flock.rng)) return false;
  if (state.outcome !== null && !isRecord(state.outcome)) return false;
  const world = state.world;
  if (!isRecord(world) || !isCount(world.size) || world.size === 0) return false;
  const { heights, terrain } = world;
  if (!Array.isArray(heights) || heights.length !== (world.size + 1) * (world.size + 1)) return false;
  return Array.isArray(terrain) && terrain.length === world.size * world.size;
}

/**
 * A state written in an older shape, in the shape of today. One from before there was a
 * campaign is a game that is none of the campaign's islands, with rivals who rest as they did
 * then, and nobody with a stripe. In one from before a beaten army had a head start, no army is
 * running from anybody. One from before there were sheep has an empty flock here; it is given
 * the island's sheep once it is known to be playable: see `fromSave`. In one from before the
 * people of a place kept the heart a fight left them, everyone is rested.
 */
function upgrade(state: unknown, from: number): unknown {
  if (!isRecord(state) || !Array.isArray(state.armies)) return state;
  let armies: unknown[] = state.armies;
  let now: Record<string, unknown> = state;
  if (from <= BEFORE_CAMPAIGN) {
    armies = armies.map((army) => (isRecord(army) ? { ...army, stripes: 0 } : army));
    now = { ...now, island: 0, rest: REST_DAYS, stripes: 0, veterans: [] };
  }
  if (from <= BEFORE_HEAD_START) armies = armies.map((army) => (isRecord(army) ? { ...army, safeUntil: 0 } : army));
  if (from <= BEFORE_SHEEP) now = { ...now, flock: noSheep() };
  if (from <= BEFORE_SHAKEN && Array.isArray(now.settlements)) {
    now = {
      ...now,
      settlements: now.settlements.map((place) => (isRecord(place) ? { ...place, morale: RESTED_MORALE } : place)),
    };
  }
  return { ...now, armies };
}

/** The game in something that was read back, or why there is none to be had from it. */
export function fromSave(saved: unknown): Restored {
  if (!isRecord(saved) || typeof saved.format !== 'number') return { ok: false, trouble: 'damaged' };
  if (!Number.isInteger(saved.format) || saved.format < BEFORE_CAMPAIGN || saved.format > SAVE_FORMAT) {
    return { ok: false, trouble: 'otherVersion' };
  }
  const state = saved.format < SAVE_FORMAT ? upgrade(saved.state, saved.format) : saved.state;
  if (!looksPlayable(state)) return { ok: false, trouble: 'damaged' };
  // Sheep for an island that had none: as many, and where, as a new game on it would have.
  if (saved.format <= BEFORE_SHEEP) {
    state.flock = createFlock(state.world, state.settlements, state.seed, usualSheep(state.world.size));
  }
  // On an island where boats are made, a piece of land with people on it and none made there
  // has one of its places that make nothing set to make them, where it has one, so that a game
  // under way gets a way off that land.
  if (saved.format <= BEFORE_BOATYARDS && state.settlements.some((place) => place.makes === 'boats')) {
    boatsOnEveryLand(state.world, state.settlements, true);
  }
  return { ok: true, state };
}
