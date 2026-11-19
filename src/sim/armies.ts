import { dismiss, emptyKit, type Kit } from './kit';
import type { ArmyOrder } from './orders';
import { findPath } from './pathfinding';
import { Posture } from './posture';
import { addReport } from './reports';
import type { Settlement } from './settlements';
import type { GameState } from './state';
import { paceOf } from './weather';
import {
  POINTS_PER_TILE,
  Terrain,
  inBounds,
  terrainAt,
  tileStep,
  type World,
} from './world/world';

/** The owner number of everything that belongs to the player. */
export const PLAYER = 0;
/**
 * The owner number of the band of raiders a game can be started with: an army that is not the
 * player's, to fight against until rival leaders arrive. Nobody leads it; it holds its camp.
 */
export const RAIDERS = 1;
/**
 * The owner number of the first rival leader; the second has the next number, and so on. A
 * rival is a leader like the player, with settlements and armies of his own, led by the computer.
 */
export const FIRST_RIVAL = 2;

export interface Army {
  id: number;
  /** Who it belongs to. Armies of different owners are enemies. */
  owner: number;
  /**
   * Whether its leader is with it in person. Such an army has its orders at once; any other
   * army of the same leader gets them by messenger, sent from this one.
   */
  lead: boolean;
  /** The name of the captain who leads it for the leader; empty where the leader does himself. */
  name: string;
  /**
   * The stripes of whoever leads it: one for every island of a campaign he has helped to win.
   * They are carried from island to island, and do nothing yet.
   */
  stripes: number;
  /**
   * For soldiers who were left behind at the water for want of boats: the id of the army they
   * belong to and are trying to get back to. Such a band has no captain and takes no orders.
   * For every other army, -1.
   */
  follows: number;
  /** The bows, swords and boats of its soldiers, and what its captain has. */
  kit: Kit;
  /**
   * While it is making things in a settlement: the ticks of work done on the item in hand,
   * how many items it has made since it set to work, and, while a party of its soldiers is
   * out for wood or ore, the ticks since the party left. All three are 0 otherwise.
   */
  making: number;
  made: number;
  fetching: number;
  /** Where the captain stands, in points. */
  x: number;
  y: number;
  /** Fighters besides the captain. */
  soldiers: number;
  food: number;
  /** From 0 to 100. Hunger wears it down; once it is gone, soldiers start to leave. */
  morale: number;
  /** The posture its last order was given with, offered again for the next one. */
  posture: Posture;
  /**
   * The tick up to which nobody can fall on it. An army that has been beaten back runs, and
   * has a head start: it is not set upon again in the same breath. 0 for an army that has not
   * been beaten back, and for one that has since gone to fight again.
   */
  safeUntil: number;
  /** What it is on its way to do at a settlement, or null. */
  order: ArmyOrder | null;
  /** Tiles still to pass on the march, in order, the destination last. */
  route: number[];
  /**
   * The straight stretch being walked: where it began, where it ends, how long it is in points
   * and how much of it has been covered. Both are 0 while the army stands.
   */
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  length: number;
  done: number;
}

/** Points covered in a tick on level ground of each kind; 0 where an army cannot go. */
const SPEED: Record<Terrain, number> = {
  [Terrain.Sea]: 0,
  [Terrain.Shore]: 8,
  [Terrain.Grass]: 8,
  [Terrain.Forest]: 5,
  [Terrain.Hill]: 5,
  [Terrain.Rock]: 0,
  [Terrain.River]: 3,
  [Terrain.Plot]: 0,
};
const FASTEST = 8;
const SLOWEST = 2;
/** Points covered in a tick by boat: the pace of a march through a wood. */
export const AFLOAT = 5;
/** Every this many height steps of slope across a tile take one point off the speed. */
const SLOPE_DRAG = 3;

/**
 * How many tiles along its route an army looks for a point to march straight to, instead of
 * turning at every tile.
 */
const LOOK_AHEAD = 8;
/** An order to a place nobody can stand on goes to the nearest place within this many tiles. */
const NEAREST_REACH = 4;

/** The band a leader starts with, unless he is given another. */
export const STARTING_SOLDIERS = 20;
/** An army carries at most this many days of food for everyone in it. */
export const CARRY_DAYS = 60;
/** A leader's army sets out with this many days of food: half of what it could carry. */
export const STARTING_DAYS = 30;
/** Morale lost on a day without food, and regained on a day with it. */
const HUNGER_MORALE = 20;
const FED_MORALE = 5;
/** With no morale left, one soldier in this many leaves on every hungry day. */
const DESERTION_SHARE = 10;

/**
 * Whatever marches over the map as an army does: an army, or a messenger. These are the
 * numbers of the march: where it is, the tiles still ahead, and the straight stretch being
 * walked.
 */
export type Marcher = Pick<Army, 'x' | 'y' | 'route' | 'fromX' | 'fromY' | 'toX' | 'toY' | 'length' | 'done'>;

/** How fast a tile is crossed, in points per tick, or 0 where it cannot be crossed at all. */
export type SpeedOf = (x: number, y: number) => number;

/** How fast an army crosses a tile on foot, in points per tick; 0 where it cannot go. */
export function armySpeed(world: World, x: number, y: number): number {
  if (!inBounds(world, x, y)) return 0;
  const speed = SPEED[terrainAt(world, x, y)];
  if (speed === 0) return 0;
  return Math.max(SLOWEST, speed - Math.floor(tileStep(world, x, y) / SLOPE_DRAG));
}

/** For every world, which stretch of land each tile belongs to. The land does not change. */
const lands = new WeakMap<World, Int16Array>();

/**
 * Which stretch of land every tile belongs to: an army on foot can march between two tiles
 * with the same number, and between no others. Tiles nobody can stand on have 0. Worked out
 * once for a world and kept: felling a wood changes how fast ground is crossed, not whether.
 */
export function landOf(world: World): Int16Array {
  const known = lands.get(world);
  if (known) return known;
  const { size } = world;
  const land = new Int16Array(size * size);
  let count = 0;
  for (let start = 0; start < size * size; start++) {
    if (land[start] !== 0 || armySpeed(world, start % size, Math.floor(start / size)) === 0) continue;
    count += 1;
    land[start] = count;
    // A march never cuts a corner past ground that cannot be crossed, so the four
    // neighbours are enough to tell what hangs together.
    const open = [start];
    while (open.length > 0) {
      const tile = open.pop()!;
      const x = tile % size;
      const y = (tile - x) / size;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (armySpeed(world, nx, ny) === 0) continue;
        const next = ny * size + nx;
        if (land[next] !== 0) continue;
        land[next] = count;
        open.push(next);
      }
    }
  }
  lands.set(world, land);
  return land;
}

/** The same for whoever has a boat: the sea can be crossed too, at a boat's pace. */
export function boatSpeed(world: World, x: number, y: number): number {
  if (inBounds(world, x, y) && terrainAt(world, x, y) === Terrain.Sea) return AFLOAT;
  return armySpeed(world, x, y);
}

/**
 * How fast an army crosses each tile. It takes to the water where its captain has a boat; who
 * of his soldiers can follow him there is another matter: see `updateArmies`. That is the
 * player's choice to make: an army of anybody else's takes to the water only when every soldier
 * in it has a boat as well, so that nobody led by the computer is left on a shore.
 */
export function speedFor(world: World, army: Pick<Army, 'kit' | 'owner' | 'soldiers'>): SpeedOf {
  const sails = army.kit.boat && (army.owner === PLAYER || army.kit.boats >= army.soldiers);
  return sails ? (x, y) => boatSpeed(world, x, y) : (x, y) => armySpeed(world, x, y);
}

export function isSea(world: World, tile: number): boolean {
  return world.terrain[tile] === Terrain.Sea;
}

function tileOf(points: number): number {
  return Math.floor((points + POINTS_PER_TILE / 2) / POINTS_PER_TILE);
}

/** The tile an army, or anyone else on the march, stands on, as an index into the map. */
export function armyTile(world: World, army: Pick<Marcher, 'x' | 'y'>): number {
  return tileOf(army.y) * world.size + tileOf(army.x);
}

/** The most food an army of this size can carry. */
export function carryLimit(army: Army): number {
  return (army.soldiers + 1) * CARRY_DAYS;
}

/**
 * A leader's own army at the start of a game: himself and a small band with half-full packs, in
 * the fields of the settlement they come from. Without a settlement it stands on `fallback`.
 * The band is twenty soldiers unless another number is asked for.
 */
export function createLeaderArmy(
  world: World,
  id: number,
  owner: number,
  home: Settlement | null,
  fallback: { x: number; y: number },
  soldiers = STARTING_SOLDIERS,
  stripes = 0,
): Army {
  // The furthest place people of that settlement work: close by, but outside the houses.
  const tile = home
    ? home.sites[home.sites.length - 1]!.path.at(-1)!
    : fallback.y * world.size + fallback.x;
  return createArmy(world, id, owner, tile, soldiers, STARTING_DAYS, null, stripes);
}

/** The player's army at the start of a game. `stripes` are his own, from the islands before. */
export function createPlayerArmy(
  world: World,
  home: Settlement | null,
  fallback: { x: number; y: number },
  stripes = 0,
): Army {
  return createLeaderArmy(world, 0, PLAYER, home, fallback, STARTING_SOLDIERS, stripes);
}

/**
 * An army standing on a tile, in good heart, with food for everyone in it for `days` days. It
 * is its leader's own unless `captain` names somebody who leads it for him. `stripes` are
 * those of whoever leads it.
 */
export function createArmy(
  world: World,
  id: number,
  owner: number,
  tile: number,
  soldiers: number,
  days: number,
  captain: string | null = null,
  stripes = 0,
): Army {
  const x = (tile % world.size) * POINTS_PER_TILE;
  const y = Math.floor(tile / world.size) * POINTS_PER_TILE;
  return {
    id,
    owner,
    lead: captain === null,
    name: captain ?? '',
    stripes,
    follows: -1,
    kit: emptyKit(),
    making: 0,
    made: 0,
    fetching: 0,
    x,
    y,
    soldiers,
    food: (soldiers + 1) * days,
    morale: 100,
    posture: Posture.Neutral,
    safeUntil: 0,
    order: null,
    route: [],
    fromX: x,
    fromY: y,
    toX: x,
    toY: y,
    length: 0,
    done: 0,
  };
}

/** Raiders pitch their camp this many tiles from the army they are placed beside, or nearer. */
const CAMP_DISTANCE = 6;
/** Where they can, they keep more than this many tiles from the middle of any settlement. */
const CAMP_CLEARANCE = 4;

/**
 * A band of raiders camped within sight of an army, with full packs: the nearest thing to
 * `CAMP_DISTANCE` tiles away that the army can march to. They choose open ground outside the
 * settlements where there is any, and make do with less where there is not. Returns null on
 * a spot of land too small to hold both.
 */
export function createRaiders(
  world: World,
  id: number,
  near: Army,
  soldiers: number,
  settlements: readonly Settlement[],
): Army | null {
  const tile = campNear(world, armyTile(world, near), CAMP_DISTANCE, settlements, []);
  return tile === null ? null : createArmy(world, id, RAIDERS, tile, soldiers, CARRY_DAYS);
}

/**
 * A place to camp about `distance` tiles from a tile, that can be marched to from there: the
 * nearest thing to that distance, on open ground outside the settlements where there is any,
 * and never on one of the tiles in `taken`. Returns null where there is no such place at all.
 */
export function campNear(
  world: World,
  from: number,
  distance: number,
  settlements: readonly Settlement[],
  taken: readonly number[],
): number | null {
  const fromX = from % world.size;
  const fromY = Math.floor(from / world.size);
  const speedOf = (x: number, y: number): number => armySpeed(world, x, y);
  const isOpen = (x: number, y: number): boolean =>
    terrainAt(world, x, y) === Terrain.Grass || terrainAt(world, x, y) === Terrain.Shore;
  const isClear = (x: number, y: number): boolean =>
    settlements.every((place) => Math.max(Math.abs(place.x - x), Math.abs(place.y - y)) > CAMP_CLEARANCE);
  // What they would like best first: open and clear, then clear, then open, then anywhere.
  for (const [wantOpen, wantClear] of [[true, true], [false, true], [true, false], [false, false]] as const) {
    for (let reach = distance; reach >= 2; reach--) {
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== reach) continue;
          const x = fromX + dx;
          const y = fromY + dy;
          if (armySpeed(world, x, y) === 0) continue;
          if ((wantOpen && !isOpen(x, y)) || (wantClear && !isClear(x, y))) continue;
          const tile = y * world.size + x;
          if (taken.includes(tile)) continue;
          if (findPath(world, from, tile, speedOf, FASTEST) === null) continue;
          return tile;
        }
      }
    }
  }
  return null;
}

/**
 * The tile an order for a place really means: the place itself, or the nearest that whoever
 * moves by `speedOf` can stand on. Without it, the nearest ground to stand on.
 */
export function nearestStandable(world: World, x: number, y: number, speedOf?: SpeedOf): number | null {
  const speed = speedOf ?? ((tx: number, ty: number) => armySpeed(world, tx, ty));
  if (speed(x, y) > 0) return y * world.size + x;
  let best: number | null = null;
  let bestDistance = Infinity;
  for (let dy = -NEAREST_REACH; dy <= NEAREST_REACH; dy++) {
    for (let dx = -NEAREST_REACH; dx <= NEAREST_REACH; dx++) {
      if (speed(x + dx, y + dy) === 0) continue;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = (y + dy) * world.size + x + dx;
      }
    }
  }
  return best;
}

/**
 * Sends an army to a tile by the quickest way. Returns false, and leaves the army as it was,
 * when there is nowhere to stand near that tile or no way to get there: on foot, or by water
 * as well where its captain has a boat.
 */
export function orderMove(state: GameState, army: Army, x: number, y: number): boolean {
  const { world } = state;
  const speedOf = speedFor(world, army);
  const goal = nearestStandable(world, Math.trunc(x), Math.trunc(y), speedOf);
  return goal !== null && marchTo(world, army, goal, speedOf);
}

/**
 * Sets a marcher off for a tile by the quickest way. Returns false, and leaves the march as it
 * was, when there is no way there. Without `speedOf` the way is on foot.
 */
export function marchTo(world: World, marcher: Marcher, goal: number, speedOf?: SpeedOf): boolean {
  const speed = speedOf ?? ((tx: number, ty: number) => armySpeed(world, tx, ty));
  const route = findPath(world, armyTile(world, marcher), goal, speed, FASTEST);
  if (route === null) return false;
  marcher.route = route;
  if (route.length > 0) {
    setOff(world, marcher, speed);
  } else {
    // Already on the right tile: just step to the middle of it.
    headFor(marcher, (goal % world.size) * POINTS_PER_TILE, Math.floor(goal / world.size) * POINTS_PER_TILE);
  }
  return true;
}

/**
 * How long an army takes over the quickest way on foot between two tiles, in ticks, or over all
 * of it but the last `short` tiles; a messenger takes that divided by his haste. It is a little
 * more than the march itself, which cuts corners over open ground. Null when there is no way.
 */
export function marchTicks(
  world: World,
  from: number,
  to: number,
  short = 0,
  speedOf?: SpeedOf,
): number | null {
  const { size } = world;
  const speed = speedOf ?? ((tx: number, ty: number) => armySpeed(world, tx, ty));
  const route = findPath(world, from, to, speed, FASTEST);
  if (route === null) return null;
  let ticks = 0;
  let at = from;
  for (const tile of route.slice(0, Math.max(0, route.length - short))) {
    const diagonal = at % size !== tile % size && Math.floor(at / size) !== Math.floor(tile / size);
    const length = diagonal ? Math.round(POINTS_PER_TILE * Math.SQRT2) : POINTS_PER_TILE;
    ticks += length / Math.max(SLOWEST, speed(tile % size, Math.floor(tile / size)));
    at = tile;
  }
  return Math.ceil(ticks);
}

/** Stops an army where it stands. Whatever it was on its way to do is not touched. */
export function halt(army: Marcher): void {
  army.route = [];
  army.fromX = army.toX = army.x;
  army.fromY = army.toY = army.y;
  army.length = 0;
  army.done = 0;
}

/** The eight ways to run, clockwise from north, as steps along x and y. */
const WAYS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];
/** A beaten army runs this many tiles before it stops. */
const FLIGHT = 8;
/** The order in which a fleeing army tries the ways around the one it would most like to take. */
const TURNS = [0, 1, -1, 2, -2, 3, -3, 4] as const;

/**
 * An army that has been beaten back cannot be fallen on for this many ticks, three days of
 * the game: the time it takes to run, and a little over to be marched on from where it stops.
 * So a lost attack costs its dead and the ground, and not the whole army a moment later. Once
 * the time is up it is an army like any other, and one that is still broken lays down its
 * arms to whoever catches it.
 */
export const HEAD_START_TICKS = 300;

/** Whether an army has just been beaten back and has got away for now: nobody can fall on it yet. */
export function hasGotAway(state: GameState, army: Army): boolean {
  return state.tick < army.safeUntil;
}

/**
 * Sends a beaten army running from a point, given in points: straight away from it where the
 * ground allows, otherwise by the nearest way round. It drops whatever it was doing. An army
 * with nowhere to run stays where it is. Either way it has its head start from this moment.
 */
export function fleeFrom(state: GameState, army: Army, x: number, y: number): void {
  const { world } = state;
  army.safeUntil = state.tick + HEAD_START_TICKS;
  army.order = null;
  halt(army);
  const dx = army.x - x;
  const dy = army.y - y;
  // The way that points most nearly away. A diagonal step is longer, so it counts for less.
  let away = 0;
  let best = -Infinity;
  WAYS.forEach(([wx, wy], index) => {
    const along = (dx * wx + dy * wy) * (wx !== 0 && wy !== 0 ? 7 : 10);
    if (along > best) {
      best = along;
      away = index;
    }
  });
  const here = armyTile(world, army);
  const hereX = here % world.size;
  const hereY = Math.floor(here / world.size);
  for (const turn of TURNS) {
    const [wx, wy] = WAYS[(away + turn + WAYS.length) % WAYS.length]!;
    const toX = Math.max(0, Math.min(world.size - 1, hereX + wx * FLIGHT));
    const toY = Math.max(0, Math.min(world.size - 1, hereY + wy * FLIGHT));
    if (toX === hereX && toY === hereY) continue;
    if (orderMove(state, army, toX, toY) && isMarching(army)) return;
  }
  halt(army);
}

/** Takes an army out of the game: it was wiped out, or laid down its arms. */
export function removeArmy(state: GameState, army: Army): void {
  const index = state.armies.indexOf(army);
  if (index >= 0) state.armies.splice(index, 1);
}

function partWay(from: number, to: number, done: number, length: number): number {
  return from + Math.round(((to - from) * done) / length);
}

function headFor(army: Marcher, x: number, y: number): void {
  army.fromX = army.x;
  army.fromY = army.y;
  army.toX = x;
  army.toY = y;
  army.length = Math.round(Math.sqrt((x - army.x) * (x - army.x) + (y - army.y) * (y - army.y)));
  army.done = 0;
}

/**
 * Whether an army can march straight from one point to another: every point of the line must
 * lie on ground at least as fast as `slowest`. Checked point by point, so the answer holds for
 * every position the army will actually take.
 */
function isClear(
  speedOf: SpeedOf,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  slowest: number,
): boolean {
  const length = Math.round(Math.sqrt((toX - fromX) * (toX - fromX) + (toY - fromY) * (toY - fromY)));
  for (let done = 1; done <= length; done++) {
    const x = tileOf(partWay(fromX, toX, done, length));
    const y = tileOf(partWay(fromY, toY, done, length));
    if (speedOf(x, y) < slowest) return false;
  }
  return true;
}

/**
 * Starts the next straight stretch of the march. The army heads for the middle of the furthest
 * tile on its route that it can reach in a straight line without crossing slower ground than
 * the route itself does, so it cuts corners over open country but still goes around a wood the
 * route goes around.
 */
function setOff(world: World, army: Marcher, speedOf: SpeedOf): void {
  const { size } = world;
  const reach = Math.min(LOOK_AHEAD, army.route.length);
  // The slowest ground on the way up to each tile of the route, counting where the army stands.
  const slowest: number[] = [];
  let soFar = speedOf(tileOf(army.x), tileOf(army.y));
  for (let index = 0; index < reach; index++) {
    const tile = army.route[index]!;
    soFar = Math.min(soFar, speedOf(tile % size, Math.floor(tile / size)));
    slowest.push(soFar);
  }
  for (let index = reach - 1; ; index--) {
    const tile = army.route[index]!;
    const x = (tile % size) * POINTS_PER_TILE;
    const y = Math.floor(tile / size) * POINTS_PER_TILE;
    // The next tile on the route is always a neighbour, and a neighbour can always be reached.
    if (index === 0 || isClear(speedOf, army.x, army.y, x, y, slowest[index]!)) {
      army.route.splice(0, index + 1);
      headFor(army, x, y);
      return;
    }
  }
}

/**
 * Moves every marching army one tick along its route, at the speed of the ground under it and
 * the pace the weather leaves it. Where an army takes to the water, the soldiers who have no
 * boat stay on the shore.
 */
export function updateArmies(state: GameState): void {
  const { world } = state;
  // An army that parts at the water adds a band to the list, so this goes through a copy.
  for (const army of [...state.armies]) {
    if (army.done >= army.length) continue;
    const shoreX = army.x;
    const shoreY = army.y;
    const ashore = !isSea(world, armyTile(world, army));
    stride(world, army, 1, speedFor(world, army), paceOf(state), state.tick);
    if (ashore && isSea(world, armyTile(world, army))) leaveBehind(state, army, shoreX, shoreY);
  }
}

/**
 * An army has put out on the water: its soldiers without boats stay where it left the shore,
 * as a band of their own, with their share of the food and of the weapons.
 */
function leaveBehind(state: GameState, army: Army, x: number, y: number): void {
  const staying = army.soldiers - army.kit.boats;
  if (staying <= 0) return;
  const sailing = army.kit.boats;
  // Food is carried by everyone, the captain too, and parts by heads.
  const food = Math.floor((army.food * staying) / (army.soldiers + 1));
  // Weapons part in proportion, but nobody carries two and nobody's is left over.
  let bows = Math.floor((army.kit.bows * staying) / army.soldiers);
  let swords = Math.floor((army.kit.swords * staying) / army.soldiers);
  while (army.kit.bows - bows + army.kit.swords - swords > sailing) {
    if (army.kit.bows - bows >= army.kit.swords - swords) bows += 1;
    else swords += 1;
  }
  const band: Army = {
    ...army,
    id: state.nextArmyId,
    lead: false,
    name: '',
    follows: army.id,
    soldiers: staying,
    food,
    kit: { ...emptyKit(), bows, swords },
    making: 0,
    made: 0,
    fetching: 0,
    safeUntil: 0,
    order: null,
    x,
    y,
    route: [],
    fromX: x,
    fromY: y,
    toX: x,
    toY: y,
    length: 0,
    done: 0,
  };
  state.nextArmyId += 1;
  state.armies.push(band);
  army.soldiers = sailing;
  army.food -= food;
  army.kit.bows -= bows;
  army.kit.swords -= swords;
  addReport(state, 'leftBehind', army.id, -1, staying);
}

/** A band left behind looks this often, in ticks, for a way back to its army. */
const BAND_LOOK = 10;
/** It is one with its army again once it stands within this many tiles of it. */
const BAND_REACH = 1;

/**
 * A tick of every band that was left behind at the water. All a band does is try to get back
 * to its army by land: it makes for where the army stands, or, while the army is on the water,
 * for where it is going. Where there is no way it waits and looks again. Side by side with
 * its army it is part of it again. A band whose army is no more goes home.
 */
export function updateBands(state: GameState): void {
  const { world } = state;
  for (const band of [...state.armies]) {
    if (band.follows < 0) continue;
    const fighting = state.battles.some((battle) => battle.attacker === band.id || battle.army === band.id);
    if (fighting) continue;
    const army = state.armies.find((candidate) => candidate.id === band.follows);
    if (!army || army.owner !== band.owner || band.soldiers <= 0) {
      removeArmy(state, band);
      continue;
    }
    const stands = armyTile(world, army);
    const here = armyTile(world, band);
    const apart = Math.max(
      Math.abs((stands % world.size) - (here % world.size)),
      Math.abs(Math.floor(stands / world.size) - Math.floor(here / world.size)),
    );
    const busy = state.battles.some((battle) => battle.attacker === army.id || battle.army === army.id);
    if (apart <= BAND_REACH && !isSea(world, stands) && !busy) {
      army.soldiers += band.soldiers;
      army.food += band.food;
      army.kit.bows += band.kit.bows;
      army.kit.swords += band.kit.swords;
      removeArmy(state, band);
      addReport(state, 'rejoined', army.id, -1, band.soldiers);
      continue;
    }
    if ((state.tick + band.id) % BAND_LOOK !== 0) continue;
    // Where to make for: the army, or the end of its way while it is still on the water.
    const end = army.route.length > 0 ? army.route[army.route.length - 1]! : stands;
    const goal = isSea(world, stands) ? end : stands;
    if (isSea(world, goal)) continue;
    if (isMarching(band) && band.route[band.route.length - 1] === goal) continue;
    if (here !== goal && !marchTo(world, band, goal)) halt(band);
  }
}

/**
 * Moves a marcher one tick along its route: at the speed of the ground under it, times
 * `haste` for whoever travels lighter than an army does. Without `speedOf` it goes on foot.
 * `pace` is what the weather leaves of that, in hundredths, and `tick` the tick it is: the
 * points lost to the weather are spread over the ticks, so that the share comes out exactly
 * whatever the speed, and the march stays even.
 */
export function stride(
  world: World,
  marcher: Marcher,
  haste: number,
  speedOf?: SpeedOf,
  pace = 100,
  tick = 0,
): void {
  if (marcher.done >= marcher.length) return;
  const speedAt = speedOf ?? ((tx: number, ty: number) => armySpeed(world, tx, ty));
  const speed = speedAt(tileOf(marcher.x), tileOf(marcher.y));
  const usual = Math.max(SLOWEST, speed) * haste;
  const covered = Math.floor(((tick + 1) * usual * pace) / 100) - Math.floor((tick * usual * pace) / 100);
  marcher.done = Math.min(marcher.length, marcher.done + covered);
  marcher.x = partWay(marcher.fromX, marcher.toX, marcher.done, marcher.length);
  marcher.y = partWay(marcher.fromY, marcher.toY, marcher.done, marcher.length);
  if (marcher.done < marcher.length) return;
  if (marcher.route.length > 0) {
    setOff(world, marcher, speedAt);
  } else {
    marcher.length = 0;
    marcher.done = 0;
  }
}

export function isMarching(army: Marcher): boolean {
  return army.done < army.length;
}

/**
 * Once a day everyone in an army eats. An army without food loses morale first; when that is
 * gone its soldiers start to leave.
 */
export function updateArmiesDaily(state: GameState): void {
  for (const army of state.armies) {
    // The captain eats with his soldiers; a band that was left behind has none.
    const mouths = army.soldiers + (army.follows < 0 ? 1 : 0);
    if (army.food >= mouths) {
      army.food -= mouths;
      // A meal does not put heart into soldiers in the middle of a fight; rest does.
      const fighting = state.battles.some((battle) => battle.attacker === army.id || battle.army === army.id);
      if (!fighting) army.morale = Math.min(100, army.morale + FED_MORALE);
      continue;
    }
    // Whatever was left has been shared out and is gone.
    army.food = 0;
    if (army.morale > 0) {
      army.morale = Math.max(0, army.morale - HUNGER_MORALE);
    } else {
      // Whoever leaves takes what he carries with him.
      dismiss(army, Math.min(army.soldiers, Math.ceil(army.soldiers / DESERTION_SHARE)));
    }
  }
}
