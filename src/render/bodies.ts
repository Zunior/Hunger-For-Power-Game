import * as THREE from 'three';
import { CAP_KINDS, IN_USE, JOINTS, STATURE } from './models';
import { scramble } from './space';

/**
 * No two people are alike. Everyone is drawn from one of a few models, and for each it is
 * said how he differs from it: how tall he is, how long he is in the leg and in the arm, how
 * he is built, and what he has on. `figures.ts` makes him so as he is drawn.
 *
 * They differ as people do, and no further: the tallest is a head taller than the shortest,
 * a long leg or arm is longer than a short one by a hand, and most are near the middle. A
 * man's build is his own as well: broad in the shoulder or narrow, stout or slight, and the
 * one has nothing to do with the other, nor either with his height. That is what tells the
 * men of an army apart, who have nothing else of their own on them.
 *
 * A soldier is in uniform: his leader's colour, as his model is painted. A villager's
 * clothes are his own: his tunic one colour, his hose another, his shoes a third, and, if he
 * has a cap on, that a fourth. None of the colours is bright; they are the dull, darker shades
 * of wool, linen, felt and leather. His hair is one of the colours hair has, or he is bald.
 *
 * Who somebody is settles all of it: the same villager looks the same every time.
 */

/** What one person is like, against the model he is drawn from. */
export interface Body {
  /** How big he is, all of him: 1 as the model is. */
  tall: number;
  /** How long his legs are for a man of his size, and how long his arms: 1 as the model's. */
  legs: number;
  arms: number;
  /**
   * His build, for a man of his size: how broad he is across the shoulders and the hips, and
   * how thick he is through, from chest to back. 1 as the model's.
   */
  broad: number;
  stout: number;
  /** What he has on, as one number: see `wearing`. Nought for a man in uniform, as his model is painted. */
  wears: number;
}

/** Someone who is just as his model is. */
export const PLAIN: Readonly<Body> = Object.freeze({ tall: 1, legs: 1, arms: 1, broad: 1, stout: 1, wears: 0 });

/**
 * How far people differ from the model, either way: in how tall they stand, in how long their
 * legs are for their size, in how long their arms are, in how broad they are and in how thick
 * through. Girth differs most among people, and so it does here.
 */
export const DIFFER = { height: 0.09, legs: 0.08, arms: 0.1, broad: 0.15, stout: 0.25 } as const;

/**
 * The colours of what villagers have on, each kind a list of its own, and of their hair. The
 * first of the shoes is the leather a soldier's boots are of, and the first of the hair the
 * brown everyone's was.
 */
export const DYES: Readonly<Record<'tunics' | 'hose' | 'shoes' | 'hair' | 'caps', readonly number[]>> = {
  /** Tunics: wool in the dull colours a village can dye it, and undyed. */
  tunics: [
    0x6e5137, 0x7b6a45, 0x55603c, 0x3e5a47, 0x3f566e, 0x32405a, 0x6b3d36, 0x5d3b52, 0x5b564e, 0x837b6a, 0x4c4035,
    0x71604f,
  ],
  /** Hose: darker than the tunics, for the most part. */
  hose: [0x3a3530, 0x4a3f33, 0x2f3a48, 0x444a3a, 0x5a5045, 0x35302b, 0x5c4a3a, 0x4b4b4b],
  /** Shoes: leather, from nearly black to tan, and grey felt. */
  shoes: [0x4a3524, 0x2b2420, 0x6a4a2e, 0x3a2a1e, 0x55524c, 0x5c3324],
  /** Hair: brown, black, dark brown, chestnut, dark blond, grey and white. */
  hair: [0x5a4026, 0x2a221c, 0x3f2d1e, 0x74502f, 0x8c7347, 0x8a8780, 0xb5b1a8],
  /** Caps: black, dark brown, dark grey, drab, dark blue, dark red, old straw, dark green and grey felt. */
  caps: [0x26221f, 0x3d2c1e, 0x4b4a47, 0x5a5a40, 0x2e3a52, 0x5c2b27, 0x8a7648, 0x39482f, 0x6a5a48],
};

/** Which of the caps' colours each kind of cap comes in. */
const CAP_DYES: Record<string, readonly number[]> = {
  sajkaca: [3, 2, 1, 4, 8],
  subara: [0, 1, 2, 8],
  hat: [0, 1, 6, 6, 8, 7],
  knitted: [5, 4, 7, 2, 1, 3],
};

/** All the colours in one list, as the shader is given them, and where in it each kind begins. */
export const DYE_FROM = {
  tunics: 0,
  hose: DYES.tunics.length,
  shoes: DYES.tunics.length + DYES.hose.length,
  hair: DYES.tunics.length + DYES.hose.length + DYES.shoes.length,
  caps: DYES.tunics.length + DYES.hose.length + DYES.shoes.length + DYES.hair.length,
} as const;
export const ALL_DYES: readonly THREE.Color[] = [
  ...DYES.tunics,
  ...DYES.hose,
  ...DYES.shoes,
  ...DYES.hair,
  ...DYES.caps,
].map((dye) => new THREE.Color(dye));

/**
 * Where in the one number each thing he has on is kept, as the bit it begins at: his tunic and
 * his hose in four bits each, nought for a uniform and otherwise one more than the place of
 * their colour in its list; his shoes and his hair in three each, the place of their colour,
 * and `BALD` for no hair at all; his cap in three, nought for none and otherwise one more than
 * the place of its kind in `CAP_KINDS`; and the cap's colour in four.
 */
export const WEARS = { tunic: 0, hose: 4, shoes: 8, hair: 11, cap: 14, capDye: 17 } as const;
export const BALD = 7;

/** What somebody has on, as the one number a figure is drawn by. */
export function wearing(tunic: number, hose: number, shoes: number, hair: number, cap = 0, capDye = 0): number {
  return (
    (tunic << WEARS.tunic) |
    (hose << WEARS.hose) |
    (shoes << WEARS.shoes) |
    (hair << WEARS.hair) |
    (cap << WEARS.cap) |
    (capDye << WEARS.capDye)
  );
}

/** One thing somebody has on, out of the number for all of it: `bits` wide, beginning at `from`. */
export function worn(wears: number, from: number, bits: number): number {
  return (wears >> from) & ((1 << bits) - 1);
}

/** Of a hundred villagers, so many are bald, and so many have a cap on. */
const BALD_OF_100 = 11;
const CAPPED_OF_100 = 45;
/** What hair there is, by how many have it: the places of its colours in `DYES.hair`. */
const HAIR_BY_SHARE = [0, 0, 0, 2, 2, 2, 1, 1, 3, 4, 4, 5, 5, 6] as const;
/** Two things somebody has on are of colours at least this far apart, as colours are counted from 0 to 255. */
const CLEAR = 34;

/** How far apart two colours are, each given as its red, green and blue from 0 to 255 in one number. */
export function dyeGap(a: number, b: number): number {
  return Math.hypot(((a >> 16) & 255) - ((b >> 16) & 255), ((a >> 8) & 255) - ((b >> 8) & 255), (a & 255) - (b & 255));
}

/**
 * The first colour of a list, counted on from `from`, that is clear of the two others he has
 * on. Where none is clear of both, the first that is clear of `one`; and failing that, the one
 * at `from`.
 */
function clearOf(dyes: readonly number[], from: number, one: number, other: number): number {
  let second = -1;
  for (let tried = 0; tried < dyes.length; tried++) {
    const place = (from + tried) % dyes.length;
    if (dyeGap(dyes[place]!, one) < CLEAR) continue;
    if (dyeGap(dyes[place]!, other) >= CLEAR) return place;
    if (second < 0) second = place;
  }
  return second >= 0 ? second : from % dyes.length;
}

/** A number from -1 to 1 out of sixteen bits: more often near the middle than far from it. */
function spread(bits: number): number {
  return ((bits & 0xff) + ((bits >>> 8) & 0xff)) / 255 - 1;
}

/** How much of a man's height is leg, where he is made as the models are. */
const LEG_SHARE = JOINTS.hip / STATURE;

/**
 * Gives somebody his size, the length of his limbs and his build, out of three numbers that
 * are his alone: the last is for his build, and for nothing else of him.
 */
function shape(into: Body, bits: number, more: number, build: number): void {
  const height = 1 + DIFFER.height * spread(bits);
  into.legs = 1 + DIFFER.legs * spread(bits >>> 16);
  into.arms = 1 + DIFFER.arms * spread(more);
  into.broad = 1 + DIFFER.broad * spread(build);
  into.stout = 1 + DIFFER.stout * spread(build >>> 16);
  // Longer legs make a taller man by themselves: the rest of him is made so that he is as tall as he should be.
  into.tall = height / (1 + LEG_SHARE * (into.legs - 1));
}

/**
 * Somebody made to measure: so tall against his model, his legs and his arms so long for his
 * size, with that on, and so broad and so stout, where he is not built as his model is.
 */
export function bodyOf(height: number, legs: number, arms: number, wears: number, broad = 1, stout = 1): Body {
  return { tall: height / (1 + LEG_SHARE * (legs - 1)), legs, arms, broad, stout, wears };
}

/** How tall somebody stands against his model, from the ground to the top of his head. */
export function heightOf(body: Readonly<Body>): number {
  return body.tall * (1 + LEG_SHARE * (body.legs - 1));
}

/** How much higher his hips are than those of a figure of the usual size, in tiles: he is seated by it. */
export function hipsAbove(body: Readonly<Body>): number {
  return JOINTS.hip * (body.legs * body.tall - 1);
}

/** The villagers that have been looked at before, by the number each is known by. */
const villagers = new Map<number, Readonly<Body>>();
/** So many are remembered at most; then all are forgotten, and found again as they are looked at. */
const REMEMBERED = 20000;

/**
 * A villager: his size, limbs and build, his clothes in colours of his own, his hair or his
 * bald head, and his cap if he has one on. `id` is the number he is known by.
 */
export function villagerBody(id: number): Readonly<Body> {
  const known = villagers.get(id);
  if (known) return known;
  const body: Body = { ...PLAIN };
  const first = scramble(id, 71, 1);
  const second = scramble(id, 71, 2);
  const third = scramble(id, 71, 3);
  shape(body, first, second, scramble(id, 71, 5));
  const tunic = ((second >>> 16) & 0xff) % DYES.tunics.length;
  const hose = clearOf(DYES.hose, (second >>> 24) % DYES.hose.length, DYES.tunics[tunic]!, DYES.tunics[tunic]!);
  const shoes = clearOf(DYES.shoes, (third & 0xff) % DYES.shoes.length, DYES.hose[hose]!, DYES.tunics[tunic]!);
  const bald = ((third >>> 8) & 0xff) % 100 < BALD_OF_100;
  const hair = bald ? BALD : HAIR_BY_SHARE[((third >>> 16) & 0x3f) % HAIR_BY_SHARE.length]!;
  let cap = 0;
  let capDye = 0;
  const fourth = scramble(id, 71, 4);
  if (IN_USE.caps.length > 0 && (fourth & 0xff) % 100 < CAPPED_OF_100) {
    const kind = IN_USE.caps[((fourth >>> 8) & 0xff) % IN_USE.caps.length]!;
    cap = CAP_KINDS.indexOf(kind) + 1;
    const dyes = CAP_DYES[kind] ?? DYES.caps.map((_, place) => place);
    // Not the colour of his tunic, nor, if it can be helped, that of his hair where it shows under it.
    const from = ((fourth >>> 16) & 0xff) % dyes.length;
    const against = bald ? DYES.tunics[tunic]! : DYES.hair[hair]!;
    capDye = dyes[clearOf(dyes.map((place) => DYES.caps[place]!), from, DYES.tunics[tunic]!, against)]!;
  }
  body.wears = wearing(tunic + 1, hose + 1, shoes, hair, cap, capDye);
  if (villagers.size >= REMEMBERED) villagers.clear();
  villagers.set(id, body);
  return body;
}

/**
 * A soldier, who is in uniform: only his size, his limbs and his build are his own. `of` is
 * the army or the settlement he belongs to, and `nth` which of its men he is.
 */
export function soldierBody(of: number, nth: number, into: Body): Body {
  shape(into, scramble(of, nth, 72), scramble(of, nth, 73), scramble(of, nth, 75));
  into.wears = 0;
  return into;
}

/** A messenger: in his leader's colour as a soldier is, and bare-headed, so that his hair is his own. */
export function runnerBody(id: number, into: Body): Body {
  const bits = scramble(id, 74, 1);
  shape(into, bits, scramble(id, 74, 2), scramble(id, 74, 4));
  const third = scramble(id, 74, 3);
  const hair = (third & 0xff) % 100 < BALD_OF_100 ? BALD : HAIR_BY_SHARE[((third >>> 8) & 0x3f) % HAIR_BY_SHARE.length]!;
  into.wears = wearing(0, 0, 0, hair);
  return into;
}
