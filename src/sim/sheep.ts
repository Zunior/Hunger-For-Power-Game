import { armyTile, carryLimit, isSea } from './armies';
import { addReport } from './reports';
import { createRng, nextFloat, nextInt, type RngState } from './rng';
import type { Settlement } from './settlements';
import type { GameState } from './state';
import { POINTS_PER_TILE, Terrain, inBounds, terrainAt, type World } from './world/world';

/**
 * Sheep: a few small flocks that graze the open land between the settlements, and belong to
 * nobody. They amble about their pasture and do nothing else. An army that comes upon one kills
 * it for its meat, and has that much more food; one whose packs are full lets them be. The
 * island gets back up to its number of sheep slowly, a sheep at a time, in a pasture no army
 * is near.
 *
 * The sheep have a run of chances of their own, so that the island and all else that happens on
 * it are the same with sheep or without.
 */

export interface Sheep {
  id: number;
  /** The pasture it grazes, as its place in the flock's list. */
  pasture: number;
  /** Where it stands, in points. */
  x: number;
  y: number;
  /** Where it is ambling to, in points; where it stands, while it grazes. */
  toX: number;
  toY: number;
}

export interface Flock {
  /** The tiles the island's sheep graze about: each the middle of a patch of open land. */
  pastures: number[];
  sheep: Sheep[];
  nextId: number;
  /** As many sheep as the island has: it has them at the start, and gets back up to them. */
  most: number;
  rng: RngState;
}

/** The food a sheep is to an army: a day's eating for forty. */
export const SHEEP_FOOD = 40;
/** Sheep on an island of the usual size, 128 tiles across; a smaller or larger one has its share. */
export const USUAL_SHEEP = 12;
const USUAL_AREA = 128 * 128;
/** How many sheep graze one pasture at the start. */
const PER_PASTURE = 3;
/**
 * A pasture lies at least this many tiles from the middle of a settlement, and from anywhere
 * its people live, work or walk to work; and this far from any other pasture.
 */
const FROM_CENTRE = 7;
const FROM_PEOPLE = 4;
const PASTURE_SPACING = 12;
const PLACING_ATTEMPTS = 3000;
/** Of the nine tiles around the middle of a pasture, at least this many are open grazing too. */
const OPEN_AROUND = 7;
/** A sheep grazes within this many points of the middle of its pasture. */
const ROAM = 130;
/** A sheep that comes back appears within this many. */
const NEAR_MIDDLE = 50;
/** Points a sheep ambles in a tick: a quarter of the pace of an army over grass. */
const AMBLE = 2;
/** Of the sheep that stand grazing, one in this many moves on each tick. */
const RESTLESS = 90;
/** An army kills a sheep that is this close to where its captain stands, in points. */
const REACH = 70;
/** On a day the island is short of sheep, one comes back with this chance in a hundred. */
const RETURN_CHANCE = 20;
/** No sheep comes back to a pasture with an army this close to its middle, in tiles. */
const SHY = 4;
/** Drawn apart from the game's own run of chances: the number is "shee" in letters. */
const FLOCK_SEED = 0x73686565;

/** How many sheep an island of this size has unless it is asked for another number. */
export function usualSheep(size: number): number {
  return Math.round((USUAL_SHEEP * size * size) / USUAL_AREA);
}

/** Whether sheep graze a tile: open grass, a hillside, or the shore. */
function grazes(world: World, x: number, y: number): boolean {
  if (!inBounds(world, x, y)) return false;
  const ground = terrainAt(world, x, y);
  return ground === Terrain.Grass || ground === Terrain.Hill || ground === Terrain.Shore;
}

function tileOf(points: number): number {
  return Math.floor((points + POINTS_PER_TILE / 2) / POINTS_PER_TILE);
}

/** Whether a sheep can stand at a point, in points. */
function grazesAt(world: World, x: number, y: number): boolean {
  return grazes(world, tileOf(x), tileOf(y));
}

/**
 * Where the pastures are: tiles of open grazing land, away from where anybody lives or works,
 * and well apart. An island with little room for them has fewer.
 */
function findPastures(world: World, settlements: readonly Settlement[], count: number, rng: RngState): number[] {
  const { size } = world;
  const taken = new Uint8Array(size * size);
  const claim = (tile: number, reach: number): void => {
    const cx = tile % size;
    const cy = (tile - cx) / size;
    for (let y = Math.max(0, cy - reach); y <= Math.min(size - 1, cy + reach); y++) {
      for (let x = Math.max(0, cx - reach); x <= Math.min(size - 1, cx + reach); x++) taken[y * size + x] = 1;
    }
  };
  for (const settlement of settlements) {
    claim(settlement.y * size + settlement.x, FROM_CENTRE);
    for (const tile of settlement.houseTiles) claim(tile, FROM_PEOPLE);
    for (const site of settlement.sites) for (const tile of site.path) claim(tile, FROM_PEOPLE);
    for (const tile of settlement.fetch) claim(tile, FROM_PEOPLE);
    if (settlement.mine >= 0) claim(settlement.mine, FROM_PEOPLE);
  }
  const pastures: number[] = [];
  for (let attempt = 0; attempt < PLACING_ATTEMPTS && pastures.length < count; attempt++) {
    const x = nextInt(rng, size);
    const y = nextInt(rng, size);
    if (taken[y * size + x] || !grazes(world, x, y)) continue;
    let open = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (grazes(world, x + dx, y + dy)) open += 1;
    if (open < OPEN_AROUND) continue;
    const apart = pastures.every((other) => {
      const ox = other % size;
      return Math.max(Math.abs(ox - x), Math.abs((other - ox) / size - y)) >= PASTURE_SPACING;
    });
    if (apart) pastures.push(y * size + x);
  }
  return pastures;
}

/** A point within `reach` of the middle of a pasture that a sheep can stand on; the middle itself where none is found. */
function spotNear(world: World, rng: RngState, tile: number, reach: number): [x: number, y: number] {
  const middleX = (tile % world.size) * POINTS_PER_TILE;
  const middleY = Math.floor(tile / world.size) * POINTS_PER_TILE;
  for (let attempt = 0; attempt < 8; attempt++) {
    const x = middleX + Math.round((nextFloat(rng) * 2 - 1) * reach);
    const y = middleY + Math.round((nextFloat(rng) * 2 - 1) * reach);
    if (grazesAt(world, x, y)) return [x, y];
  }
  return [middleX, middleY];
}

function addSheep(world: World, flock: Flock, pasture: number, reach: number): void {
  const [x, y] = spotNear(world, flock.rng, flock.pastures[pasture]!, reach);
  flock.sheep.push({ id: flock.nextId, pasture, x, y, toX: x, toY: y });
  flock.nextId += 1;
}

/**
 * The island's sheep at the start: `most` of them, a few to a pasture. Where the island has
 * no room for a pasture it has no sheep.
 */
export function createFlock(world: World, settlements: readonly Settlement[], seed: number, most: number): Flock {
  const rng = createRng(seed ^ FLOCK_SEED);
  const wanted = Math.max(0, Math.trunc(most));
  const pastures = wanted > 0 ? findPastures(world, settlements, Math.ceil(wanted / PER_PASTURE), rng) : [];
  const flock: Flock = { pastures, sheep: [], nextId: 0, most: pastures.length > 0 ? wanted : 0, rng };
  for (let n = 0; n < flock.most; n++) addSheep(world, flock, n % pastures.length, ROAM);
  return flock;
}

/** An island without sheep, and without a place for any. */
export function noSheep(): Flock {
  return { pastures: [], sheep: [], nextId: 0, most: 0, rng: createRng(FLOCK_SEED) };
}

function fighting(state: GameState, army: number): boolean {
  return state.battles.some((battle) => battle.attacker === army || battle.army === army);
}

/**
 * A tick of the sheep: each that is on its way ambles on, and now and then one that stands
 * grazing moves to another spot of its pasture. Then any army that comes upon a sheep and has
 * room in its packs kills it, and has its meat.
 */
export function updateFlock(state: GameState): void {
  const { flock, world } = state;
  for (const sheep of flock.sheep) {
    const dx = sheep.toX - sheep.x;
    const dy = sheep.toY - sheep.y;
    if (dx === 0 && dy === 0) {
      if (nextInt(flock.rng, RESTLESS) !== 0) continue;
      [sheep.toX, sheep.toY] = spotNear(world, flock.rng, flock.pastures[sheep.pasture]!, ROAM);
      continue;
    }
    const left = Math.hypot(dx, dy);
    if (left <= AMBLE) {
      sheep.x = sheep.toX;
      sheep.y = sheep.toY;
    } else {
      sheep.x += (dx / left) * AMBLE;
      sheep.y += (dy / left) * AMBLE;
    }
  }
  if (flock.sheep.length === 0) return;
  for (const army of state.armies) {
    const room = carryLimit(army) - army.food;
    if (room <= 0 || isSea(world, armyTile(world, army)) || fighting(state, army.id)) continue;
    const caught = flock.sheep.findIndex((sheep) => Math.hypot(sheep.x - army.x, sheep.y - army.y) <= REACH);
    if (caught < 0) continue;
    flock.sheep.splice(caught, 1);
    const meat = Math.min(SHEEP_FOOD, room);
    army.food += meat;
    addReport(state, 'sheep', army.id, -1, meat);
    if (flock.sheep.length === 0) return;
  }
}

/**
 * Once a day, on an island that is short of sheep, one may come back: to the pasture with the
 * fewest, of those no army is near.
 */
export function updateFlockDaily(state: GameState): void {
  const { flock, world } = state;
  if (flock.sheep.length >= flock.most || flock.pastures.length === 0) return;
  if (nextInt(flock.rng, 100) >= RETURN_CHANCE) return;
  const counts = flock.pastures.map(() => 0);
  for (const sheep of flock.sheep) counts[sheep.pasture]! += 1;
  let best = -1;
  flock.pastures.forEach((tile, pasture) => {
    const x = tile % world.size;
    const y = (tile - x) / world.size;
    const watched = state.armies.some(
      (army) => Math.max(Math.abs(tileOf(army.x) - x), Math.abs(tileOf(army.y) - y)) <= SHY,
    );
    if (watched) return;
    if (best < 0 || counts[pasture]! < counts[best]!) best = pasture;
  });
  if (best >= 0) addSheep(world, flock, best, NEAR_MIDDLE);
}
