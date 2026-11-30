import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BALD,
  DIFFER,
  DYES,
  PLAIN,
  WEARS,
  bodyOf,
  dyeGap,
  heightOf,
  hipsAbove,
  runnerBody,
  soldierBody,
  villagerBody,
  wearing,
  worn,
  type Body,
} from '../src/render/bodies';
import { TRUNK_OVER_NECK, createBatch } from '../src/render/figures';
import { CAPTAIN_SIZE, CAP_KINDS, CARRIED, FIGURES, GARB, IN_USE, JOINTS, LIMB, TOOLS } from '../src/render/models';

/** So many people are looked at: a good many villages' worth. */
const MANY = 4000;
/** Two things somebody has on are at least this far apart in colour, as colours are counted from 0 to 255. */
const CLEAR = 34;

const fresh = (): Body => ({ ...PLAIN });

/** How far two lists of numbers go together: 1 when one rises just as the other does, 0 when not at all. */
function together(one: readonly number[], other: readonly number[]): number {
  const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
  const a = mean(one);
  const b = mean(other);
  let both = 0;
  let ones = 0;
  let others = 0;
  for (let n = 0; n < one.length; n++) {
    both += (one[n]! - a) * (other[n]! - b);
    ones += (one[n]! - a) ** 2;
    others += (other[n]! - b) ** 2;
  }
  return both / Math.sqrt(ones * others);
}

/** What a villager has on, piece by piece, and the colour of each as red, green and blue in one number. */
function dressOf(body: Readonly<Body>): {
  tunic: number;
  hose: number;
  shoes: number;
  hair: number;
  cap: number;
  capDye: number;
} {
  return {
    tunic: worn(body.wears, WEARS.tunic, 4),
    hose: worn(body.wears, WEARS.hose, 4),
    shoes: worn(body.wears, WEARS.shoes, 3),
    hair: worn(body.wears, WEARS.hair, 3),
    cap: worn(body.wears, WEARS.cap, 3),
    capDye: worn(body.wears, WEARS.capDye, 4),
  };
}

/** How strong a colour is, from 0 for a grey to 1 for the strongest there is, and how light its lightest part is. */
function strength(dye: number): { chroma: number; light: number } {
  const parts = [(dye >> 16) & 255, (dye >> 8) & 255, dye & 255];
  return { chroma: (Math.max(...parts) - Math.min(...parts)) / 255, light: Math.max(...parts) / 255 };
}

describe('how people are built', () => {
  it('everyone is within what people are: a little taller or shorter, a little longer or shorter in the limb', () => {
    for (let id = 0; id < MANY; id++) {
      for (const body of [villagerBody(id), soldierBody(7, id, fresh()), runnerBody(id, fresh())]) {
        expect(heightOf(body)).toBeGreaterThanOrEqual(1 - DIFFER.height - 1e-9);
        expect(heightOf(body)).toBeLessThanOrEqual(1 + DIFFER.height + 1e-9);
        expect(Math.abs(body.legs - 1)).toBeLessThanOrEqual(DIFFER.legs + 1e-9);
        expect(Math.abs(body.arms - 1)).toBeLessThanOrEqual(DIFFER.arms + 1e-9);
        expect(Math.abs(body.broad - 1)).toBeLessThanOrEqual(DIFFER.broad + 1e-9);
        expect(Math.abs(body.stout - 1)).toBeLessThanOrEqual(DIFFER.stout + 1e-9);
      }
    }
    // And what is allowed is no more than people differ by: nobody a head and a half taller than the next man.
    expect(DIFFER.height).toBeLessThanOrEqual(0.1);
    expect(DIFFER.legs).toBeLessThanOrEqual(0.1);
    expect(DIFFER.arms).toBeLessThanOrEqual(0.12);
    // Nor is the broadest half as broad again as the narrowest; in girth they differ more, as people do.
    expect(DIFFER.broad).toBeLessThanOrEqual(0.16);
    expect(DIFFER.stout).toBeLessThanOrEqual(0.28);
    expect(DIFFER.stout).toBeGreaterThan(DIFFER.broad);
  });

  it('they do differ: some are tall and some short, some broad and some slight, and most are near the middle', () => {
    for (const bodyFor of [villagerBody, (id: number) => soldierBody(3, id, fresh()), (id: number) => runnerBody(id, fresh())]) {
      const heights: number[] = [];
      const legs: number[] = [];
      const arms: number[] = [];
      const broad: number[] = [];
      const stout: number[] = [];
      for (let id = 0; id < MANY; id++) {
        const body = bodyFor(id);
        heights.push(heightOf(body));
        legs.push(body.legs);
        arms.push(body.arms);
        broad.push(body.broad);
        stout.push(body.stout);
      }
      for (const [values, most] of [
        [heights, DIFFER.height],
        [legs, DIFFER.legs],
        [arms, DIFFER.arms],
        [broad, DIFFER.broad],
        [stout, DIFFER.stout],
      ] as const) {
        expect(Math.max(...values)).toBeGreaterThan(1 + most * 0.75);
        expect(Math.min(...values)).toBeLessThan(1 - most * 0.75);
        const near = values.filter((value) => Math.abs(value - 1) < most / 2).length;
        expect(near).toBeGreaterThan(values.length * 0.6);
        const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
        expect(mean).toBeCloseTo(1, 2);
      }
    }
  });

  it('a build is a man’s own: it goes with nothing else of him, not his height, not his limbs, not his clothes', () => {
    for (const bodyFor of [villagerBody, (id: number) => soldierBody(3, id, fresh()), (id: number) => runnerBody(id, fresh())]) {
      const bodies = Array.from({ length: MANY }, (_, id) => ({ ...bodyFor(id) }));
      const broad = bodies.map((body) => body.broad);
      const stout = bodies.map((body) => body.stout);
      // A broad man is as often slight as stout.
      expect(Math.abs(together(broad, stout))).toBeLessThan(0.06);
      for (const build of [broad, stout]) {
        expect(Math.abs(together(build, bodies.map(heightOf)))).toBeLessThan(0.06);
        expect(Math.abs(together(build, bodies.map((body) => body.legs)))).toBeLessThan(0.06);
        expect(Math.abs(together(build, bodies.map((body) => body.arms)))).toBeLessThan(0.06);
        // Nor are the men in brown the broad ones: each thing he has on, taken by itself.
        for (const [from, bits] of [
          [WEARS.tunic, 4],
          [WEARS.hose, 4],
          [WEARS.shoes, 3],
          [WEARS.hair, 3],
          [WEARS.cap, 3],
        ] as const) {
          const has = bodies.map((body) => worn(body.wears, from, bits));
          if (new Set(has).size > 1) expect(Math.abs(together(build, has))).toBeLessThan(0.06);
        }
      }
    }
  });

  it('the men of one army are told apart by how they are built, for they have nothing else of their own on', () => {
    for (let army = 1; army <= 40; army++) {
      const men = Array.from({ length: 20 }, (_, nth) => soldierBody(army, nth, fresh()));
      for (const man of men) expect(man.wears).toBe(0);
      // No two of them are the same man over again.
      expect(new Set(men.map((man) => `${man.tall} ${man.legs} ${man.broad} ${man.stout}`)).size).toBe(men.length);
      // And it is to be seen: the stoutest of twenty is a fifth thicker through than the
      // slightest, the broadest a tenth broader than the narrowest, the tallest taller by
      // a twelfth.
      const most = (of: (man: Body) => number): number => Math.max(...men.map(of)) / Math.min(...men.map(of));
      expect(most((man) => man.stout), `army ${army}`).toBeGreaterThan(1.2);
      expect(most((man) => man.broad), `army ${army}`).toBeGreaterThan(1.1);
      expect(most(heightOf), `army ${army}`).toBeGreaterThan(1.08);
    }
  });

  it('a man made to measure is built as his model is, unless it is said how', () => {
    expect(bodyOf(1, 1, 1, 0)).toEqual(PLAIN);
    const made = bodyOf(1.05, 1, 1, 0, 1.1, 0.8);
    expect(made.broad).toBe(1.1);
    expect(made.stout).toBe(0.8);
    // How broad he is makes him no taller.
    expect(heightOf(made)).toBeCloseTo(1.05, 9);
  });

  it('somebody is the same every time he is looked at', () => {
    for (const id of [0, 1, 17, 4096, 123456]) {
      expect(villagerBody(id)).toEqual(villagerBody(id));
      expect(soldierBody(2, id, fresh())).toEqual(soldierBody(2, id, fresh()));
      expect(runnerBody(id, fresh())).toEqual(runnerBody(id, fresh()));
    }
    expect(villagerBody(5)).not.toEqual(villagerBody(6));
  });

  it('a man made to measure is as tall as he was asked for, whatever his legs', () => {
    for (const legs of [1 - DIFFER.legs, 1, 1 + DIFFER.legs]) {
      for (const height of [1 - DIFFER.height, 1, 1 + DIFFER.height]) {
        expect(heightOf(bodyOf(height, legs, 1, 0))).toBeCloseTo(height, 9);
      }
    }
    expect(heightOf(PLAIN)).toBe(1);
    expect(hipsAbove(PLAIN)).toBe(0);
    expect(hipsAbove(bodyOf(1, 1 + DIFFER.legs, 1, 0))).toBeGreaterThan(0);
  });
});

describe('what people have on', () => {
  it('no colour of clothes is bright, and none is light: dull, darker shades', () => {
    for (const dye of [...DYES.tunics, ...DYES.hose, ...DYES.shoes, ...DYES.caps]) {
      const { chroma, light } = strength(dye);
      expect(chroma, dye.toString(16)).toBeLessThanOrEqual(0.3);
      expect(light, dye.toString(16)).toBeLessThanOrEqual(0.56);
    }
    // Hair may be grey or white, but never a colour that hair has not.
    for (const dye of DYES.hair) expect(strength(dye).chroma, dye.toString(16)).toBeLessThanOrEqual(0.3);
  });

  it('a soldier is in uniform, and a messenger too, but for his hair', () => {
    for (let id = 0; id < 200; id++) {
      expect(soldierBody(4, id, fresh()).wears).toBe(0);
      const runner = dressOf(runnerBody(id, fresh()));
      expect(runner.tunic).toBe(0);
      expect(runner.hose).toBe(0);
      expect(runner.shoes).toBe(0);
      expect(runner.cap).toBe(0);
    }
  });

  it('a villager has a tunic of one colour, hose of another, shoes of a third, and a cap, if any, of a fourth', () => {
    let capsOverHair = 0;
    let capsClearOfHair = 0;
    for (let id = 0; id < MANY; id++) {
      const dress = dressOf(villagerBody(id));
      // None of it is a uniform's.
      expect(dress.tunic).toBeGreaterThan(0);
      expect(dress.hose).toBeGreaterThan(0);
      const tunic = DYES.tunics[dress.tunic - 1]!;
      const hose = DYES.hose[dress.hose - 1]!;
      const shoes = DYES.shoes[dress.shoes]!;
      expect(tunic).toBeDefined();
      expect(hose).toBeDefined();
      expect(shoes).toBeDefined();
      expect(dyeGap(tunic, hose), `villager ${id}`).toBeGreaterThanOrEqual(CLEAR);
      expect(dyeGap(hose, shoes), `villager ${id}`).toBeGreaterThanOrEqual(CLEAR);
      expect(dyeGap(tunic, shoes), `villager ${id}`).toBeGreaterThanOrEqual(CLEAR);
      if (dress.cap > 0) {
        const cap = DYES.caps[dress.capDye]!;
        expect(cap).toBeDefined();
        expect(dyeGap(cap, tunic), `villager ${id}`).toBeGreaterThanOrEqual(CLEAR);
        expect(new Set([tunic, hose, shoes, cap]).size).toBe(4);
        if (dress.hair !== BALD) {
          capsOverHair += 1;
          if (dyeGap(cap, DYES.hair[dress.hair]!) >= CLEAR) capsClearOfHair += 1;
        }
      }
    }
    // And a cap is seldom of the colour of the hair under it.
    expect(capsClearOfHair).toBeGreaterThan(capsOverHair * 0.9);
  });

  it('some are bald and some have a cap on, of every kind in use; and there is hair of every colour', () => {
    let bald = 0;
    let capped = 0;
    const kinds = new Map<number, number>();
    const hair = new Set<number>();
    const outfits = new Set<number>();
    for (let id = 0; id < MANY; id++) {
      const body = villagerBody(id);
      const dress = dressOf(body);
      outfits.add(body.wears);
      if (dress.hair === BALD) bald += 1;
      else hair.add(dress.hair);
      if (dress.cap > 0) {
        capped += 1;
        kinds.set(dress.cap, (kinds.get(dress.cap) ?? 0) + 1);
        expect(dress.cap).toBeLessThanOrEqual(CAP_KINDS.length);
        expect(IN_USE.caps as readonly string[]).toContain(CAP_KINDS[dress.cap - 1]);
      }
    }
    // About one in nine is bald, and not quite every other one has a cap.
    expect(bald / MANY).toBeGreaterThan(0.07);
    expect(bald / MANY).toBeLessThan(0.16);
    expect(capped / MANY).toBeGreaterThan(0.35);
    expect(capped / MANY).toBeLessThan(0.55);
    expect(kinds.size).toBe(new Set(IN_USE.caps).size);
    for (const count of kinds.values()) expect(count).toBeGreaterThan(MANY * 0.03);
    expect(hair.size).toBe(DYES.hair.length);
    // Hardly two of a village are dressed alike.
    expect(outfits.size).toBeGreaterThan(MANY * 0.5);
  });

  it('all of it fits in the one number a figure is drawn by', () => {
    expect(DYES.tunics.length).toBeLessThanOrEqual(15);
    expect(DYES.hose.length).toBeLessThanOrEqual(15);
    expect(DYES.shoes.length).toBeLessThanOrEqual(8);
    expect(DYES.hair.length).toBeLessThanOrEqual(BALD);
    expect(DYES.caps.length).toBeLessThanOrEqual(16);
    expect(CAP_KINDS.length).toBeLessThanOrEqual(7);
    const all = wearing(15, 15, 7, 7, 7, 15);
    // A number that big is still kept whole in the kind of number a graphics card is sent.
    expect(all).toBeLessThan(2 ** 24);
    expect(Math.fround(all)).toBe(all);
    expect(dressOf({ ...PLAIN, wears: wearing(3, 9, 5, 6, 4, 11) })).toEqual({ tunic: 3, hose: 9, shoes: 5, hair: 6, cap: 4, capDye: 11 });
    // Every kind of cap in use is one there is.
    for (const kind of IN_USE.caps) expect(CAP_KINDS).toContain(kind);
  });
});

/** The numbers every corner of a shape has for one of the things it says of itself. */
function said(shape: THREE.BufferGeometry, what: string): { count: number; at(corner: number, which: number): number } {
  const numbers = shape.getAttribute(what);
  expect(numbers, what).toBeDefined();
  return { count: numbers.count, at: (corner, which) => numbers.getComponent(corner, which) };
}

describe('the models people are drawn from', () => {
  it('every corner of a figure, and of what he carries, knows how high his hips are', () => {
    const shapes: [string, THREE.BufferGeometry, number][] = [];
    for (const [name, size] of [
      ['villager', 1],
      ['soldier', 1],
      ['runner', 0.87],
      ['captain', CAPTAIN_SIZE],
    ] as const) {
      const model = FIGURES[name]();
      shapes.push([`${name} clothes`, model.clothes, size], [`${name} rest`, model.rest, size]);
    }
    shapes.push(
      ['sword', CARRIED.sword(), 1],
      ['wooden sword', CARRIED.woodenSword(), 1],
      ['captain sword', CARRIED.sword(CAPTAIN_SIZE), CAPTAIN_SIZE],
      ['bow', CARRIED.bow(), 1],
      ['load', CARRIED.load(), 1],
    );
    for (const name of Object.keys(TOOLS)) shapes.push([name, TOOLS[name]!(), 1]);
    for (const [name, shape, size] of shapes) {
      const garb = said(shape, 'garb');
      expect(garb.count, name).toBe(shape.getAttribute('position').count);
      for (let corner = 0; corner < garb.count; corner++) {
        expect(garb.at(corner, 1), name).toBeCloseTo(JOINTS.hip * size, 6);
      }
    }
  });

  it('a villager has hair, and a cap of every kind; a soldier has neither, and is in tunic, hose and boots like him', () => {
    const partsOf = (shape: THREE.BufferGeometry): Set<number> => {
      const garb = said(shape, 'garb');
      const parts = new Set<number>();
      for (let corner = 0; corner < garb.count; corner++) parts.add(garb.at(corner, 0));
      return parts;
    };
    const villager = FIGURES.villager();
    const soldier = FIGURES.soldier();
    expect([...partsOf(villager.clothes)].sort()).toEqual([GARB.tunic, GARB.hose]);
    expect([...partsOf(soldier.clothes)].sort()).toEqual([GARB.tunic, GARB.hose]);
    const caps = CAP_KINDS.map((_, nth) => GARB.cap + nth);
    expect([...partsOf(villager.rest)].sort((a, b) => a - b)).toEqual([GARB.none, GARB.shoes, GARB.hair, ...caps]);
    expect([...partsOf(soldier.rest)].sort((a, b) => a - b)).toEqual([GARB.none, GARB.shoes]);
    expect([...partsOf(FIGURES.runner().rest)].sort((a, b) => a - b)).toEqual([GARB.none, GARB.shoes, GARB.hair]);
  });

  it('his trunk is what stands still up to his neck; what he bears on his shoulder is above it, and what he holds is his arm’s', () => {
    const kinds = (shape: THREE.BufferGeometry): { kind: number; y: number; part: number }[] => {
      const limb = said(shape, 'limb');
      const garb = said(shape, 'garb');
      const position = shape.getAttribute('position');
      return Array.from({ length: limb.count }, (_, corner) => ({
        kind: limb.at(corner, 1),
        y: position.getY(corner),
        part: garb.at(corner, 0),
      }));
    };
    for (const [name, size] of [
      ['villager', 1],
      ['soldier', 1],
      ['runner', 0.87],
      ['captain', CAPTAIN_SIZE],
    ] as const) {
      const model = FIGURES[name]();
      const top = (JOINTS.neck + TRUNK_OVER_NECK) * size;
      let trunk = 0;
      for (const corner of [...kinds(model.clothes), ...kinds(model.rest)]) {
        if (corner.kind !== LIMB.still) continue;
        trunk += 1;
        // His tunic and his belt, and nothing else: all of it is made broad or slight with him.
        expect(corner.y, name).toBeLessThan(top - 1e-4);
        expect([GARB.tunic, GARB.none], name).toContain(corner.part);
      }
      expect(trunk, name).toBeGreaterThan(0);
    }
    // A log on his shoulder is no part of him: it is the same log on a stout man and on a slight one.
    for (const corner of kinds(CARRIED.load())) {
      expect(corner.kind).toBe(LIMB.still);
      expect(corner.y).toBeGreaterThan(JOINTS.neck + TRUNK_OVER_NECK + 1e-4);
    }
    // Whatever is in a hand goes out and in with the hand, and is not made thicker.
    const held = [CARRIED.sword(), CARRIED.woodenSword(), CARRIED.bow(), ...Object.keys(TOOLS).map((name) => TOOLS[name]!())];
    for (const shape of held) {
      for (const corner of kinds(shape)) {
        expect(corner.kind).toBe(LIMB.arm);
        expect(corner.part).toBe(GARB.none);
      }
    }
  });

  it('a cap goes over the hair: nothing of the hair shows above it', () => {
    const { rest } = FIGURES.villager();
    const garb = said(rest, 'garb');
    const position = rest.getAttribute('position');
    let hairTop = -Infinity;
    const capTops = new Map<number, number>();
    for (let corner = 0; corner < garb.count; corner++) {
      const part = garb.at(corner, 0);
      const y = position.getY(corner);
      if (part === GARB.hair) hairTop = Math.max(hairTop, y);
      else if (part >= GARB.cap) capTops.set(part, Math.max(capTops.get(part) ?? -Infinity, y));
    }
    expect(capTops.size).toBe(CAP_KINDS.length);
    for (const top of capTops.values()) expect(top).toBeGreaterThan(hairTop + 0.01);
  });
});

describe('a batch of figures', () => {
  it('is told what each one shown is like, and takes him for his model where it is not', () => {
    const model = FIGURES.villager();
    const batch = createBatch([model.clothes, model.rest], 4);
    const kin = batch.meshes[0]!.geometry.getAttribute('kin');
    // Both pieces of him are told the same.
    expect(batch.meshes[1]!.geometry.getAttribute('kin')).toBe(kin);
    const told = (nth: number): number[] => [0, 1, 2, 3].map((which) => kin.getComponent(nth, which));
    // How each is built goes the same way, in two numbers of its own.
    const build = batch.meshes[0]!.geometry.getAttribute('build');
    expect(batch.meshes[1]!.geometry.getAttribute('build')).toBe(build);
    const built = (nth: number): number[] => [0, 1].map((which) => build.getComponent(nth, which));
    expect(told(0)).toEqual([0, 1, 1, 1]);
    expect(built(0)).toEqual([1, 1]);
    const one = villagerBody(11);
    const other = villagerBody(12);
    batch.clear();
    batch.add(0, 0, 0, 0, 0, 1, 0, null, one);
    batch.add(1, 0, 0, 0, 0, 2);
    batch.add(2, 0, 0, 0, 0, 3, 0, null, other);
    batch.done();
    expect(told(0)).toEqual([one.wears, Math.fround(one.tall), Math.fround(one.legs), Math.fround(one.arms)]);
    expect(built(0)).toEqual([Math.fround(one.broad), Math.fround(one.stout)]);
    expect(told(1)).toEqual([0, 1, 1, 1]);
    expect(built(1)).toEqual([1, 1]);
    expect(told(2)[0]).toBe(other.wears);
    expect(built(2)).toEqual([Math.fround(other.broad), Math.fround(other.stout)]);
    // The two are not built as the model is, or this would tell nothing.
    expect(built(0)).not.toEqual([1, 1]);
    expect(built(2)).not.toEqual([1, 1]);
    // When nobody differs any more, all of them are as the model is again: also those not shown now.
    batch.clear();
    batch.add(0, 0, 0, 0, 0, 1);
    batch.done();
    expect(told(0)).toEqual([0, 1, 1, 1]);
    expect(told(2)).toEqual([0, 1, 1, 1]);
    expect(built(0)).toEqual([1, 1]);
    expect(built(2)).toEqual([1, 1]);
  });

  it('gives whatever is carried, and says nothing of clothes or hips, corners that say nothing', () => {
    const boat = CARRIED.boat();
    expect(boat.getAttribute('garb')).toBeUndefined();
    createBatch([boat], 2);
    const garb = said(boat, 'garb');
    for (let corner = 0; corner < garb.count; corner++) {
      expect(garb.at(corner, 0)).toBe(0);
      expect(garb.at(corner, 1)).toBe(0);
    }
  });
});
