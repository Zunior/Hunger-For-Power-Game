import { DAYS_PER_SEASON, DAYS_PER_YEAR, TICKS_PER_DAY, TICKS_PER_YEAR } from './calendar';
import type { Item } from './kit';
import { nextInt, type RngState } from './rng';
import {
  POINTS_PER_TILE,
  SEA_LEVEL,
  Terrain,
  isWalkable,
  terrainAt,
  tileLevel,
  tileStep,
  type World,
} from './world/world';

/** What a villager can do at a place near home. Each kind is one job. */
export const SiteKind = { Farm: 0, Fishing: 1, Pasture: 2 } as const;
export type SiteKind = (typeof SiteKind)[keyof typeof SiteKind];

export const JOB_NAMES: Record<SiteKind, string> = {
  [SiteKind.Farm]: 'farmer',
  [SiteKind.Fishing]: 'fisher',
  [SiteKind.Pasture]: 'herder',
};

/** A tile near a settlement where one villager at a time can produce food. */
export interface Site {
  kind: SiteKind;
  /** Tiles to walk from the settlement's centre to the site, both ends included. */
  path: number[];
  /** Id of the villager who has taken this site, or -1 when it is free. */
  worker: number;
  /** Tick at which work was last finished here, or -1 when it never was. */
  lastWorked: number;
  /**
   * Days of growth a stripped field still needs before it bears a crop again; 0 while the crop
   * stands. Only farms are ever stripped.
   */
  bare: number;
}

/** The owner number of a settlement that belongs to no leader. */
export const NOBODY = -1;
/** The loyalty a settlement of the player's starts with, and an independent one. */
export const OWNED_LOYALTY = 70;
export const INDEPENDENT_LOYALTY = 50;

export interface Settlement {
  id: number;
  name: string;
  /** Centre tile: the square every villager's walk starts and ends on. */
  x: number;
  y: number;
  food: number;
  population: number;
  /** The leader it belongs to, or NOBODY while it is independent. */
  owner: number;
  /** From 0 to 100: how its people stand toward the player. See loyalty.ts. */
  loyalty: number;
  /** Soldiers left here to hold the place. They eat from the store. */
  garrison: number;
  /** The tick in which it was last taken by force, or -1 if it never was. */
  takenAt: number;
  /**
   * The heart its people take up arms with: `RESTED_MORALE` when they have not fought for a
   * while. A fight leaves it where the fight left it, and it comes back a little every day.
   */
  morale: number;
  /**
   * Whether the place has been asked for a captain. That happens once, the first time it is
   * taken with enough people left in it: see `raiseCaptain`.
   */
  captainAsked: boolean;
  /**
   * The one kind of item that can be made here, or null where nothing is. `fetch` is the way
   * from the centre to the wood or the mine the makings come from, both ends included, and
   * empty where nothing is made, or where no wood is left within reach. `mine` is the tile of
   * the mine, or -1 where there is none, `ore` how many items' worth it still holds, and
   * `lode` how many it held when the game began.
   * `stock` is how many items' worth of wood or ore lies ready in the settlement, fetched and
   * not yet used. See crafts.ts.
   */
  makes: Item | null;
  fetch: number[];
  mine: number;
  ore: number;
  lode: number;
  stock: number;
  /** The tile of the town hall: the settlement's main building, on a corner of the square. */
  hall: number;
  /** Tiles where houses stand or may be built, nearest to the centre first. */
  houseTiles: number[];
  /** Places to work, nearest to the centre first. */
  sites: Site[];
}

/** The morale the people of a place take up arms with when they have not fought for a while. */
export const RESTED_MORALE = 70;

/** Ticks spent working at a site, and resting at home between trips. */
export const WORK_TICKS = 60;
export const REST_TICKS = 20;
/** Points walked in a tick: one tile a second. */
export const WALK_SPEED = 10;

/**
 * Food brought home from one trip, by season: spring, summer, autumn, winter. A villager eats
 * one food a day. A site a few steps from home feeds about two people over a year; one at the
 * far end of a large settlement's land feeds barely one.
 */
export const YIELDS: Record<SiteKind, readonly [number, number, number, number]> = {
  [SiteKind.Farm]: [1, 4, 6, 0],
  [SiteKind.Fishing]: [3, 3, 3, 2],
  [SiteKind.Pasture]: [3, 3, 2, 2],
};

/** Ticks one round trip to a site takes: there, the work, back, and the rest at home. */
export function tripTicks(site: Site): number {
  return ((site.path.length - 1) * 2 * POINTS_PER_TILE) / WALK_SPEED + WORK_TICKS + REST_TICKS;
}

/** Whether a villager working this site all year brings home at least what one person eats. */
export function feedsAPerson(site: Site): boolean {
  const perTrip = YIELDS[site.kind];
  const foodTimesTicks = (perTrip[0] + perTrip[1] + perTrip[2] + perTrip[3]) * DAYS_PER_SEASON * TICKS_PER_DAY;
  // Food per year is that product divided by the ticks of one trip; compared without dividing.
  return foodTimesTicks >= DAYS_PER_YEAR * tripTicks(site);
}

/** How many settlements an island has unless it is asked for with another number. */
export const USUAL_SETTLEMENTS = 12;
const PLACING_ATTEMPTS = 4000;
/** Settlements are founded at least this many tiles apart. */
const SPACING = 14;
/**
 * How many steps from the centre a settlement's land reaches. Each settlement draws its own
 * reach when it is founded, which is what makes some hamlets and others towns.
 */
const MIN_REACH = 4;
const MAX_REACH = 9;
const MAX_HOUSES = 40;
export const PEOPLE_PER_HOUSE = 4;
const MAX_FARMS = 60;
const MAX_FISHING = 16;
const MAX_PASTURES = 30;
/** A settlement is only founded where the land offers at least this much room and good work. */
const MIN_HOUSE_TILES = 4;
const MIN_SITES = 8;
/** A tile whose corners differ by more than this is too steep to build on. */
const BUILDABLE_STEP = 5;
/** Days of food a new settlement starts with: enough to reach the first good harvest. */
const STARTING_FOOD_DAYS = 40;

/** Hamlet under 20 people, village from 20, town from 60. */
export function sizeName(population: number): string {
  if (population === 0) return 'abandoned';
  if (population < 20) return 'hamlet';
  return population < 60 ? 'village' : 'town';
}

export function houseCount(settlement: Settlement): number {
  const needed = Math.ceil(settlement.population / PEOPLE_PER_HOUSE);
  return Math.min(settlement.houseTiles.length, needed);
}

/**
 * The most people a settlement can hold: a bed for everyone, and for everyone a place to work
 * that feeds a person. Sites too far away to do that do not count, which is what keeps a
 * settlement from outgrowing its land and starving.
 */
export function capacity(settlement: Settlement): number {
  return Math.min(
    settlement.houseTiles.length * PEOPLE_PER_HOUSE,
    settlement.sites.filter(feedsAPerson).length,
  );
}

/**
 * People come out against an army bent on attack once it is this many tiles from the first
 * of their houses, or, sooner, on land and as near to the first of them who is out at work.
 * So the fight is in their fields or at the edge of the village, on whichever side the army
 * comes from, and not on its square.
 */
export const MUSTER_REACH = 2;

/**
 * How many tiles a tile lies from the nearest building of a settlement: its square, its hall
 * or a house that is lived in.
 */
export function tilesFromHouses(world: World, settlement: Settlement, tile: number): number {
  const { size } = world;
  const x = tile % size;
  const y = Math.floor(tile / size);
  let nearest = Math.max(Math.abs(settlement.x - x), Math.abs(settlement.y - y));
  for (const built of [settlement.hall, ...settlement.houseTiles.slice(0, houseCount(settlement))]) {
    nearest = Math.min(nearest, Math.max(Math.abs((built % size) - x), Math.abs(Math.floor(built / size) - y)));
  }
  return nearest;
}

/** A store holds no more than this many days of food for everyone it feeds. */
export const STORE_DAYS = 120;

export function storeLimit(settlement: Settlement): number {
  return (settlement.population + settlement.garrison) * STORE_DAYS;
}

/** One villager in two is an adult fit to bear arms. */
export function ableAdults(settlement: Settlement): number {
  return Math.floor(settlement.population / 2);
}

/**
 * A farm is a field for a year after it was last worked: through the winter, when nobody
 * farms, and into the next spring.
 */
export function isField(site: Site, tick: number): boolean {
  return site.kind === SiteKind.Farm && site.lastWorked >= 0 && tick - site.lastWorked < TICKS_PER_YEAR;
}

/** Days a stripped field needs before it bears a crop again. Nothing grows in winter. */
export const REGROW_DAYS = 15;

/** How many fields a settlement has, and how many of them stand in crop. */
export function countFields(settlement: Settlement, tick: number): { all: number; standing: number } {
  let all = 0;
  let standing = 0;
  for (const site of settlement.sites) {
    if (!isField(site, tick)) continue;
    all += 1;
    if (site.bare === 0) standing += 1;
  }
  return { all, standing };
}

/**
 * Strips up to `count` of a settlement's standing fields bare, the nearest to the centre first,
 * and returns how many it stripped.
 */
export function stripFields(settlement: Settlement, tick: number, count: number): number {
  let stripped = 0;
  for (const site of settlement.sites) {
    if (stripped >= count) break;
    if (!isField(site, tick) || site.bare > 0) continue;
    site.bare = REGROW_DAYS;
    stripped += 1;
  }
  return stripped;
}

/**
 * Founds the settlements of a new world: levels the ground they stand on, marks their house
 * plots on the map and gives each a starting size that follows the land around it. There are
 * `wanted` of them where the land has room for so many.
 */
export function placeSettlements(world: World, rng: RngState, wanted = USUAL_SETTLEMENTS): Settlement[] {
  const settlements: Settlement[] = [];
  const claimed = new Set<number>();
  const names = new Set<string>();
  for (let attempt = 0; attempt < PLACING_ATTEMPTS && settlements.length < wanted; attempt++) {
    const x = nextInt(rng, world.size);
    const y = nextInt(rng, world.size);
    if (terrainAt(world, x, y) !== Terrain.Grass || tileStep(world, x, y) > BUILDABLE_STEP) continue;
    const crowded = settlements.some(
      (other) => Math.max(Math.abs(other.x - x), Math.abs(other.y - y)) < SPACING,
    );
    if (crowded || claimed.has(y * world.size + x)) continue;

    const reach = MIN_REACH + nextInt(rng, MAX_REACH - MIN_REACH + 1);
    const houseRing = houseRingFor(reach);
    const before = levelGround(world, x, y, houseRing);
    const land = survey(world, x, y, claimed, reach, houseRing);
    const goodSites = land.sites.filter(feedsAPerson).length;
    if (land.hall < 0 || land.houseTiles.length < MIN_HOUSE_TILES || goodSites < MIN_SITES) {
      // Not a place for a settlement after all: put the ground back as it was.
      for (const [corner, height] of before) world.heights[corner] = height;
      continue;
    }

    claimed.add(y * world.size + x);
    for (const tile of [land.hall, ...land.houseTiles]) {
      claimed.add(tile);
      // From here on the plot is ground nobody walks across, for this and every later settlement.
      world.terrain[tile] = Terrain.Plot;
    }
    for (const site of land.sites) claimed.add(site.path[site.path.length - 1]!);
    // Between two and five people for every five good places to work, and no more than the
    // houses hold, so some settlements start with room to grow and others are already full.
    const crowding = 40 + nextInt(rng, 61);
    const population = Math.max(
      6,
      Math.min(land.houseTiles.length * PEOPLE_PER_HOUSE, Math.floor((goodSites * crowding) / 100)),
    );
    settlements.push({
      id: settlements.length,
      name: inventName(rng, names),
      x,
      y,
      food: population * STARTING_FOOD_DAYS,
      population,
      owner: NOBODY,
      loyalty: INDEPENDENT_LOYALTY,
      garrison: 0,
      takenAt: -1,
      morale: RESTED_MORALE,
      captainAsked: false,
      makes: null,
      fetch: [],
      mine: -1,
      ore: 0,
      lode: 0,
      stock: 0,
      hall: land.hall,
      houseTiles: land.houseTiles,
      sites: land.sites,
    });
  }
  return settlements;
}

const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

function touchesSea(world: World, x: number, y: number): boolean {
  return NEIGHBOURS.some(([dx, dy]) => {
    const nx = x + dx;
    const ny = y + dy;
    return nx >= 0 && ny >= 0 && nx < world.size && ny < world.size && terrainAt(world, nx, ny) === Terrain.Sea;
  });
}

/** Houses keep to the inner part of a settlement's land: within this many steps of the centre. */
function houseRingFor(reach: number): number {
  return Math.max(2, Math.floor(reach / 2)) + 1;
}

/** Beyond the houses, levelled ground eases back into the natural slope over this many tiles. */
const LEVEL_EASE = 3;

const AROUND_CORNER: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [-1, 0],
  [0, 0],
];

/** Whether every tile around a corner is plain land that may be reshaped. */
function cornerIsOpen(world: World, x: number, y: number): boolean {
  for (const [dx, dy] of AROUND_CORNER) {
    const tileX = x + dx;
    const tileY = y + dy;
    if (tileX < 0 || tileY < 0 || tileX >= world.size || tileY >= world.size) continue;
    const terrain = terrainAt(world, tileX, tileY);
    if (
      terrain === Terrain.Sea ||
      terrain === Terrain.River ||
      terrain === Terrain.Rock ||
      terrain === Terrain.Plot
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Levels the ground where a settlement is to stand: flat at the height of the centre as far as
 * the houses reach, easing into the natural slope beyond. Coasts, rivers, rock and the plots of
 * other settlements keep their shape. Returns the heights it changed, as they were before, so
 * the ground can be put back if no settlement is founded here after all.
 */
function levelGround(world: World, centreX: number, centreY: number, houseRing: number): Map<number, number> {
  const { size, heights } = world;
  const before = new Map<number, number>();
  const level = Math.round(tileLevel(world, centreX, centreY) / 4);
  const flat = houseRing + 0.5;
  const span = Math.ceil(flat + LEVEL_EASE);
  const firstX = Math.max(0, centreX - span);
  const firstY = Math.max(0, centreY - span);
  const lastX = Math.min(size, centreX + span + 1);
  const lastY = Math.min(size, centreY + span + 1);

  for (let y = firstY; y <= lastY; y++) {
    for (let x = firstX; x <= lastX; x++) {
      if (!cornerIsOpen(world, x, y)) continue;
      const dx = x - (centreX + 0.5);
      const dy = y - (centreY + 0.5);
      // 1 where the houses stand, falling to 0 where the natural slope takes over.
      const pull = Math.min(1, (flat + LEVEL_EASE - Math.sqrt(dx * dx + dy * dy)) / LEVEL_EASE);
      if (pull <= 0) continue;
      const corner = y * (size + 1) + x;
      const old = heights[corner]!;
      const levelled = Math.round(old + (level - old) * pull);
      if (levelled === old) continue;
      before.set(corner, old);
      heights[corner] = levelled;
    }
  }

  // Lowering high ground beside a shore must not sink a land tile under the waterline. Where
  // it would, that tile gets its old shape back, and the check runs again for its neighbours.
  for (let restored = true; restored; ) {
    restored = false;
    for (let y = firstY; y < lastY; y++) {
      for (let x = firstX; x < lastX; x++) {
        if (terrainAt(world, x, y) === Terrain.Sea || tileLevel(world, x, y) >= SEA_LEVEL * 4) continue;
        for (const corner of [
          y * (size + 1) + x,
          y * (size + 1) + x + 1,
          (y + 1) * (size + 1) + x,
          (y + 1) * (size + 1) + x + 1,
        ]) {
          const old = before.get(corner);
          if (old === undefined) continue;
          heights[corner] = old;
          before.delete(corner);
          restored = true;
        }
      }
    }
  }
  return before;
}

interface Spread {
  /** Every tile reached, nearest to the centre first. */
  order: number[];
  /** Steps from the centre to each tile reached. */
  steps: Map<number, number>;
  /** The tile each one was reached from; -1 for the centre. */
  cameFrom: Map<number, number>;
}

const NOTHING: ReadonlySet<number> = new Set();

/**
 * Walks outward from a centre tile over ground people can cross, as far as `reach` steps,
 * going around the tiles in `blocked`.
 */
function spread(world: World, centre: number, reach: number, blocked: ReadonlySet<number>): Spread {
  const { size } = world;
  const cameFrom = new Map<number, number>([[centre, -1]]);
  const steps = new Map<number, number>([[centre, 0]]);
  const order = [centre];
  for (let head = 0; head < order.length; head++) {
    const tile = order[head]!;
    const distance = steps.get(tile)!;
    if (distance === reach) continue;
    const x = tile % size;
    const y = (tile - x) / size;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const next = ny * size + nx;
      if (cameFrom.has(next) || blocked.has(next) || !isWalkable(terrainAt(world, nx, ny))) continue;
      cameFrom.set(next, tile);
      steps.set(next, distance + 1);
      order.push(next);
    }
  }
  return { order, steps, cameFrom };
}

/**
 * Sorts the land around a centre tile into a plot for the town hall, plots for houses and places
 * to work, each with the way to walk there. The hall is -1 when there is no room for one.
 */
function survey(
  world: World,
  centreX: number,
  centreY: number,
  claimed: Set<number>,
  reach: number,
  houseRing: number,
): { hall: number; houseTiles: number[]; sites: Site[] } {
  const { size } = world;
  const centre = centreY * size + centreX;
  // The row and the column through the centre stay free: they are the lanes out of the village.
  const onLane = (x: number, y: number): boolean => x === centreX || y === centreY;

  const plots: number[] = [];
  for (const tile of spread(world, centre, houseRing, NOTHING).order) {
    const x = tile % size;
    const y = (tile - x) / size;
    if (tile === centre || claimed.has(tile) || onLane(x, y) || plots.length === MAX_HOUSES + 1) continue;
    const terrain = terrainAt(world, x, y);
    const open = terrain === Terrain.Grass || terrain === Terrain.Shore || terrain === Terrain.Hill;
    if (open && tileStep(world, x, y) <= BUILDABLE_STEP) plots.push(tile);
  }
  // The plot nearest the centre, on a corner of the square, is kept for the town hall.
  const hall = plots[0] ?? -1;
  const houseTiles = plots.slice(1);

  // The ways to work go around the plots, so nobody walks through a building.
  const land = spread(world, centre, reach, new Set(plots));
  const sites: Site[] = [];
  const count: Record<SiteKind, number> = { [SiteKind.Farm]: 0, [SiteKind.Fishing]: 0, [SiteKind.Pasture]: 0 };
  const limit: Record<SiteKind, number> = {
    [SiteKind.Farm]: MAX_FARMS,
    [SiteKind.Fishing]: MAX_FISHING,
    [SiteKind.Pasture]: MAX_PASTURES,
  };
  for (const tile of land.order) {
    if (tile === centre || claimed.has(tile)) continue;
    const x = tile % size;
    const y = (tile - x) / size;
    // Between the houses a lane stays a lane; nobody ploughs it.
    if (onLane(x, y) && land.steps.get(tile)! <= houseRing) continue;
    const terrain = terrainAt(world, x, y);
    let kind: SiteKind | null = null;
    if (terrain !== Terrain.River && touchesSea(world, x, y)) kind = SiteKind.Fishing;
    else if (terrain === Terrain.Grass) kind = SiteKind.Farm;
    else if (terrain === Terrain.Hill) kind = SiteKind.Pasture;
    if (kind === null || count[kind] === limit[kind]) continue;
    count[kind] += 1;
    const path: number[] = [];
    for (let at = tile; at !== -1; at = land.cameFrom.get(at)!) path.push(at);
    sites.push({ kind, path: path.reverse(), worker: -1, lastWorked: -1, bare: 0 });
  }
  return { hall, houseTiles, sites };
}

const NAME_STARTS = [
  'Al', 'Bar', 'Cor', 'Dun', 'El', 'Fen', 'Gar', 'Hal', 'Ith', 'Kel', 'Lor', 'Mar',
  'Nor', 'Ost', 'Pen', 'Rath', 'Sel', 'Tor', 'Ul', 'Ver', 'Wyn', 'Bren', 'Cald', 'Esk',
];
const NAME_ENDS = [
  'by', 'ford', 'ham', 'mere', 'stead', 'ton', 'wick', 'dale', 'holm', 'moor', 'gate', 'field',
];

function inventName(rng: RngState, taken: Set<string>): string {
  for (;;) {
    const name = NAME_STARTS[nextInt(rng, NAME_STARTS.length)]! + NAME_ENDS[nextInt(rng, NAME_ENDS.length)]!;
    if (!taken.has(name)) {
      taken.add(name);
      return name;
    }
  }
}
