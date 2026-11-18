import {
  FIRST_RIVAL,
  PLAYER,
  STARTING_SOLDIERS,
  armyTile,
  campNear,
  createArmy,
  createLeaderArmy,
  createPlayerArmy,
  createRaiders,
  landOf,
  type Army,
} from './armies';
import type { Battle } from './battles';
import { TICKS_PER_DAY } from './calendar';
import { captainName, type Veteran } from './captains';
import { assignCrafts, type CraftLimits } from './crafts';
import type { Messenger } from './messengers';
import type { Report } from './reports';
import { REST_DAYS } from './rivals';
import { createRng, nextInt, type RngState } from './rng';
import { NOBODY, OWNED_LOYALTY, USUAL_SETTLEMENTS, placeSettlements, type Settlement } from './settlements';
import { createFlock, usualSheep, type Flock } from './sheep';
import { createVillager, type Villager } from './villagers';
import { createWeather, type Weather } from './weather';
import { generateWorld } from './world/generate';
import { isWalkable, terrainAt, type World } from './world/world';

/** Tiles along each side of the map, unless a game is asked for with another size. */
export const WORLD_SIZE = 128;
/** No map is smaller or larger than this, whatever is asked for. */
const LEAST_SIZE = 32;
const MOST_SIZE = 192;

/** How the game came out for the player. */
export interface Outcome {
  result: 'won' | 'lost';
  /**
   * By what: a leader came to hold two thirds of the island's people ('power'), or the player
   * was left with no army and no settlement ('fallen').
   */
  how: 'power' | 'fallen';
  /** The leader who has the island, or the better of the player; -1 where there is none. */
  leader: number;
  /** The tick it was decided in. */
  tick: number;
}

/** Everything a saved game needs. Plain data only, so it survives a JSON round trip. */
export interface GameState {
  seed: number;
  /** Which island of the campaign this is, counted from 1; 0 for a game that is none of them. */
  island: number;
  tick: number;
  rng: RngState;
  world: World;
  /**
   * The leaders in the game, by their owner numbers: the player first, then his rivals.
   * `beaten` are those of them who are out of it, with no army left and no settlement.
   */
  leaders: number[];
  beaten: number[];
  /** How the game came out for the player, once that is decided. The island lives on after. */
  outcome: Outcome | null;
  /** After a rival has taken a place, none of his armies sets out for another for this many days. */
  rest: number;
  /** The stripes of the player himself. Those of his captains are with their armies. */
  stripes: number;
  /**
   * The captains the player has kept from islands before who have not come forward on this
   * one yet, the one with the most stripes first: see `raiseCaptain`.
   */
  veterans: Veteran[];
  /** A settlement's id is its position in this list. */
  settlements: Settlement[];
  villagers: Villager[];
  nextVillagerId: number;
  /** The first army is the one the player leads in person. */
  armies: Army[];
  nextArmyId: number;
  /** Orders on their way to captains who are not with their leader. */
  messengers: Messenger[];
  nextMessengerId: number;
  /** The fights going on at this moment. */
  battles: Battle[];
  nextBattleId: number;
  /**
   * Every tree that has been felled for its wood, as the tile it stood on, in the order they
   * fell: a tile is listed once for each of its trees.
   */
  felled: number[];
  /** The sheep that graze the island, and where. */
  flock: Flock;
  /** What is falling from the sky, and until when. */
  weather: Weather;
  /** The latest things worth telling the player, oldest first. */
  reports: Report[];
  nextReportId: number;
}

/** What a new game can be asked for besides its seed. */
export interface GameOptions {
  /**
   * Starts the game with a band of this many raiders camped near the player's army: an enemy
   * army to fight. The island and its settlements are the same with or without them.
   */
  raiders?: number;
  /**
   * Starts the game with this many further captains of the player's, each with a small band,
   * camped at growing distances from his own army: for trying out orders that travel. In a
   * game played from the start, captains come from the bigger settlements taken.
   */
  captains?: number;
  /**
   * Starts the player's own army with items it would otherwise have to make: so many bows,
   * swords and boats among its soldiers, and the cannon. For trying out what they do. Where
   * swords or boats are asked for, the captain has one too.
   */
  kit?: { bows?: number; swords?: number; boats?: number; cannon?: boolean };
  /**
   * How many rival leaders share the island with the player: none unless asked for, three at
   * most. Each starts as the player does, in a settlement of his own. The island and the
   * player's start are the same with or without them.
   */
  rivals?: number;
  /**
   * Whether the game has weather: rain, and snow in winter, which slow every march. Without
   * it the sky stays clear. The island and all that happens on it are otherwise the same.
   */
  weather?: boolean;
  /** Tiles along each side of the map: 128 unless asked for. A smaller map is a smaller island. */
  size?: number;
  /** How many settlements the island has, where its land has room for them: twelve unless asked for. */
  settlements?: number;
  /**
   * Which of the items can be made on the island, and in how many of its settlements at most.
   * Without it all four are made, wherever the land allows.
   */
  crafts?: CraftLimits;
  /** How many days a rival rests after he has taken a place: ten unless asked for. */
  rest?: number;
  /** How many soldiers each rival starts with: twenty, as the player does, unless asked for. */
  rivalBand?: number;
  /** Which island of the campaign the game is, counted from 1. Without it, it is none. */
  island?: number;
  /** The stripes the player has himself, from the islands he has won. */
  stripes?: number;
  /**
   * The captains the player has kept from islands before, each with his name and his stripes.
   * They come forward, the one with the most stripes first, where a settlement gives him a
   * captain. The island and its start are the same with or without them.
   */
  veterans?: readonly Veteran[];
  /**
   * How many sheep graze the island: about twelve on a map of the usual size unless asked for,
   * and none where 0 is. The island and all else on it are the same with or without them.
   */
  sheep?: number;
}

/** How far from the player's army the first extra captain camps, and how much further each next one. */
const CAPTAIN_CAMP = 9;
const CAPTAIN_CAMP_STEP = 11;
/** The band and the food an extra captain starts with when a game is asked for with captains. */
const CAPTAIN_BAND = 12;
const CAPTAIN_BAND_DAYS = 30;
const MOST_CAPTAINS = 6;
/** The most rival leaders a game can have. */
export const MOST_RIVALS = 3;

/** A rival starts where he can march to at least this many other settlements. */
const SEAT_NEIGHBOURS = 3;

/**
 * The free settlement for the next rival to start in: the one furthest from every leader's
 * seat so far. Where there are any such, it is one he can march out of to other settlements,
 * and one at least half the size of the player's own.
 */
function seatFor(world: World, settlements: readonly Settlement[], seats: readonly Settlement[]): Settlement | null {
  const land = landOf(world);
  const landAt = (place: Settlement): number => land[place.y * world.size + place.x]!;
  const open = (place: Settlement): boolean =>
    settlements.filter((other) => other !== place && landAt(other) === landAt(place)).length >= SEAT_NEIGHBOURS;
  const first = seats[0];
  const sized = (place: Settlement): boolean => !first || place.population * 2 >= first.population;
  const free = settlements.filter((candidate) => candidate.owner === NOBODY);
  // The best he can have: both, then a way out at least, then whatever is free.
  const choices = [free.filter((place) => open(place) && sized(place)), free.filter(open), free];
  let best: Settlement | null = null;
  let bestAway = -1;
  for (const candidate of choices.find((list) => list.length > 0) ?? []) {
    let away = Number.MAX_SAFE_INTEGER;
    for (const seat of seats) {
      away = Math.min(away, Math.max(Math.abs(seat.x - candidate.x), Math.abs(seat.y - candidate.y)));
    }
    if (away > bestAway) {
      best = candidate;
      bestAway = away;
    }
  }
  return best;
}

/**
 * The settlement the player starts from: the one drawn, unless it stands on a piece of land
 * that cannot be left for want of boats while others are settled across the water; then the
 * next one, in order, whose land has a place that makes boats.
 */
function startFrom(world: World, settlements: readonly Settlement[], drawn: number): Settlement {
  const land = landOf(world);
  const pieceOf = (place: Settlement): number => land[place.y * world.size + place.x]!;
  if (new Set(settlements.map(pieceOf)).size < 2) return settlements[drawn]!;
  const yards = new Set(settlements.filter((place) => place.makes === 'boats').map(pieceOf));
  for (let step = 0; step < settlements.length; step++) {
    const place = settlements[(drawn + step) % settlements.length]!;
    if (yards.has(pieceOf(place))) return place;
  }
  return settlements[drawn]!;
}

/** A whole number that was asked for, kept within what makes sense; `usual` where none was. */
function asked(value: number | undefined, usual: number, least: number, most: number): number {
  if (value === undefined || !Number.isFinite(value)) return usual;
  return Math.max(least, Math.min(most, Math.trunc(value)));
}

export function createGame(seed: number, options: GameOptions = {}): GameState {
  const rng = createRng(seed);
  const world = generateWorld(rng, asked(options.size, WORLD_SIZE, LEAST_SIZE, MOST_SIZE));
  const settlements = placeSettlements(world, rng, asked(options.settlements, USUAL_SETTLEMENTS, 1, 40));
  // What each can make is drawn apart from the game's own run of chances, like the names of
  // captains: the island and its people are the same as they were before there were crafts.
  assignCrafts(world, settlements, createRng(seed ^ 0x6d696e65), options.crafts ?? null);
  // The captains known from islands before, the one with the most stripes first; among
  // equals, as they were handed over.
  const veterans = (options.veterans ?? [])
    .map((veteran) => ({ name: veteran.name, stripes: asked(veteran.stripes, 0, 0, 999) }))
    .sort((a, b) => b.stripes - a.stripes);
  const stripes = asked(options.stripes, 0, 0, 999);

  const villagers: Villager[] = [];
  for (const settlement of settlements) {
    for (let n = 0; n < settlement.population; n++) {
      // Staggered first outings, so a village does not empty all at once.
      villagers.push(createVillager(villagers.length, settlement, 1 + nextInt(rng, TICKS_PER_DAY)));
    }
  }

  const fallback = randomWalkableTile(world, rng);
  // The player's band comes from one of the settlements, and that one is theirs from the start.
  const home = settlements.length > 0 ? startFrom(world, settlements, nextInt(rng, settlements.length)) : null;
  if (home) {
    home.owner = PLAYER;
    home.loyalty = OWNED_LOYALTY;
  }
  const army = createPlayerArmy(world, home, fallback, stripes);
  if (options.kit) {
    const count = (asked: number | undefined, most: number): number =>
      Math.max(0, Math.min(most, Math.trunc(asked ?? 0)));
    // Nobody carries two weapons, and nobody more than one boat.
    army.kit.bows = count(options.kit.bows, army.soldiers);
    army.kit.swords = count(options.kit.swords, army.soldiers - army.kit.bows);
    army.kit.boats = count(options.kit.boats, army.soldiers);
    army.kit.sword = (options.kit.swords ?? 0) > 0;
    army.kit.boat = (options.kit.boats ?? 0) > 0;
    army.kit.cannon = options.kit.cannon === true;
  }
  const armies = [army];
  const raiders = Math.trunc(options.raiders ?? 0);
  if (raiders > 0) {
    const band = createRaiders(world, armies.length, army, raiders, settlements);
    if (band) armies.push(band);
  }
  const captains = Math.min(MOST_CAPTAINS, Math.trunc(options.captains ?? 0));
  for (let n = 0; n < captains; n++) {
    const taken = armies.map((other) => armyTile(world, other));
    const camp = campNear(world, armyTile(world, army), CAPTAIN_CAMP + n * CAPTAIN_CAMP_STEP, settlements, taken);
    if (camp === null) break;
    // Their names are drawn apart from the game's own run of chances, so the island and all
    // that happens on it are the same with or without them.
    const name = captainName(createRng(seed + 7919 * (n + 1)), armies, veterans);
    armies.push(createArmy(world, armies.length, PLAYER, camp, CAPTAIN_BAND, CAPTAIN_BAND_DAYS, name));
  }
  // Rival leaders start as the player does, each with a band of his own in a settlement of his
  // own, as far from the player's and from one another's as the island allows. Where they
  // start is not left to chance, so the island and all that the player starts with are the
  // same with or without them.
  const leaders = [PLAYER];
  const seats = home ? [home] : [];
  const rivals = Math.max(0, Math.min(MOST_RIVALS, Math.trunc(options.rivals ?? 0)));
  const rivalBand = asked(options.rivalBand, STARTING_SOLDIERS, 0, 500);
  for (let n = 0; n < rivals; n++) {
    const seat = seatFor(world, settlements, seats);
    if (!seat) break;
    const leader = FIRST_RIVAL + n;
    seat.owner = leader;
    seat.loyalty = OWNED_LOYALTY;
    seats.push(seat);
    armies.push(createLeaderArmy(world, armies.length, leader, seat, fallback, rivalBand));
    leaders.push(leader);
  }
  return {
    seed,
    island: asked(options.island, 0, 0, 999),
    tick: 0,
    rng,
    world,
    leaders,
    beaten: [],
    outcome: null,
    rest: asked(options.rest, REST_DAYS, 0, 1000),
    stripes,
    veterans,
    settlements,
    villagers,
    nextVillagerId: villagers.length,
    armies,
    nextArmyId: armies.length,
    messengers: [],
    nextMessengerId: 0,
    battles: [],
    nextBattleId: 0,
    felled: [],
    flock: createFlock(world, settlements, seed, asked(options.sheep, usualSheep(world.size), 0, 200)),
    weather: createWeather(seed, options.weather === true),
    reports: [],
    nextReportId: 0,
  };
}

export function randomWalkableTile(world: World, rng: RngState): { x: number; y: number } {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const x = nextInt(rng, world.size);
    const y = nextInt(rng, world.size);
    if (isWalkable(terrainAt(world, x, y))) return { x, y };
  }
  // Only reached on a freak map with almost no land; scan for whatever there is.
  const first = world.terrain.findIndex(isWalkable);
  const tile = Math.max(0, first);
  return { x: tile % world.size, y: Math.floor(tile / world.size) };
}
