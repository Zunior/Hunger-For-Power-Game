import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

// The boats of an army wear the houses' painting, which is made on a canvas: there is none here.
vi.mock('../src/render/housepaint', () => ({
  housePainting: () => new THREE.DataTexture(new Uint8Array(4), 1, 1),
}));

import { BODY, HURRY, WHO, createApart, whoIs, type Apart, type Stand } from '../src/render/apart';
import { buildArmies } from '../src/render/armies';
import { createFightWatch } from '../src/render/battles';
import {
  CHARGE,
  CIRCLE,
  GATHERS,
  REACH,
  createCrowd,
  cull,
  lineOf,
  moveCrowd,
  pairOff,
  sideOfArmy,
  sideOfPlace,
  type Crowd,
  type Sides,
} from '../src/render/crowd';
import { buildDefenders } from '../src/render/defenders';
import { DOORSTEP, houseTurn } from '../src/render/doors';
import { PLAYER, RAIDERS } from '../src/sim/armies';
import { TICKS_PER_SECOND } from '../src/sim/calendar';
import { Posture } from '../src/sim/posture';
import { PEOPLE_PER_HOUSE, houseCount } from '../src/sim/settlements';
import { createGame } from '../src/sim/state';
import { step } from '../src/sim/step';
import { SEA_LEVEL, Terrain, type World } from '../src/sim/world/world';

// Whole fights are drawn here, picture by picture, some of them in a game of their own: that takes its time on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

/** A flat world of grass. */
function meadow(size: number): World {
  const terrain: Terrain[] = new Array<Terrain>(size * size).fill(Terrain.Grass);
  return { size, heights: new Array<number>((size + 1) * (size + 1)).fill(SEA_LEVEL + 10), terrain };
}

const FRAME = 1 / 60;
const NOBODY_AFTER = Infinity;

/** A crowd of so many, standing at a spot with an enemy to one side of it: everyone on his place, and come up. */
function drawnUp(world: World, seed: number, men: number, x: number, foeX: number): Crowd {
  const crowd = createCrowd(seed, 60);
  moveCrowd(world, crowd, men, x, 20, 0, 0, { x: foeX, y: 20 });
  return crowd;
}

/** Which of two crowds that are paired has its enemies come to it, and which goes to its men. */
function sidesOf(one: Crowd, other: Crowd): { few: Crowd; many: Crowd } {
  return one.held[0] === 1 ? { few: one, many: other } : { few: other, many: one };
}

/** How many are set on each man of the side that has its enemies come to it. */
function setOn(few: Crowd, fewLine: number, many: Crowd, manyLine: number): number[] {
  const counts = new Array<number>(fewLine).fill(0);
  for (let m = 0; m < manyLine; m++) {
    const f = Array.from(few.tags.subarray(0, fewLine)).indexOf(many.foes[m]!);
    expect(f, `man ${m} has no man of his own`).toBeGreaterThanOrEqual(0);
    counts[f]! += 1;
  }
  return counts;
}

/** That two crowds are paired as they should be: everyone has his man, and no man has more than one enemy more than the next. */
function expectFair(one: Crowd, oneLine: number, other: Crowd, otherLine: number, note = ''): number[] {
  const { few, many } = sidesOf(one, other);
  const fewLine = few === one ? oneLine : otherLine;
  const manyLine = many === one ? oneLine : otherLine;
  expect(manyLine, note).toBeGreaterThanOrEqual(fewLine);
  const counts = setOn(few, fewLine, many, manyLine);
  expect(counts.reduce((sum, count) => sum + count, 0), note).toBe(manyLine);
  expect(Math.min(...counts), note).toBe(Math.floor(manyLine / fewLine));
  expect(Math.max(...counts), note).toBe(Math.ceil(manyLine / fewLine));
  for (let m = 0; m < manyLine; m++) expect(many.held[m], note).toBe(0);
  for (let f = 0; f < fewLine; f++) {
    expect(few.held[f], note).toBe(1);
    // The one he turns to is one of those set on him.
    const faced = Array.from(many.tags.subarray(0, manyLine)).indexOf(few.foes[f]!);
    expect(faced, note).toBeGreaterThanOrEqual(0);
    expect(many.foes[faced], note).toBe(few.tags[f]);
  }
  return counts;
}

/** The same looked at cheaply, for every frame of a long fight: what is wrong with the pairing, or nothing. */
function unfair(one: Crowd, oneLine: number, other: Crowd, otherLine: number): string | null {
  const { few, many } = sidesOf(one, other);
  const fewLine = few === one ? oneLine : otherLine;
  const manyLine = many === one ? oneLine : otherLine;
  if (manyLine < fewLine) return 'the side that is gone to has more men';
  const place = new Map<number, number>();
  for (let f = 0; f < fewLine; f++) place.set(few.tags[f]!, f);
  const counts = new Array<number>(fewLine).fill(0);
  for (let m = 0; m < manyLine; m++) {
    const f = place.get(many.foes[m]!);
    if (f === undefined || many.held[m] !== 0) return `man ${m} has no man of his own`;
    counts[f]! += 1;
  }
  const least = Math.min(...counts);
  const most = Math.max(...counts);
  if (least !== Math.floor(manyLine / fewLine) || most !== Math.ceil(manyLine / fewLine)) return `set on one man: ${counts.join(',')}`;
  for (let f = 0; f < fewLine; f++) if (few.held[f] !== 1 || few.foes[f]! < 0) return `man ${f} turns to nobody`;
  return null;
}

/** Who has whom, by tag: the same list as long as nobody has changed his man. */
function pairing(crowd: Crowd, line: number): Map<number, number> {
  const pairs = new Map<number, number>();
  for (let n = 0; n < line; n++) pairs.set(crowd.tags[n]!, crowd.foes[n]!);
  return pairs;
}

/** Whether the straight ways of two men to their own men cross. */
function cross(a: readonly number[], b: readonly number[]): boolean {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number): number =>
    Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  const [ax, ay, bx, by] = a as [number, number, number, number];
  const [cx, cy, dx, dy] = b as [number, number, number, number];
  return side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 && side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0;
}

describe('who fights whom', () => {
  it.each([
    [10, 3],
    [3, 10],
    [20, 20],
    [7, 5],
    [60, 1],
    [1, 60],
    [1, 1],
    [13, 4],
    [60, 59],
    [47, 60],
    [60, 60],
  ])('%i against %i: everyone has his man, and no man has more than one enemy more than the next', (red, blue) => {
    const world = meadow(40);
    const one = drawnUp(world, 1, red, 18, 20);
    const other = drawnUp(world, 2, blue, 20, 18);
    pairOff(one, red, other, blue);
    expectFair(one, red, other, blue);
  });

  it('ten against three are three, three and four', () => {
    const world = meadow(40);
    const ten = drawnUp(world, 1, 10, 18, 20);
    const three = drawnUp(world, 2, 3, 20, 18);
    pairOff(ten, 10, three, 3);
    expect(expectFair(ten, 10, three, 3).sort()).toEqual([3, 3, 4]);
  });

  it('as many against as many are one to one, each with a man near him, and nobody crosses another on his way', () => {
    const world = meadow(40);
    const one = drawnUp(world, 1, 20, 18, 20);
    const other = drawnUp(world, 2, 20, 20, 18);
    pairOff(one, 20, other, 20);
    expect(expectFair(one, 20, other, 20)).toEqual(new Array<number>(20).fill(1));
    const { few, many } = sidesOf(one, other);
    const ways: number[][] = [];
    let longest = 0;
    for (let m = 0; m < 20; m++) {
      const f = Array.from(few.tags.subarray(0, 20)).indexOf(many.foes[m]!);
      ways.push([many.places[m * 2]!, many.places[m * 2 + 1]!, few.places[f * 2]!, few.places[f * 2 + 1]!]);
      longest = Math.max(longest, Math.hypot(ways[m]![0]! - ways[m]![2]!, ways[m]![1]! - ways[m]![3]!));
    }
    for (let a = 0; a < 20; a++) for (let b = a + 1; b < 20; b++) expect(cross(ways[a]!, ways[b]!), `${a} and ${b}`).toBe(false);
    // The two crowds stand two tiles apart, middle to middle: nobody is sent right across both.
    expect(longest).toBeLessThan(3);
  });

  it('pairing again changes nothing while nobody has fallen', () => {
    const world = meadow(40);
    const one = drawnUp(world, 1, 23, 18, 20);
    const other = drawnUp(world, 2, 9, 20, 18);
    pairOff(one, 23, other, 9);
    const was = [pairing(one, 23), pairing(other, 9)];
    pairOff(other, 9, one, 23);
    pairOff(one, 23, other, 9);
    expect([pairing(one, 23), pairing(other, 9)]).toEqual(was);
  });

  it('when a man falls only those who must take another man do', () => {
    const world = meadow(40);
    const foe = { x: 19, y: 20 };
    for (const fallen of ['one of the three', 'one of the four on one man', 'one of three on one man'] as const) {
      const ten = drawnUp(world, 1, 10, 18, 20);
      const three = drawnUp(world, 2, 3, 20, 18);
      pairOff(ten, 10, three, 3);
      const counts = setOn(three, 3, ten, 10);
      const was = pairing(ten, 10);
      let gone = -1;
      if (fallen === 'one of the three') {
        // Whoever stood nearest the enemy falls. Those who were set on him take the two others, five each.
        cull(three, 1, foe, 0, (_x, _y, tag) => (gone = tag));
        pairOff(ten, 10, three, 2);
        expect(expectFair(ten, 10, three, 2)).toEqual([5, 5]);
        let moved = 0;
        for (const [tag, man] of pairing(ten, 10)) {
          if (was.get(tag) === gone) expect(man).not.toBe(gone);
          else expect(man, `one who had his man still`).toBe(was.get(tag));
          if (man !== was.get(tag)) moved += 1;
        }
        expect(moved).toBe([...was.values()].filter((man) => man === gone).length);
        continue;
      }
      // One of the ten falls: of those on the man who had four, or of three on one man.
      const wanted = fallen === 'one of the four on one man' ? 4 : 3;
      const from = three.tags[counts.indexOf(wanted)]!;
      const victim = Array.from(ten.foes.subarray(0, 10)).indexOf(from);
      // He is put last in the list and taken from there, which is how the last takes a fallen man's place.
      const tag = ten.tags[victim]!;
      cull(ten, 1, { x: ten.drawn[victim * 3]!, y: ten.drawn[victim * 3 + 1]! }, 0, (_x, _y, fell) => expect(fell).toBe(tag));
      pairOff(ten, 9, three, 3);
      expect(expectFair(ten, 9, three, 3)).toEqual([3, 3, 3]);
      let moved = 0;
      for (const [who, man] of pairing(ten, 9)) if (man !== was.get(who)) moved += 1;
      // Where four were on one man nobody has to move; where three were, one comes over from the four.
      expect(moved).toBe(wanted === 4 ? 0 : 1);
    }
  });

  it('archers have no man of their own, unless there is nobody else of their side to fight', () => {
    const world = meadow(40);
    const one = drawnUp(world, 1, 10, 18, 20);
    const other = drawnUp(world, 2, 8, 20, 18);
    // Six of the ten are archers: four fight hand to hand, and each of them has two of the eight.
    expect(lineOf(one, 4)).toBe(4);
    pairOff(one, lineOf(one, 4), other, lineOf(other, NOBODY_AFTER));
    expect(expectFair(one, 4, other, 8)).toEqual([2, 2, 2, 2]);
    for (let n = 4; n < 10; n++) expect(one.foes[n]).toBe(-1);
    // Where all ten are archers, all ten are in it.
    expect(lineOf(one, 0)).toBe(10);
  });
});

/** Two crowds as they are moved in a fight, frame by frame, each the other's enemy, and everyone kept apart from everyone. */
function fight(
  world: World,
  red: number,
  blue: number,
  seconds: number,
  each: (time: number, one: Crowd, other: Crowd, stands: Map<number, Stand>, counts: { red: number; blue: number }) => void,
  ways: { frame?: number; apartBy?: number; from?: (crowd: number, figure: number) => { x: number; y: number } | null; until?: number } = {},
): { one: Crowd; other: Crowd } {
  const frame = ways.frame ?? FRAME;
  const apart = createApart(world);
  const one = createCrowd(1, 60);
  const other = createCrowd(2, 60);
  const stands = new Map<number, Stand>();
  const counts = { red, blue };
  const gap = ways.apartBy ?? 1.6;
  for (let n = 0; n * frame <= seconds; n++) {
    const time = n * frame;
    const on = time < (ways.until ?? Infinity);
    apart.begin(time);
    for (const [crowd, enemy, kind, x, foeX] of [
      [one, other, 1, 18, 18 + gap],
      [other, one, 2, 18 + gap, 18],
    ] as const) {
      const count = kind === 1 ? counts.red : counts.blue;
      const from = ways.from;
      moveCrowd(world, crowd, count, x, 20, time, n === 0 ? 0 : frame, on ? { x: foeX, y: 20 } : null, from ? (figure) => from(kind, figure) : null, {
        against: on ? { crowd: enemy, archersFrom: NOBODY_AFTER } : undefined,
      });
      for (let figure = 0; figure < crowd.shown; figure++) {
        const who = whoIs(WHO.soldier, kind, crowd.tags[figure]!);
        let stand = stands.get(who);
        if (!stand) stands.set(who, (stand = { x: 0, y: 0, pace: 0 }));
        const man = crowd.foes[figure]!;
        apart.place(who, crowd.drawn[figure * 3]!, crowd.drawn[figure * 3 + 1]!, stand, BODY, man >= 0 ? whoIs(WHO.soldier, 3 - kind, man) : -1);
      }
    }
    each(time, one, other, stands, counts);
  }
  return { one, other };
}

/**
 * How fast every figure of a crowd went in the last frame, and by how much that changed, by
 * tag; and whether he is away from his spot in the crowd for the fight, or on his way back to it.
 */
function paces(
  crowd: Crowd,
  was: Map<number, { x: number; y: number; goesX: number; goesY: number }>,
  frame: number,
): { speed: number; change: number; away: boolean }[] {
  const found: { speed: number; change: number; away: boolean }[] = [];
  for (let n = 0; n < crowd.shown; n++) {
    const tag = crowd.tags[n]!;
    const now = { x: crowd.places[n * 2]!, y: crowd.places[n * 2 + 1]!, goesX: crowd.goes[n * 2]!, goesY: crowd.goes[n * 2 + 1]! };
    const before = was.get(tag);
    if (before) {
      found.push({
        speed: Math.hypot(now.x - before.x, now.y - before.y) / frame,
        change: Math.hypot(now.goesX - before.goesX, now.goesY - before.goesY) / frame,
        away: crowd.loose[n] === 1,
      });
    }
    was.set(tag, now);
  }
  return found;
}

/** How far a man is from his own man, and at what bearing from him, where he has one. */
function toHisMan(crowd: Crowd, n: number, enemy: Crowd): { gap: number; bearing: number } | null {
  const man = Array.from(enemy.tags.subarray(0, enemy.shown)).indexOf(crowd.foes[n]!);
  if (man < 0) return null;
  const x = crowd.places[n * 2]! - enemy.places[man * 2]!;
  const y = crowd.places[n * 2 + 1]! - enemy.places[man * 2 + 1]!;
  return { gap: Math.hypot(x, y), bearing: Math.atan2(y, x) };
}

describe('how a fight is fought', () => {
  it('twenty against twenty: each walks up to his man and stays with him, and nobody darts forward and back', () => {
    const world = meadow(40);
    const was = [new Map(), new Map()];
    const pairs: string[] = [];
    const swept = new Map<number, { last: number; all: number; least: number; most: number }>();
    let quickestLate = 0;
    let quickest = 0;
    let sharpest = 0;
    let leapt = 0;
    let nearest = Infinity;
    let furthest = 0;
    fight(world, 20, 20, 32, (time, one, other) => {
      if (time < 0.01) return;
      // Nobody leaps: he is drawn where he is, on his feet.
      for (const crowd of [one, other]) {
        for (let n = 0; n < crowd.shown; n++) {
          leapt = Math.max(
            leapt,
            Math.abs(crowd.drawn[n * 3]! - crowd.places[n * 2]!),
            Math.abs(crowd.drawn[n * 3 + 1]! - crowd.places[n * 2 + 1]!),
            Math.abs(crowd.drawn[n * 3 + 2]!),
          );
        }
      }
      for (const [crowd, before] of [
        [one, was[0]!],
        [other, was[1]!],
      ] as const) {
        for (const { speed, change } of paces(crowd, before, FRAME)) {
          quickest = Math.max(quickest, speed);
          sharpest = Math.max(sharpest, change);
          if (time > 14) quickestLate = Math.max(quickestLate, speed);
        }
      }
      pairs.push(`${[...pairing(one, 20)]}`);
      if (time < 14) return;
      // Once they have met, each stays at arm's length from his man: no nearer and no further.
      const { many, few } = sidesOf(one, other);
      for (let n = 0; n < 20; n++) {
        const his = toHisMan(many, n, few)!;
        nearest = Math.min(nearest, his.gap);
        furthest = Math.max(furthest, his.gap);
        const seen = swept.get(n) ?? { last: his.bearing, all: 0, least: Infinity, most: 0 };
        let by = his.bearing - seen.last;
        by -= Math.round(by / (Math.PI * 2)) * Math.PI * 2;
        seen.all += Math.abs(by);
        seen.last = his.bearing;
        seen.least = Math.min(seen.least, his.gap);
        seen.most = Math.max(seen.most, his.gap);
        swept.set(n, seen);
      }
    });
    expect(leapt).toBe(0);
    // Never faster than a brisk walk, and never with a start: speed is gathered and lost little by little.
    expect(quickest).toBeLessThan(CHARGE + 0.01);
    expect(sharpest).toBeLessThan(GATHERS + 0.01);
    expect(nearest).toBeGreaterThan(REACH - 0.03);
    expect(furthest).toBeLessThan(REACH + 0.03);
    // Everyone kept the man he was given at the first: nobody fell.
    expect(new Set(pairs).size).toBe(1);
    // What movement is left is the two going slowly round one another.
    expect(quickestLate).toBeLessThan(CIRCLE + 0.02);
    const turned = [...swept.values()].map((seen) => seen.all);
    expect(Math.max(...turned)).toBeGreaterThan(0.5);
    // And none of them went in and out: the way to his man hardly changed at all.
    for (const seen of swept.values()) expect(seen.most - seen.least).toBeLessThan(0.02);
  });

  it('ten against three: those set on one man stand round him, each with room, and stay so', () => {
    const world = meadow(40);
    fight(world, 10, 3, 24, (time, one, other, stands) => {
      if (time < 0.01) return;
      expect(expectFair(one, 10, other, 3).sort()).toEqual([3, 3, 4]);
      if (time < 14) return;
      const round = new Map<number, Stand[]>();
      for (let n = 0; n < 10; n++) {
        const his = toHisMan(one, n, other)!;
        expect(his.gap).toBeGreaterThan(REACH - 0.03);
        expect(his.gap).toBeLessThan(REACH + 0.03);
        const man = one.foes[n]!;
        round.set(man, [...(round.get(man) ?? []), stands.get(whoIs(WHO.soldier, 1, one.tags[n]!))!]);
      }
      // As they are drawn, no two of those round one man are in one another.
      for (const those of round.values()) {
        for (let a = 0; a < those.length; a++) {
          for (let b = a + 1; b < those.length; b++) {
            expect(Math.hypot(those[a]!.x - those[b]!.x, those[a]!.y - those[b]!.y)).toBeGreaterThan(BODY * 2 * 0.9);
          }
        }
      }
    });
  });

  it('thirty against thirty with men falling: it is fair at every moment, and men change only when someone has fallen', () => {
    const world = meadow(40);
    const was = [new Map(), new Map()];
    const bodies = new Map<number, { x: number; y: number }>();
    let before = '';
    let changes = 0;
    let falls = 0;
    let fell = false;
    let quickest = 0;
    let sharpest = 0;
    let drawnQuickest = 0;
    const wrong: string[] = [];
    const { one, other } = fight(world, 30, 30, 36, (time, red, blue, stands, counts) => {
      if (time < 0.01) return;
      const now = `${[...pairing(red, red.shown)]}|${[...pairing(blue, blue.shown)]}`;
      if (now !== before) {
        changes += 1;
        // Nothing but a man falling changes who has whom.
        if (!fell && before !== '') wrong.push(`men changed at ${time.toFixed(2)} though nobody fell`);
      }
      before = now;
      fell = false;
      const amiss = unfair(red, red.shown, blue, blue.shown);
      if (amiss) wrong.push(`at ${time.toFixed(2)}: ${amiss}`);
      for (const [crowd, moved] of [
        [red, was[0]!],
        [blue, was[1]!],
      ] as const) {
        for (const { speed, change } of paces(crowd, moved, FRAME)) {
          quickest = Math.max(quickest, speed);
          sharpest = Math.max(sharpest, change);
        }
      }
      // As they are drawn, kept apart from one another, nobody is hurried along either.
      for (const [who, stand] of stands) {
        const last = bodies.get(who);
        if (last) drawnQuickest = Math.max(drawnQuickest, Math.hypot(stand.x - last.x, stand.y - last.y) / FRAME);
        bodies.set(who, { x: stand.x, y: stand.y });
      }
      // Every second and a half one falls, now of the one side and now of the other, until thirty seconds are up.
      const frame = Math.round(time / FRAME);
      if (frame % 90 !== 0 || time > 30) return;
      const ofRed = (frame / 90) % 2 === 0;
      const crowd = ofRed ? red : blue;
      cull(crowd, 1, { x: ofRed ? 19.6 : 18, y: 20 }, 0, (_x, _y, tag) => {
        was[ofRed ? 0 : 1]!.delete(tag);
        bodies.delete(whoIs(WHO.soldier, ofRed ? 1 : 2, tag));
      });
      if (ofRed) counts.red -= 1;
      else counts.blue -= 1;
      falls += 1;
      fell = true;
    });
    expect(wrong).toEqual([]);
    expect(quickest).toBeLessThan(CHARGE + 0.01);
    expect(sharpest).toBeLessThan(GATHERS + 0.01);
    expect(drawnQuickest).toBeLessThan(CHARGE * (1 + HURRY) + 0.01);
    expectFair(one, one.shown, other, other.shown);
    expect(falls).toBe(20);
    expect(one.shown + other.shown).toBe(40);
    // The first pairing, and one for every man who fell.
    expect(changes).toBeLessThanOrEqual(falls + 1);
    expect(changes).toBeGreaterThan(falls / 2);
  });

  it('forty against two: they stand round the two in rings, twenty to each, and the two fights keep apart', () => {
    const world = meadow(40);
    const { one, other } = fight(world, 40, 2, 30, (time, red, blue) => {
      if (time > 0.01) expect(expectFair(red, 40, blue, 2)).toEqual([20, 20]);
    });
    const gaps = Array.from({ length: 40 }, (_, n) => toHisMan(one, n, other)!.gap).sort((a, b) => a - b);
    // Six at arm's length, twelve behind them and two behind those, round each of the two.
    for (const gap of gaps.slice(0, 12)) expect(Math.abs(gap - REACH)).toBeLessThan(0.03);
    for (const gap of gaps.slice(12, 36)) expect(Math.abs(gap - (REACH + 0.26))).toBeLessThan(0.03);
    for (const gap of gaps.slice(36)) expect(Math.abs(gap - (REACH + 0.52))).toBeLessThan(0.03);
    const between = Math.hypot(other.places[0]! - other.places[2]!, other.places[1]! - other.places[3]!);
    expect(between).toBeGreaterThan(2 * (REACH + 0.52) - 0.1);
  });

  it('nobody goes out to meet a man who has not come up: he waits for him in the line', () => {
    const world = meadow(40);
    // The blue come running from six tiles off, as villagers do from their fields.
    let waited = 0;
    const { one, other } = fight(
      world,
      12,
      12,
      14,
      (time, red, blue) => {
        if (time < 0.01) return;
        expectFair(red, 12, blue, 12);
        for (let n = 0; n < 12; n++) {
          const man = Array.from(blue.tags.subarray(0, 12)).indexOf(red.foes[n]!);
          const waits = blue.here[man] !== 1;
          const off = Math.hypot(red.places[n * 2]! - red.spots[n * 2]!, red.places[n * 2 + 1]! - red.spots[n * 2 + 1]!);
          // While his man is still on his way he keeps his spot in the crowd: he is never
          // further from it than a shift of his footing takes him.
          if (waits && time > 1.5) {
            expect(off).toBeLessThan(0.3);
            waited += 1;
          }
        }
      },
      { from: (crowd, figure) => (crowd === 2 ? { x: 25.5 + (figure % 4) * 0.4, y: 18 + Math.floor(figure / 4) * 0.9 } : null) },
    );
    // They did have to wait, and in the end every one of them has his man at arm's length.
    expect(waited).toBeGreaterThan(12);
    for (let n = 0; n < 12; n++) expect(Math.abs(toHisMan(one, n, other)!.gap - REACH)).toBeLessThan(0.05);
  });

  it('when the fight is over everyone walks back to his spot in the crowd, with no start in it', () => {
    const world = meadow(40);
    const was = [new Map(), new Map()];
    let walkedBack = 0;
    const { one, other } = fight(
      world,
      20,
      20,
      30,
      (time, red, blue) => {
        if (time < 0.01) return;
        for (const [crowd, moved] of [
          [red, was[0]!],
          [blue, was[1]!],
        ] as const) {
          for (const { speed, change, away } of paces(crowd, moved, FRAME)) {
            expect(speed).toBeLessThan(CHARGE + 0.01);
            // Until he is back on his spot, where he shifts his footing as anyone who stands does.
            if (!away) continue;
            expect(change).toBeLessThan(GATHERS + 0.01);
            if (time > 12.5) walkedBack += 1;
          }
        }
      },
      { until: 12 },
    );
    expect(walkedBack).toBeGreaterThan(40);
    for (const crowd of [one, other]) {
      for (let n = 0; n < 20; n++) {
        expect(crowd.foes[n]).toBe(-1);
        expect(crowd.loose[n]).toBe(0);
        // On his spot, or on the step or two to another that anyone who stands takes now and then.
        expect(Math.hypot(crowd.places[n * 2]! - crowd.spots[n * 2]!, crowd.places[n * 2 + 1]! - crowd.spots[n * 2 + 1]!)).toBeLessThan(0.25);
      }
    }
  });

  it.each([5, 2])('a picture drawn only %i times a second does not set them swinging about their men', (rate) => {
    const world = meadow(40);
    const frame = 1 / rate;
    const was = [new Map(), new Map()];
    const { one, other } = fight(
      world,
      20,
      20,
      40,
      (time, red, blue) => {
        if (time < frame) return;
        for (const [crowd, moved] of [
          [red, was[0]!],
          [blue, was[1]!],
        ] as const) {
          for (const { speed } of paces(crowd, moved, frame)) expect(speed).toBeLessThan(CHARGE + 0.01);
        }
        if (time < 25) return;
        const { many, few } = sidesOf(red, blue);
        for (let n = 0; n < 20; n++) expect(Math.abs(toHisMan(many, n, few)!.gap - REACH)).toBeLessThan(0.08);
      },
      { frame },
    );
    expectFair(one, 20, other, 20);
  });
});

describe('a fight in the game itself', () => {
  /** Runs a game through the drawing of its armies and its defenders, six pictures to a tick, and looks at every tick. */
  function play(
    state: ReturnType<typeof createGame>,
    ticks: number,
    each: (sides: Sides, paces: Map<number, number>, where: ReadonlyMap<number, { x: number; y: number; frame: number }>) => boolean,
    loose: (sides: Sides, toX: number, toY: number) => void = () => {},
  ): void {
    const inner = createApart(state.world);
    const seen = new Map<number, { x: number; y: number; frame: number }>();
    const paces = new Map<number, number>();
    let frames = 0;
    let elapsed = 0;
    const apart: Apart = {
      begin: (seconds) => inner.begin(seconds),
      block: (x, y, room) => inner.block(x, y, room),
      place(who, x, y, into, room, meets) {
        const at = inner.place(who, x, y, into, room, meets);
        const was = seen.get(who);
        if (was && was.frame === frames - 1 && elapsed > 0) {
          paces.set(who, Math.max(paces.get(who) ?? 0, Math.hypot(at.x - was.x, at.y - was.y) / elapsed));
        }
        seen.set(who, { x: at.x, y: at.y, frame: frames });
        return at;
      },
    };
    const sides: Sides = new Map();
    const armies = buildArmies(state.world, apart, sides);
    const defenders = buildDefenders(state.world, apart, sides);
    const watch = createFightWatch();
    const shooting = {
      arrow: (_fromX: number, _fromY: number, toX: number, toY: number) => loose(sides, toX, toY),
      blast: () => {},
    };
    let last = -1;
    for (let tick = 0; tick < ticks; tick++) {
      for (let k = 0; k < 6; k++) {
        const time = (state.tick + k / 6) / TICKS_PER_SECOND;
        elapsed = last < 0 ? 0 : time - last;
        last = time;
        frames += 1;
        apart.begin(time);
        const fallen = watch.update(state);
        armies.update(state, k / 6, fallen.armies, fallen.sparedArmies, () => {}, shooting);
        defenders.update(state, k / 6, fallen.settlements, fallen.sparedSettlements, () => {}, () => null);
      }
      if (!each(sides, paces, seen)) return;
      paces.clear();
      armies.capture(state);
      step(state, []);
    }
  }

  it('twenty of the player against thirty raiders: fair at every tick, nobody above a brisk walk, and nobody paired when it is over', () => {
    const state = createGame(123, { raiders: 30 });
    const army = state.armies.find((one) => one.owner === PLAYER)!;
    const foe = state.armies.find((one) => one.owner === RAIDERS)!;
    step(state, [{ type: 'attack', army: army.id, target: foe.id, posture: Posture.Aggressive }]);
    let fought = 0;
    let after = 0;
    play(state, 1500, (sides, paces) => {
      const mine = sides.get(sideOfArmy(army.id))!;
      const theirs = sides.get(sideOfArmy(foe.id));
      if (state.battles.length > 0 && theirs) {
        fought += 1;
        expectFair(mine.crowd, lineOf(mine.crowd, mine.archersFrom), theirs.crowd, lineOf(theirs.crowd, theirs.archersFrom), `tick ${state.tick}`);
        // Once they are at it, nobody is drawn going faster than a brisk walk and the little more of one who is making up ground.
        if (fought > 1) {
          for (const [who, pace] of paces) {
            if (Math.floor(who / 1e12) === WHO.soldier) expect(pace, `tick ${state.tick}`).toBeLessThan(CHARGE * (1 + HURRY) + 0.02);
          }
        }
        return true;
      }
      if (fought === 0) return true;
      // It is over: within a few seconds nobody has a man any more.
      after += 1;
      if (after < 30) return true;
      for (const side of sides.values()) for (let n = 0; n < side.crowd.shown; n++) expect(side.crowd.foes[n]).toBe(-1);
      return false;
    });
    // The fight was fought, and the player's twenty lost it.
    expect(fought).toBeGreaterThan(50);
    expect(after).toBe(30);
    expect(army.soldiers).toBeLessThan(20);
  });

  it('an army against the people of a village: fair at every tick, with the people who run in from their fields', () => {
    const state = createGame(123);
    const army = state.armies.find((one) => one.owner === PLAYER)!;
    // The nearest place that is not the player's and has people to take up arms.
    const place = state.settlements
      .filter((one) => one.owner !== PLAYER && one.population >= 10)
      .sort((a, b) => Math.hypot(a.x - army.x / 100, a.y - army.y / 100) - Math.hypot(b.x - army.x / 100, b.y - army.y / 100))[0]!;
    step(state, [{ type: 'order', army: army.id, order: 'attack', settlement: place.id, posture: Posture.Aggressive }]);
    let fought = 0;
    let both = 0;
    play(state, 6000, (sides) => {
      if (state.battles.length === 0) return fought === 0;
      fought += 1;
      const mine = sides.get(sideOfArmy(army.id))!;
      const theirs = sides.get(sideOfPlace(place.id));
      if (!theirs || theirs.crowd.shown === 0 || mine.crowd.shown === 0) return true;
      both += 1;
      expectFair(mine.crowd, lineOf(mine.crowd, mine.archersFrom), theirs.crowd, lineOf(theirs.crowd, theirs.archersFrom), `tick ${state.tick}`);
      return true;
    });
    expect(fought).toBeGreaterThan(10);
    expect(both).toBeGreaterThan(10);
  });

  it('archers aim every arrow at one of the people of the village, now this one and now that', () => {
    const state = createGame(123, { kit: { bows: 12 } });
    const army = state.armies.find((one) => one.owner === PLAYER)!;
    const place = state.settlements
      .filter((one) => one.owner !== PLAYER && one.population >= 10)
      .sort((a, b) => Math.hypot(a.x - army.x / 100, a.y - army.y / 100) - Math.hypot(b.x - army.x / 100, b.y - army.y / 100))[0]!;
    step(state, [{ type: 'order', army: army.id, order: 'attack', settlement: place.id, posture: Posture.Aggressive }]);
    const aimedAt = new Set<number>();
    const landed: { x: number; y: number }[] = [];
    let arrows = 0;
    play(
      state,
      6000,
      () => state.battles.length > 0 || arrows === 0,
      (sides, toX, toY) => {
        // Where the people of the place stood in the picture the archers aimed in: when none of
        // them is left in it, an arrow has nobody to be aimed at.
        const people = sides.get(sideOfPlace(place.id))?.crowd;
        if (!people || people.shown === 0) return;
        arrows += 1;
        landed.push({ x: toX, y: toY });
        let nearest = -1;
        let gap = Infinity;
        for (let n = 0; n < people.shown; n++) {
          const away = Math.hypot(people.drawn[n * 3]! - toX, people.drawn[n * 3 + 1]! - toY);
          if (away < gap) {
            gap = away;
            nearest = people.tags[n]!;
          }
        }
        expect(gap).toBeLessThan(0.081);
        aimedAt.add(nearest);
      },
    );
    // A fight with a village is short: a few seconds of shooting.
    expect(arrows).toBeGreaterThan(10);
    // Many of them were aimed at, and the arrows came down over the whole of the crowd, not at one spot.
    expect(aimedAt.size).toBeGreaterThan(arrows / 3);
    const middle = landed.reduce((sum, at) => ({ x: sum.x + at.x / landed.length, y: sum.y + at.y / landed.length }), { x: 0, y: 0 });
    const spread = Math.max(...landed.map((at) => Math.hypot(at.x - middle.x, at.y - middle.y)));
    expect(spread).toBeGreaterThan(0.6);
  });

  it('the people of a village that is spared go home each to his own door, and not all to the nearest house', () => {
    const state = createGame(123);
    const army = state.armies.find((one) => one.owner === PLAYER)!;
    const place = state.settlements
      .filter((one) => one.owner !== PLAYER && one.population >= 10)
      .sort((a, b) => Math.hypot(a.x - army.x / 100, a.y - army.y / 100) - Math.hypot(b.x - army.x / 100, b.y - army.y / 100))[0]!;
    // Without killing: whoever is struck down goes home, and so does everyone else when the place yields.
    step(state, [{ type: 'order', army: army.id, order: 'attack', settlement: place.id, posture: Posture.Passive }]);
    const { size } = state.world;
    const doors = place.houseTiles.slice(0, houseCount(place)).map((tile) => {
      const x = tile % size;
      const y = Math.floor(tile / size);
      const turn = houseTurn(x, y);
      return { x: x + 0.5 + Math.sin(turn) * DOORSTEP, y: y + 0.5 + Math.cos(turn) * DOORSTEP };
    });
    const lastOf = new Map<number, { x: number; y: number; frame: number }>();
    let fought = 0;
    let quiet = 0;
    play(state, 9000, (_sides, _paces, where) => {
      if (state.battles.length > 0) fought += 1;
      let walking = 0;
      for (const [who, at] of where) {
        if (Math.floor(who / 1e12) !== WHO.homeward) continue;
        const was = lastOf.get(who);
        if (!was || was.frame !== at.frame) walking += 1;
        lastOf.set(who, { ...at });
      }
      if (fought === 0 || state.battles.length > 0) return true;
      // The fight is over: until nobody has been seen on his way home for a while.
      quiet = walking > 0 ? 0 : quiet + 1;
      return quiet < 40;
    });
    expect(fought).toBeGreaterThan(10);
    expect(lastOf.size).toBeGreaterThan(5);
    const reached = new Set<number>();
    let atDoor = 0;
    for (const at of lastOf.values()) {
      const nearest = doors.reduce((best, door, which) => (Math.hypot(door.x - at.x, door.y - at.y) < Math.hypot(doors[best]!.x - at.x, doors[best]!.y - at.y) ? which : best), 0);
      if (Math.hypot(doors[nearest]!.x - at.x, doors[nearest]!.y - at.y) < 0.5) {
        atDoor += 1;
        reached.add(nearest);
      }
    }
    // Each was last seen before a door, all but the odd one who was shoved aside there.
    expect(atDoor).toBeGreaterThan(lastOf.size * 0.9);
    // And they went to as many houses as people of that number live in, not to one or two.
    expect(reached.size).toBeGreaterThanOrEqual(Math.min(doors.length, Math.ceil(lastOf.size / PEOPLE_PER_HOUSE)));
  });
});
