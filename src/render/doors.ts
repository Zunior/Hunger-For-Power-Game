import { findPath } from '../sim/pathfinding';
import { houseCount, type Settlement } from '../sim/settlements';
import { isWalkable, type World } from '../sim/world/world';
import { scramble } from './space';
import { tautWay, type TautWay } from './ways';

/**
 * Doors. By the rules everyone of a settlement lives on its square: a villager sets out to his
 * work from the middle of it and comes home to the middle of it, and between the two he is
 * nowhere. In the picture he lives in a house, and it is his own (`homes.ts`). The stretch of
 * his way that begins or ends on the square is drawn beginning or ending at his door instead:
 * he comes out of his house and goes in at it, always the same one.
 *
 * His house may stand on the far side of the village from where he is going. Then he does not
 * walk through the houses between: he goes round them, by the shortest way over ground that
 * can be walked.
 *
 * Where he is by the rules does not change, nor when he sets out and when he is home: only
 * where he is drawn on that one stretch.
 */

/**
 * How far in front of the middle of a house a man is when he has just come out of its door, or
 * is about to go in, in tiles: clear of its eaves, which are lower than he is tall.
 */
export const DOORSTEP = 0.38;
/** The round he keeps to when he has to go about his house to get to its door: clear of its walls, and still on its own plot. */
const ROUND = 0.44;
/** A way about a house is laid in pieces that turn by no more than this, in radians. */
const ARC_STEP = Math.PI / 6;
/** A way is tried at spots this far apart, in tiles, for whether somebody could walk there. */
const TRIED_EVERY = 0.1;
/** So many of the houses nearest to a spot are looked at for the shortest way to their door. */
const NEAREST = 6;

/**
 * How a house stands on its tile: turned one of four ways, each a touch askew, as a turn about
 * the upright. Before the turn its door is in the wall that faces +z.
 */
export function houseTurn(tileX: number, tileY: number): number {
  const bits = scramble(tileX, tileY, 3);
  return ((bits & 3) * Math.PI) / 2 + (((bits >>> 2) & 0xff) / 255 - 0.5) * 0.5;
}

/**
 * The way between the door of a house on `tile` and a spot outside, in tiles from the corner
 * of the map, the doorstep first: straight out of the door, about the house on the side the
 * spot is on where the door faces away from it, and from there straight to the spot.
 */
function wayFrom(world: World, tile: number, farX: number, farY: number): number[] {
  const tileX = tile % world.size;
  const tileY = Math.floor(tile / world.size);
  const midX = tileX + 0.5;
  const midY = tileY + 0.5;
  // The way the door faces, as an angle across the map.
  const turn = houseTurn(tileX, tileY);
  const faces = Math.atan2(Math.cos(turn), Math.sin(turn));
  const at = (angle: number, out: number): [number, number] => [midX + Math.cos(angle) * out, midY + Math.sin(angle) * out];
  const points = [...at(faces, DOORSTEP), ...at(faces, ROUND)];
  const off = Math.hypot(farX - midX, farY - midY);
  // How far round from the door the spot lies, to one hand or the other.
  let round = Math.atan2(farY - midY, farX - midX) - faces;
  round = Math.atan2(Math.sin(round), Math.cos(round));
  if (off > ROUND && Math.abs(round) > Math.PI / 2) {
    // The house is in the way. He keeps to the round until the spot is in plain sight.
    const hand = Math.sign(round);
    const until = Math.abs(round) - Math.acos(ROUND / off);
    const pieces = Math.ceil(until / ARC_STEP);
    for (let n = 1; n <= pieces; n++) points.push(...at(faces + (hand * until * n) / pieces, ROUND));
  }
  points.push(farX, farY);
  return points;
}

/** How long a way given by its points is, in tiles. */
function lengthOf(points: readonly number[]): number {
  let length = 0;
  for (let n = 2; n < points.length; n += 2) length += Math.hypot(points[n]! - points[n - 2]!, points[n + 1]! - points[n - 1]!);
  return length;
}

/**
 * Whether a way from the door of the house on `tile` lies over ground that can be walked all
 * along: his own plot is his to walk on, and so are the plots of `open`.
 */
function isClear(world: World, points: readonly number[], tile: number, open: ReadonlySet<number>): boolean {
  const { size } = world;
  for (let n = 2; n < points.length; n += 2) {
    const fromX = points[n - 2]!;
    const fromY = points[n - 1]!;
    const piece = Math.hypot(points[n]! - fromX, points[n + 1]! - fromY);
    for (let tried = 0; tried <= piece; tried += TRIED_EVERY) {
      const x = Math.floor(fromX + ((points[n]! - fromX) * tried) / (piece || 1));
      const y = Math.floor(fromY + ((points[n + 1]! - fromY) * tried) / (piece || 1));
      if (x < 0 || y < 0 || x >= size || y >= size) return false;
      const under = y * size + x;
      if (under !== tile && !open.has(under) && !isWalkable(world.terrain[under]!)) return false;
    }
  }
  return true;
}

/**
 * The ways round the houses that have been found before, for every world: from the tile beside
 * a house to a tile further off, as the tiles to pass, for as many houses as the place had
 * when the way was found: with every house that is built, a plot that was open ground is so
 * no longer.
 */
const rounds = new WeakMap<World, Map<number, readonly number[] | null>>();
/** So many are remembered for a world at most; then all are forgotten, and found again as they are asked for. */
const REMEMBERED = 20000;

/**
 * The way between the door of the house on `tile` and a spot that cannot be walked to straight
 * from it, because other houses, the hall, water or rock are between: out of the door, about
 * the house to the open ground beside it, and from there by the shortest way round whatever
 * stands between, drawn tight. The plots of `open`, on which nobody has built yet, are ground
 * like any other. Null where there is no such way.
 */
function wayRound(world: World, tile: number, farX: number, farY: number, open: ReadonlySet<number>): TautWay | null {
  const { size } = world;
  const tileX = tile % size;
  const tileY = Math.floor(tile / size);
  const farTileX = Math.floor(farX);
  const farTileY = Math.floor(farY);
  if (farTileX < 0 || farTileY < 0 || farTileX >= size || farTileY >= size) return null;
  const goal = farTileY * size + farTileX;
  const walkable = (x: number, y: number): number => (isWalkable(world.terrain[y * size + x]!) || open.has(y * size + x) ? 1 : 0);
  if (walkable(farTileX, farTileY) === 0) return null;
  // The open ground beside the house: the tiles about it that can be walked, the likeliest first.
  const turn = houseTurn(tileX, tileY);
  const stepX = tileX + 0.5 + Math.sin(turn) * DOORSTEP;
  const stepY = tileY + 0.5 + Math.cos(turn) * DOORSTEP;
  const beside: { tile: number; x: number; y: number; far: number }[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = tileX + dx;
      const y = tileY + dy;
      if ((dx === 0 && dy === 0) || x < 0 || y < 0 || x >= size || y >= size || walkable(x, y) === 0) continue;
      beside.push({ tile: y * size + x, x: x + 0.5, y: y + 0.5, far: Math.hypot(x + 0.5 - stepX, y + 0.5 - stepY) + Math.hypot(farX - x - 0.5, farY - y - 0.5) });
    }
  }
  beside.sort((a, b) => a.far - b.far);
  let known = rounds.get(world);
  if (!known) rounds.set(world, (known = new Map()));
  for (const out of beside) {
    const key = (out.tile * size * size + goal) * 64 + (open.size % 64);
    let path = known.get(key);
    if (path === undefined) {
      const found = findPath(world, out.tile, goal, walkable, 1);
      path = found === null ? null : [out.tile, ...found];
      if (known.size >= REMEMBERED) known.clear();
      known.set(key, path);
    }
    if (path === null) continue;
    // Out of the door and about the house to the open ground, and on from the middle of that.
    const points = wayFrom(world, tile, out.x, out.y);
    const onward = tautWay(world, path, open).points;
    for (let n = 2; n < onward.length; n += 2) points.push(onward[n]!, onward[n + 1]!);
    // The spot itself, and not the middle of the tile it is on.
    points[points.length - 2] = farX;
    points[points.length - 1] = farY;
    return { points, length: lengthOf(points) };
  }
  return null;
}

/**
 * The way between a door of a settlement and a spot, as a way that begins on the doorstep and
 * ends at the spot, both in tiles from the corner of the map. It crosses no other house, nor
 * the hall, nor water or rock. With `house`, the tile of a house that is lived in, it is the
 * way from that door: straight, or round whatever stands between. Without, it is the way from
 * the nearest door that can be walked to straight. Null where no door can be reached like
 * that: then there is only the way the rules have, to the square.
 */
export function wayToDoor(world: World, settlement: Settlement, farX: number, farY: number, house = -1): TautWay | null {
  const { size } = world;
  const lived = houseCount(settlement);
  // A plot nobody has built on yet is open ground in the picture, whatever the rules make of it.
  const open = new Set(settlement.houseTiles.slice(lived));
  const which = house < 0 ? -1 : settlement.houseTiles.indexOf(house);
  if (which >= 0 && which < lived) {
    const points = wayFrom(world, house, farX, farY);
    return isClear(world, points, house, open) ? { points, length: lengthOf(points) } : wayRound(world, house, farX, farY, open);
  }
  const gapTo = (tile: number): number => Math.hypot(farX - ((tile % size) + 0.5), farY - (Math.floor(tile / size) + 0.5));
  const houses = settlement.houseTiles
    .slice(0, lived)
    .sort((a, b) => gapTo(a) - gapTo(b))
    .slice(0, NEAREST);
  let best: TautWay | null = null;
  for (const tile of houses) {
    const points = wayFrom(world, tile, farX, farY);
    if (!isClear(world, points, tile, open)) continue;
    const length = lengthOf(points);
    if (best === null || length < best.length) best = { points, length };
  }
  return best;
}
