import { armySpeed, landOf } from './armies';
import { CAPTAIN_FROM } from './captains';
import { ITEMS, type Item } from './kit';
import { findPath } from './pathfinding';
import { nextInt, type RngState } from './rng';
import { SiteKind, WALK_SPEED, type Settlement } from './settlements';
import type { GameState } from './state';
import { POINTS_PER_TILE, TREES_PER_TILE, Terrain, type World } from './world/world';

/**
 * What can be made in each settlement. Most know how to make one kind of item, which follows
 * from the land around them: bows where there is a wood near, boats where there is a wood near
 * and the place lies on the coast, swords and the cannon where there is a mine. An army that
 * is ordered to produce there makes that item, its soldiers fetching the wood or the ore.
 *
 * A party that fetches walks out, stops a while at the tree or in the mine, and carries home
 * enough for a few items. Neither lasts for ever: every load of wood is a tree less in the
 * forest, and a mine holds only so much ore. How many swords and cannon an island can ever
 * give follows from how big it is.
 *
 * An island can be asked for with less than its land would give: with some of the four items
 * only, and with things made in no more than so many of its settlements.
 */

/** How far from its centre a settlement looks for a wood, and for rock to mine, in tiles. */
const WOOD_REACH = 8;
const ROCK_REACH = 9;
/**
 * Where no settlement of a piece of land has a wood that near, the one that is to make boats
 * looks this far for one: see `boatsOnEveryLand`.
 */
const BOAT_WOOD_REACH = 24;
/** A settlement with rock near it has a mine one time in this many. */
const MINE_ODDS = 3;
/** The fastest anyone walks over any ground, for finding the way. */
const FASTEST = 8;

/** Ticks of work an item takes once the wood or the ore is there. */
export const MAKE_TICKS: Record<Item, number> = {
  bows: 20,
  swords: 40,
  boats: 40,
  cannon: 600,
};
/**
 * A party that goes for wood or ore brings back enough for this many items: one tree makes
 * three bows or three boats, one load of ore three swords, and the cannon takes a load to
 * itself.
 */
export const PER_LOAD: Record<Item, number> = {
  bows: 3,
  swords: 3,
  boats: 3,
  cannon: 1,
};
/** Ticks a party spends at the tree it fells, or in the mine, before it starts for home. */
export const GATHER_TICKS = 30;
/**
 * How many tiles of land an island has to every sword, and to every cannon, that can ever be
 * made on it: the ore for them is what its mines hold when the game begins. A bigger island
 * has more of both.
 */
export const LAND_PER = { swords: 60, cannon: 2500 } as const;

/**
 * What is made on an island where that is not left to its land alone: which of the items can
 * be made on it at all, and in how many of its settlements at most; `places` is null for as
 * many as the land gives.
 */
export interface CraftLimits {
  items: readonly Item[];
  places: number | null;
}

/** A place near a settlement where something to make things from can be fetched, and the way to it. */
interface Source {
  /** Tiles to walk from the settlement's centre to the place, both ends included. */
  way: number[];
}

function isLand(world: World, x: number, y: number): boolean {
  return armySpeed(world, x, y) > 0;
}

/** The way on foot from a settlement's centre to a tile, or null when there is none. */
function wayTo(world: World, settlement: Settlement, tile: number): number[] | null {
  const centre = settlement.y * world.size + settlement.x;
  const route = findPath(world, centre, tile, (x, y) => armySpeed(world, x, y), FASTEST);
  return route === null ? null : [centre, ...route];
}

/**
 * The nearest tile within `reach` of a settlement's centre that passes `fits` and can be walked
 * to, with the way there. Nearer tiles are tried first, so the way is short.
 */
function nearest(
  world: World,
  settlement: Settlement,
  reach: number,
  fits: (x: number, y: number) => boolean,
): Source | null {
  for (let ring = 1; ring <= reach; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const x = settlement.x + dx;
        const y = settlement.y + dy;
        if (!isLand(world, x, y) || !fits(x, y)) continue;
        const way = wayTo(world, settlement, y * world.size + x);
        if (way) return { way };
      }
    }
  }
  return null;
}

/** The nearest wood to a settlement. */
function woodNear(world: World, settlement: Settlement): Source | null {
  return nearest(world, settlement, WOOD_REACH, (x, y) => world.terrain[y * world.size + x] === Terrain.Forest);
}

/** The nearest ground to a settlement that lies at the foot of rock: where a mine can be driven. */
function rockNear(world: World, settlement: Settlement): Source | null {
  const { size } = world;
  const isRock = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < size && y < size && world.terrain[y * size + x] === Terrain.Rock;
  return nearest(
    world,
    settlement,
    ROCK_REACH,
    (x, y) => isRock(x + 1, y) || isRock(x - 1, y) || isRock(x, y + 1) || isRock(x, y - 1),
  );
}

function isCoastal(settlement: Settlement): boolean {
  return settlement.sites.some((site) => site.kind === SiteKind.Fishing);
}

function give(settlement: Settlement, item: Item, source: Source): void {
  settlement.makes = item;
  settlement.fetch = source.way;
  settlement.mine = item === 'swords' || item === 'cannon' ? source.way[source.way.length - 1]! : -1;
  // What a mine holds is settled last of all, for the whole island at once.
  settlement.ore = 0;
  settlement.lode = 0;
}

/**
 * Sees to it that nobody is stuck on a piece of land for want of boats: where settlements stand
 * on land that cannot be walked off and others stand across the water, one settlement of every
 * such piece of land makes boats. Where none does yet, one is given them: one that makes
 * nothing if there is one, then one on the coast, then one whose item another place on the
 * island makes too, with a wood within reach; and failing a wood near enough, one further off
 * on the same land. With `idleOnly` only a settlement that makes nothing is given them: for a
 * game under way, whose places are at work already. Returns the settlement that makes boats on
 * every piece of land that has one, the first of them where there are more.
 */
export function boatsOnEveryLand(world: World, settlements: Settlement[], idleOnly = false): Settlement[] {
  const lands = landOf(world);
  const pieceOf = (settlement: Settlement): number => lands[settlement.y * world.size + settlement.x]!;
  const pieces = [...new Set(settlements.map(pieceOf))];
  if (pieces.length < 2) return [];
  const makers = (item: Item | null): number => settlements.filter((other) => other.makes === item).length;
  const isForest = (x: number, y: number): boolean => world.terrain[y * world.size + x] === Terrain.Forest;
  const boatYards: Settlement[] = [];
  for (const piece of pieces) {
    const here = settlements.filter((settlement) => pieceOf(settlement) === piece);
    const yard = here.find((settlement) => settlement.makes === 'boats');
    if (yard) {
      boatYards.push(yard);
      continue;
    }
    const ranked = here
      .filter((settlement) => settlement.makes === null || (!idleOnly && makers(settlement.makes) >= 2))
      .sort(
        (a, b) =>
          Number(a.makes !== null) - Number(b.makes !== null) ||
          Number(!isCoastal(a)) - Number(!isCoastal(b)) ||
          a.id - b.id,
      );
    for (const settlement of ranked) {
      const wood = woodNear(world, settlement) ?? nearest(world, settlement, BOAT_WOOD_REACH, isForest);
      if (!wood) continue;
      give(settlement, 'boats', wood);
      boatYards.push(settlement);
      break;
    }
  }
  return boatYards;
}

/** Nothing is made in a settlement after all. */
function takeBack(settlement: Settlement): void {
  settlement.makes = null;
  settlement.fetch = [];
  settlement.mine = -1;
  settlement.ore = 0;
  settlement.lode = 0;
}

/**
 * How much each mine of one kind holds on an island with `land` tiles of land and `mines`
 * such mines, in items' worth. The size of the island sets how many of the item it can give
 * in all; that is shared out evenly, the first mines having one more where it does not
 * divide. No mine is empty, however small the island.
 */
export function oreShares(item: 'swords' | 'cannon', land: number, mines: number): number[] {
  if (mines <= 0) return [];
  const per = LAND_PER[item];
  // The nearest whole number of items, in whole-number sums.
  const whole = Math.max(mines, Math.floor((2 * land + per) / (2 * per)));
  const each = Math.floor(whole / mines);
  const over = whole % mines;
  return Array.from({ length: mines }, (_, index) => each + (index < over ? 1 : 0));
}

/**
 * Decides what every settlement of a new island can make. A place with a mine makes swords, or
 * the cannon if it is big enough to have a foundry; one with a wood near and the sea at its
 * door makes boats; one with a wood near makes bows; the rest make nothing. Where that leaves
 * the island without one of the four, a settlement that could make it is given it.
 *
 * With `limits`, only the items they name are made: a place that would have made another makes
 * the nearest thing to it that is allowed, swords for the cannon and bows for boats, or
 * nothing. And where more settlements make something than the limits allow, the ones that keep
 * their craft are chosen item by item in turn, the shortest way to the wood or the mine first,
 * so that the island has every item it may have.
 */
export function assignCrafts(
  world: World,
  settlements: Settlement[],
  rng: RngState,
  limits: CraftLimits | null = null,
): void {
  const allowed = (item: Item): boolean => limits === null || limits.items.includes(item);
  const woods = settlements.map((settlement) => woodNear(world, settlement));
  const rocks = settlements.map((settlement) => rockNear(world, settlement));
  const fitFor = (index: number, item: Item): Source | null => {
    const settlement = settlements[index]!;
    if (item === 'bows') return woods[index]!;
    if (item === 'boats') return isCoastal(settlement) ? woods[index]! : null;
    return rocks[index]!;
  };

  settlements.forEach((settlement, index) => {
    const rock = rocks[index];
    const wood = woods[index];
    // Whether there is a mine is drawn wherever there is rock, whatever may be made on the island.
    const mined = rock ? nextInt(rng, MINE_ODDS) === 0 : false;
    const fromMine = mined
      ? ([settlement.population >= CAPTAIN_FROM ? 'cannon' : 'swords', 'swords'] as const).find(allowed)
      : undefined;
    const fromWood = wood ? ([isCoastal(settlement) ? 'boats' : 'bows', 'bows'] as const).find(allowed) : undefined;
    if (rock && fromMine) give(settlement, fromMine, rock);
    else if (wood && fromWood) give(settlement, fromWood, wood);
  });

  // Every island should have all four, or all it may have, as far as its land allows.
  for (const item of ITEMS) {
    if (!allowed(item) || settlements.some((settlement) => settlement.makes === item)) continue;
    const makers = (kind: Item | null): number => settlements.filter((other) => other.makes === kind).length;
    let best = -1;
    let bestWay = Infinity;
    settlements.forEach((settlement, index) => {
      const source = fitFor(index, item);
      // Only a place that makes nothing, or something another place makes as well, can change.
      if (!source || (settlement.makes !== null && makers(settlement.makes) < 2)) return;
      // The cannon wants the biggest place there is; the others the shortest way to fetch.
      const rank = item === 'cannon' ? -settlement.population : source.way.length;
      if (rank < bestWay) {
        bestWay = rank;
        best = index;
      }
    });
    if (best >= 0) give(settlements[best]!, item, fitFor(best, item)!);
  }

  // Wherever there is land in more than one piece, every piece that has people on it has a place
  // that makes boats, so that nobody is stuck on his. Those places are kept whatever the limits.
  const boatYards = allowed('boats') ? boatsOnEveryLand(world, settlements) : [];

  // No more places that make something than the island was asked for with.
  if (limits !== null && limits.places !== null) {
    const most = Math.max(0, limits.places);
    const nearestFirst = (a: Settlement, b: Settlement): number => a.fetch.length - b.fetch.length || a.id - b.id;
    const makers = settlements.filter((settlement) => settlement.makes !== null).sort(nearestFirst);
    const kept = new Set<Settlement>(boatYards);
    // One of each item in turn, and round again, until there are enough or none are left.
    for (let found = true; found && kept.size < most; ) {
      found = false;
      for (const item of ITEMS) {
        const next = makers.find((settlement) => settlement.makes === item && !kept.has(settlement));
        if (!next || kept.size >= most) continue;
        kept.add(next);
        found = true;
      }
    }
    for (const settlement of makers) if (!kept.has(settlement)) takeBack(settlement);
  }

  // What the mines hold follows from how big the island is.
  const land = world.terrain.reduce<number>((count, terrain) => count + (terrain === Terrain.Sea ? 0 : 1), 0);
  for (const item of ['swords', 'cannon'] as const) {
    const mines = settlements.filter((settlement) => settlement.makes === item);
    const shares = oreShares(item, land, mines.length);
    mines.forEach((settlement, index) => {
      settlement.ore = shares[index]!;
      settlement.lode = shares[index]!;
    });
  }
}

/** Whether what is made in a settlement comes out of a mine; if not, it comes out of a wood. */
export function isMined(settlement: Settlement): boolean {
  return settlement.makes === 'swords' || settlement.makes === 'cannon';
}

/** How many ticks a party walks from a settlement to its wood or its mine: one way. */
export function reachTicks(settlement: Settlement): number {
  return (Math.max(0, settlement.fetch.length - 1) * POINTS_PER_TILE) / WALK_SPEED;
}

/**
 * How many ticks a party is away: out to the wood or the mine, the stop there, and home
 * again. Zero where there is nowhere to go.
 */
export function fetchTicks(settlement: Settlement): number {
  return settlement.fetch.length < 2 ? 0 : 2 * reachTicks(settlement) + GATHER_TICKS;
}

/**
 * How many ticks an army needs for one item in a settlement, taken over many: its share of a
 * party's trip for the wood or the ore, and then the making. Zero where nothing is made.
 */
export function craftTicks(settlement: Settlement): number {
  if (settlement.makes === null) return 0;
  return Math.ceil(fetchTicks(settlement) / PER_LOAD[settlement.makes]) + MAKE_TICKS[settlement.makes];
}

/** Whether a party can still fetch something for a settlement: ore from its mine, or a tree. */
export function canFetch(settlement: Settlement): boolean {
  if (settlement.makes === null || settlement.fetch.length < 2) return false;
  return !isMined(settlement) || settlement.ore > 0;
}

/**
 * Whether a settlement that makes something can make no more of it: nothing lies ready, and
 * its mine is worked out or no wood is left within reach.
 */
export function isSpent(settlement: Settlement): boolean {
  return settlement.makes !== null && settlement.stock === 0 && !canFetch(settlement);
}

/** How many trees still stand on a tile. */
export function treesOn(state: GameState, tile: number): number {
  if (state.world.terrain[tile] !== Terrain.Forest) return 0;
  let felled = 0;
  for (const other of state.felled) if (other === tile) felled += 1;
  return Math.max(0, TREES_PER_TILE - felled);
}

/**
 * A party has done its work at the tree or in the mine: the tree is down, or the ore is out,
 * and what the party carries home is the settlement's to make things from. A tile whose last
 * tree falls is open grassland from then on.
 */
export function takeLoad(state: GameState, settlement: Settlement): void {
  const item = settlement.makes;
  if (item === null || settlement.fetch.length < 2) return;
  if (isMined(settlement)) {
    const load = Math.min(PER_LOAD[item], settlement.ore);
    settlement.ore -= load;
    settlement.stock += load;
    return;
  }
  const tile = settlement.fetch[settlement.fetch.length - 1]!;
  // Somebody else may have had the last tree here since the party set out: it comes home empty.
  if (treesOn(state, tile) === 0) return;
  state.felled.push(tile);
  settlement.stock += PER_LOAD[item];
  if (treesOn(state, tile) === 0) state.world.terrain[tile] = Terrain.Grass;
}

/**
 * Where the trees a settlement fetched its wood from are all felled, it is shown the way to
 * the nearest that still stand, once no party of its own is still out on the old way. Where
 * no wood is left within reach, there is nowhere to fetch from any more.
 */
export function updateSources(state: GameState): void {
  for (const settlement of state.settlements) {
    if (settlement.makes === null || isMined(settlement) || settlement.fetch.length < 2) continue;
    if (state.world.terrain[settlement.fetch[settlement.fetch.length - 1]!] === Terrain.Forest) continue;
    const out = state.armies.some(
      (army) => army.fetching > 0 && army.order?.kind === 'produce' && army.order.settlement === settlement.id,
    );
    if (!out) settlement.fetch = woodNear(state.world, settlement)?.way ?? [];
  }
}
