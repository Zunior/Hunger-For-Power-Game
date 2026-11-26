import * as THREE from 'three';
import { ALL_DYES, BALD, DYE_FROM, WEARS, type Body } from './bodies';
import { GARB, JOINTS } from './models';

/**
 * How figures move. A figure is drawn many times over from one model, each time at its own
 * spot, and for each it is said which way it faces, how fully it is striding, a number of its
 * own that keeps it out of step with the others, and how far it lifts an arm. From that, and
 * from the game's clock, every corner of the model is moved as it is drawn: the legs swing
 * about the hips and the arms about the shoulders when it walks; when it stands the legs are
 * still, the arms sway and now and then come up, and the head turns and nods. A man in a boat
 * sits with his legs out before him and rows with both arms, and the oars of his boat sweep
 * in time with them.
 *
 * It can be said for each, too, how he differs from his model (`bodies.ts`): how tall he is,
 * how long his legs and his arms are, how broad and how stout he is, and what he has on. The
 * corners are moved for that as well, and painted for it: whatever he carries is told the
 * same, and stays in his hand.
 *
 * It all runs by the game's clock: twice as fast when the game does, and not at all when the
 * game stands.
 *
 * Only those who are in the picture are drawn. Every corner of everyone drawn is worked out
 * anew for each frame, and once more for the shadows, so a whole island of people would cost
 * a good deal for nothing.
 */

/** How fast the legs go: this many radians of the walking wheel a second, two full strides. */
const STEP_RATE = Math.PI * 4;
/**
 * The clock starts over after this many seconds, so that it stays fine enough to step by. The
 * walking wheel has turned a whole number of times by then, and nobody misses a step.
 */
const CLOCK_SPAN = 3600;
/** How far a leg and an arm swing at a full stride, in radians either way. */
const LEG_SWING = 0.62;
const ARM_SWING = 0.5;
/** How far the arms sway when he stands, and how far one comes up when he gestures. */
const ARM_SWAY = 0.2;
const GESTURE = 1.15;
/** How far the head turns to either side when he stands, and how far it nods. */
const LOOK = 0.8;
const NOD = 0.17;
/** How much he rises at every step, in tiles. */
const BOB = 0.012;
/**
 * Rowing. The oars go this many radians of their round a second, a stroke in a second and a
 * quarter; an oar sweeps this far either way about its pin, and its blade comes this far out
 * of the water on the way forward, as a rise over its length. Over the clock's whole span
 * the oars make a whole number of strokes.
 */
const OAR_RATE = STEP_RATE / 2.5;
const OAR_SWEEP = 0.5;
const OAR_LIFT = 0.3;
/**
 * An arm lifted by this much and more is the arm of a man who sits and rows: what is over is
 * how far both his arms are out before him. Sitting, his legs are out before him by so much;
 * his arms reach this far at the middle of a stroke, and come and go this far either way.
 */
const SEATED = 10;
const SEAT_LEGS = 1.5;
const ROW_REACH = 0.88;
const ROW_PULL = 0.3;
/**
 * How far around its spot a figure counts as being there, in tiles: itself, what it carries,
 * and the shadow it throws into the picture from just outside it.
 */
const AROUND = 1.3;
/**
 * Every batch is given room for at least this many, however few it will ever show. The numbers
 * that go with each one shown are sent to the graphics card anew for every frame, and where
 * there was room for fewer than some five hundred, that held the picture up: measured on
 * 2026-11-26 on built-in graphics (Intel Iris Xe, Chrome), a batch with room for 96 captains
 * cost a third of all frames at the zoom where the trees stand in their leaves, and with
 * room for 512 or more it cost none. Room that is not used is not sent.
 */
const LEAST_ROOM = 1024;
/** The hose of a uniform are this much darker than its tunic. */
const HOSE_SHADE = 0.5;
/**
 * A man's build. His trunk is as broad and as thick through as he is, and his arms and legs
 * stand as far out as his shoulders and hips are broad; they are thicker or thinner by this
 * share of what his trunk is. His trunk ends at his neck, and a hair over, so that the upper
 * edge of his tunic is of it: whatever stands still above that is his head's, or is borne on
 * his shoulder, and is as it was made.
 */
const LIMB_GIRTH = 0.5;
export const TRUNK_OVER_NECK = 0.002;

const clock = { value: 0 };
/** The colours of what people have on, for every figure's painting alike. */
const dyes = { value: ALL_DYES };

/** Sets the moment all figures are drawn at, in seconds of game time. */
export function setFigureTime(seconds: number): void {
  clock.value = seconds % CLOCK_SPAN;
}

/**
 * The arm to give a man who sits in his boat and rows, at a moment of game time: `own` is the
 * number he shares with his boat, so that his hands keep time with its oars, and `effort` how
 * hard he rows, from 0 resting on his oars to 1. The boat itself is given `effort` for its arm.
 */
export function rowing(seconds: number, own: number, effort: number): number {
  return SEATED + ROW_REACH - ROW_PULL * Math.sin((seconds % CLOCK_SPAN) * OAR_RATE + own) * effort;
}

/** What is in the picture, once the eye has been set: nothing outside it is shown. */
const inView = new THREE.Frustum();
const seen = new THREE.Matrix4();
const around = new THREE.Sphere(new THREE.Vector3(), AROUND);
let bounded = false;

/**
 * Says where the eye is for the frame that is about to be put together. Call it before any
 * figure is shown. Until it has been called, everything is shown.
 */
export function setFigureView(camera: THREE.Camera): void {
  camera.updateMatrixWorld();
  inView.setFromProjectionMatrix(seen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  bounded = true;
}

const num = (value: number): string => value.toFixed(4);

const DECLARED = /* glsl */ `
attribute vec3 limb;
attribute vec2 garb;
attribute vec4 gait;
attribute vec4 kin;
attribute vec2 build;
uniform float figureTime;
#ifdef USE_COLOR
uniform vec3 figureDyes[${ALL_DYES.length}];
#endif
`;

/**
 * Moves one corner. `limb` says what it hangs from: x the height of the joint, y the kind of
 * limb (1 a leg, 2 an arm, 3 the head, 4 an oar), z the side. `gait` says what the figure does:
 * x the way it faces, y its stride from 0 standing to 1 and over, z its own number, w the arm it
 * lifts, in radians: the right one when above nought, the left when below, and both, sitting,
 * when it is ten and over. For an oar, x of `limb` is how far out from the middle its pin
 * stands, and w of `gait` how hard the boat is rowed.
 *
 * `kin` says what he is like (see `Body`): x what he has on, y how tall he is, z how long his
 * legs are and w his arms. `garb` says what the corner is part of: x what it is of his clothes
 * (see `GARB`), y how high the hips of its figure are. His legs are made longer or shorter
 * from the ground up, and all the rest of him goes up or down with his hips; his arms from
 * the shoulder; and then all of him is made as big as he is. Hair on a bald head, and every
 * cap but the one he has on, are drawn together into one point, and so not at all. Last, a
 * corner of his clothes is painted in the colour that is his.
 *
 * `build` says how he is built: x how broad he is, y how thick through. His trunk, his arms
 * and his legs are moved out from his middle or in toward it by the first, and what is in
 * his hand goes with the hand. His trunk is made deeper or flatter by the second, and his
 * sleeves and hose by a share of it; his boots, his hands and what he holds are not, and
 * nothing of his head is touched by either.
 */
const MOVED = /* glsl */ `
{
  float stride = gait.y;
  float still = 1.0 - min(stride, 1.0);
  float pace = figureTime * ${num(STEP_RATE)} + gait.z;
  float swing = sin(pace) * stride;
  float bend = 0.0;
  float seated = step(5.0, gait.w);
  float lift = gait.w - seated * ${num(SEATED)};
  int has = int(kin.x + 0.5);
  int part = int(garb.x + 0.5);
  float joint = limb.x;
  if ((part == ${GARB.hair} && ((has >> ${WEARS.hair}) & 7) == ${BALD})
    || (part >= ${GARB.cap} && part - ${GARB.cap - 1} != ((has >> ${WEARS.cap}) & 7))) {
    transformed = vec3(0.0, joint, 0.0);
  }
  // What stands still and no higher than his neck is his trunk: told before his legs lift it.
  bool trunk = limb.y < 0.5 && transformed.y < garb.y * ${num((JOINTS.neck + TRUNK_OVER_NECK) / JOINTS.hip)};
  if (limb.y < 3.5) {
    float raised = garb.y * (kin.z - 1.0);
    if (limb.y > 0.5 && limb.y < 1.5) {
      transformed.y *= kin.z;
      joint *= kin.z;
    } else {
      if (limb.y > 1.5 && limb.y < 2.5) {
        vec3 shoulder = vec3(limb.z * garb.y * ${num(JOINTS.across / JOINTS.hip)}, joint, 0.0);
        transformed = shoulder + (transformed - shoulder) * kin.w;
      }
      transformed.y += raised;
      joint += raised;
    }
  }
  if (trunk) {
    transformed.xz *= build;
  } else if (limb.y > 0.5 && limb.y < 2.5) {
    // A limb hangs straight down as it is made, so this is its thickness, whichever way it swings.
    transformed.x *= build.x;
    if (part == ${GARB.tunic} || part == ${GARB.hose}) transformed.z *= mix(1.0, build.y, ${num(LIMB_GIRTH)});
  }
  if (limb.y > 3.5) {
    // An oar sweeps about its pin: back through the water as he pulls, and forward again clear of it.
    float stroke = figureTime * ${num(OAR_RATE)} + gait.z;
    float pin = limb.z * limb.x;
    float outward = transformed.x - pin;
    float sweep = limb.z * sin(stroke) * gait.w * ${num(OAR_SWEEP)};
    transformed.y += outward * limb.z * max(0.0, -cos(stroke)) * gait.w * ${num(OAR_LIFT)};
    transformed.x = pin + outward * cos(sweep) + transformed.z * sin(sweep);
    transformed.z = transformed.z * cos(sweep) - outward * sin(sweep);
  } else if (limb.y > 2.5) {
    float look = still * ${num(LOOK)}
      * (0.6 * sin(figureTime * 0.52 + gait.z * 3.0) + 0.4 * sin(figureTime * 1.31 + gait.z));
    float lookC = cos(look);
    float lookS = sin(look);
    transformed.xz = vec2(transformed.x * lookC + transformed.z * lookS, transformed.z * lookC - transformed.x * lookS);
    bend = still * ${num(NOD)} * sin(figureTime * 0.83 + gait.z * 2.0);
  } else if (limb.y > 1.5) {
    float lifted = mix(max(0.0, -limb.z * lift), lift, seated);
    float free = (1.0 - min(1.0, lifted)) * (1.0 - seated);
    bend = -limb.z * swing * ${num(ARM_SWING)} * free
      + still * free * ${num(ARM_SWAY)} * sin(figureTime * (0.9 + 0.25 * limb.z) + gait.z * (3.0 + limb.z))
      - still * free * ${num(GESTURE)} * pow(max(0.0, sin(figureTime * 0.31 + gait.z * 5.0 + limb.z * 1.3)), 12.0)
      - lifted;
  } else if (limb.y > 0.5) {
    bend = mix(limb.z * swing * ${num(LEG_SWING)}, -${num(SEAT_LEGS)}, seated);
  }
  float bendC = cos(bend);
  float bendS = sin(bend);
  float above = transformed.y - joint;
  transformed.y = joint + above * bendC - transformed.z * bendS + abs(cos(pace)) * min(stride, 1.0) * ${num(BOB)};
  transformed.z = above * bendS + transformed.z * bendC;
  transformed *= kin.y;
  float faceC = cos(gait.x);
  float faceS = sin(gait.x);
  transformed.xz = vec2(transformed.x * faceC + transformed.z * faceS, transformed.z * faceC - transformed.x * faceS);
#ifdef USE_COLOR
  if (part > 0) {
    // Nought for his tunic or his hose is a uniform: the colour given with him, as it is painted.
    int dye = -1;
    if (part == ${GARB.tunic}) {
      dye = (has >> ${WEARS.tunic}) & 15;
      dye = dye > 0 ? dye + ${DYE_FROM.tunics - 1} : -1;
    } else if (part == ${GARB.hose}) {
      dye = (has >> ${WEARS.hose}) & 15;
      if (dye == 0) vColor.rgb *= ${num(HOSE_SHADE)};
      dye = dye > 0 ? dye + ${DYE_FROM.hose - 1} : -1;
    } else if (part == ${GARB.shoes}) {
      dye = ${DYE_FROM.shoes} + ((has >> ${WEARS.shoes}) & 7);
    } else if (part == ${GARB.hair}) {
      dye = ${DYE_FROM.hair} + ((has >> ${WEARS.hair}) & 7);
    } else {
      dye = ${DYE_FROM.caps} + ((has >> ${WEARS.capDye}) & 15);
    }
    if (dye >= 0) vColor.rgb = figureDyes[min(dye, ${ALL_DYES.length - 1})] * color.rgb;
  }
#endif
}
`;

/** Makes whatever a material draws move as a figure does. */
function animate(material: THREE.Material): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.figureTime = clock;
    shader.uniforms.figureDyes = dyes;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${DECLARED}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${MOVED}`);
  };
}

/** How a figure is drawn: in its own painted shades, without shine unless it is asked for. */
function figureMaterial(look: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1, vertexColors: true, ...look });
  animate(material);
  return material;
}

/** What the shadows of all figures are drawn with: they walk as the figures do. */
let shade: THREE.MeshDepthMaterial | null = null;
function shadowMaterial(): THREE.MeshDepthMaterial {
  if (!shade) {
    shade = new THREE.MeshDepthMaterial();
    animate(shade);
  }
  return shade;
}

/** Many of one thing, each at its own spot and moving in its own way. */
export interface Batch {
  /** What to put in the picture: one mesh for every piece the thing is made of. */
  readonly meshes: readonly THREE.InstancedMesh[];
  /** How many are shown just now. */
  readonly count: number;
  /** Takes everything out, to show them anew. */
  clear(): void;
  /**
   * Shows one more: where, as a place in the scene; which way it faces, as a turn about the
   * upright from looking along +z; how fully it strides; a number of its own; the arm it
   * lifts, in radians, the right one when above nought and the left when below; the
   * colour of its first piece, for a batch that has one; and what he is like, his build
   * with the rest, where he is not just as his model is. Whatever he carries is given the
   * same, so that it stays in his hand. One that is out of the picture is left out. False
   * when the batch is full.
   */
  add(
    x: number,
    y: number,
    z: number,
    facing: number,
    stride: number,
    own: number,
    arm?: number,
    colour?: THREE.Color | null,
    body?: Readonly<Body>,
  ): boolean;
  /** Call when everything has been shown. */
  done(): void;
}

export interface BatchLook {
  /** The first piece is drawn in a colour given with each one shown. */
  tinted?: boolean;
  /** Anything that differs from the plain way of drawing a figure: a shine, say. */
  material?: THREE.MeshStandardMaterialParameters;
  /**
   * Everything is shown, in the picture or not: for a batch that is not put together anew
   * for every frame, and so cannot know what the picture will be.
   */
  everywhere?: boolean;
}

/**
 * Up to `most` of a thing made of `pieces`, which all move together: a person in his clothes
 * and the rest of him, or one of the things a person carries. Every piece must say, corner by
 * corner, which limb it moves with (`join` in models.ts does that). See `LEAST_ROOM` for why
 * a small batch is given more room than it asks for.
 */
export function createBatch(pieces: readonly THREE.BufferGeometry[], most: number, look: BatchLook = {}): Batch {
  const room = Math.max(most, LEAST_ROOM);
  const gaits = new Float32Array(room * 4);
  const gait = new THREE.InstancedBufferAttribute(gaits, 4);
  gait.setUsage(THREE.DynamicDrawUsage);
  // What each one shown is like: until it is said, just as the model is.
  const kins = new Float32Array(room * 4);
  for (let n = 0; n < room; n++) kins.set([0, 1, 1, 1], n * 4);
  const kin = new THREE.InstancedBufferAttribute(kins, 4);
  kin.setUsage(THREE.DynamicDrawUsage);
  // And how each is built: likewise as the model is.
  const builds = new Float32Array(room * 2).fill(1);
  const build = new THREE.InstancedBufferAttribute(builds, 2);
  build.setUsage(THREE.DynamicDrawUsage);
  const meshes = pieces.map((piece) => {
    if (!piece.getAttribute('limb')) throw new Error('A piece of a figure does not say which limbs it is made of.');
    piece.setAttribute('gait', gait);
    piece.setAttribute('kin', kin);
    piece.setAttribute('build', build);
    // Whatever is no part of anybody's clothes, and goes up and down with nobody's legs, need not say so.
    if (!piece.getAttribute('garb')) {
      piece.setAttribute('garb', new THREE.Float32BufferAttribute(new Float32Array(piece.getAttribute('position').count * 2), 2));
    }
    const mesh = new THREE.InstancedMesh(piece, figureMaterial(look.material), room);
    // Nothing is turned or resized by its placement: the fixed part of each is written once
    // here, and only the spot afterwards. The turning is done as the corners are drawn.
    const matrices = mesh.instanceMatrix.array;
    for (let n = 0; n < room; n++) {
      matrices[n * 16] = 1;
      matrices[n * 16 + 5] = 1;
      matrices[n * 16 + 10] = 1;
      matrices[n * 16 + 15] = 1;
    }
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    // They move every frame, so the batch is never skipped as off-screen.
    mesh.frustumCulled = false;
    mesh.customDepthMaterial = shadowMaterial();
    return mesh;
  });
  const first = meshes[0]!;
  if (look.tinted) {
    first.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(room * 3).fill(1), 3);
    first.instanceColor.setUsage(THREE.DynamicDrawUsage);
  }
  const spots = meshes.map((mesh) => mesh.instanceMatrix.array);
  const tints = first.instanceColor?.array ?? null;
  const everywhere = look.everywhere === true;
  let count = 0;
  /**
   * Whether anyone shown now is other than his model, and how many of those the graphics card
   * has been told of may still be. Where nobody ever is, a boat or a captain, what they are
   * like is never sent on: it stands as it was written first.
   */
  let varied = false;
  let sullied = 0;

  /** Sends on only what is in use of the numbers that go with each one shown. */
  const send = (numbers: THREE.BufferAttribute): void => {
    numbers.clearUpdateRanges();
    numbers.addUpdateRange(0, count * numbers.itemSize);
    numbers.needsUpdate = true;
  };

  return {
    meshes,
    get count() {
      return count;
    },
    clear() {
      count = 0;
      varied = false;
    },
    add(x, y, z, facing, stride, own, arm = 0, colour, body) {
      if (count === most) return false;
      if (bounded && !everywhere && !inView.intersectsSphere(around.set(around.center.set(x, y + 0.2, z), AROUND))) {
        return true;
      }
      const at = count * 16 + 12;
      for (const spot of spots) {
        spot[at] = x;
        spot[at + 1] = y;
        spot[at + 2] = z;
      }
      gaits[count * 4] = facing;
      gaits[count * 4 + 1] = stride;
      gaits[count * 4 + 2] = own;
      gaits[count * 4 + 3] = arm;
      if (body) {
        kins[count * 4] = body.wears;
        kins[count * 4 + 1] = body.tall;
        kins[count * 4 + 2] = body.legs;
        kins[count * 4 + 3] = body.arms;
        builds[count * 2] = body.broad;
        builds[count * 2 + 1] = body.stout;
        varied = true;
      } else {
        kins[count * 4] = 0;
        kins[count * 4 + 1] = 1;
        kins[count * 4 + 2] = 1;
        kins[count * 4 + 3] = 1;
        builds[count * 2] = 1;
        builds[count * 2 + 1] = 1;
      }
      if (tints && colour) {
        tints[count * 3] = colour.r;
        tints[count * 3 + 1] = colour.g;
        tints[count * 3 + 2] = colour.b;
      }
      count += 1;
      return true;
    },
    done() {
      for (const mesh of meshes) mesh.count = count;
      if (count === 0) return;
      for (const mesh of meshes) send(mesh.instanceMatrix);
      send(gait);
      if (varied) {
        send(kin);
        send(build);
        sullied = Math.max(sullied, count);
      } else if (sullied > 0) {
        // Nobody differs any more: all that was sent on is put back as it was, once.
        for (let n = count * 4; n < sullied * 4; n += 4) {
          kins[n] = 0;
          kins[n + 1] = kins[n + 2] = kins[n + 3] = 1;
        }
        builds.fill(1, count * 2, sullied * 2);
        for (const numbers of [kin, build]) {
          numbers.clearUpdateRanges();
          numbers.addUpdateRange(0, Math.max(count, sullied) * numbers.itemSize);
          numbers.needsUpdate = true;
        }
        sullied = 0;
      }
      if (first.instanceColor) send(first.instanceColor);
    },
  };
}

/** Which way a figure faces that goes this way across the map, in tiles: as `Batch.add` wants it. */
export function facingAlong(dx: number, dy: number): number {
  return Math.atan2(dx, dy);
}

/** A facing `share` of the way round from one to another, by the shorter way. */
export function turnToward(from: number, to: number, share: number): number {
  let gap = (to - from) % (Math.PI * 2);
  if (gap > Math.PI) gap -= Math.PI * 2;
  else if (gap < -Math.PI) gap += Math.PI * 2;
  return from + gap * share;
}

/** How far a number has eased toward another after `elapsed` seconds at a rate per second. */
export function eased(elapsed: number, rate: number): number {
  return 1 - Math.exp(-elapsed * rate);
}
