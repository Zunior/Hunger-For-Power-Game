import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from '../sim/world/world';
import type { Board } from './camera';
import { surfaceY } from './space';

/** What a captain's army is about, which shows in how he holds himself. */
export type Bearing = 'standing' | 'marching' | 'fighting' | 'hungry';

/** One captain as he is to be drawn standing at the map. */
export interface CaptainLook {
  /** Id of his army. */
  id: number;
  /** His leader's colour: the colour of his uniform. */
  colour: number;
  /** He is the leader himself, not one of his captains: he wears a circlet of gold. */
  lead: boolean;
  /** The stripes he has: so many bands around each sleeve. */
  stripes: number;
  bearing: Bearing;
  /** An order is on its way to him: he looks up from the map, at the player. */
  waiting: boolean;
  /** He is the one the player is giving orders to. */
  picked: boolean;
  /** He has been given a sword of steel: until then the one he strikes with is of wood. */
  steel: boolean;
  /** Where his army is, in tiles from the corner of the map: that is where he looks. */
  army: { x: number; y: number };
}

export interface CaptainsView {
  group: THREE.Group;
  /**
   * Stands these captains behind the far side of the board, the part of the map in the
   * picture, seen by a camera that stands at `eye`, and moves them by `dtSeconds`: they
   * breathe, look at the map where their army is, and hold themselves as their army is doing.
   * The first stands to the left, the next to the right, and so on. They are as big beside the
   * board whatever it holds: the board is their table.
   */
  update(looks: readonly CaptainLook[], board: Board, eye: THREE.Vector3, dtSeconds: number): void;
  /**
   * Puts two points of a captain into `crown` and `hips`, as points of the scene: the top of
   * his head, over which his name plate floats, and his hips. False when he is not there.
   */
  span(id: number, crown: THREE.Vector3, hips: THREE.Vector3): boolean;
  /** The captain a ray meets first, and how far along it, or null when it meets none. */
  hit(raycaster: THREE.Raycaster): { id: number; distance: number } | null;
}

/**
 * How tall a captain is from his feet to the crown of his head, in tiles, beside a board of
 * `FULL_MAP` tiles a side. The board is a table to him: he stands at it as a man stands over a
 * map, and it hides him from where its edge is beside him downward. Beside a board that holds
 * less of the map he is as much smaller: the table is a table whatever is drawn on it. (Since
 * 2026-11-30, when the board came to be seen square on, 54 tiles: as big beside a board that
 * reaches so far to its sides as the 76 he was beside a diamond that reached as far to its
 * corners, which the eye saw from about as far off.)
 */
const HEIGHT = 54;
const FULL_MAP = 128;
/** How far it is from the middle of such a board to each of its sides, in tiles. */
const FULL_REACH = FULL_MAP / 2;
/** How far outside the far edge of the map the middle of his body is: his belly is at the edge. */
const TABLE_GAP = 4.25;
/**
 * How far outside the left or right edge of the map the middle of his body is: a step back
 * from it, so that in the picture he stands beside the map, where none of it is behind him,
 * and the map is not hidden by him.
 */
const SIDE_GAP = 14;
/**
 * The captains stand with their hips as high as the highest ground along the sides of the
 * board where they stand, so that a hill there does not hide them; but no higher above the
 * middle of the board than this share of its reach, so that they stay in the picture. The
 * ground along each such side is looked at in so many places, for that and for the lowest of it.
 */
const MOST_RISE = 0.06;
const SIDE_LOOKS = 32;
/** Whoever does not find room at the edge any more stands this much further back. */
const SECOND_ROW = 21;
/**
 * A stripe is a band around each sleeve. The first few are on the upper arm, the next on the
 * forearm, and beyond that there is no room for more: measured down the arm from the shoulder
 * and from the elbow, in body heights.
 */
const STRIPES_PER_PART = 5;
const STRIPE_HEIGHT = 0.011;
const UPPER_STRIPES = { from: 0.035, step: 0.02, wide: 0.036, narrow: 0.031, long: 0.15 } as const;
const FORE_STRIPES = { from: 0.02, step: 0.018, wide: 0.03, narrow: 0.026, long: 0.13 } as const;
/** How far a band stands out from the sleeve it goes around. */
const STRIPE_PROUD = 0.0045;
/** How high the top of his headgear is above his hips, in body heights. */
const CROWN = 0.585;
/** How far below his hips the soles of his boots are, in body heights: the rest of his height. */
const FEET = 1 - CROWN;
/**
 * How far in front of the middle of his body the toes of his boots are, how far behind it his
 * heels, and how far to either side the outer edges of his boots, in body heights.
 */
const TOES = 0.09;
const HEELS = 0.045;
const BOOTS_OUT = 0.1;
/**
 * The board hides him from the line its edge makes in the picture downward, wherever that edge
 * is lowest in front of him: mostly the sea (since 2026-11-30, at the player's word; before, he
 * was cut off level at his hips, and where the edge before him was lower, he hung over nothing).
 * What of him reaches further over the edge than this, in body heights, is in front of it, over
 * the map: his sword as he strikes. His feet are kept this far below the line, and where the edge is so far
 * down that they would not be, he stands lower.
 */
const OVER_EDGE = 0.045;
const FEET_CLEAR = 0.03;
/**
 * The edge in front of him is looked at for this far to either side of the middle of his body,
 * in body heights, so far as the side goes: his cloak spreads nearly as wide. It is looked at
 * in so many places.
 */
const IN_FRONT = 0.3;
const FRONT_LOOKS = 12;
/** A side of the board a captain stands at: as the player looks at the map, the one to the left or the right, or the far one. */
type Side = 'left' | 'right' | 'far';
/**
 * Where they stand at the table: at its left and right sides, the first to the left, the next
 * to the right, and the next two nearer the player, far enough apart that in the picture none
 * stands in front of another; the next three behind the far side, to the left, to the right and
 * in the middle. Each at a share of the way from the middle of his side toward its far end, or
 * behind the far side toward its right end (since 2026-11-30, at the player's word, when the
 * board came to be seen square on: the sides use the room the picture has beside the board;
 * before, they stood around the two far sides of a diamond).
 */
const PLACES: readonly { side: Side; at: number }[] = [
  { side: 'left', at: 0.35 },
  { side: 'right', at: 0.35 },
  { side: 'left', at: -0.35 },
  { side: 'right', at: -0.35 },
  { side: 'far', at: -0.45 },
  { side: 'far', at: 0.45 },
  { side: 'far', at: 0 },
];
/** How far out from the middle of his body a captain reaches to either side, his arms and cloak with him, in body heights. */
const HALF_WIDE = 0.25;
/**
 * What the picture has to leave room for around the board, for a board that reaches one tile
 * from its middle to each side: how high above the board the crown of a captain is; how far
 * toward its far side from its middle the furthest of the first four stand, the plates over
 * their heads with them; how far toward its near side the nearest of them stand; and how far
 * out from its middle to the left and right they reach.
 */
export const CAPTAIN_ROOM = {
  crown: (CROWN * HEIGHT) / FULL_REACH,
  farthest: Math.max(...PLACES.slice(0, 4).map((place) => place.at)),
  nearest: -Math.min(...PLACES.slice(0, 4).map((place) => place.at)),
  aside: 1 + (SIDE_GAP + HALF_WIDE * HEIGHT) / FULL_REACH,
} as const;
/** How quickly he turns his head and changes how he holds himself, per second. */
const TURN = 5;
/** How far a head turns to either side, and how far it bows or lifts, in radians. */
const MOST_YAW = 0.95;
const MOST_BOW = 0.5;
const MOST_LIFT = 0.45;
/**
 * His arms hang at his sides, straight down however he leans, and swing a little while he
 * marches (since 2026-11-30, at the player's word; before, they reached a little forward, the
 * hands on the edge of the table, and then for a while hung a little out from his body with
 * the elbow a little bent). The shoulders are this far out from the middle of his body, in body
 * heights, so that an arm hanging straight clears his chest; the swing is the most of it, in
 * radians.
 */
const SHOULDER_OUT = 0.184;
const ARM_SWING = 0.14;
const SKIN = [0xd9b08c, 0xc99a74, 0xe2bd9c, 0xb98862] as const;
const HAIR = [0x3a2c20, 0x5a4026, 0x1f1b18, 0x77603d, 0x8a8478] as const;
/** The ribbons his medals hang from. */
const RIBBONS = [0x2a4f9a, 0x7a1f2b, 0x2f6b3a, 0xd8c25a] as const;
/**
 * The captains are hard men, and look it (since 2026-11-30, at the player's word; before, half
 * of them were clean-shaven and their brows rose in the middle as if they were worried). What
 * grows on a captain's face: a full beard, a goatee, a heavy moustache with ends that hang
 * past the mouth, or the stubble of days in the field; the leader wears a full beard.
 */
const FACE_HAIR = ['full', 'goatee', 'full', 'moustache', 'stubble', 'full'] as const;
/**
 * What war has left on a captain's face: a scar across an eye, one down a cheek, a patch over
 * an eye he lost, or nothing; the leader has a scar down his cheek.
 */
const MARKS = ['eye', 'cheek', 'patch', 'none', 'cheek', 'none'] as const;
/** The fur over his shoulders and of a fur cap: a captain's is dark, the leader's pale, spotted with black as ermine is. */
const FURS = [0x3a2a1e, 0x2b2622, 0x5a4632, 0x4a4844] as const;
const ERMINE = 0xe9e4d8;
/** The horns on a helmet, and the dark iron of that helmet. */
const HORN = 0xe3d6b8;
const IRON = 0x4a4e54;
/** A scar is paler and pinker than the skin around it: the skin is taken this far toward this colour. */
const SCAR = { toward: 0xc9796d, by: 0.7 } as const;
/** The pale wood of the sword every captain begins with, and how much longer and broader one of steel is. */
const WOODEN_BLADE = 0xc39b62;
const STEEL_BLADE = { long: 1.2, wide: 1.3 } as const;
/** The blade is made this long, in body heights, and hangs from the hand, this far down the forearm. */
const BLADE = { long: 0.3, from: 0.19 } as const;

interface Figure {
  id: number;
  root: THREE.Group;
  /** Everything from the hips up, which leans and sways. */
  body: THREE.Group;
  head: THREE.Group;
  /** The arm that hangs at his side until there is fighting, and its forearm. */
  swordArm: THREE.Group;
  swordElbow: THREE.Group;
  /** The sword in his hand, and the blade of it, which is of wood or of steel. */
  drawn: THREE.Group;
  blade: THREE.Mesh;
  /** The hilt of the sword in its scabbard at his hip: there while it is not in his hand. */
  sheathed: THREE.Group;
  /** What the blade is of: wood until he is given a sword of steel. */
  bladeSteel: THREE.MeshStandardMaterial;
  bladeWood: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  /** Both arms, each as its shoulder and its elbow, and what marks rank on them. */
  arms: { shoulder: THREE.Group; elbow: THREE.Group }[];
  metal: THREE.MeshStandardMaterial;
  /** The bands around his sleeves, and how many stripes they show. */
  bands: THREE.Mesh[];
  stripes: number;
  /**
   * Where the board hides him: what is on the inner side of neither plane is not drawn. They
   * are the line of sight over the edge of the board in front of him, and that edge itself,
   * upright.
   */
  cut: THREE.Plane[];
  /** The colour he wears when his army is well, and a faded one for when it starves. */
  bright: THREE.Color;
  faded: THREE.Color;
  /** Where he is in his breathing, his stride and so on, and how he holds himself now. */
  clock: number;
  yaw: number;
  bow: number;
  lean: number;
  placed: boolean;
  /** How tall he was made for the board as it was in the last frame: his scale is that, a little more when he is picked. */
  size: number;
}

/** A repeatable choice between a few things for one captain. */
function pick<T>(from: readonly T[], id: number, salt: number): T {
  return from[Math.abs(Math.imul(id + 1, 2654435761) ^ Math.imul(salt + 7, 40503)) % from.length]!;
}

/** What a part of a captain is made of: drawn where the board does not hide him, and nowhere else. */
function material(colour: THREE.ColorRepresentation, cut: THREE.Plane[], shine = 0, metallic = shine > 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: colour,
    roughness: 1 - shine,
    metalness: metallic ? 0.35 : 0,
    flatShading: true,
    clippingPlanes: cut,
    clipIntersection: true,
  });
}

type Triple = readonly [number, number, number];

/**
 * The parts of one piece of a captain that move together, gathered by what they are made of
 * and put together into one mesh for each: he is made of many small parts, and every mesh
 * takes a draw of its own.
 */
interface Kit {
  /** A part, put at a spot of the piece, turned and stretched as given. */
  add(shape: THREE.BufferGeometry, paint: THREE.Material, at: Triple, turn?: Triple, stretch?: Triple): void;
  /** Puts the piece together into `parent`. */
  into(parent: THREE.Object3D): void;
}

function createKit(): Kit {
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const placing = new THREE.Object3D();
  return {
    add(shape, paint, at, turn = [0, 0, 0], stretch = [1, 1, 1]) {
      placing.position.set(...at);
      placing.rotation.set(...turn);
      placing.scale.set(...stretch);
      placing.updateMatrix();
      const placed = (shape.index ? shape.toNonIndexed() : shape.clone()).applyMatrix4(placing.matrix);
      shape.dispose();
      // Only what every part has: some shapes come in groups, which a part does not need.
      placed.clearGroups();
      for (const name of Object.keys(placed.attributes)) {
        if (name !== 'position' && name !== 'normal' && name !== 'uv') placed.deleteAttribute(name);
      }
      const list = parts.get(paint);
      if (list) list.push(placed);
      else parts.set(paint, [placed]);
    },
    into(parent) {
      for (const [paint, list] of parts) {
        const whole = mergeGeometries(list, false);
        for (const part of list) part.dispose();
        if (whole) parent.add(new THREE.Mesh(whole, paint));
      }
      parts.clear();
    },
  };
}

/** A star of five points, standing up and facing +z, `outer` from its middle to a point. */
function star(outer: number, thick: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let n = 0; n < 10; n++) {
    const reach = n % 2 === 0 ? outer : outer * 0.45;
    const angle = (n * Math.PI) / 5;
    if (n === 0) shape.moveTo(Math.sin(angle) * reach, Math.cos(angle) * reach);
    else shape.lineTo(Math.sin(angle) * reach, Math.cos(angle) * reach);
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
}

/** What a captain is made of. */
interface Paints {
  cloth: THREE.Material;
  trim: THREE.Material;
  skin: THREE.Material;
  metal: THREE.Material;
}

/**
 * An arm of two parts, hanging from the shoulder: the upper arm under a fringed epaulette, an
 * elbow that bends, the forearm with its cuff, and the hand. Both are turned about x; turned
 * back, they reach forward.
 */
function createArm(side: number, paints: Paints): { shoulder: THREE.Group; elbow: THREE.Group } {
  const { cloth, trim, skin, metal } = paints;
  const shoulder = new THREE.Group();
  shoulder.position.set(side * SHOULDER_OUT, 0.3, 0);
  const upper = createKit();
  upper.add(new THREE.IcosahedronGeometry(0.042, 1), cloth, [0, -0.005, 0]);
  // The fringe of the epaulette hangs around the top of the arm.
  upper.add(new THREE.CylinderGeometry(0.044, 0.05, 0.03, 14, 1, true), metal, [0, -0.018, 0]);
  upper.add(new THREE.CylinderGeometry(0.036, 0.031, 0.15, 10), cloth, [0, -0.075, 0]);
  upper.into(shoulder);
  const elbow = new THREE.Group();
  elbow.position.y = -0.15;
  const lower = createKit();
  lower.add(new THREE.IcosahedronGeometry(0.032, 1), cloth, [0, 0, 0]);
  lower.add(new THREE.CylinderGeometry(0.03, 0.026, 0.13, 10), cloth, [0, -0.065, 0]);
  // A turned-back cuff, edged in the colour of rank.
  lower.add(new THREE.CylinderGeometry(0.034, 0.032, 0.034, 10), trim, [0, -0.118, 0]);
  lower.add(new THREE.CylinderGeometry(0.0345, 0.0345, 0.006, 10), metal, [0, -0.102, 0]);
  // The hand: its palm to the body, the thumb forward.
  lower.add(new THREE.BoxGeometry(0.026, 0.056, 0.042), skin, [0, -0.165, 0.002]);
  lower.add(new THREE.IcosahedronGeometry(0.017, 1), skin, [0, -0.193, 0.004], [0, 0, 0], [0.8, 0.9, 1.2]);
  lower.add(new THREE.BoxGeometry(0.014, 0.032, 0.014), skin, [0, -0.152, 0.027], [-0.5, 0, 0]);
  lower.into(elbow);
  shoulder.add(elbow);
  return { shoulder, elbow };
}

/** Puts as many bands around each of a captain's sleeves as he has stripes. */
function showStripes(figure: Figure, stripes: number): void {
  const wanted = Math.max(0, Math.min(2 * STRIPES_PER_PART, Math.trunc(stripes)));
  if (wanted === figure.stripes) return;
  figure.stripes = wanted;
  for (const band of figure.bands) {
    band.removeFromParent();
    band.geometry.dispose();
  }
  figure.bands = [];
  for (const arm of figure.arms) {
    for (let n = 0; n < wanted; n++) {
      const onFore = n >= STRIPES_PER_PART;
      const part = onFore ? FORE_STRIPES : UPPER_STRIPES;
      const down = part.from + (n % STRIPES_PER_PART) * part.step;
      // The sleeve narrows toward the hand, and the band with it.
      const around = part.wide + ((part.narrow - part.wide) * down) / part.long + STRIPE_PROUD;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(around, around, STRIPE_HEIGHT, 10), figure.metal);
      band.position.y = -down;
      // Drawn with the rest of him, in the same go.
      band.layers.mask = figure.root.layers.mask;
      (onFore ? arm.elbow : arm.shoulder).add(band);
      figure.bands.push(band);
    }
  }
}

/**
 * A captain, facing +z, measured in body heights: his hips are at 0, the crown of his head a
 * little over half a height above them, and his soles the rest of his height below. He wears
 * his leader's colour as a uniform: a coat to the knee, belted, with a sash knotted at the hip,
 * epaulettes, buttons and medals, and a cloak behind; breeches and riding boots; a sword in a
 * scabbard at his side. `tall` is his height in tiles.
 */
function createFigure(id: number, colourHex: number, lead: boolean, tall: number): Figure {
  const cut = [new THREE.Plane(), new THREE.Plane()];
  const paint = (colour: THREE.ColorRepresentation, shine = 0, metallic = shine > 0): THREE.MeshStandardMaterial =>
    material(colour, cut, shine, metallic);
  const bright = new THREE.Color(colourHex);
  const faded = bright.clone().lerp(new THREE.Color(0x8d8f8a), 0.6);
  const cloth = paint(bright.clone());
  const trim = paint(bright.clone().multiplyScalar(0.6));
  // The cloak hangs open behind him: its inside is seen too.
  trim.side = THREE.DoubleSide;
  const skin = paint(pick(SKIN, id, 1));
  const hair = paint(pick(HAIR, id, 2));
  const dark = paint(0x1d1a18);
  const white = paint(0xf1ece0);
  const leather = paint(0x3b2a1d);
  const boots = paint(0x1c1917, 0.35, false);
  const breeches = paint(0xe2dbc6);
  const steel = paint(0xb9c0c6, 0.4);
  const gold = paint(0xe6b93c, 0.5);
  const ribbon = paint(pick(RIBBONS, id, 3));
  const jewel = paint(0xb3202a, 0.45);
  const fur = paint(lead ? ERMINE : pick(FURS, id, 7));
  const horn = paint(HORN);
  const iron = paint(IRON, 0.3);
  const scar = paint(new THREE.Color(pick(SKIN, id, 1)).lerp(new THREE.Color(SCAR.toward), SCAR.by));
  // Stubble: the skin of the jaw, darkened toward the colour of his hair.
  const stubble = paint(new THREE.Color(pick(SKIN, id, 1)).lerp(new THREE.Color(pick(HAIR, id, 2)), 0.45));
  // What marks rank: gold for the leader, steel for his captains.
  const metal = lead ? gold : steel;
  const paints: Paints = { cloth, trim, skin, metal };

  const root = new THREE.Group();
  // Below the belt, all that stands still while he leans: the skirts of the coat, open in
  // front, breeches and boots.
  const legs = createKit();
  legs.add(new THREE.CylinderGeometry(0.092, 0.124, 0.31, 14), cloth, [0, -0.115, 0], [0, 0, 0], [1.35, 1, 0.82]);
  legs.add(new THREE.CylinderGeometry(0, 0.05, 0.2, 3), breeches, [0, -0.17, 0.097], [-0.084, 0, 0], [1, 1, 0.12]);
  legs.add(new THREE.CylinderGeometry(0.126, 0.126, 0.016, 14), trim, [0, -0.262, 0], [0, 0, 0], [1.35, 1, 0.82]);
  for (const side of [-1, 1]) {
    legs.add(new THREE.CylinderGeometry(0.043, 0.04, 0.1, 10), breeches, [side * 0.055, -0.29, 0]);
    legs.add(new THREE.CylinderGeometry(0.044, 0.041, 0.115, 10), boots, [side * 0.055, -0.355, 0.004]);
    legs.add(new THREE.CylinderGeometry(0.049, 0.047, 0.028, 10), leather, [side * 0.055, -0.3, 0.004]);
    legs.add(new THREE.BoxGeometry(0.056, 0.032, 0.11), boots, [side * 0.055, -0.399, 0.032]);
  }
  legs.into(root);

  const body = new THREE.Group();
  const torso = createKit();
  // The belt and its buckle, and a pouch on it.
  torso.add(new THREE.CylinderGeometry(0.094, 0.094, 0.026, 14), leather, [0, 0.035, 0], [0, 0, 0], [1.36, 1, 0.82]);
  torso.add(new THREE.BoxGeometry(0.032, 0.028, 0.012), metal, [0, 0.035, 0.078]);
  torso.add(new THREE.BoxGeometry(0.045, 0.045, 0.028), leather, [0.088, -0.002, 0.064], [0, 0.55, 0]);
  torso.add(new THREE.BoxGeometry(0.047, 0.016, 0.03), dark, [0.088, 0.017, 0.065], [0, 0.55, 0]);
  // The chest, broad at the shoulders.
  torso.add(new THREE.CylinderGeometry(0.118, 0.092, 0.26, 14), cloth, [0, 0.175, 0], [0, 0, 0], [1.35, 1, 0.8]);
  torso.add(new THREE.IcosahedronGeometry(0.1, 2), cloth, [0, 0.3, 0], [0, 0, 0], [1.74, 0.46, 0.9]);
  // A sash from one shoulder to the other hip, knotted there, its two ends hanging.
  torso.add(new THREE.BoxGeometry(0.04, 0.33, 0.014), trim, [0, 0.175, 0.09], [0.08, 0, 0.66]);
  torso.add(new THREE.IcosahedronGeometry(0.022, 1), trim, [0.104, 0.042, 0.072], [0, 0, 0], [1, 0.8, 0.7]);
  torso.add(new THREE.BoxGeometry(0.022, 0.09, 0.008), trim, [0.096, -0.005, 0.075], [-0.1, 0, 0.18]);
  torso.add(new THREE.BoxGeometry(0.02, 0.075, 0.008), trim, [0.118, 0.002, 0.066], [-0.1, 0.3, -0.12]);
  torso.add(new THREE.CylinderGeometry(0.014, 0.008, 0.02, 6), metal, [0.088, -0.056, 0.08]);
  // A row of buttons down the middle, either side of the sash.
  for (const [height, out] of [
    [0.08, 0.0764],
    [0.12, 0.0796],
    [0.235, 0.0888],
    [0.28, 0.0924],
  ] as const) {
    torso.add(new THREE.IcosahedronGeometry(0.0095, 1), metal, [0, height, out + 0.003]);
  }
  // Medals on his left breast: the leader wears a star over two of them.
  const medals = lead ? [0.042, 0.082] : [0.062];
  for (const across of medals) {
    torso.add(new THREE.BoxGeometry(0.024, 0.022, 0.006), ribbon, [across, 0.258, 0.084]);
    torso.add(new THREE.CylinderGeometry(0.012, 0.012, 0.006, 12), metal, [across, 0.235, 0.085], [Math.PI / 2, 0, 0]);
  }
  if (lead) torso.add(star(0.024, 0.006), gold, [0.064, 0.19, 0.077]);
  // Epaulettes on the shoulders.
  for (const side of [-1, 1]) {
    torso.add(new THREE.BoxGeometry(0.078, 0.018, 0.078), metal, [side * 0.158, 0.327, 0], [0, 0, -side * 0.22]);
  }
  // A high collar edged with metal, a white stock at the throat, and the neck.
  torso.add(new THREE.CylinderGeometry(0.05, 0.058, 0.04, 12), trim, [0, 0.348, 0]);
  torso.add(new THREE.CylinderGeometry(0.051, 0.051, 0.006, 12), metal, [0, 0.367, 0]);
  torso.add(new THREE.BoxGeometry(0.032, 0.036, 0.014), white, [0, 0.338, 0.054]);
  torso.add(new THREE.CylinderGeometry(0.034, 0.038, 0.05, 10), skin, [0, 0.37, 0]);
  // A shaggy mantle of fur over his shoulders and around the back of his neck, open in front;
  // the leader's is ermine, white spotted with black.
  [-1.95, -1.5, -1.05, -0.55, 0, 0.55, 1.05, 1.5, 1.95].forEach((around, n) => {
    const x = Math.sin(around) * (0.125 + 0.012 * Math.cos(n * 2.3));
    const z = -Math.cos(around) * 0.085 - 0.012;
    torso.add(new THREE.IcosahedronGeometry(0.044, 0), fur, [x, 0.33 + 0.008 * Math.sin(n * 1.7), z], [0.2 * Math.sin(n), around + n * 0.7, 0.2 * Math.cos(n)], [
      1.25,
      0.7,
      1.05,
    ]);
    if (lead) torso.add(new THREE.BoxGeometry(0.008, 0.006, 0.016), dark, [x, 0.36, z], [0, around, 0]);
  });
  // A cloak hangs from his shoulders down his back.
  torso.add(
    new THREE.CylinderGeometry(0.15, 0.2, 0.5, 16, 1, true, Math.PI / 2 + 0.35, Math.PI - 0.7),
    trim,
    [0, 0.07, -0.005],
    [0, 0, 0],
    [1.3, 1, 0.95],
  );
  // The scabbard at his other hip, hanging back from the belt, with metal at its mouth and tip.
  const hang = new THREE.Vector3(0, -1, 0).applyEuler(new THREE.Euler(0.4, 0, -0.1));
  // Back from where his arm hangs, so that the hilt is clear of his hand.
  const mouth = new THREE.Vector3(-0.14, 0.03, -0.045);
  const along = (distance: number): Triple => {
    const spot = mouth.clone().addScaledVector(hang, distance);
    return [spot.x, spot.y, spot.z];
  };
  const tilt: Triple = [0.4, 0, -0.1];
  torso.add(new THREE.BoxGeometry(0.024, 0.3, 0.018), leather, along(0.15), tilt);
  torso.add(new THREE.BoxGeometry(0.03, 0.03, 0.023), metal, along(0.016), tilt);
  torso.add(new THREE.BoxGeometry(0.028, 0.03, 0.022), metal, along(0.288), tilt);
  torso.into(body);
  // The hilt of the sword in it, while the sword is not in his hand.
  const sheathed = new THREE.Group();
  const hilt = createKit();
  hilt.add(new THREE.BoxGeometry(0.058, 0.01, 0.014), metal, along(-0.01), tilt);
  hilt.add(new THREE.CylinderGeometry(0.009, 0.01, 0.055, 6), leather, along(-0.045), tilt);
  hilt.add(new THREE.IcosahedronGeometry(0.014, 1), metal, along(-0.077));
  hilt.into(sheathed);
  body.add(sheathed);

  // Both arms hang straight down at his sides; the one draws the sword when there is fighting.
  const resting = createArm(-1, paints);
  body.add(resting.shoulder);
  const sword = createArm(1, paints);
  body.add(sword.shoulder);
  const wood = paint(WOODEN_BLADE);
  const drawn = new THREE.Group();
  drawn.visible = false;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.016, BLADE.long, 0.007), wood);
  blade.position.set(0, -BLADE.from - BLADE.long / 2, 0);
  drawn.add(blade);
  const grip = createKit();
  grip.add(new THREE.BoxGeometry(0.058, 0.01, 0.016), metal, [0, -BLADE.from + 0.004, 0]);
  grip.add(new THREE.IcosahedronGeometry(0.014, 1), metal, [0, -0.13, 0]);
  grip.into(drawn);
  sword.elbow.add(drawn);

  const head = new THREE.Group();
  head.position.y = 0.385;
  const face = createKit();
  face.add(new THREE.IcosahedronGeometry(0.08, 2), skin, [0, 0.078, 0], [0, 0, 0], [0.9, 1.04, 0.94]);
  // A heavy, square jaw; a brow that juts over the eyes; the ears; a big nose with its bridge.
  face.add(new THREE.IcosahedronGeometry(0.05, 1), skin, [0, 0.04, 0.018], [0, 0, 0], [1.18, 0.85, 0.92]);
  face.add(new THREE.BoxGeometry(0.074, 0.016, 0.02), skin, [0, 0.103, 0.06], [-0.25, 0, 0]);
  for (const side of [-1, 1]) {
    face.add(new THREE.IcosahedronGeometry(0.02, 1), skin, [side * 0.075, 0.077, -0.004], [0, 0, 0], [0.5, 1, 0.8]);
  }
  face.add(new THREE.BoxGeometry(0.014, 0.03, 0.012), skin, [0, 0.08, 0.073], [-0.15, 0, 0]);
  face.add(new THREE.ConeGeometry(0.017, 0.04, 4), skin, [0, 0.064, 0.081], [Math.PI / 2, 0, 0]);
  // Hair at the back and sides of the head, under whatever he wears on it.
  face.add(new THREE.IcosahedronGeometry(0.082, 2), hair, [0, 0.083, -0.016], [0, 0, 0], [0.92, 1, 0.92]);
  // What war has left on his face, and on which side.
  const mark = lead ? 'cheek' : pick(MARKS, id, 5);
  const marked = pick([-1, 1] as const, id, 6);
  // Narrowed eyes under brows drawn down into a scowl, the one under a patch if he lost it.
  for (const side of [-1, 1]) {
    if (!(mark === 'patch' && side === marked)) {
      face.add(new THREE.BoxGeometry(0.022, 0.01, 0.006), white, [side * 0.031, 0.091, 0.067]);
      face.add(new THREE.BoxGeometry(0.01, 0.009, 0.004), dark, [side * 0.031, 0.091, 0.0705]);
    }
    face.add(new THREE.BoxGeometry(0.036, 0.011, 0.01), hair, [side * 0.03, 0.104, 0.071], [0, 0, side * 0.35]);
  }
  // A grim mouth, its corners turned down.
  face.add(new THREE.BoxGeometry(0.03, 0.006, 0.008), dark, [0, 0.036, 0.069]);
  for (const side of [-1, 1]) {
    face.add(new THREE.BoxGeometry(0.012, 0.005, 0.008), dark, [side * 0.019, 0.032, 0.066], [0, side * 0.4, -side * 0.5]);
  }
  if (mark === 'eye') {
    // A scar from the brow down across the eye.
    face.add(new THREE.BoxGeometry(0.009, 0.046, 0.005), scar, [marked * 0.032, 0.09, 0.0725], [0, 0, marked * 0.3]);
  } else if (mark === 'cheek') {
    face.add(new THREE.BoxGeometry(0.009, 0.044, 0.005), scar, [marked * 0.047, 0.058, 0.056], [0, marked * 0.6, -marked * 0.45]);
  } else if (mark === 'patch') {
    // A black patch over the eye, its strap back over the ear and up across the brow.
    face.add(new THREE.BoxGeometry(0.03, 0.026, 0.006), dark, [marked * 0.031, 0.092, 0.0715]);
    face.add(new THREE.BoxGeometry(0.006, 0.006, 0.07), dark, [marked * 0.066, 0.097, 0.03], [0, marked * 1.0, 0]);
    face.add(new THREE.BoxGeometry(0.05, 0.006, 0.006), dark, [-marked * 0.004, 0.118, 0.07], [-0.3, 0, -marked * 0.5]);
  }
  const whiskers = lead ? 'full' : pick(FACE_HAIR, id, 4);
  /** A moustache over the mouth, its ends drooping. */
  const moustache = (): void => {
    for (const side of [-1, 1]) {
      face.add(new THREE.BoxGeometry(0.034, 0.011, 0.013), hair, [side * 0.016, 0.047, 0.073], [0, side * 0.3, -side * 0.3]);
    }
  };
  if (whiskers === 'full') {
    // A full beard over the jaw and the chin, falling onto his chest, under a moustache.
    face.add(new THREE.IcosahedronGeometry(0.056, 1), hair, [0, 0.012, 0.026], [0, 0, 0], [1.15, 1.15, 0.85]);
    moustache();
  } else if (whiskers === 'goatee') {
    face.add(new THREE.IcosahedronGeometry(0.026, 1), hair, [0, 0.008, 0.058], [0, 0, 0], [1, 1.3, 0.9]);
    moustache();
  } else if (whiskers === 'moustache') {
    // A heavy moustache, its ends hanging down past the mouth.
    moustache();
    for (const side of [-1, 1]) {
      face.add(new THREE.BoxGeometry(0.009, 0.032, 0.01), hair, [side * 0.031, 0.032, 0.064], [0, side * 0.4, 0]);
    }
  } else {
    face.add(new THREE.IcosahedronGeometry(0.051, 1), stubble, [0, 0.04, 0.0185], [0, 0, 0], [1.19, 0.86, 0.93]);
  }
  // What he wears on his head differs from one captain to the next, and tells them apart.
  const headgear = lead ? 3 : id % 3;
  if (headgear === 3) {
    // The leader goes bare-headed, with a circlet of gold, its points to the front and a stone in it.
    face.add(new THREE.CylinderGeometry(0.078, 0.08, 0.02, 14), gold, [0, 0.128, 0], [0, 0, 0], [0.93, 1, 0.97]);
    for (const angle of [-0.9, -0.45, 0, 0.45, 0.9]) {
      face.add(new THREE.ConeGeometry(0.009, 0.024, 4), gold, [Math.sin(angle) * 0.073, 0.149, Math.cos(angle) * 0.075]);
    }
    face.add(new THREE.IcosahedronGeometry(0.009, 1), jewel, [0, 0.128, 0.081]);
  } else if (headgear === 0) {
    // A helmet with a brim, a guard down over the nose, guards over the cheeks, and a crest.
    face.add(new THREE.SphereGeometry(0.085, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2.5), steel, [0, 0.084, 0], [-0.28, 0, 0]);
    face.add(new THREE.CylinderGeometry(0.09, 0.093, 0.008, 14), steel, [0, 0.104, -0.008], [-0.28, 0, 0]);
    face.add(new THREE.BoxGeometry(0.014, 0.045, 0.125), trim, [0, 0.174, -0.012]);
    face.add(new THREE.BoxGeometry(0.013, 0.05, 0.008), steel, [0, 0.093, 0.085], [-0.12, 0, 0]);
    for (const side of [-1, 1]) {
      face.add(new THREE.BoxGeometry(0.01, 0.05, 0.045), steel, [side * 0.071, 0.066, 0.022], [0, side * 0.35, 0]);
    }
  } else if (headgear === 1) {
    // A helmet of dark iron with horns.
    face.add(new THREE.SphereGeometry(0.086, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2.4), iron, [0, 0.082, 0], [-0.3, 0, 0]);
    face.add(new THREE.CylinderGeometry(0.091, 0.093, 0.012, 14), iron, [0, 0.1, -0.006], [-0.3, 0, 0]);
    for (const side of [-1, 1]) {
      face.add(new THREE.CylinderGeometry(0.013, 0.018, 0.05, 7), horn, [side * 0.078, 0.135, -0.01], [0, 0, -side * 1.1]);
      face.add(new THREE.ConeGeometry(0.013, 0.05, 7), horn, [side * 0.11, 0.169, -0.01], [0, 0, -side * 0.4]);
    }
  } else {
    // A cap of fur, with a band and a badge.
    face.add(new THREE.IcosahedronGeometry(0.09, 1), fur, [0, 0.16, -0.006], [0, 0, 0], [1, 0.6, 1]);
    face.add(new THREE.CylinderGeometry(0.08, 0.084, 0.035, 14), fur, [0, 0.13, -0.004]);
    face.add(new THREE.BoxGeometry(0.02, 0.02, 0.006), metal, [0, 0.13, 0.085], [0, 0, Math.PI / 4]);
  }
  face.into(head);
  body.add(head);

  root.add(body);
  root.scale.setScalar(tall);
  root.userData.captain = id;
  return {
    id,
    root,
    body,
    head,
    swordArm: sword.shoulder,
    swordElbow: sword.elbow,
    drawn,
    blade,
    sheathed,
    bladeSteel: steel,
    bladeWood: wood,
    cloth,
    trim,
    arms: [resting, sword],
    metal,
    bands: [],
    stripes: 0,
    cut,
    bright,
    faded,
    clock: (id * 1.7) % 6,
    yaw: 0,
    bow: 0.3,
    lean: 0.1,
    placed: false,
    size: tall,
  };
}

interface Point {
  x: number;
  z: number;
}

const from = new THREE.Vector3();
const to = new THREE.Vector3();
const probe = new THREE.Vector3();

/**
 * The line of sight from the eye over one side of the board, from `a` to `b`, at a height:
 * whatever is below it in the picture, the board is in front of. The side above is the inner one.
 */
function sightOver(plane: THREE.Plane, a: Point, b: Point, height: number, eye: THREE.Vector3): void {
  from.set(a.x, height, a.z);
  to.set(b.x, height, b.z);
  plane.setFromCoplanarPoints(eye, from, to);
  probe.set((a.x + b.x) / 2, height + 1, (a.z + b.z) / 2);
  if (plane.distanceToPoint(probe) < 0) plane.negate();
}

/** Upright along one side of the board, `inside` tiles in from it: the inner side is toward the middle of the board. */
function wallAlong(plane: THREE.Plane, a: Point, b: Point, middle: Point, inside: number): void {
  let nx = a.z - b.z;
  let nz = b.x - a.x;
  const length = Math.hypot(nx, nz) || 1;
  nx /= length;
  nz /= length;
  if (nx * (middle.x - a.x) + nz * (middle.z - a.z) < 0) {
    nx = -nx;
    nz = -nz;
  }
  plane.normal.set(nx, 0, nz);
  plane.constant = -(nx * a.x + nz * a.z) - inside;
}

/** How high a plane that is not upright is over a point of the ground. */
function heightOn(plane: THREE.Plane, x: number, z: number): number {
  const { normal } = plane;
  if (Math.abs(normal.y) < 1e-6) return -Infinity;
  return -(normal.x * x + normal.z * z + plane.constant) / normal.y;
}

/** Whether the board hides this point of a captain. */
function hidden(figure: Figure, point: THREE.Vector3): boolean {
  return figure.cut.every((plane) => plane.distanceToPoint(point) < 0);
}

/**
 * The captains as the player sees them: people standing around a table with a map on it. No
 * table is drawn, no legs and no room: only the map, and the captains at its far side, facing
 * the player, each visible from where the edge of the map hides him upward. They are far larger
 * than anything on the map, as a man is beside a map.
 */
export function buildCaptains(world: World, layer = 0): CaptainsView {
  const half = world.size / 2;
  const group = new THREE.Group();
  const figures = new Map<number, Figure>();
  const target = new THREE.Vector3();
  /** The corners of the board, as the player looks at it: far to the left and right, near to the left and right. */
  const farLeft: Point = { x: 0, z: 0 };
  const farRight: Point = { x: 0, z: 0 };
  const nearLeft: Point = { x: 0, z: 0 };
  const nearRight: Point = { x: 0, z: 0 };
  /**
   * Each side a captain can stand at, from one end to the other: the far side from left to
   * right, the others from near to far. A place at a share above 0 is toward `to`.
   */
  const sides: Record<Side, { from: Point; to: Point }> = {
    far: { from: farLeft, to: farRight },
    left: { from: nearLeft, to: farLeft },
    right: { from: nearRight, to: farRight },
  };

  /** How high the ground or the sea is at a point of the scene, where it is on the map. */
  function groundAt(x: number, z: number): number | null {
    const px = x + half;
    const pz = z + half;
    if (px < 0 || pz < 0 || px > world.size || pz > world.size) return null;
    return Math.max(0, surfaceY(world, px, pz));
  }

  /** Finds the corners of the board as it is now. */
  function corners(board: Board): void {
    const { x, z, yaw, reach } = board;
    const backX = Math.sin(yaw) * reach;
    const backZ = Math.cos(yaw) * reach;
    const rightX = Math.cos(yaw) * reach;
    const rightZ = -Math.sin(yaw) * reach;
    farLeft.x = x - backX - rightX;
    farLeft.z = z - backZ - rightZ;
    farRight.x = x - backX + rightX;
    farRight.z = z - backZ + rightZ;
    nearLeft.x = x + backX - rightX;
    nearLeft.z = z + backZ - rightZ;
    nearRight.x = x + backX + rightX;
    nearRight.z = z + backZ + rightZ;
  }

  /** The height of the highest ground or sea along the sides of the board where the first `count` captains stand. */
  function highestBehind(count: number): number {
    let highest = -Infinity;
    const used = new Set(PLACES.slice(0, count).map((place) => place.side));
    for (const side of used) {
      const { from: a, to: b } = sides[side];
      for (let n = 0; n <= SIDE_LOOKS; n++) {
        const height = groundAt(a.x + ((b.x - a.x) * n) / SIDE_LOOKS, a.z + ((b.z - a.z) * n) / SIDE_LOOKS);
        if (height !== null) highest = Math.max(highest, height);
      }
    }
    return highest;
  }

  /**
   * The lowest the edge of the board is, along its side from `a` to `b`, in front of a captain:
   * around the point a share `at` of the way along it, for `span` tiles to either side, so far
   * as the side goes. Where that is all off the map, the height of the middle of the board.
   */
  function lowestNear(a: Point, b: Point, at: number, span: number, board: Board): number {
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const start = Math.max(0, at - span / length);
    const end = Math.min(1, at + span / length);
    let lowest = Infinity;
    for (let n = 0; n <= FRONT_LOOKS; n++) {
      const share = start + ((end - start) * n) / FRONT_LOOKS;
      const height = groundAt(a.x + (b.x - a.x) * share, a.z + (b.z - a.z) * share);
      if (height !== null) lowest = Math.min(lowest, height);
    }
    return Number.isFinite(lowest) ? lowest : board.y;
  }

  /** How far along the side from `a` to `b` a point is, as a share of the side. */
  function shareAlong(a: Point, b: Point, x: number, z: number): number {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    return ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1);
  }

  return {
    group,
    update(looks, board, eye, dtSeconds) {
      const shown = new Set<number>();
      const ease = 1 - Math.exp(-dtSeconds * TURN);
      // Everything about a captain is in keeping with the board he stands at.
      const scale = board.reach / FULL_REACH;
      const tall = HEIGHT * scale;
      corners(board);
      const highest = highestBehind(looks.length);
      const level = Math.min(board.y + MOST_RISE * board.reach, Math.max(board.y, highest));
      looks.forEach((look, index) => {
        shown.add(look.id);
        let figure = figures.get(look.id);
        if (!figure) {
          figure = createFigure(look.id, look.colour, look.lead, tall);
          figure.root.traverse((part) => part.layers.set(layer));
          figures.set(look.id, figure);
          group.add(figure.root);
        }
        showStripes(figure, look.stripes);
        figure.clock += dtSeconds;
        const t = figure.clock;
        const { root, cut } = figure;

        // His place at the table: across it from the player, behind the board. The board stays
        // where it is in the picture, and so does he: the map moves under both.
        const place = PLACES[index % PLACES.length]!;
        const { from, to } = sides[place.side];
        const middleX = (from.x + to.x) / 2;
        const middleZ = (from.z + to.z) / 2;
        // Out of the board through his side, as far behind it as his row stands.
        const gap = place.side === 'far' ? TABLE_GAP : SIDE_GAP;
        const back = ((gap + Math.floor(index / PLACES.length) * SECOND_ROW) * scale) / board.reach;
        root.position.x = middleX + ((to.x - from.x) * place.at) / 2 + (middleX - board.x) * back;
        root.position.z = middleZ + ((to.z - from.z) * place.at) / 2 + (middleZ - board.z) * back;
        // He faces across the board and toward the player: toward the middle of its near side.
        // The one who is picked stands a little taller.
        const towardX = (nearLeft.x + nearRight.x) / 2;
        const towardZ = (nearLeft.z + nearRight.z) / 2;
        const facing = Math.atan2(towardX - root.position.x, towardZ - root.position.z);
        root.rotation.y = facing;
        const size = tall * (look.picked ? 1.05 : 1);
        const was = figure.placed ? root.scale.x / Math.max(1e-6, figure.size) : 1;
        figure.size = tall;
        root.scale.setScalar(figure.placed ? tall * (was + ((look.picked ? 1.05 : 1) - was) * ease) : size);

        // Where the board hides him: below the line of the edge in front of him, as low as it
        // goes there.
        const [first, second] = cut as [THREE.Plane, THREE.Plane];
        const at = shareAlong(from, to, root.position.x, root.position.z);
        sightOver(first, from, to, lowestNear(from, to, at, IN_FRONT * root.scale.y, board), eye);
        wallAlong(second, from, to, board, OVER_EDGE * root.scale.y);
        // He stands with his hips at the level of the board, unless his feet would show below
        // that line: then lower, so that they do not. The line is lowest at one of the corners
        // of where his boots stand.
        let line = Infinity;
        for (const ahead of [TOES, -HEELS]) {
          for (const aside of [BOOTS_OUT, -BOOTS_OUT]) {
            const x = root.position.x + (Math.sin(facing) * ahead + Math.cos(facing) * aside) * root.scale.y;
            const z = root.position.z + (Math.cos(facing) * ahead - Math.sin(facing) * aside) * root.scale.y;
            line = Math.min(line, heightOn(first, x, z));
          }
        }
        root.position.y = Math.min(level, line + (FEET - FEET_CLEAR) * root.scale.y);
        const standing = root.position.y;

        // Where he looks: down at the map, at his army; or up from it at the player, while he
        // waits for an order that is on its way.
        if (look.waiting) target.copy(eye);
        else target.set(look.army.x - half, level, look.army.y - half);
        const dx = target.x - root.position.x;
        const dy = target.y - standing - 0.46 * tall;
        const dz = target.z - root.position.z;
        // The same direction as he sees it, with straight ahead along z.
        const ahead = dx * Math.sin(facing) + dz * Math.cos(facing);
        const aside = dx * Math.cos(facing) - dz * Math.sin(facing);
        let yawWanted = Math.max(-MOST_YAW, Math.min(MOST_YAW, Math.atan2(aside, Math.max(1, ahead))));
        let bow = Math.max(-MOST_LIFT, Math.min(MOST_BOW, Math.atan2(-dy, Math.hypot(ahead, aside))));
        let lean = 0.1;
        let sway = 0;
        let rise = Math.sin(t * 1.5) * 0.002;
        // How far the arms swing, the one forward as the other goes back.
        let swing = 0;
        switch (look.bearing) {
          case 'marching':
            rise = Math.abs(Math.sin(t * 4.4)) * 0.008;
            sway = Math.sin(t * 4.4) * 0.03;
            swing = Math.sin(t * 4.4) * ARM_SWING;
            break;
          case 'fighting':
            lean = 0.2;
            sway = Math.sin(t * 13) * 0.02;
            rise = Math.abs(Math.sin(t * 9)) * 0.006;
            break;
          case 'hungry':
            lean = 0.28;
            bow = MOST_BOW + 0.2;
            yawWanted *= 0.3;
            rise = Math.sin(t * 0.9) * 0.002 - 0.008;
            break;
          case 'standing':
            break;
        }
        figure.yaw = figure.placed ? figure.yaw + (yawWanted - figure.yaw) * ease : yawWanted;
        figure.bow = figure.placed ? figure.bow + (bow - figure.bow) * ease : bow;
        figure.lean = figure.placed ? figure.lean + (lean - figure.lean) * ease : lean;
        figure.placed = true;
        // The head turns most of the way and the shoulders a little; the bow of the head is what
        // is left once the body has leaned.
        figure.head.rotation.set(figure.bow - figure.lean, figure.yaw * 0.75, 0);
        figure.body.rotation.set(figure.lean, figure.yaw * 0.25, sway);
        figure.body.position.y = rise;
        // His arms hang straight down, whatever his lean; in a fight the sword arm strikes.
        const fighting = look.bearing === 'fighting';
        const hanging = -figure.lean;
        const [still] = figure.arms;
        still!.shoulder.rotation.set(hanging - swing, 0, 0);
        still!.elbow.rotation.x = 0;
        const lift = fighting ? -2.25 + Math.sin(t * 9) * 0.7 : hanging + swing;
        const spread = fighting ? -0.1 : 0;
        const bend = fighting ? -0.35 : 0;
        const follow = Math.min(1, ease * 3);
        figure.swordArm.rotation.x += (lift - figure.swordArm.rotation.x) * follow;
        figure.swordArm.rotation.z += (spread - figure.swordArm.rotation.z) * follow;
        figure.swordElbow.rotation.x += (bend - figure.swordElbow.rotation.x) * follow;
        // The sword is in his hand while there is fighting, and in its scabbard otherwise.
        figure.drawn.visible = fighting;
        figure.sheathed.visible = !fighting;
        // A sword of steel is a little longer and broader than the wooden one, and held by the same end.
        figure.blade.material = look.steel ? figure.bladeSteel : figure.bladeWood;
        figure.blade.scale.set(look.steel ? STEEL_BLADE.wide : 1, look.steel ? STEEL_BLADE.long : 1, 1);
        figure.blade.position.y = -BLADE.from - (BLADE.long * figure.blade.scale.y) / 2;
        // A starving army's captain has lost his colour.
        const want = look.bearing === 'hungry' ? figure.faded : figure.bright;
        figure.cloth.color.lerp(want, ease);
        figure.trim.color.copy(figure.cloth.color).multiplyScalar(0.6);
      });
      for (const [id, figure] of figures) {
        if (shown.has(id)) continue;
        // His army is no more: he leaves the table, and what he was made of is given back.
        group.remove(figure.root);
        figure.root.traverse((part) => {
          if (!(part instanceof THREE.Mesh)) return;
          part.geometry.dispose();
          (part.material as THREE.Material).dispose();
        });
        // Of the two his blade can be of, one is on no part of him just now.
        figure.bladeSteel.dispose();
        figure.bladeWood.dispose();
        figures.delete(id);
      }
    },
    span(id, crown, hips) {
      const figure = figures.get(id);
      if (!figure) return false;
      const { x, y, z } = figure.root.position;
      crown.set(x, y + CROWN * figure.root.scale.y, z);
      hips.set(x, y, z);
      return true;
    },
    hit(raycaster) {
      let nearest: { id: number; distance: number } | null = null;
      // The captains are drawn in a layer of their own, and a ray meets only what is in the
      // layers it is cast in: for them, it is cast in theirs (since 2026-11-30; before, it was
      // cast in the island's, met no captain, and a press on one went to the ground behind him).
      const layers = raycaster.layers.mask;
      raycaster.layers.set(layer);
      for (const figure of figures.values()) {
        // What the board hides cannot be touched either, nor what is not drawn just now.
        const met = raycaster
          .intersectObject(figure.root, true)
          .find((one) => !hidden(figure, one.point) && one.object.parent?.visible !== false && one.object.visible);
        if (!met) continue;
        if (!nearest || met.distance < nearest.distance) nearest = { id: figure.id, distance: met.distance };
      }
      raycaster.layers.mask = layers;
      return nearest;
    },
  };
}
