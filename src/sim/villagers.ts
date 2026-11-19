import { TICKS_PER_DAY, seasonIndexOf } from './calendar';
import { updateLoyaltyDaily } from './loyalty';
import { nextInt } from './rng';
import {
  REST_TICKS,
  SiteKind,
  WALK_SPEED,
  WORK_TICKS,
  YIELDS,
  capacity,
  isField,
  storeLimit,
  tripTicks,
  type Settlement,
} from './settlements';
import type { GameState } from './state';
import { POINTS_PER_TILE, isWalkable, terrainAtPoint, type World } from './world/world';

export const Phase = { Resting: 0, WalkingOut: 1, Working: 2, WalkingBack: 3 } as const;
export type Phase = (typeof Phase)[keyof typeof Phase];

export interface Villager {
  id: number;
  /** Id of the settlement this villager lives in. */
  home: number;
  /** Index of the site being worked in the home settlement's list, or -1 when at home. */
  site: number;
  phase: Phase;
  /** Ticks left to rest or to work. */
  wait: number;
  /** Index, in the site's path, of the tile the villager is walking toward. */
  step: number;
  x: number;
  y: number;
  /**
   * The straight stretch being walked: where it began, where it ends, how many ticks it takes
   * and how many of them have passed.
   */
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  stretch: number;
  walked: number;
  /** Food on the way home. */
  carrying: number;
}

/** Ticks a villager waits at home before looking again when there is no work. */
const IDLE_TICKS = 50;
/** While working, a villager moves to another spot of the site this often. */
const SHIFT_EVERY = 15;

/**
 * A villager aims for a random spot of a tile, up to this far from its middle. Small enough
 * that the spot is well inside the tile.
 */
const SPOT_SPREAD = 35;
/**
 * How many tiles along the way a villager looks for a spot to walk straight to. Further means
 * longer straight lines across open ground instead of following the tiles one by one.
 */
const LOOK_AHEAD = 5;

/**
 * A settlement grows only while it holds more than this many days of food: enough to last a
 * winter without farming and the lean spring after it.
 */
const GROWTH_RESERVE_DAYS = 45;
/** Food a new villager costs the store. */
const BIRTH_COST = 4;
/**
 * When food runs out, one villager dies each day for every this many who went unfed, and one
 * soldier of the garrison leaves.
 */
const STARVE_SHARE = 10;
/** The season in which nothing grows. */
const WINTER = 3;

export function createVillager(id: number, settlement: Settlement, wait: number): Villager {
  const x = settlement.x * POINTS_PER_TILE;
  const y = settlement.y * POINTS_PER_TILE;
  return {
    id,
    home: settlement.id,
    site: -1,
    phase: Phase.Resting,
    wait,
    step: 0,
    x,
    y,
    fromX: x,
    fromY: y,
    toX: x,
    toY: y,
    stretch: 0,
    walked: 0,
    carrying: 0,
  };
}

/** Moves every villager one tick along their round: home, out to a site, work, back with food. */
export function updateVillagers(state: GameState): void {
  const season = seasonIndexOf(state.tick);
  for (const villager of state.villagers) {
    const settlement = state.settlements[villager.home]!;
    switch (villager.phase) {
      case Phase.Resting: {
        villager.wait -= 1;
        if (villager.wait > 0) break;
        // Nobody sets out to work while the settlement is being fought over.
        const attacked = state.battles.some((battle) => battle.settlement === settlement.id);
        const choice = attacked ? -1 : chooseSite(settlement, season, state.tick);
        if (choice < 0) {
          villager.wait = IDLE_TICKS;
          break;
        }
        settlement.sites[choice]!.worker = villager.id;
        villager.site = choice;
        villager.step = 1;
        villager.phase = Phase.WalkingOut;
        setOff(state, villager, settlement.sites[choice]!.path, 1);
        break;
      }
      case Phase.WalkingOut: {
        if (!walk(villager)) break;
        const path = settlement.sites[villager.site]!.path;
        if (villager.step === path.length - 1) {
          villager.phase = Phase.Working;
          villager.wait = WORK_TICKS;
          break;
        }
        villager.step += 1;
        setOff(state, villager, path, 1);
        break;
      }
      case Phase.Working: {
        const site = settlement.sites[villager.site]!;
        villager.wait -= 1;
        if (villager.walked < villager.stretch) {
          walk(villager);
        } else if (villager.wait > 0 && villager.wait % SHIFT_EVERY === 0) {
          // Work is not done standing still: move to another spot of the same tile.
          const tile = site.path[site.path.length - 1]!;
          headFor(villager, spotX(state, tile), spotY(state, tile));
        }
        if (villager.wait > 0) break;
        site.lastWorked = state.tick;
        // A field stripped while its farmer was still at work has nothing left to bring home.
        villager.carrying = site.bare > 0 ? 0 : YIELDS[site.kind][season]!;
        villager.step = site.path.length - 2;
        villager.phase = Phase.WalkingBack;
        setOff(state, villager, site.path, -1);
        break;
      }
      case Phase.WalkingBack: {
        if (!walk(villager)) break;
        const site = settlement.sites[villager.site]!;
        if (villager.step > 0) {
          villager.step -= 1;
          setOff(state, villager, site.path, -1);
          break;
        }
        settlement.food += villager.carrying;
        villager.carrying = 0;
        site.worker = -1;
        villager.site = -1;
        villager.phase = Phase.Resting;
        villager.wait = REST_TICKS;
        break;
      }
    }
  }
}

function spotX(state: GameState, tile: number): number {
  return (tile % state.world.size) * POINTS_PER_TILE + nextInt(state.rng, SPOT_SPREAD * 2 + 1) - SPOT_SPREAD;
}

function spotY(state: GameState, tile: number): number {
  return Math.floor(tile / state.world.size) * POINTS_PER_TILE + nextInt(state.rng, SPOT_SPREAD * 2 + 1) - SPOT_SPREAD;
}

/** How many ticks a straight stretch of this size takes to walk. */
function ticksFor(dx: number, dy: number): number {
  return Math.max(1, Math.round(Math.sqrt(dx * dx + dy * dy) / WALK_SPEED));
}

/** Where someone is after `walked` of `stretch` ticks between two coordinates. */
function partWay(from: number, to: number, walked: number, stretch: number): number {
  return from + Math.round(((to - from) * walked) / stretch);
}

function headFor(villager: Villager, x: number, y: number): void {
  villager.fromX = villager.x;
  villager.fromY = villager.y;
  villager.toX = x;
  villager.toY = y;
  villager.stretch = ticksFor(x - villager.x, y - villager.y);
  villager.walked = 0;
}

/** One tick along the current stretch; true once its end is reached. */
function walk(villager: Villager): boolean {
  villager.walked += 1;
  villager.x = partWay(villager.fromX, villager.toX, villager.walked, villager.stretch);
  villager.y = partWay(villager.fromY, villager.toY, villager.walked, villager.stretch);
  return villager.walked >= villager.stretch;
}

/** Whether every position of a straight walk between two points lies on ground people can cross. */
function isClear(world: World, fromX: number, fromY: number, toX: number, toY: number): boolean {
  const stretch = ticksFor(toX - fromX, toY - fromY);
  for (let walked = 1; walked <= stretch; walked++) {
    const under = terrainAtPoint(
      world,
      partWay(fromX, toX, walked, stretch),
      partWay(fromY, toY, walked, stretch),
    );
    if (under === null || !isWalkable(under)) return false;
  }
  return true;
}

/**
 * Starts the next straight stretch of a walk along a path. `villager.step` is the path tile
 * next to the one the villager stands on; `direction` is 1 on the way out and -1 on the way
 * back. The villager aims for a random spot as far along the path as can be walked to in a
 * straight line, which is what turns a row of tiles into a line of the villager's own.
 */
function setOff(state: GameState, villager: Villager, path: readonly number[], direction: 1 | -1): void {
  const next = villager.step;
  const last = direction === 1 ? path.length - 1 : 0;
  let index = direction === 1 ? Math.min(last, next + LOOK_AHEAD) : Math.max(last, next - LOOK_AHEAD);
  for (; ; index -= direction) {
    const tile = path[index]!;
    const x = spotX(state, tile);
    const y = spotY(state, tile);
    // The neighbouring tile can always be walked to: two tiles side by side have no gap.
    if (index === next || isClear(state.world, villager.x, villager.y, x, y)) {
      villager.step = index;
      headFor(villager, x, y);
      return;
    }
  }
}

/**
 * The free site that brings in the most food for the time a trip takes, this season.
 * Returns -1 when nothing nearby is worth the walk, as with farms in winter.
 */
function chooseSite(settlement: Settlement, season: number, tick: number): number {
  // While stripped fields are growing back and the store still feeds everyone, a settlement
  // breaks no new ground: its farmers wait for the crop, or find other work. Only hunger
  // sends them out to plough up meadow further away.
  const regrowing =
    settlement.food >= settlement.population && settlement.sites.some((site) => site.bare > 0);
  let best = -1;
  let bestFood = 0;
  let bestTrip = 1;
  for (let index = 0; index < settlement.sites.length; index++) {
    const site = settlement.sites[index]!;
    // A stripped field has to grow back before it is worth the walk.
    if (site.worker !== -1 || site.bare > 0) continue;
    if (regrowing && site.kind === SiteKind.Farm && !isField(site, tick)) continue;
    const food = YIELDS[site.kind][season]!;
    if (food === 0) continue;
    const trip = tripTicks(site);
    // Compares food per tick without dividing, to stay in whole numbers.
    if (best < 0 || food * bestTrip > bestFood * trip) {
      best = index;
      bestFood = food;
      bestTrip = trip;
    }
  }
  return best;
}

/**
 * Once a day stripped fields grow a little, everyone eats, and loyalty takes its turn. A full
 * store brings new villagers, an empty one takes them.
 */
export function updateSettlementsDaily(state: GameState): void {
  const growing = seasonIndexOf(state.tick) !== WINTER;
  for (const settlement of state.settlements) {
    if (growing) {
      for (const site of settlement.sites) if (site.bare > 0) site.bare -= 1;
    }
    if (settlement.population === 0 && settlement.garrison === 0) continue;

    // Soldiers holding the place help themselves first; the villagers eat what is left.
    const forGarrison = Math.min(settlement.food, settlement.garrison);
    settlement.food -= forGarrison;
    const unfedSoldiers = settlement.garrison - forGarrison;
    settlement.garrison -= Math.ceil(unfedSoldiers / STARVE_SHARE);

    const hungry = settlement.food < settlement.population;
    if (hungry) {
      const unfed = settlement.population - settlement.food;
      settlement.food = 0;
      removeVillagers(state, settlement, Math.ceil(unfed / STARVE_SHARE));
    } else {
      settlement.food -= settlement.population;
    }
    // What will not fit in the store is lost.
    settlement.food = Math.min(settlement.food, storeLimit(settlement));
    updateLoyaltyDaily(state, settlement, hungry);

    // An abandoned settlement stays abandoned, whoever holds it, and nobody settles in a
    // place that is being fought over.
    if (settlement.population === 0) continue;
    if (state.battles.some((battle) => battle.settlement === settlement.id)) continue;
    if (
      settlement.population >= capacity(settlement) ||
      settlement.food <= settlement.population * GROWTH_RESERVE_DAYS
    ) {
      continue;
    }
    const wait = 1 + nextInt(state.rng, TICKS_PER_DAY);
    state.villagers.push(createVillager(state.nextVillagerId, settlement, wait));
    state.nextVillagerId += 1;
    settlement.population += 1;
    settlement.food -= BIRTH_COST;
  }
}

/** After a fight for their homes people stay indoors this many ticks before anyone goes back to work. */
export const AFTERMATH_TICKS = 60;

/**
 * Calls everyone of a settlement in from the fields. Whatever they were doing is dropped: the
 * places they worked are free again and what they were carrying is lost. Nobody goes out
 * again for at least `stay` ticks, and then not all at the same moment.
 */
export function callHome(state: GameState, settlement: Settlement, stay: number): void {
  const x = settlement.x * POINTS_PER_TILE;
  const y = settlement.y * POINTS_PER_TILE;
  for (const villager of state.villagers) {
    if (villager.home !== settlement.id) continue;
    if (villager.site >= 0) settlement.sites[villager.site]!.worker = -1;
    villager.site = -1;
    villager.phase = Phase.Resting;
    villager.step = 0;
    villager.carrying = 0;
    villager.x = villager.fromX = villager.toX = x;
    villager.y = villager.fromY = villager.toY = y;
    villager.stretch = 0;
    villager.walked = 0;
    villager.wait = stay + (villager.id % 60);
  }
}

/**
 * How many tiles a tile lies from the nearest of a settlement's people who is out of doors:
 * on the way to work, at it, or on the way home with what it brought. Infinity while
 * everyone is at home.
 */
export function tilesFromPeople(state: GameState, settlement: Settlement, tile: number): number {
  const { size } = state.world;
  const x = tile % size;
  const y = Math.floor(tile / size);
  const tileOf = (points: number): number => Math.floor((points + POINTS_PER_TILE / 2) / POINTS_PER_TILE);
  let nearest = Infinity;
  for (const villager of state.villagers) {
    if (villager.home !== settlement.id || villager.site < 0) continue;
    nearest = Math.min(nearest, Math.max(Math.abs(tileOf(villager.x) - x), Math.abs(tileOf(villager.y) - y)));
  }
  return nearest;
}

/** Removes villagers of one settlement, the most recent arrivals first, freeing their sites. */
export function removeVillagers(state: GameState, settlement: Settlement, howMany: number): void {
  let left = howMany;
  for (let index = state.villagers.length - 1; index >= 0 && left > 0; index--) {
    const villager = state.villagers[index]!;
    if (villager.home !== settlement.id) continue;
    if (villager.site >= 0) settlement.sites[villager.site]!.worker = -1;
    state.villagers.splice(index, 1);
    settlement.population -= 1;
    left -= 1;
  }
}

/** How many of a settlement's people are at each kind of work, and how many are at home. */
export function countJobs(state: GameState, settlement: Settlement): { atHome: number; byKind: Record<SiteKind, number> } {
  const byKind: Record<SiteKind, number> = { [SiteKind.Farm]: 0, [SiteKind.Fishing]: 0, [SiteKind.Pasture]: 0 };
  let atHome = 0;
  for (const villager of state.villagers) {
    if (villager.home !== settlement.id) continue;
    if (villager.site < 0) atHome += 1;
    else byKind[settlement.sites[villager.site]!.kind] += 1;
  }
  return { atHome, byKind };
}
