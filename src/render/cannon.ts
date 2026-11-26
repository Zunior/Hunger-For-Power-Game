import * as THREE from 'three';
import type { Spot } from './crowd';
import { eased, facingAlong, turnToward } from './figures';
import { housePainting } from './housepaint';
import { Painted, join, type HouseCell, type Patch, type Point } from './models';

/**
 * The cannon of an army: a gun of cast bronze on a carriage of oak, as they were built when
 * guns first took the field. The barrel has a ring wherever it grows thinner, a swell at the
 * muzzle and a knob behind the breech. It lies by its trunnions in two cheeks of oak that run
 * back and down into the trail; a wedge under the breech sets how high it points. The wheels
 * have ten spokes and iron tyres, and the rammer is carried along one cheek.
 *
 * Two of the army's soldiers serve it. On the march they walk at the end of its trail, a hand
 * on the bar through it, and take it along behind the last of the army like a cart, muzzle to
 * the rear. In a fight they run it out to a flank, onto open ground if there is any, swing it
 * round to bear, set the trail down and lay out their stores: a keg of powder, a pile of
 * balls, a bucket. Then one rams the charge home while the other stands by the breech, and
 * puts his match to it when the time has come. The gun runs back from its own shot and rolls
 * forward again. On the water it rides a raft of baulks at the end of a rope from the
 * captain's boat, and its men row with the rest.
 *
 * It points along +z, and stands with the middle of its axle over its origin.
 */

/** How many times as big as it is made here the cannon stands on the map: its men are measured against it. */
const SIZE = 1.15;
/** How big a wheel is, how far from the middle of the gun it runs, and how broad its rim is. */
const WHEEL = 0.115;
const WHEEL_OUT = 0.128;
const WHEEL_WIDE = 0.026;
const SPOKES = 10;
/** Where the barrel lies in the cheeks: how high its trunnions are, and how far before the axle. */
const TRUNNION_UP = 0.2;
const TRUNNION_FORWARD = 0.03;
/** How far it is from the trunnions to the muzzle, and how steeply the barrel points up, in radians. */
const CHASE = 0.3;
const LAID = 0.1;
/** How far behind the axle the bar is that the trail is taken by, how high it lies, and how high a hand carries it. */
const TRAIL = 0.42;
const BAR_UP = 0.045;
const HAND_UP = 0.15;
/** How far the gun tips about its axle when its men have the trail in their hands, in radians. */
const TIPPED =
  Math.atan2(WHEEL - BAR_UP, TRAIL) + Math.asin((HAND_UP / SIZE - WHEEL) / Math.hypot(TRAIL, WHEEL - BAR_UP));
/** Where on its raft the post stands that the rope is made fast to, and how high on it. */
const POST_BACK = -0.52;
const POST_UP = 0.06;
/** How many points the rope is drawn with, and how far it hangs down between its ends. */
const ROPE_POINTS = 7;
const ROPE_SAG = 0.07;

/** Where the muzzle is, from the spot the gun stands on, in tiles: what it fires starts from there. */
export const MUZZLE = {
  forward: (TRUNNION_FORWARD + Math.cos(LAID) * CHASE) * SIZE,
  up: (TRUNNION_UP + Math.sin(LAID) * CHASE) * SIZE,
} as const;

const BRONZE = 0xb8873a;
const BRIGHT = 0xd2a658;
const IRON = 0x2d2f33;
const BORE = 0x0f0c0a;
const STAVES = 0x8a6a42;
const SHOT = 0x3a3d42;
const WATER = 0x2f404b;

type Outline = readonly (readonly [z: number, y: number])[];

/** A four-cornered face, laid so that it is seen from the side `outward` points to. */
function turned(
  built: Painted,
  a: Point,
  b: Point,
  c: Point,
  d: Point,
  outward: Point,
  cell: HouseCell,
  part: Patch,
  shade: number,
): void {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const faces = (uy * vz - uz * vy) * outward[0] + (uz * vx - ux * vz) * outward[1] + (ux * vy - uy * vx) * outward[2];
  if (faces >= 0) built.face(a, b, c, d, cell, part, shade);
  else built.face(b, a, d, c, cell, part, shade);
}

/** A board of oak cut to an outline of four corners, standing along the gun: from `x0` across to `x1`. */
function board(built: Painted, outline: Outline, x0: number, x1: number, part: Patch, shade: number): void {
  const low = Math.min(x0, x1);
  const high = Math.max(x0, x1);
  const at = (x: number, n: number): Point => [x, outline[n]![1], outline[n]![0]];
  let middleZ = 0;
  let middleY = 0;
  for (const [z, y] of outline) {
    middleZ += z / outline.length;
    middleY += y / outline.length;
  }
  turned(built, at(high, 0), at(high, 1), at(high, 2), at(high, 3), [1, 0, 0], 'timber', part, shade);
  turned(built, at(low, 0), at(low, 1), at(low, 2), at(low, 3), [-1, 0, 0], 'timber', part, shade);
  // Its edges, all the way round: darker where they look down.
  const edge: Patch = [part[0], part[1], part[2], part[1] + 0.05];
  outline.forEach(([z, y], n) => {
    const next = (n + 1) % outline.length;
    const [nextZ, nextY] = outline[next]!;
    const outward: Point = [0, (y + nextY) / 2 - middleY, (z + nextZ) / 2 - middleZ];
    const lit = outward[1] >= 0 ? 0.92 : 0.7;
    turned(built, at(low, n), at(high, n), at(high, next), at(low, next), outward, 'timber', edge, shade * lit);
  });
}

/**
 * A ring of oak about the axle: from `inner` out to `outer`, from `x0` across to `x1`, with
 * `sides` flats to it. `rim` says what its outside wears.
 */
function ring(
  built: Painted,
  inner: number,
  outer: number,
  x0: number,
  x1: number,
  sides: number,
  shade: number,
  rim: readonly [HouseCell, Patch, number],
): void {
  const at = (x: number, far: number, turn: number): Point => [x, Math.cos(turn) * far, Math.sin(turn) * far];
  for (let n = 0; n < sides; n++) {
    const from = (n / sides) * Math.PI * 2;
    const to = ((n + 1) / sides) * Math.PI * 2;
    const middle = (from + to) / 2;
    const out: Point = [0, Math.cos(middle), Math.sin(middle)];
    const back: Point = [0, -out[1], -out[2]];
    // The grain runs round with the ring.
    const part: Patch = [n / sides, 0.3, (n + 1) / sides, 0.42];
    turned(built, at(x0, outer, from), at(x1, outer, from), at(x1, outer, to), at(x0, outer, to), out, rim[0], rim[1], rim[2]);
    turned(built, at(x0, inner, from), at(x1, inner, from), at(x1, inner, to), at(x0, inner, to), back, 'timber', part, shade * 0.6);
    turned(built, at(x1, inner, from), at(x1, inner, to), at(x1, outer, to), at(x1, outer, from), [1, 0, 0], 'timber', part, shade);
    turned(built, at(x0, inner, from), at(x0, inner, to), at(x0, outer, to), at(x0, outer, from), [-1, 0, 0], 'timber', part, shade);
  }
}

/** A wheel, with its middle at the origin and its axle along x: felloes under an iron tyre, a nave, and spokes. */
function wheel(): THREE.BufferGeometry {
  const built = new Painted();
  const half = WHEEL_WIDE / 2;
  // The stone of the houses' painting, darkened, stands for the iron of the tyre.
  ring(built, WHEEL - 0.028, WHEEL, -half, half, 16, 2.6, ['stone', [0, 0, 0.3, 0.1], 0.3]);
  // The nave the spokes are set in, with the hole the axle goes through.
  ring(built, 0.009, 0.03, -0.024, 0.024, 8, 1.8, ['timber', [0, 0.6, 1, 0.7], 1.5]);
  for (let n = 0; n < SPOKES; n++) {
    const turn = ((n + 0.5) / SPOKES) * Math.PI * 2;
    const up = Math.cos(turn);
    const along = Math.sin(turn);
    const grain = 0.1 + (n % 3) * 0.2;
    built.beam(
      [0, up * 0.027, along * 0.027],
      [0, up * (WHEEL - 0.026), along * (WHEEL - 0.026)],
      0.015,
      0.014,
      'timber',
      [0, grain, 0.6, grain + 0.06],
      2.5,
    );
  }
  return built.build();
}

/** All of the carriage that is of oak, but for the wheels. */
function carriage(): THREE.BufferGeometry {
  const built = new Painted();
  for (const side of [-1, 1]) {
    // A cheek: the bracket the barrel lies in, and the trail it runs back and down into.
    board(built, [[-0.07, 0.1], [0.1, 0.105], [0.09, 0.205], [-0.07, 0.205]], side * 0.046, side * 0.068, [0, 0, 0.45, 0.25], 2.9);
    board(built, [[-TRAIL - 0.02, 0], [-0.07, 0.1], [-0.07, 0.205], [-TRAIL, 0.058]], side * 0.046, side * 0.068, [0, 0.4, 1, 0.6], 2.7);
  }
  // The axle-tree, from wheel to wheel under the cheeks.
  built.beam([-0.152, WHEEL, 0], [0.152, WHEEL, 0], 0.036, 0.036, 'timber', [0, 0.7, 0.8, 0.78], 1.7);
  // What holds the cheeks apart: a transom under the barrel, the bed under the breech with
  // the wedge on it, and a transom in the trail.
  built.beam([-0.046, 0.126, 0.072], [0.046, 0.126, 0.072], 0.05, 0.03, 'timber', [0, 0.8, 0.3, 0.9], 1.9);
  built.beam([-0.046, 0.118, -0.1], [0.046, 0.118, -0.1], 0.03, 0.1, 'timber', [0.3, 0.8, 0.6, 0.9], 1.9);
  built.block([-0.026, 0.133, -0.155], [0.026, 0.147, -0.075], 'timber', [0.6, 0.8, 0.9, 0.9], 2.7);
  built.beam([-0.046, 0.06, -0.33], [0.046, 0.06, -0.33], 0.04, 0.05, 'timber', [0, 0.9, 0.3, 1], 1.9);
  // The bar through the end of the trail, which it is taken by.
  built.beam([-0.145, BAR_UP, -TRAIL], [0.145, BAR_UP, -TRAIL], 0.017, 0.017, 'timber', [0, 0.2, 1, 0.24], 2.9);
  // The rammer, carried along one cheek: a pole of ash with a head to it.
  built.beam([0.083, 0.098, -0.29], [0.083, 0.188, 0.15], 0.011, 0.011, 'timber', [0, 0.3, 1, 0.33], 3.4);
  built.beam([0.083, 0.188, 0.15], [0.083, 0.196, 0.19], 0.027, 0.025, 'timber', [0, 0.5, 0.2, 0.6], 2.1);
  return built.build();
}

/** All that is of metal: the barrel, of bronze, and the iron that holds it and the wheels. */
function metal(): THREE.BufferGeometry {
  /** Lays a shape that was made standing on its breech, the trunnions at the origin, into the cheeks. */
  const laid = (shape: THREE.BufferGeometry): THREE.BufferGeometry =>
    shape.rotateX(Math.PI / 2).rotateX(-LAID).translate(0, TRUNNION_UP, TRUNNION_FORWARD);
  /** Something round, turned from its outline: how thick it is at each place along it. */
  const lathe = (outline: readonly (readonly [far: number, along: number])[]): THREE.BufferGeometry =>
    new THREE.LatheGeometry(outline.map(([far, along]) => new THREE.Vector2(far, along)), 12);
  const band = (far: number, from: number, to: number): THREE.BufferGeometry =>
    new THREE.CylinderGeometry(far, far, to - from, 12).translate(0, (from + to) / 2, 0);

  const parts: { geometry: THREE.BufferGeometry; shade: number }[] = [
    {
      // From the knob behind the breech to the lip of the muzzle.
      geometry: laid(
        lathe([
          [0, -0.205],
          [0.016, -0.2],
          [0.021, -0.188],
          [0.016, -0.176],
          [0.012, -0.168],
          [0.034, -0.16],
          [0.048, -0.15],
          [0.046, -0.02],
          [0.041, -0.015],
          [0.037, 0.11],
          [0.034, 0.115],
          [0.029, 0.25],
          [0.039, 0.275],
          [0.041, 0.292],
          [0.036, CHASE],
          [0.021, CHASE],
        ]),
      ),
      shade: BRONZE,
    },
    // The bore, as far down as can be seen into it.
    { geometry: laid(lathe([[0.021, CHASE], [0.021, CHASE - 0.045], [0, CHASE - 0.045]])), shade: BORE },
    // The rings: at the breech, where the barrel grows thinner, and behind the muzzle.
    { geometry: laid(band(0.053, -0.153, -0.141)), shade: BRIGHT },
    { geometry: laid(band(0.05, -0.022, -0.01)), shade: BRIGHT },
    { geometry: laid(band(0.041, 0.106, 0.117)), shade: BRIGHT },
    { geometry: laid(band(0.0335, 0.236, 0.244)), shade: BRIGHT },
    // The trunnions, and the vent on top of the breech.
    { geometry: laid(new THREE.CylinderGeometry(0.015, 0.015, 0.15, 8).rotateZ(Math.PI / 2)), shade: BRONZE },
    { geometry: laid(new THREE.BoxGeometry(0.012, 0.012, 0.006).translate(0, -0.118, -0.049)), shade: BORE },
    // The ring at the end of the trail.
    { geometry: new THREE.TorusGeometry(0.02, 0.006, 4, 8).rotateX(Math.PI / 2).translate(0, 0.02, -TRAIL - 0.045), shade: IRON },
  ];
  for (const side of [-1, 1]) {
    parts.push(
      // The strap over each trunnion, and the pin that keeps each wheel on.
      { geometry: new THREE.BoxGeometry(0.026, 0.007, 0.062).translate(side * 0.057, TRUNNION_UP + 0.0185, TRUNNION_FORWARD), shade: IRON },
      { geometry: new THREE.CylinderGeometry(0.013, 0.013, 0.014, 6).rotateZ(Math.PI / 2).translate(side * 0.159, WHEEL, 0), shade: IRON },
    );
  }
  return join(parts);
}

/** The raft it crosses water on: baulks side by side, two more across them, chocks at the wheels, a post for the rope. */
function raft(): THREE.BufferGeometry {
  const built = new Painted();
  for (let n = 0; n < 7; n++) {
    const x = (n - 3) * 0.078;
    // No two baulks are quite of a length.
    const back = -0.54 - (n % 3) * 0.022;
    const front = 0.3 + ((n * 2) % 3) * 0.022;
    built.beam([x, -0.037, back], [x, -0.037, front], 0.074, 0.075, 'timber', [0, n * 0.13, 1, n * 0.13 + 0.1], 1.75 + (n % 2) * 0.3);
  }
  for (const z of [-0.48, 0.24]) {
    built.beam([-0.27, 0.013, z], [0.27, 0.013, z], 0.026, 0.045, 'timber', [0, 0.92, 1, 1], 2.4);
  }
  for (const side of [-1, 1]) {
    for (const z of [-0.105, 0.105]) {
      built.block([side * WHEEL_OUT - 0.022, 0, z - 0.016], [side * WHEEL_OUT + 0.022, 0.03, z + 0.016], 'timber', [0, 0, 0.2, 0.2], 2.6);
    }
  }
  built.beam([0, 0, POST_BACK], [0, POST_UP + 0.015, POST_BACK], 0.03, 0.03, 'timber', [0, 0.5, 0.3, 0.6], 2.2);
  return built.build();
}

/** What its men lay out beside it in a fight: a keg of powder, a pile of balls, and a bucket of water. */
function stores(): THREE.BufferGeometry {
  const parts: { geometry: THREE.BufferGeometry; shade: number }[] = [];
  const kegX = 0.31;
  const kegZ = -0.13;
  parts.push(
    { geometry: new THREE.CylinderGeometry(0.047, 0.039, 0.058, 9).translate(kegX, 0.029, kegZ), shade: STAVES },
    { geometry: new THREE.CylinderGeometry(0.039, 0.047, 0.058, 9).translate(kegX, 0.087, kegZ), shade: STAVES },
    { geometry: new THREE.CylinderGeometry(0.0435, 0.0435, 0.009, 9).translate(kegX, 0.016, kegZ), shade: IRON },
    { geometry: new THREE.CylinderGeometry(0.0435, 0.0435, 0.009, 9).translate(kegX, 0.1, kegZ), shade: IRON },
  );
  // The balls: six on the ground, three on those, and one on top.
  const ball = 0.026;
  const step = ball * 2;
  const pile: readonly (readonly [x: number, layer: number, z: number])[] = [
    [-1, 0, 0],
    [0, 0, 0],
    [1, 0, 0],
    [-0.5, 0, 0.866],
    [0.5, 0, 0.866],
    [0, 0, 1.732],
    [-0.5, 1, 0.289],
    [0.5, 1, 0.289],
    [0, 1, 1.155],
    [0, 2, 0.577],
  ];
  for (const [x, layer, z] of pile) {
    parts.push({
      geometry: new THREE.IcosahedronGeometry(ball, 1).translate(0.26 + x * step, ball + layer * step * 0.8165, -0.38 + z * step),
      shade: SHOT,
    });
  }
  parts.push(
    { geometry: new THREE.CylinderGeometry(0.034, 0.027, 0.055, 8).translate(-0.24, 0.0275, 0.1), shade: STAVES },
    { geometry: new THREE.CylinderGeometry(0.03, 0.03, 0.004, 8).translate(-0.24, 0.0545, 0.1), shade: WATER },
  );
  return join(parts);
}

/** A cannon as it is put into the picture. */
export interface Cannon {
  group: THREE.Group;
  /**
   * Shows it as it is at a moment: how far its wheels have rolled forward since it was made, in
   * tiles; how far its trail is off the ground, from 0 lying to 1 in its men's hands; and how
   * far back it has run from its own shot.
   */
  show(rolled: number, lifted: number, recoiled: number): void;
  /** Lays its stores out beside it, or packs them away. */
  stores(out: boolean): void;
  /** Puts its raft under it, or takes it away. */
  raft(under: boolean): void;
  /**
   * Shows the rope it is towed by, from the post on its raft to a point given from where it
   * stands, in tiles: across it, up, and along it. With nothing given there is no rope.
   */
  tow(x?: number, y?: number, z?: number): void;
}

interface Shapes {
  carriage: THREE.BufferGeometry;
  metal: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
  raft: THREE.BufferGeometry;
  stores: THREE.BufferGeometry;
}
interface Looks {
  timber: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  plain: THREE.MeshStandardMaterial;
  rope: THREE.LineBasicMaterial;
}
/** Every cannon is of the same shapes, made when the first one is. */
let shapes: Shapes | null = null;
let looks: Looks | null = null;

export function createCannon(): Cannon {
  shapes ??= { carriage: carriage(), metal: metal(), wheel: wheel(), raft: raft(), stores: stores() };
  looks ??= {
    timber: new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1, vertexColors: true, map: housePainting() }),
    metal: new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.45, metalness: 0.4, vertexColors: true }),
    plain: new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9, vertexColors: true }),
    rope: new THREE.LineBasicMaterial({ color: 0xb9a57a }),
  };
  const group = new THREE.Group();
  group.scale.setScalar(SIZE);
  // Turned to where it points first, then tipped with the ground it stands on.
  group.rotation.order = 'YXZ';
  // What runs back from a shot: the gun. Its stores stay where they lie.
  const piece = new THREE.Group();
  // What tips about the axle when the trail is lifted: all of it but the wheels.
  const body = new THREE.Group();
  body.position.y = WHEEL;
  const timber = new THREE.Mesh(shapes.carriage, looks.timber);
  const bronze = new THREE.Mesh(shapes.metal, looks.metal);
  timber.position.y = bronze.position.y = -WHEEL;
  body.add(timber, bronze);
  const wheels = [-1, 1].map((side) => {
    const one = new THREE.Mesh(shapes!.wheel, looks!.timber);
    one.position.set(side * WHEEL_OUT, WHEEL, 0);
    return one;
  });
  piece.add(body, ...wheels);
  const under = new THREE.Mesh(shapes.raft, looks.timber);
  under.visible = false;
  const laidOut = new THREE.Mesh(shapes.stores, looks.plain);
  laidOut.visible = false;
  const ropeShape = new THREE.BufferGeometry();
  ropeShape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ROPE_POINTS * 3), 3));
  const rope = new THREE.Line(ropeShape, looks.rope);
  // Its far end moves every frame, so it is never skipped as off-screen.
  rope.frustumCulled = false;
  rope.visible = false;
  group.add(piece, under, laidOut, rope);

  return {
    group,
    show(rolled, lifted, recoiled) {
      piece.position.z = -recoiled / SIZE;
      body.rotation.x = lifted * TIPPED;
      const turn = (rolled - recoiled) / (WHEEL * SIZE);
      for (const one of wheels) one.rotation.x = turn;
    },
    stores(out) {
      laidOut.visible = out;
    },
    raft(on) {
      under.visible = on;
    },
    tow(x, y, z) {
      rope.visible = x !== undefined && y !== undefined && z !== undefined;
      if (x === undefined || y === undefined || z === undefined) return;
      const points = ropeShape.getAttribute('position') as THREE.BufferAttribute;
      for (let n = 0; n < ROPE_POINTS; n++) {
        const share = n / (ROPE_POINTS - 1);
        const sag = 4 * share * (1 - share) * ROPE_SAG;
        points.setXYZ(
          n,
          (x / SIZE) * share,
          POST_UP + (y / SIZE - POST_UP) * share - sag,
          POST_BACK + (z / SIZE - POST_BACK) * share,
        );
      }
      points.needsUpdate = true;
    },
  };
}

// --- how it is handled ------------------------------------------------------------------------

/**
 * On the march the middle of its axle follows this far behind the last of its captain's men; on
 * the water, at the end of its rope, this far behind the captain himself.
 */
const BEHIND = 0.3;
const TOW_AFLOAT = 1.25;
/** How quickly it comes round behind him when he turns, as a rate per second. */
const TOW_TURN = 6;
/**
 * In a fight it stands on the flank: this far out from the men at its captain's side, and this
 * far before him. Where neither flank has ground for it, it stands among the men, this far
 * from him.
 */
const FLANK = 0.3;
const AHEAD = 0.08;
const AMONG = 0.5;
/** It is run up to there at this pace, in tiles a second, and swung round at this many radians a second. */
const RUN_UP = 0.75;
const SWING = 2.4;
/** Further than this from where it should stand, it is simply there: a game that is looked at only now. */
const FAR_OFF = 3;
/** How quickly the trail comes up into its men's hands, and how quickly it is set down, as rates per second. */
const LIFT_RATE = 9;
const LOWER_RATE = 6;
/** With its trail this far up or further, its men are at the trail and not at their posts. */
const IN_HAND = 0.25;
/**
 * A shot throws it back this far, in this many seconds. It stands there until its men have
 * hold of it, and is back where it stood this long after the shot.
 */
const RECOIL = 0.15;
const KICK = 0.12;
const RUN_BACK_FROM = 0.9;
const RUN_BACK_BY = 2;
/** Between these moments of a round, in seconds from its start, the charge is rammed home. */
const RAM_FROM = 2.1;
const RAM_TO = 3.7;
/** How high the rammer's arm is as he rams, how far it goes either way, and how fast, in radians a second. */
const RAM_ARM = 1;
const RAM_SWING = 0.45;
const RAM_RATE = 9;
/** How high the arm with the match goes to the vent, and for how long before the shot it is on its way. */
const TOUCH = 1.3;
const TOUCH_FOR = 0.7;
/** How far forward a man holds the arm he has on the bar of the trail. */
const HOLD = 0.45;
/** How fast a man of the crew goes from one post to another, in tiles a second. */
const CREW_PACE = 1.1;
/** A man moving slower than this is standing; at `FULL_STRIDE` he is at a full stride. */
const STANDING = 0.08;
const FULL_STRIDE = 0.9;
const MOST_STRIDE = 1.3;
/** How high its raft carries it over the water, and how far the swell lifts and lowers that. */
const RAFT_RIDES = 0.03;
const SWELL = 0.006;

/** One of the men who serve a gun: where he is, in tiles from the corner of the map, and how he holds himself. */
export interface Gunner {
  x: number;
  y: number;
  /** Which way he faces, how fully he strides, and the arm he lifts: as `Batch.add` wants them. */
  facing: number;
  stride: number;
  arm: number;
  /** Where his post was when he was last moved: `NaN` for a man who has not been moved yet. */
  postX: number;
  postY: number;
}

/** A man for a gun's crew, who starts from where he stands. */
export function createGunner(x: number, y: number, facing = 0): Gunner {
  return { x, y, facing, stride: 0, arm: 0, postX: NaN, postY: NaN };
}

/** A cannon on the map, and what it and its men are doing. */
export interface Gun {
  cannon: Cannon;
  /** Where the middle of its axle stands, in tiles from the corner of the map, and which way its muzzle points. */
  x: number;
  y: number;
  facing: number;
  /** How far its wheels have rolled, how far up its trail is, and how far back it stands from its shot. */
  rolled: number;
  lifted: number;
  recoiled: number;
  /** When it last fired, in seconds of game time. Whoever has it fire sets this. */
  firedAt: number;
  /** On which side of its captain it is brought into action, 1 or -1; 0 while it has no enemy. And how far out. */
  side: number;
  flank: number;
  /** Its trail is down and it bears on the enemy: its men are at their posts and their stores laid out. */
  inAction: boolean;
  /** It is on the water. */
  afloat: boolean;
  /** Its men: the first stands by the breech in a fight, the second loads. Whoever owns the gun says who they are. */
  crew: Gunner[];
}

/**
 * A gun behind a captain who stands at a spot of the map and faces a way, with his men
 * around him as far as `room` tiles.
 */
export function createGun(leadX: number, leadY: number, leadFacing: number, room: number): Gun {
  return {
    cannon: createCannon(),
    x: leadX - Math.sin(leadFacing) * (room + BEHIND),
    y: leadY - Math.cos(leadFacing) * (room + BEHIND),
    facing: leadFacing + Math.PI,
    rolled: 0,
    lifted: 0,
    recoiled: 0,
    firedAt: -Infinity,
    side: 0,
    flank: 0,
    inAction: false,
    afloat: false,
    crew: [],
  };
}

/** What a gun is told for a frame. */
export interface GunTold {
  /** The moment, in seconds of game time, and how many have passed since it was last moved. */
  time: number;
  elapsed: number;
  /** Where its captain is, in tiles from the corner of the map, and how far around him his men stand. */
  leadX: number;
  leadY: number;
  room: number;
  /** Where the enemy is, while there is a fight. */
  foe: Spot | null;
  /**
   * How good a spot of the map is for it to stand on in a fight: 0 for none at all, 1 among
   * trees, 2 in the open. Without this, everywhere is open.
   */
  ground?: (x: number, y: number) => number;
  /** It is on the water just now. */
  afloat: boolean;
  /**
   * While it is being fired: how long ago, in seconds, it last fired or the fight began. Null
   * while it is silent.
   */
  loading: number | null;
  /** How long it is from one shot to the next, in seconds. */
  round: number;
}

/** How far back a shot has thrown it, as a share, so long after: back at once, forward again by and by. */
function thrown(age: number): number {
  if (age < 0 || age >= RUN_BACK_BY) return 0;
  if (age < KICK) return 1 - (1 - age / KICK) ** 2;
  if (age < RUN_BACK_FROM) return 1;
  const back = (age - RUN_BACK_FROM) / (RUN_BACK_BY - RUN_BACK_FROM);
  return 1 - back * back * (3 - 2 * back);
}

/**
 * Moves a gun and its men by one frame: after its captain on the march, into action beside
 * him in a fight, and through the loading and firing of a round.
 */
export function moveGun(gun: Gun, told: GunTold): void {
  const { time, elapsed, leadX, leadY, foe, afloat } = told;
  const wasX = gun.x;
  const wasY = gun.y;
  gun.afloat = afloat;
  /** Its men have it by the trail: they are moving it or turning it. */
  let handled = false;
  if (foe) {
    const reach = Math.hypot(foe.x - leadX, foe.y - leadY);
    const towardX = reach > 0.01 ? (foe.x - leadX) / reach : Math.sin(gun.facing);
    const towardY = reach > 0.01 ? (foe.y - leadY) / reach : Math.cos(gun.facing);
    // It goes into action on a flank, the one it is nearer to unless the other has the better
    // ground, and stays where it was put for as long as the fight lasts.
    if (gun.side === 0) {
      const near = (gun.y - leadY) * towardX - (gun.x - leadX) * towardY >= 0 ? 1 : -1;
      const out = told.room + FLANK;
      const worth = (side: number): number =>
        told.ground
          ? told.ground(leadX + towardX * AHEAD - towardY * side * out, leadY + towardY * AHEAD + towardX * side * out)
          : 2;
      // It wants open ground: the other flank, if that is the better one.
      const here = worth(near);
      const there = worth(-near);
      gun.side = there > here ? -near : near;
      gun.flank = Math.max(here, there) > 0 ? out : AMONG;
    }
    if (!afloat) {
      const postX = leadX + towardX * AHEAD - towardY * gun.side * gun.flank;
      const postY = leadY + towardY * AHEAD + towardX * gun.side * gun.flank;
      const gap = Math.hypot(postX - gun.x, postY - gun.y);
      if (gap > FAR_OFF) {
        gun.x = postX;
        gun.y = postY;
      } else if (gap > 0.002) {
        const step = Math.min(gap, RUN_UP * elapsed);
        gun.x += ((postX - gun.x) / gap) * step;
        gun.y += ((postY - gun.y) / gap) * step;
        handled = gap > 0.03;
      }
    }
    const off = turnToward(0, facingAlong(foe.x - gun.x, foe.y - gun.y) - gun.facing, 1);
    gun.facing += Math.sign(off) * Math.min(Math.abs(off), SWING * elapsed);
    if (Math.abs(off) > 0.05) handled = true;
  } else {
    gun.side = 0;
    // It follows its captain as a cart follows whoever draws it, and points away from him.
    const tow = afloat ? TOW_AFLOAT : told.room + BEHIND;
    const dx = gun.x - leadX;
    const dy = gun.y - leadY;
    const gap = Math.hypot(dx, dy);
    if (gap > tow) {
      gun.x = leadX + (dx / gap) * tow;
      gun.y = leadY + (dy / gap) * tow;
      gun.facing = turnToward(gun.facing, facingAlong(dx, dy), eased(elapsed, TOW_TURN));
      handled = true;
    }
  }
  const aheadX = Math.sin(gun.facing);
  const aheadY = Math.cos(gun.facing);
  gun.rolled += (gun.x - wasX) * aheadX + (gun.y - wasY) * aheadY;
  const up = handled && !afloat ? 1 : 0;
  gun.lifted += (up - gun.lifted) * eased(elapsed, up ? LIFT_RATE : LOWER_RATE);
  gun.recoiled = RECOIL * thrown(time - gun.firedAt);

  // Its men: at the trail while it is moved, at their posts once it bears.
  const atTrail = foe === null || handled || gun.lifted > IN_HAND;
  gun.inAction = !atTrail && !afloat;
  const until = told.loading === null ? null : told.round - told.loading;
  gun.crew.forEach((man, n) => {
    const side = n === 0 ? -1 : 1;
    let along: number;
    let across: number;
    let face: number;
    let arm: number;
    if (atTrail) {
      // On the march he walks ahead of the bar, which is behind the gun, and pushes it before
      // him; into action he pushes it from the other side, toward the enemy.
      const forward = foe !== null;
      along = forward ? -TRAIL - 0.06 : -TRAIL + 0.06;
      across = side * 0.14;
      face = forward ? gun.facing : gun.facing + Math.PI;
      // The hand next to the trail is the one on the bar.
      arm = (forward ? 1 : -1) * side * HOLD * Math.min(1, gun.lifted * 2);
    } else if (n === 0) {
      // By the breech, his face to it: his match goes to the vent as the round is ready.
      along = -0.17;
      across = -0.23;
      face = gun.facing + Math.PI / 2;
      arm = until !== null && until < TOUCH_FOR ? TOUCH * (1 - until / TOUCH_FOR) : 0;
    } else if (told.loading !== null && told.loading >= RAM_FROM && told.loading < RAM_TO) {
      // At the muzzle, ramming the charge home.
      along = MUZZLE.forward / SIZE + 0.03;
      across = 0.14;
      face = gun.facing - Math.PI / 2;
      arm = RAM_ARM + RAM_SWING * Math.sin(time * RAM_RATE);
    } else {
      // Clear of the muzzle, his face to the enemy.
      along = 0.12;
      across = 0.27;
      face = gun.facing;
      arm = 0;
    }
    // Across the gun is to its left as it points. His post is measured on the gun as it is made.
    const postX = gun.x + (aheadX * along + aheadY * across) * SIZE;
    const postY = gun.y + (aheadY * along - aheadX * across) * SIZE;
    // A post that moves takes its man with it; to a new post he walks.
    const shift = Number.isNaN(man.postX) ? 0 : Math.hypot(postX - man.postX, postY - man.postY);
    man.postX = postX;
    man.postY = postY;
    if (elapsed <= 0) return;
    const gap = Math.hypot(postX - man.x, postY - man.y);
    const step = Math.min(gap, CREW_PACE * elapsed + shift);
    const onHisWay = gap - shift > 0.05;
    const goes = gap > 0.0005 ? facingAlong(postX - man.x, postY - man.y) : face;
    if (gap > 0.0005) {
      man.x += ((postX - man.x) / gap) * step;
      man.y += ((postY - man.y) / gap) * step;
    }
    const speed = step / elapsed;
    man.facing = turnToward(man.facing, onHisWay ? goes : face, eased(elapsed, 9));
    const stride = speed < STANDING ? 0 : Math.min(MOST_STRIDE, speed / FULL_STRIDE);
    man.stride += (stride - man.stride) * eased(elapsed, 10);
    man.arm += (arm - man.arm) * eased(elapsed, 14);
  });
}

/**
 * Puts a gun into the picture where it has come to. `fromX` and `fromY` say where on the map
 * the middle of the scene is, in tiles; `groundAt` how high the ground is at a spot of the
 * map. On land it stands on the ground as it finds it, and leans with a slope; on the water
 * it is on its raft, which rides the swell.
 */
export function showGun(
  gun: Gun,
  time: number,
  fromX: number,
  fromY: number,
  groundAt: (x: number, y: number) => number,
): void {
  const { cannon } = gun;
  const aheadX = Math.sin(gun.facing);
  const aheadY = Math.cos(gun.facing);
  if (gun.afloat) {
    cannon.group.position.set(gun.x - fromX, RAFT_RIDES + Math.sin(time * 1.7) * SWELL, gun.y - fromY);
    cannon.group.rotation.set(0, gun.facing, 0);
  } else {
    const wide = WHEEL_OUT * SIZE;
    const left = groundAt(gun.x + aheadY * wide, gun.y - aheadX * wide);
    const right = groundAt(gun.x - aheadY * wide, gun.y + aheadX * wide);
    const fore = groundAt(gun.x + aheadX * 0.2, gun.y + aheadY * 0.2);
    const aft = groundAt(gun.x - aheadX * 0.4, gun.y - aheadY * 0.4);
    cannon.group.position.set(gun.x - fromX, (left + right) / 2, gun.y - fromY);
    cannon.group.rotation.set(Math.atan2(aft - fore, 0.6), gun.facing, Math.atan2(left - right, wide * 2));
  }
  cannon.show(gun.rolled, gun.lifted, gun.recoiled);
  cannon.raft(gun.afloat);
  cannon.stores(gun.inAction);
}
