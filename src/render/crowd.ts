import { armySpeed, boatSpeed } from '../sim/armies';
import type { World } from '../sim/world/world';
import { eased, facingAlong, turnToward } from './figures';
import { BOW_ARM } from './models';
import { scramble } from './space';

/**
 * A loose crowd of figures around a point: the soldiers of an army around their captain, or the
 * defenders of a village facing an attack. Each figure has an irregular spot of its own, stands
 * there, now and then shifts its footing, and closes up at its own pace. On the march nobody
 * shifts: everyone keeps the spot he has and goes at the pace of the crowd, so that none of
 * them is ever quicker than it. For each it is also worked out which way it faces, how fully
 * it strides and what it does with its arm.
 *
 * In a fight between two crowds on land every man has a man of his own. The two sides are
 * paired off, each with the enemy nearest him: one to one where they are as many, and where
 * one side has more, its men are shared out over the others as evenly as they go, so that
 * the number set on one man and on the next never differs by more than one (ten against
 * three are three, three and four). That is done anew whenever anyone falls, leaves the fight
 * or joins it, and at no other time, so that between those moments everyone keeps his man.
 * He walks up to him and stays within reach of him, striking with his arm, and the two go
 * slowly round one another; those set on one man stand round him. Nobody darts forward or
 * back: he gathers speed and loses it little by little, and once he has come up goes no
 * faster than a brisk walk. Archers stand behind and shoot, and have no man of their own,
 * unless there is nobody else of their side to fight.
 */

/** Figures gather around the middle in a loose round crowd; this sets how widely. */
const SPACING = 0.2;
/** A crowd in its boats keeps this many times as far apart: a boat is longer than a man, and has oars out. */
const AFLOAT_SPREAD = 2.3;
const GOLDEN_ANGLE = 2.399963229728653;
/** How far, in tiles, a figure shifts from the spot it favours when it changes its footing. */
const DRIFT = 0.13;
/** A figure stands where it is for between this many seconds and that, and then shifts. */
const SHORTEST_STAY = 5;
const LONGEST_STAY = 13;
/** A crowd whose middle goes slower than this, in tiles a second, stands: only then does anyone in it shift. */
const CROWD_STANDS = 0.05;
/** A figure moving slower than this, in tiles a second, is standing: its legs are still. */
const STANDING = 0.08;
/** At this speed a figure is at a full stride; faster, it strides out, up to `MOST_STRIDE`. */
const FULL_STRIDE = 0.9;
const MOST_STRIDE = 1.3;
/** How quickly a figure turns to face another way, and falls into step or out of it, as rates per second. */
const TURN_RATE = 9;
const STEP_RATE = 10;
/** How far up a man in a fight holds the arm he strikes with, in radians: it comes down as he strikes. */
const READY_ARM = 1.6;
/**
 * How quickly figures close the gap to their spot, as a rate per second; each has its own
 * between these two. The slow ones trail behind on the march, which strings a crowd out.
 */
const SLOWEST_KEEP_UP = 1.1;
const QUICKEST_KEEP_UP = 3.6;
/** In a fight the whole crowd shifts up to this many tiles toward the enemy. */
const PRESS = 0.3;
/**
 * Two who fight stand this far apart, in tiles from middle to middle: within reach of one
 * another, and not on top of one another. A man strikes while his own is no more than
 * `STRIKES_FROM` further off than that.
 */
export const REACH = 0.3;
const STRIKES_FROM = 0.15;
/**
 * Round one man there is room for `RING_HOLDS` at arm's length. Where more are set on him, the
 * others stand behind those, ring after ring: each `RING` tiles further out, and with room
 * for `RING_HOLDS` more than the one inside it.
 */
const RING = 0.26;
const RING_HOLDS = 6;
/**
 * How a man goes to his man. Once he has come up he goes no faster than `CHARGE`, in tiles a
 * second; he gathers speed by no more than `GATHERS` tiles a second in every second, and
 * slows for where he is going by `SLOWS`, so that he is all but standing when he gets there.
 */
export const CHARGE = 1.2;
export const GATHERS = 2;
const SLOWS = 1.2;
/** The last of the way he closes at this rate per second, so that he comes to rest and does not hunt about the spot. */
const SETTLES = 6;
/**
 * Two who fight go round one another, and those set on one man go round him: at this many
 * tiles a second at most, now one way and now the other, a turn of that about taking between
 * `SHORTEST_ROUND` and `LONGEST_ROUND` seconds.
 */
export const CIRCLE = 0.14;
const SHORTEST_ROUND = 14;
const LONGEST_ROUND = 26;
/** Those set on one man keep apart round him: two who are nearer than their ring has room for part at this rate per second. */
const SPREADS = 1.5;
/**
 * Two men of one side who each have enemies round them keep room between their fights: each
 * makes for a spot further from the other by this share of what they are too near, and by
 * no more than `MOST_ASIDE` tiles in all.
 */
const ROOM_KEPT = 0.5;
const MOST_ASIDE = 0.4;
/** At a new pairing a man keeps the one he has, though another be nearer by up to this many tiles. */
const KEPT = 0.25;
/** How many times over a pairing is looked through for two who should change men with each other. */
const UNCROSSES = 12;
/** A man faces his own man from this near, in tiles; further off, the way he goes to him. */
const FACES = 1.2;
/** Whoever moves at all with his man before him takes steps for it: from this speed on, and at least this full a stride. */
const SHUFFLES_FROM = 0.02;
const SHUFFLE = 0.3;
/** A man who left his spot in the crowd for the fight is back on it when he is this near it, in tiles. */
const BACK = 0.03;
/** The seed of no crowd: what a crowd is paired with that is paired with none. */
const NOBODY = -1;
const FULL_TURN = Math.PI * 2;
/** Each figure strikes at its own rhythm, between these two rates in turns of the wheel per second. */
const SLOWEST_STRIKE = 3.6;
const QUICKEST_STRIKE = 7.2;
/** How quickly a crowd warms to a fight and cools after it, as a rate per second. */
const HEAT_RATE = 3;
/** Nobody closes up on their spot faster than this, in tiles a second: a hard run. */
const RUN = 3.2;
/**
 * A figure further than this from its spot is still on its way to the crowd. It takes the
 * straight line there, whatever stands in it, and has not come up to the fight yet.
 */
const FAR = 1.4;
/** Archers stand this many tiles behind where they would otherwise, away from the enemy. */
const ARCHERS_BACK = 0.6;

/** What is particular about a crowd in this frame. */
export interface CrowdWays {
  /** The crowd is in its boats: it can be on water as well as on land. */
  afloat?: boolean;
  /**
   * Figures from this place in the list on are archers. In a fight they stand behind the
   * others and shoot from where they stand: they go for nobody.
   */
  archersFrom?: number;
  /** A round of ground nobody of the crowd stands on: where its cannon is. */
  clear?: { x: number; y: number; radius: number };
  /**
   * The crowd it is fighting, where the two can come to grips: both on land, and each the
   * other's enemy. Every man of the one then has a man of the other.
   */
  against?: Opposed;
}

/** A crowd as its enemy needs to know it: who is in it, and from which place in its list on its archers stand. */
export interface Opposed {
  crowd: Crowd;
  archersFrom: number;
}

/**
 * One side of a fight, as whoever draws the other side finds it: its crowd, whether it is in
 * its boats, the side it is fighting, and the number each of its figures is known by to those
 * who keep people apart (`whoIs`), given its tag.
 */
export interface Side extends Opposed {
  afloat: boolean;
  fights: string | null;
  who(tag: number): number;
}

/** Every side there is to a fight, by its name: see `sideOfArmy` and `sideOfPlace`. */
export type Sides = Map<string, Side>;

export function sideOfArmy(id: number): string {
  return `army ${id}`;
}

export function sideOfPlace(id: number): string {
  return `place ${id}`;
}

export interface Spot {
  x: number;
  y: number;
}

/** What makes one figure differ from the next. */
interface Habit {
  /** The spot this figure favours, relative to the middle of the crowd, in tiles. */
  offsetX: number;
  offsetY: number;
  keepUp: number;
  /** How long this figure stands before it shifts its footing, in seconds, and where in that it starts. */
  stay: number;
  stayFrom: number;
  /** The rhythm of its blows in a fight. */
  strikeRate: number;
  strikePhase: number;
}

export interface Crowd {
  /** The number the crowd was made from. */
  seed: number;
  habits: Habit[];
  /** Where each figure is, x then y, in tiles from the map's corner. */
  places: Float32Array;
  /** Where each figure is drawn: x, y, and how far off the ground it is, three numbers each. */
  drawn: Float32Array;
  /** The spot each figure has in the crowd, x then y: where it stands when it has no man of its own to go to. */
  spots: Float32Array;
  /** How each figure is moving, x then y, in tiles a second. */
  goes: Float32Array;
  /** Whom each figure fights: the tag of one of the crowd it is paired with, or -1 for nobody. */
  foes: Int16Array;
  /**
   * 1 for a figure of the side that has no more men than the other: his enemies come to him
   * and stand round him, and he turns to the one of them `foes` names; `rings` is the
   * outermost ring of those round him. 0 for one who goes to his man, and stands at
   * `bearings` from him, in the ring `rings` says, the nearest being 0.
   */
  held: Uint8Array;
  bearings: Float32Array;
  rings: Uint8Array;
  /** 1 for a figure that has come up to the fight its crowd is in. */
  here: Uint8Array;
  /** 1 for a figure that has left its spot in the crowd for a man of its own, until it is back on it. */
  loose: Uint8Array;
  /** How it was last paired off: with the crowd of which seed, and how many of either side there were to pair. */
  paired: { with: number; own: number; theirs: number };
  /**
   * How each figure holds itself, three numbers each: which way it faces, as a turn about the
   * upright from looking along +y of the map; how fully it strides, 0 when it stands; and the
   * arm it lifts, in radians, the right one when above nought, the left when below.
   */
  poses: Float32Array;
  /** A small number that stays with each figure wherever it stands in the list: what it wears. */
  tags: Uint8Array;
  /** How many figures were shown in the last frame. */
  shown: number;
  /** From 0 at ease to 1 in the thick of a fight. */
  heat: number;
  /** Where its middle was in the last frame, and for how many seconds in all it has stood: its footing goes by that. */
  midX: number;
  midY: number;
  stood: number;
  /** Which way the enemy is, or was when the fight ended. */
  towardX: number;
  towardY: number;
}

/** A repeatable number from 0 to 1 for one figure of one crowd. */
function chance(seed: number, figure: number, which: number): number {
  return (scramble(seed, figure, which) & 0xffff) / 0xffff;
}

/** A crowd of up to `size` figures. The same seed always gives the same crowd. */
export function createCrowd(seed: number, size: number): Crowd {
  const habits: Habit[] = [];
  for (let n = 0; n < size; n++) {
    // Roughly even around the middle, but with every distance and direction thrown off, so
    // no pattern shows.
    const distance = SPACING * Math.sqrt(n + 1.5) * (0.75 + chance(seed, n, 0) * 0.6);
    const angle = n * GOLDEN_ANGLE + (chance(seed, n, 1) - 0.5) * 1.4;
    habits.push({
      offsetX: Math.cos(angle) * distance,
      offsetY: Math.sin(angle) * distance,
      keepUp: SLOWEST_KEEP_UP + chance(seed, n, 2) * (QUICKEST_KEEP_UP - SLOWEST_KEEP_UP),
      stay: SHORTEST_STAY + chance(seed, n, 3) * (LONGEST_STAY - SHORTEST_STAY),
      stayFrom: chance(seed, n, 4),
      strikeRate: SLOWEST_STRIKE + chance(seed, n, 7) * (QUICKEST_STRIKE - SLOWEST_STRIKE),
      strikePhase: chance(seed, n, 8) * Math.PI * 2,
    });
  }
  return {
    seed,
    habits,
    places: new Float32Array(size * 2),
    drawn: new Float32Array(size * 3),
    spots: new Float32Array(size * 2),
    goes: new Float32Array(size * 2),
    foes: new Int16Array(size).fill(-1),
    held: new Uint8Array(size),
    bearings: new Float32Array(size),
    rings: new Uint8Array(size),
    here: new Uint8Array(size),
    loose: new Uint8Array(size),
    paired: { with: NOBODY, own: 0, theirs: 0 },
    poses: new Float32Array(size * 3),
    tags: Uint8Array.from({ length: size }, (_, n) => n & 0xff),
    shown: 0,
    heat: 0,
    midX: 0,
    midY: 0,
    stood: 0,
    towardX: 1,
    towardY: 0,
  };
}

/** How far from its middle a crowd of this many figures reaches, in tiles: further when it is in its boats. */
export function crowdRadius(count: number, afloat = false): number {
  return SPACING * Math.sqrt(count + 1.5) * (afloat ? AFLOAT_SPREAD : 1);
}

/**
 * How many of a crowd fight hand to hand: those who stand before its archers in the list,
 * and all of it where it has nobody but archers.
 */
export function lineOf(crowd: Crowd, archersFrom: number): number {
  const line = Math.min(crowd.shown, Math.max(0, archersFrom));
  return line > 0 ? line : crowd.shown;
}

/** How far from his man someone stands who is in this ring round him, in tiles. */
function reachOf(ring: number): number {
  return REACH + RING * ring;
}

/** A turn brought to between half a turn one way and half a turn the other. */
function wrapped(turn: number): number {
  return turn - Math.round(turn / FULL_TURN) * FULL_TURN;
}

/** Where each figure of a crowd is in its list, by its tag: -1 for a tag nobody shown has. */
function listed(crowd: Crowd, into: Int16Array): Int16Array {
  into.fill(-1);
  for (let n = 0; n < crowd.shown; n++) into[crowd.tags[n]!] = n;
  return into;
}

const MINE = new Int16Array(256);
const THEIRS = new Int16Array(256);

/** Where a figure is for the pairing: where he stands if he has come up, and otherwise the spot he is making for. */
function standsAt(crowd: Crowd, n: number, which: 0 | 1): number {
  return crowd.here[n] ? crowd.places[n * 2 + which]! : crowd.spots[n * 2 + which]!;
}

/** Nobody of a crowd has a man of his own any more. */
function unpair(crowd: Crowd): void {
  crowd.foes.fill(-1);
  crowd.held.fill(0);
  crowd.paired.with = NOBODY;
  crowd.paired.own = 0;
  crowd.paired.theirs = 0;
}

/**
 * Pairs off two crowds that fight: the first `oneLine` figures of the one with the first
 * `otherLine` of the other. Each is given the enemy nearest him that is still to be had, the
 * nearest two of all first, and then men are changed over wherever that saves two of them
 * some of their way, so that nobody has to cross another to get to his own. Where one side
 * has more, every man of the other is given as many of them as the next, or one more, and
 * never otherwise. A man keeps the one he had where that can be, so that a new pairing moves
 * as few as it must.
 */
export function pairOff(one: Crowd, oneLine: number, other: Crowd, otherLine: number): void {
  if (oneLine <= 0 || otherLine <= 0) {
    unpair(one);
    unpair(other);
    one.paired.with = other.seed;
    other.paired.with = one.seed;
    one.paired.own = other.paired.theirs = Math.max(0, oneLine);
    one.paired.theirs = other.paired.own = Math.max(0, otherLine);
    return;
  }
  // The side with more goes to the men of the side with fewer; of two that are as many, always the same one.
  const oneIsMany = oneLine > otherLine || (oneLine === otherLine && one.seed > other.seed);
  const many = oneIsMany ? one : other;
  const few = oneIsMany ? other : one;
  const manyLine = oneIsMany ? oneLine : otherLine;
  const fewLine = oneIsMany ? otherLine : oneLine;

  // How far every one of the many is from every one of the few, and those in order, the nearest first.
  const gaps = new Float32Array(manyLine * fewLine);
  const order = new Uint32Array(manyLine * fewLine);
  for (let m = 0; m < manyLine; m++) {
    const x = standsAt(many, m, 0);
    const y = standsAt(many, m, 1);
    const had = many.held[m] === 0 ? many.foes[m]! : -1;
    for (let f = 0; f < fewLine; f++) {
      const at = m * fewLine + f;
      const gap = Math.hypot(standsAt(few, f, 0) - x, standsAt(few, f, 1) - y);
      const his = had === few.tags[f] || (few.held[f] === 0 && few.foes[f] === many.tags[m]);
      gaps[at] = his ? gap - KEPT : gap;
      order[at] = at;
    }
  }
  order.sort((a, b) => gaps[a]! - gaps[b]!);

  // Every one of the few takes `each` of the many, and `over` of them one more.
  const each = Math.floor(manyLine / fewLine);
  let over = manyLine % fewLine;
  const goesTo = new Int16Array(manyLine).fill(-1);
  const has = new Uint16Array(fewLine);
  let left = manyLine;
  for (let k = 0; k < order.length && left > 0; k++) {
    const m = Math.floor(order[k]! / fewLine);
    const f = order[k]! % fewLine;
    if (goesTo[m]! >= 0 || has[f]! > each) continue;
    if (has[f] === each) {
      if (over === 0) continue;
      over -= 1;
    }
    has[f]! += 1;
    goesTo[m] = f;
    left -= 1;
  }
  // Then any two who would have less far to go between them by taking each other's man
  // change over, until no two would: so nobody crosses another on his way to his own.
  for (let pass = 0, changed = true; changed && pass < UNCROSSES; pass++) {
    changed = false;
    for (let a = 0; a < manyLine; a++) {
      for (let b = a + 1; b < manyLine; b++) {
        const hisA = goesTo[a]!;
        const hisB = goesTo[b]!;
        if (hisA === hisB) continue;
        const asItIs = gaps[a * fewLine + hisA]! + gaps[b * fewLine + hisB]!;
        const changedOver = gaps[a * fewLine + hisB]! + gaps[b * fewLine + hisA]!;
        if (changedOver >= asItIs - 1e-4) continue;
        goesTo[a] = hisB;
        goesTo[b] = hisA;
        changed = true;
      }
    }
  }

  const round: number[] = [];
  for (let f = 0; f < fewLine; f++) {
    // Those set on him, the nearest first: they stand nearest round him.
    round.length = 0;
    for (let m = 0; m < manyLine; m++) if (goesTo[m] === f) round.push(m);
    const x = standsAt(few, f, 0);
    const y = standsAt(few, f, 1);
    const gapOf = (m: number): number => Math.hypot(standsAt(many, m, 0) - x, standsAt(many, m, 1) - y);
    round.sort((a, b) => gapOf(a) - gapOf(b));
    const tag = few.tags[f]!;
    // He goes on facing the one he faced, if that one is still set on him; else the nearest who has come up.
    const faced = few.held[f] === 1 ? few.foes[f]! : -1;
    let faces = -1;
    let ring = 0;
    let room = RING_HOLDS;
    let inRing = 0;
    for (const m of round) {
      if (inRing === room) {
        ring += 1;
        room += RING_HOLDS;
        inRing = 0;
      }
      inRing += 1;
      // Someone new to this man, or to this ring, begins on the side of him he is on.
      if (many.held[m] !== 0 || many.foes[m] !== tag || many.rings[m] !== ring) {
        const awayX = standsAt(many, m, 0) - x;
        const awayY = standsAt(many, m, 1) - y;
        many.bearings[m] = Math.abs(awayX) + Math.abs(awayY) > 1e-6 ? Math.atan2(awayY, awayX) : m * GOLDEN_ANGLE;
      }
      many.foes[m] = tag;
      many.held[m] = 0;
      many.rings[m] = ring;
      if (many.tags[m] === faced) faces = m;
    }
    if (faces < 0) faces = round.find((m) => many.here[m] === 1) ?? round[0]!;
    few.foes[f] = many.tags[faces]!;
    few.held[f] = 1;
    // For him it is the outermost ring of those round him: so much room his fight takes.
    few.rings[f] = ring;
  }
  // Whoever is not of those that were paired has nobody.
  many.foes.fill(-1, manyLine);
  few.foes.fill(-1, fewLine);
  one.paired.with = other.seed;
  other.paired.with = one.seed;
  one.paired.own = other.paired.theirs = oneLine;
  one.paired.theirs = other.paired.own = otherLine;
}

/**
 * Whether every one of the first `line` figures of a crowd still has his man among the first
 * `theirLine` of the other, whose figures `theirs` lists by tag, and that man him.
 */
function allPaired(crowd: Crowd, line: number, other: Crowd, theirLine: number, theirs: Int16Array): boolean {
  for (let n = 0; n < line; n++) {
    const tag = crowd.foes[n]!;
    const m = tag < 0 ? -1 : theirs[tag]!;
    if (m < 0 || m >= theirLine) return false;
    if (crowd.held[n] === 1) {
      // The one he faces is one of those set on him.
      if (other.held[m] !== 0 || other.foes[m] !== crowd.tags[n]) return false;
    } else if (other.held[m] !== 1) {
      return false;
    }
  }
  return true;
}

/**
 * Moves the first `count` figures of a crowd whose middle is at (x, y), by `elapsed` seconds of
 * game time, and returns how many of them are shown. `foe` is where the enemy stands while the
 * crowd is fighting, and null otherwise. A figure seen for the first time appears where `from`
 * says, and runs to the crowd from there; without it, simply where it wants to be. Nobody in
 * the crowd is moved onto ground that cannot be stood on: (x, y) itself must always be firm
 * ground, or water for a crowd that is afloat.
 */
export function moveCrowd(
  world: World,
  crowd: Crowd,
  count: number,
  x: number,
  y: number,
  time: number,
  elapsed: number,
  foe: Spot | null,
  from: ((figure: number) => Spot | null) | null = null,
  ways: CrowdWays = {},
): number {
  const speedAt = ways.afloat ? boatSpeed : armySpeed;
  const canStand = (px: number, py: number): boolean => speedAt(world, Math.floor(px), Math.floor(py)) > 0;
  const archersFrom = ways.archersFrom ?? Infinity;
  const clear = ways.clear ?? null;
  const shown = Math.min(count, crowd.habits.length);
  const before = crowd.shown;
  crowd.heat += ((foe ? 1 : 0) - crowd.heat) * (1 - Math.exp(-elapsed * HEAT_RATE));
  // How the crowd itself is going: whoever makes his way back to his spot in it goes along with it.
  const moving = elapsed > 0 && before > 0;
  const crowdX = moving ? (x - crowd.midX) / elapsed : 0;
  const crowdY = moving ? (y - crowd.midY) / elapsed : 0;
  const stands = Math.hypot(crowdX, crowdY) < CROWD_STANDS;
  // The time it stands is what footing goes by: on the march the clock for that is stopped.
  if (elapsed > 0 && Math.hypot(x - crowd.midX, y - crowd.midY) < CROWD_STANDS * elapsed) crowd.stood += elapsed;
  crowd.midX = x;
  crowd.midY = y;
  const { stood } = crowd;
  let pressX = 0;
  let pressY = 0;
  if (foe) {
    const gap = Math.hypot(foe.x - x, foe.y - y);
    if (gap > 0.01) {
      crowd.towardX = (foe.x - x) / gap;
      crowd.towardY = (foe.y - y) / gap;
    }
    // Half the way at most, so that two crowds meet in the middle and do not pass.
    const press = Math.min(PRESS, gap / 2);
    pressX = crowd.towardX * press;
    pressY = crowd.towardY * press;
  }
  const { heat, towardX, towardY, poses, places, spots, goes, foes, held, bearings, rings, here, loose, tags } = crowd;
  const toFoe = facingAlong(towardX, towardY);
  const spread = ways.afloat ? AFLOAT_SPREAD : 1;

  // First where everyone's spot in the crowd is, and whoever is new to it.
  for (let n = 0; n < shown; n++) {
    const habit = crowd.habits[n]!;
    // An archer hangs back as the fight warms up; everyone else presses forward.
    const back = n >= archersFrom ? ARCHERS_BACK * heat : 0;
    // He stands on a spot of his own, and every so often, while the crowd stands, takes a
    // step or two to another close by: which, is settled by how many times he has done so.
    const footing = scramble(crowd.seed * 131 + n, Math.floor(stood / habit.stay + habit.stayFrom), 40);
    let wantX = x + pressX - towardX * back + habit.offsetX * spread + (((footing & 0xffff) / 0xffff) * 2 - 1) * DRIFT;
    let wantY = y + pressY - towardY * back + habit.offsetY * spread + ((footing >>> 16) / 0xffff) * 2 * DRIFT - DRIFT;
    if (clear) {
      // Whoever would stand where the cannon is stands at its edge instead.
      const inside = Math.hypot(wantX - clear.x, wantY - clear.y);
      if (inside < clear.radius && inside > 0.001) {
        wantX = clear.x + ((wantX - clear.x) / inside) * clear.radius;
        wantY = clear.y + ((wantY - clear.y) / inside) * clear.radius;
      }
    }
    spots[n * 2] = wantX;
    spots[n * 2 + 1] = wantY;
    if (n >= before) {
      const start = from ? from(n) : null;
      if (start) {
        // A figure that joins the crowd from somewhere else: out of a house, in from a field.
        places[n * 2] = start.x;
        places[n * 2 + 1] = start.y;
      } else {
        // A figure seen for the first time.
        const firm = canStand(wantX, wantY);
        places[n * 2] = firm ? wantX : x;
        places[n * 2 + 1] = firm ? wantY : y;
      }
      goes[n * 2] = 0;
      goes[n * 2 + 1] = 0;
      foes[n] = -1;
      held[n] = 0;
      rings[n] = 0;
      here[n] = 0;
      loose[n] = 0;
    }
    // He has come up to a fight once he is near his spot in it, and stays so while it lasts.
    if (!foe) here[n] = 0;
    else if (Math.hypot(wantX - places[n * 2]!, wantY - places[n * 2 + 1]!) <= FAR) here[n] = 1;
  }
  crowd.shown = shown;

  // Then who fights whom. It stands as it was settled until someone falls, leaves or joins.
  const their = foe && !ways.afloat && ways.against ? ways.against.crowd : null;
  let line = 0;
  let theirLine = 0;
  if (their && ways.against) {
    line = lineOf(crowd, archersFrom);
    theirLine = lineOf(their, ways.against.archersFrom);
    listed(crowd, MINE);
    listed(their, THEIRS);
    // Whatever it remembers of another enemy is nothing to this one.
    if (crowd.paired.with !== their.seed) unpair(crowd);
    const { paired } = crowd;
    const settled =
      paired.with === their.seed &&
      their.paired.with === crowd.seed &&
      paired.own === line &&
      paired.theirs === theirLine &&
      line > 0 &&
      theirLine > 0 &&
      allPaired(crowd, line, their, theirLine, THEIRS) &&
      allPaired(their, theirLine, crowd, line, MINE);
    if (!settled) pairOff(crowd, line, their, theirLine);

    // Those set on one man go round him together, slowly, and keep apart round him.
    for (let n = 0; n < line; n++) {
      if (held[n] === 1 || foes[n]! < 0) continue;
      const man = foes[n]!;
      const round = SHORTEST_ROUND + chance(their.seed, man, 11) * (LONGEST_ROUND - SHORTEST_ROUND);
      const sway = Math.sin((time * FULL_TURN) / round + chance(their.seed, man, 12) * FULL_TURN);
      bearings[n]! += ((CIRCLE * sway) / reachOf(rings[n]!)) * elapsed;
      const room = FULL_TURN / (RING_HOLDS * (rings[n]! + 1));
      for (let other = n + 1; other < line; other++) {
        if (held[other] === 1 || foes[other] !== man || rings[other] !== rings[n]) continue;
        const by = wrapped(bearings[n]! - bearings[other]!);
        if (Math.abs(by) >= room) continue;
        const gives = ((room - Math.abs(by)) / 2) * Math.min(1, elapsed * SPREADS) * (by >= 0 ? 1 : -1);
        bearings[n]! += gives;
        bearings[other]! -= gives;
      }
    }
  } else if (crowd.paired.with !== NOBODY) {
    unpair(crowd);
  }

  /**
   * Takes a figure a step toward a spot: as fast as will let him stop there, no faster than
   * `most`, and with no more of a change to how he was going than a man can make in the
   * time. (`withX`, `withY`) is how the spot itself is going, which he goes along with.
   * `share` is how much of the way is his: half, where the one he goes to comes to meet him.
   */
  const walkTo = (
    n: number,
    goalX: number,
    goalY: number,
    withX: number,
    withY: number,
    share: number,
    most: number,
  ): void => {
    if (elapsed <= 0) return;
    const hereX = places[n * 2]!;
    const hereY = places[n * 2 + 1]!;
    const gapX = goalX - hereX;
    const gapY = goalY - hereY;
    const gap = Math.hypot(gapX, gapY);
    // However he was hurrying to his spot in the crowd a moment ago, he sets out no faster than he may go.
    const was = Math.hypot(goes[n * 2]! - withX, goes[n * 2 + 1]! - withY);
    if (was > most) {
      goes[n * 2] = withX + ((goes[n * 2]! - withX) * most) / was;
      goes[n * 2 + 1] = withY + ((goes[n * 2 + 1]! - withY) * most) / was;
    }
    // Never past the spot in one step, however long the step is: a slow picture must not set him swinging about it.
    const speed = Math.min(most, Math.sqrt(2 * SLOWS * gap * share), gap * SETTLES, (gap * share) / elapsed);
    let changeX = withX + (gap > 0 ? (gapX / gap) * speed : 0) - goes[n * 2]!;
    let changeY = withY + (gap > 0 ? (gapY / gap) * speed : 0) - goes[n * 2 + 1]!;
    const change = Math.hypot(changeX, changeY);
    const can = GATHERS * elapsed;
    if (change > can) {
      changeX *= can / change;
      changeY *= can / change;
    }
    let goesX = goes[n * 2]! + changeX;
    let goesY = goes[n * 2 + 1]! + changeY;
    let nextX = hereX + goesX * elapsed;
    let nextY = hereY + goesY * elapsed;
    if (!canStand(nextX, nextY) && canStand(hereX, hereY)) {
      // Nobody wades into the sea or walks through a house for his man: he goes along it, or stands.
      if (canStand(nextX, hereY)) {
        nextY = hereY;
        goesY = 0;
      } else if (canStand(hereX, nextY)) {
        nextX = hereX;
        goesX = 0;
      } else {
        nextX = hereX;
        nextY = hereY;
        goesX = 0;
        goesY = 0;
      }
    }
    places[n * 2] = nextX;
    places[n * 2 + 1] = nextY;
    goes[n * 2] = goesX;
    goes[n * 2 + 1] = goesY;
  };

  for (let n = 0; n < shown; n++) {
    const habit = crowd.habits[n]!;
    const archer = n >= archersFrom;
    const known = n < before;
    const wasX = crowd.drawn[n * 3]!;
    const wasY = crowd.drawn[n * 3 + 1]!;
    const wantX = spots[n * 2]!;
    const wantY = spots[n * 2 + 1]!;

    // His own man, if he has one and both have come up: where that one is, and how near he is to stand.
    let man = -1;
    if (their && n < line && here[n] === 1 && foes[n]! >= 0) {
      man = THEIRS[foes[n]!]!;
      if (man >= 0 && held[n] === 1 && their.here[man] !== 1) {
        // The one he faces is still on his way: he turns to the nearest of those set on him who is not.
        let nearest = Infinity;
        for (let other = 0; other < theirLine; other++) {
          if (their.held[other] !== 0 || their.foes[other] !== tags[n] || their.here[other] !== 1) continue;
          const gap = Math.hypot(their.places[other * 2]! - places[n * 2]!, their.places[other * 2 + 1]! - places[n * 2 + 1]!);
          if (gap < nearest) {
            nearest = gap;
            man = other;
          }
        }
        foes[n] = their.tags[man]!;
      }
      if (man >= theirLine || (man >= 0 && their.here[man] !== 1)) man = -1;
    }
    let manX = 0;
    let manY = 0;
    let reach = REACH;
    if (their && man >= 0 && known) {
      manX = their.places[man * 2]!;
      manY = their.places[man * 2 + 1]!;
      // He stands at the bearing from his man that is his; or, where they come to him, keeps
      // the one he faces at that one's bearing from himself.
      const comes = held[n] === 0;
      reach = reachOf(comes ? rings[n]! : their.rings[man]!);
      const bearing = comes ? bearings[n]! : their.bearings[man]! + Math.PI;
      const meets = comes ? their.foes[man] === tags[n] : true;
      let goalX = manX + Math.cos(bearing) * reach;
      let goalY = manY + Math.sin(bearing) * reach;
      if (!comes) {
        // Each fight has room of its own: he keeps as far from the next man of his side who
        // has enemies round him as the two rings of them reach.
        let asideX = 0;
        let asideY = 0;
        for (let other = 0; other < line; other++) {
          if (other === n || held[other] !== 1 || here[other] !== 1) continue;
          const awayX = places[n * 2]! - places[other * 2]!;
          const awayY = places[n * 2 + 1]! - places[other * 2 + 1]!;
          const gap = Math.hypot(awayX, awayY);
          const room = reachOf(rings[n]!) + reachOf(rings[other]!);
          if (gap >= room) continue;
          // Two on the very same spot part by their places in the list.
          const turn = (n - other) * GOLDEN_ANGLE;
          asideX += (gap > 1e-4 ? awayX / gap : Math.cos(turn)) * (room - gap) * ROOM_KEPT;
          asideY += (gap > 1e-4 ? awayY / gap : Math.sin(turn)) * (room - gap) * ROOM_KEPT;
        }
        const aside = Math.hypot(asideX, asideY);
        const most = aside > MOST_ASIDE ? MOST_ASIDE / aside : 1;
        goalX += asideX * most;
        goalY += asideY * most;
      }
      walkTo(n, goalX, goalY, 0, 0, meets ? 0.5 : 1, CHARGE);
      loose[n] = 1;
    } else if ((loose[n] === 1 || (foe && here[n] === 1)) && known) {
      // He has no man before him: in a fight he keeps his spot in the crowd, and after one he
      // goes back to it, in the same way as he goes to a man, with no start and no leap in
      // it; at a run only where the crowd is on its way and has left him far behind.
      const far = !stands && Math.hypot(wantX - places[n * 2]!, wantY - places[n * 2 + 1]!) > FAR;
      walkTo(n, wantX, wantY, crowdX, crowdY, 1, far ? RUN : CHARGE);
      loose[n] = !foe && stands && Math.hypot(wantX - places[n * 2]!, wantY - places[n * 2 + 1]!) < BACK ? 0 : 1;
    } else if (known) {
      const hereX = places[n * 2]!;
      const hereY = places[n * 2 + 1]!;
      const share = 1 - Math.exp(-elapsed * habit.keepUp);
      // However far there is to go, nobody covers more ground than a runner can.
      const gap = Math.hypot(wantX - hereX, wantY - hereY);
      const most = gap > 0 ? Math.min(1, (RUN * elapsed) / (gap * share || 1)) : 1;
      let nextX = hereX + (wantX - hereX) * share * most;
      let nextY = hereY + (wantY - hereY) * share * most;
      // Someone still on the way, or standing where nobody can stand, is not held up.
      const free = gap > FAR || !canStand(hereX, hereY);
      if (!free && !canStand(nextX, nextY)) {
        // Nobody wades into the sea or walks through a house to keep their place: they close
        // up on the middle of the crowd instead, which is always on firm ground.
        nextX = hereX + (x - hereX) * share;
        nextY = hereY + (y - hereY) * share;
      }
      if (free || canStand(nextX, nextY)) {
        places[n * 2] = nextX;
        places[n * 2 + 1] = nextY;
      }
      if (elapsed > 0) {
        goes[n * 2] = (places[n * 2]! - hereX) / elapsed;
        goes[n * 2 + 1] = (places[n * 2 + 1]! - hereY) / elapsed;
      }
    }

    // He is drawn where he is: on his feet, and with no leap in it.
    const placeX = places[n * 2]!;
    const placeY = places[n * 2 + 1]!;
    crowd.drawn[n * 3] = placeX;
    crowd.drawn[n * 3 + 1] = placeY;
    crowd.drawn[n * 3 + 2] = 0;

    // How he holds himself. He faces his own man once he is near him, and the enemy while he
    // stands in the line; otherwise the way he goes. He strides as fast as he moves.
    const engaged = man >= 0;
    const manGap = engaged ? Math.hypot(manX - placeX, manY - placeY) : Infinity;
    const fighting = here[n] === 1 && heat > 0.25;
    if (!known) {
      const far = Math.hypot(wantX - placeX, wantY - placeY) > 0.3;
      poses[n * 3] = far ? facingAlong(wantX - placeX, wantY - placeY) : toFoe;
      poses[n * 3 + 1] = 0;
    } else if (elapsed > 0) {
      const speed = Math.hypot(placeX - wasX, placeY - wasY) / elapsed;
      const turned = eased(elapsed, TURN_RATE);
      if (engaged && manGap < FACES) poses[n * 3] = turnToward(poses[n * 3]!, facingAlong(manX - placeX, manY - placeY), turned);
      else if (fighting && !engaged && loose[n] === 0) poses[n * 3] = turnToward(poses[n * 3]!, toFoe, turned);
      else if (speed > STANDING) poses[n * 3] = turnToward(poses[n * 3]!, facingAlong(placeX - wasX, placeY - wasY), turned);
      // Whoever draws him makes rowing of this where he is on the water.
      let stride = speed < STANDING ? 0 : Math.min(MOST_STRIDE, speed / FULL_STRIDE);
      // Round his man he goes in small steps, and does not slide.
      if (engaged && speed >= SHUFFLES_FROM) stride = Math.max(stride, SHUFFLE);
      poses[n * 3 + 1]! += (stride - poses[n * 3 + 1]!) * eased(elapsed, STEP_RATE);
    }
    // An archer holds his bow out while there is a fight. Anyone else has the arm he strikes
    // with up, and brings it down on his man when he has him within reach.
    const swing = Math.sin(time * habit.strikeRate + habit.strikePhase);
    const strike = swing > 0 && manGap <= reach + STRIKES_FROM && !archer ? swing * swing * heat : 0;
    poses[n * 3 + 2] = foe && here[n] !== 1 ? 0 : archer ? -BOW_ARM * heat : READY_ARM * (heat - strike);
  }
  return shown;
}

/**
 * Takes `count` figures out of a crowd because they have fallen, and tells `fell` where each
 * of them stood and what it wore. Those who fall are the ones nearest the enemy at `foe`, so
 * nobody dies on his way to the fight; with no enemy named, the last in the list. Figures
 * before `keep` in the list are never chosen. Call it before the crowd is moved.
 */
export function cull(
  crowd: Crowd,
  count: number,
  foe: Spot | null,
  keep: number,
  fell: (x: number, y: number, tag: number) => void,
): void {
  const { places, drawn, poses, tags, spots, goes, foes, held, bearings, rings, here, loose } = crowd;
  for (let nth = 0; nth < count && crowd.shown > keep; nth++) {
    const last = crowd.shown - 1;
    let victim = last;
    if (foe) {
      let nearest = Infinity;
      for (let n = keep; n <= last; n++) {
        const gap = Math.hypot(drawn[n * 3]! - foe.x, drawn[n * 3 + 1]! - foe.y);
        if (gap < nearest) {
          nearest = gap;
          victim = n;
        }
      }
    }
    fell(drawn[victim * 3]!, drawn[victim * 3 + 1]!, tags[victim]!);
    // The last figure takes the fallen one's place in the list, and stays where it stands,
    // with the man it had.
    for (const pair of [places, spots, goes]) {
      pair[victim * 2] = pair[last * 2]!;
      pair[victim * 2 + 1] = pair[last * 2 + 1]!;
    }
    for (const three of [drawn, poses]) {
      three[victim * 3] = three[last * 3]!;
      three[victim * 3 + 1] = three[last * 3 + 1]!;
      three[victim * 3 + 2] = three[last * 3 + 2]!;
    }
    for (const single of [tags, foes, held, bearings, rings, here, loose]) single[victim] = single[last]!;
    crowd.shown = last;
  }
}
