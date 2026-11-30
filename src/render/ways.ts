import { armySpeed, isMarching, stride, type Marcher, type SpeedOf } from '../sim/armies';
import { POINTS_PER_TILE, type World } from '../sim/world/world';
import type { Spot } from './crowd';
import { eased } from './figures';

/**
 * The ways people go, as they are drawn. By the rules an army or a messenger goes in straight
 * stretches from the middle of one tile to the middle of another, and turns on the spot where
 * two stretches meet; a party fetching wood goes from the middle of each tile of its way to
 * the middle of the next. Nobody walks like that. Here those ways are rounded: whoever is on
 * the march is drawn at the middle of the piece of his way that lies a little behind him and
 * as much before him, which takes him round a corner in a curve and straight through a
 * zigzag; and a way that is known from end to end is drawn tight, straight across open
 * ground, with its corners taken wide.
 *
 * Where someone is by the rules does not change, nor when he arrives: only where he is drawn
 * on the way, and never further from it than half a tile or so.
 */

/**
 * How far behind someone and before him his way is looked at, in tiles. Both together are
 * about as long as one turn of the commonest zigzag, a tile straight and a tile aslant, which
 * is what makes a straight line of it; and short enough that a square corner is cut by less
 * than a third of a tile.
 */
const REACH = 1.25;
/** The way behind him is remembered turn by turn, the turns this far apart, in tiles. */
const REMEMBERED = 0.03;
/** How quickly what lies behind him is forgotten once he stands, in tiles a second. */
const FORGET = 1.6;
/** How quickly how far off his way he is drawn closes on how far he should be, as a rate per second. */
const EASE = 10;
/** After a step longer than this, in tiles, he is somewhere else altogether, and seen anew. */
const ANEW = 2.5;
/** Many times an army's pace: enough to end any stretch of a march in one stride. */
const LEAP = 1e6;
/** A way is drawn tight over at most this many of its tiles at once, and tried at points this far apart. */
const TAUT_REACH = 8;
const TAUT_STEP = 0.1;
/** How far from a corner of a way it is left, at most, to take the corner wide; and at most this share of a stretch. */
const CORNER = 0.4;
const CORNER_SHARE = 0.45;

/** What is known of the way someone has still to go. */
export interface WayAhead {
  /** Where each stretch he has before him ends, the one he is on first: x and y in tiles, one after another. */
  ends: number[];
  /** The tiles of his route beyond those. */
  rest: number[];
}

const NO_WAY: WayAhead = { ends: [], rest: [] };

/**
 * The way a marcher will really go from where he is: his own stretch and up to `most` after
 * it, found by letting a copy of him march on ahead by the rules.
 */
export function wayAhead(world: World, marcher: Marcher, speedOf: SpeedOf | undefined, most: number): WayAhead {
  if (!isMarching(marcher)) return NO_WAY;
  const ghost: Marcher = {
    x: marcher.x,
    y: marcher.y,
    route: marcher.route.slice(),
    fromX: marcher.fromX,
    fromY: marcher.fromY,
    toX: marcher.toX,
    toY: marcher.toY,
    length: marcher.length,
    done: marcher.done,
  };
  const ends: number[] = [];
  for (let n = 0; n < most && isMarching(ghost); n++) {
    stride(world, ghost, LEAP, speedOf);
    ends.push(ghost.x / POINTS_PER_TILE + 0.5, ghost.y / POINTS_PER_TILE + 0.5);
  }
  if (!isMarching(ghost)) return { ends, rest: [] };
  ends.push(ghost.toX / POINTS_PER_TILE + 0.5, ghost.toY / POINTS_PER_TILE + 0.5);
  return { ends, rest: ghost.route };
}

/** A number that changes whenever the way a marcher has before him does. */
export function wayMark(marcher: Marcher): number {
  const last = marcher.route.length > 0 ? marcher.route[marcher.route.length - 1]! : -1;
  return ((marcher.toX * 8191 + marcher.toY) * 131 + marcher.route.length) * 131 + last + (isMarching(marcher) ? 0.5 : 0);
}

/** What is remembered of someone on the march, to draw him on a rounder way than he goes by the rules. */
export interface Wake {
  /** The way he has lately come: x and y in tiles, one after another, the oldest first. */
  past: number[];
  /** Where he was when he was last asked about. */
  lastX: number;
  lastY: number;
  /** How much of what lies behind him still counts, in tiles. */
  kept: number;
  /** How far from where he is by the rules he was last drawn, once he has been. */
  shown: Spot | null;
  /** The way before him, and the mark of the moment it was found. */
  mark: number;
  way: WayAhead;
}

export function createWake(): Wake {
  return { past: [], lastX: NaN, lastY: NaN, kept: 0, shown: null, mark: NaN, way: NO_WAY };
}

/** Cuts a way that is too long down to `most` tiles, from its old end. */
function trim(past: number[], most: number): void {
  let length = 0;
  for (let n = past.length - 2; n >= 2; n -= 2) {
    const piece = Math.hypot(past[n]! - past[n - 2]!, past[n + 1]! - past[n - 1]!);
    if (length + piece > most) {
      // The piece that reaches too far back is cut where the length is used up.
      const share = piece > 0 ? (most - length) / piece : 0;
      past[n - 2] = past[n]! + (past[n - 2]! - past[n]!) * share;
      past[n - 1] = past[n + 1]! + (past[n - 1]! - past[n + 1]!) * share;
      past.splice(0, n - 2);
      return;
    }
    length += piece;
  }
}

/**
 * Where to draw someone who is at (x, y) by the rules, in tiles from the corner of the map:
 * at the middle of the way that lies as far behind him as before him. `ends` is the way he
 * has before him, as `wayAhead` gives it. Where he stands still, and where his way begins or
 * ends, that is where he is. The answer is written into `into`, which is handed back.
 */
export function roundedSpot(
  wake: Wake,
  x: number,
  y: number,
  ends: readonly number[],
  elapsed: number,
  into: Spot,
): Spot {
  const { past } = wake;
  const moved = Number.isNaN(wake.lastX) ? 0 : Math.hypot(x - wake.lastX, y - wake.lastY);
  wake.lastX = x;
  wake.lastY = y;
  if (past.length === 0 || moved > ANEW) {
    past.length = 0;
    past.push(x, y);
    wake.kept = 0;
    wake.shown = null;
  } else if (past.length === 2) {
    if (Math.hypot(x - past[0]!, y - past[1]!) > 1e-6) past.push(x, y);
  } else {
    // The end of his way moves with him; once it is far enough from the turn before it, it
    // is left where it is, as a turn of its own, and a new end goes on with him.
    const last = past.length - 2;
    if (Math.hypot(past[last]! - past[last - 2]!, past[last + 1]! - past[last - 1]!) > REMEMBERED) {
      past.push(x, y);
    } else {
      past[last] = x;
      past[last + 1] = y;
    }
  }
  // On the march all of his way behind him counts; once he stands it is forgotten bit by bit.
  wake.kept = moved > 1e-5 ? REACH : Math.max(0, wake.kept - elapsed * FORGET);
  trim(past, wake.kept);

  let behind = 0;
  for (let n = past.length - 2; n >= 2; n -= 2) behind += Math.hypot(past[n]! - past[n - 2]!, past[n + 1]! - past[n - 1]!);
  let before = 0;
  let fromX = x;
  let fromY = y;
  for (let n = 0; n < ends.length && before < REACH; n += 2) {
    before += Math.hypot(ends[n]! - fromX, ends[n + 1]! - fromY);
    fromX = ends[n]!;
    fromY = ends[n + 1]!;
  }
  const half = Math.min(REACH, behind, before);

  let targetX = x;
  let targetY = y;
  if (half > 0.02) {
    // The middle of a way is the middle of each of its pieces, weighed by how long the piece is.
    let sumX = 0;
    let sumY = 0;
    let covered = 0;
    const take = (ax: number, ay: number, bx: number, by: number, left: number): number => {
      const piece = Math.hypot(bx - ax, by - ay);
      if (piece <= 0) return 0;
      const used = Math.min(piece, left);
      const endX = ax + ((bx - ax) * used) / piece;
      const endY = ay + ((by - ay) * used) / piece;
      sumX += ((ax + endX) / 2) * used;
      sumY += ((ay + endY) / 2) * used;
      covered += used;
      return used;
    };
    let left = half;
    for (let n = past.length - 2; n >= 2 && left > 1e-6; n -= 2) {
      left -= take(past[n]!, past[n + 1]!, past[n - 2]!, past[n - 1]!, left);
    }
    left = half;
    fromX = x;
    fromY = y;
    for (let n = 0; n < ends.length && left > 1e-6; n += 2) {
      left -= take(fromX, fromY, ends[n]!, ends[n + 1]!, left);
      fromX = ends[n]!;
      fromY = ends[n + 1]!;
    }
    if (covered > 0) {
      targetX = sumX / covered;
      targetY = sumY / covered;
    }
  }

  // Only how far off his way he is drawn is eased, so that he is never drawn behind himself.
  if (!wake.shown) {
    wake.shown = { x: targetX - x, y: targetY - y };
  } else {
    const share = eased(elapsed, EASE);
    wake.shown.x += (targetX - x - wake.shown.x) * share;
    wake.shown.y += (targetY - y - wake.shown.y) * share;
  }
  into.x = x + wake.shown.x;
  into.y = y + wake.shown.y;
  return into;
}

/** Whether someone on foot can go straight from one spot to another, both in tiles: over ground an army can cross, and over the tiles of `open`. */
function isOpen(
  world: World,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  open: ReadonlySet<number> | null,
): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(toX - fromX, toY - fromY) / TAUT_STEP));
  for (let n = 1; n < steps; n++) {
    const x = fromX + ((toX - fromX) * n) / steps;
    const y = fromY + ((toY - fromY) * n) / steps;
    if (armySpeed(world, Math.floor(x), Math.floor(y)) > 0) continue;
    if (!open || !open.has(Math.floor(y) * world.size + Math.floor(x))) return false;
  }
  return true;
}

/** A way that is walked from end to end and back: its line, and how long that is, in tiles. */
export interface TautWay {
  /** x and y in tiles, one after another. */
  points: number[];
  length: number;
}

/**
 * A way given as tiles, each next to the one before, drawn tight: straight from the middle of
 * its first tile to the furthest it can be seen from there over ground that can be walked,
 * and so on to its end, with every corner taken wide. The tiles of `open` count as ground
 * that can be walked, whatever they are by the rules.
 */
export function tautWay(world: World, tiles: readonly number[], open: ReadonlySet<number> | null = null): TautWay {
  const { size } = world;
  const middleX = (n: number): number => (tiles[n]! % size) + 0.5;
  const middleY = (n: number): number => Math.floor(tiles[n]! / size) + 0.5;
  const turns: number[] = [];
  if (tiles.length > 0) turns.push(middleX(0), middleY(0));
  for (let at = 0; at < tiles.length - 1; ) {
    let next = Math.min(tiles.length - 1, at + TAUT_REACH);
    // The tile next to this one can always be walked to.
    while (next > at + 1 && !isOpen(world, middleX(at), middleY(at), middleX(next), middleY(next), open)) next -= 1;
    turns.push(middleX(next), middleY(next));
    at = next;
  }
  // Each corner is left a little before it is reached, and the way joined a little after it.
  const points: number[] = [];
  for (let n = 0; n < turns.length; n += 2) {
    const x = turns[n]!;
    const y = turns[n + 1]!;
    if (n === 0 || n === turns.length - 2) {
      points.push(x, y);
      continue;
    }
    const inLength = Math.hypot(x - turns[n - 2]!, y - turns[n - 1]!);
    const outLength = Math.hypot(turns[n + 2]! - x, turns[n + 3]! - y);
    const cut = Math.min(CORNER, inLength * CORNER_SHARE, outLength * CORNER_SHARE);
    if (cut <= 0.01) {
      points.push(x, y);
      continue;
    }
    const leaveX = x + ((turns[n - 2]! - x) * cut) / inLength;
    const leaveY = y + ((turns[n - 1]! - y) * cut) / inLength;
    const joinX = x + ((turns[n + 2]! - x) * cut) / outLength;
    const joinY = y + ((turns[n + 3]! - y) * cut) / outLength;
    points.push(leaveX, leaveY, leaveX / 4 + x / 2 + joinX / 4, leaveY / 4 + y / 2 + joinY / 4, joinX, joinY);
  }
  let length = 0;
  for (let n = 2; n < points.length; n += 2) length += Math.hypot(points[n]! - points[n - 2]!, points[n + 1]! - points[n - 1]!);
  return { points, length };
}

/** A spot on a way, and which way the way runs there. */
export interface Along {
  x: number;
  y: number;
  /** The way it runs, as a step of length one. */
  aheadX: number;
  aheadY: number;
}

/** The spot a share of the way along a taut way, from 0 at its beginning to 1 at its end. */
export function alongWay(way: TautWay, share: number, into: Along): Along {
  const { points } = way;
  into.x = points[0] ?? 0;
  into.y = points[1] ?? 0;
  into.aheadX = 0;
  into.aheadY = 1;
  let left = Math.max(0, Math.min(1, share)) * way.length;
  for (let n = 2; n < points.length; n += 2) {
    const ax = points[n - 2]!;
    const ay = points[n - 1]!;
    const piece = Math.hypot(points[n]! - ax, points[n + 1]! - ay);
    if (piece <= 0) continue;
    into.aheadX = (points[n]! - ax) / piece;
    into.aheadY = (points[n + 1]! - ay) / piece;
    if (left <= piece || n === points.length - 2) {
      const used = Math.min(piece, left);
      into.x = ax + into.aheadX * used;
      into.y = ay + into.aheadY * used;
      return into;
    }
    left -= piece;
  }
  return into;
}
