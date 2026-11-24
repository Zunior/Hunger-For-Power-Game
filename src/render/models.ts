import * as THREE from 'three';
import { importedGeometry, importedSpan, type Shade, type Taking } from './importing';

/**
 * The models things are drawn with, and the list of which are in use. Every kind of thing, a
 * conifer, a house, has a few models to choose between. Which of them the game draws is said
 * in one place, `IN_USE`: where it names several for a kind, each tree or house takes one of
 * them, always the same one, so that an island looks varied and looks the same every time.
 *
 * A model here is made in code, from a few simple shapes joined into one. Each shape has a
 * shade of its own, which the colour of the thing is multiplied with: the season's green for
 * a crown, a leader's colour for a banner. A model read from a file would take the same place.
 */

/**
 * What a shape of a figure hangs from, so that it can be moved: how high its joint is, which
 * kind of limb it is (see `LIMB`), and on which side of the figure, -1 or 1.
 */
export type Limb = readonly [joint: number, kind: number, side: number];

/** The kinds of limb. Whatever is `still` moves only with the figure as a whole. */
export const LIMB = { still: 0, leg: 1, arm: 2, head: 3, oar: 4 } as const;
const STIFF: Limb = [0, LIMB.still, 0];

/**
 * What a shape of a figure is of his clothes, where that may be of another colour from one
 * person to the next, or not be there at all: see `bodies.ts`. A tunic and hose are in his
 * leader's colour on a man in uniform, the hose a darker shade of it. Hair is not there on a
 * bald head. A cap is one of several kinds, of which he has one on or none: `cap` is the
 * first kind of `CAP_KINDS`, and those after it follow.
 */
export const GARB = { none: 0, tunic: 1, hose: 2, shoes: 3, hair: 4, cap: 5 } as const;

/**
 * One shape of a model: its geometry, and how light or dark it is against the rest. A shape
 * that comes with colours of its own, as a model made from a file does, keeps them where it
 * is given no shade.
 */
interface Part {
  geometry: THREE.BufferGeometry;
  shade?: THREE.ColorRepresentation;
  /** For a shape of a figure, or of something a figure carries: the limb it moves with. */
  limb?: Limb;
  /** For a shape of a figure: what it is of his clothes, one of `GARB`. */
  garb?: number;
}

/**
 * Joins shapes into one geometry, each painted in its own shade. The result has every corner
 * of every triangle to itself, which is what flat shading wants. Where a shape names the limb
 * it moves with, every corner of the result says which limb it belongs to, what it is of his
 * clothes, and how high the hips are of the figure it is part of or is carried by: `hips`,
 * by which it goes up and down as his legs are longer or shorter.
 */
export function join(parts: readonly Part[], hips = 0): THREE.BufferGeometry {
  const positions: number[] = [];
  const colours: number[] = [];
  const limbs: number[] = [];
  const garbs: number[] = [];
  const jointed = parts.some((part) => part.limb !== undefined);
  const shade = new THREE.Color();
  for (const part of parts) {
    const flat = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    const corners = flat.getAttribute('position');
    shade.set(part.shade ?? 0xffffff);
    const own = part.shade === undefined ? flat.getAttribute('color') : undefined;
    const limb = part.limb ?? STIFF;
    for (let n = 0; n < corners.count; n++) {
      positions.push(corners.getX(n), corners.getY(n), corners.getZ(n));
      if (own) colours.push(own.getX(n), own.getY(n), own.getZ(n));
      else colours.push(shade.r, shade.g, shade.b);
      if (jointed) {
        limbs.push(limb[0], limb[1], limb[2]);
        garbs.push(part.garb ?? GARB.none, hips);
      }
    }
    if (flat !== part.geometry) flat.dispose();
    part.geometry.dispose();
  }
  const joined = new THREE.BufferGeometry();
  joined.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  joined.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  if (jointed) {
    joined.setAttribute('limb', new THREE.Float32BufferAttribute(limbs, 3));
    joined.setAttribute('garb', new THREE.Float32BufferAttribute(garbs, 2));
  }
  joined.computeVertexNormals();
  return joined;
}

/**
 * A shape given by its corners and its faces, each face by the corners that go round it. Which
 * way round does not matter: every face is turned to look away from `inside`, a point within
 * the shape that all of its faces can be seen from.
 */
function shell(points: readonly Point[], faces: readonly (readonly number[])[], inside: Point): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const face of faces) {
    for (let n = 1; n + 1 < face.length; n++) {
      const a = points[face[0]!]!;
      let b = points[face[n]!]!;
      let c = points[face[n + 1]!]!;
      const normal: Point = [
        (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
        (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
      ];
      const outward = normal[0] * (a[0] - inside[0]) + normal[1] * (a[1] - inside[1]) + normal[2] * (a[2] - inside[2]);
      if (outward < 0) [b, c] = [c, b];
      positions.push(...a, ...b, ...c);
    }
  }
  const made = new THREE.BufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return made;
}

/** A shade of grey as a colour: 1 leaves the thing's own colour as it is. */
function grey(level: number): THREE.Color {
  return new THREE.Color(level, level, level);
}

function cone(radius: number, height: number, at: number, sides = 7): THREE.BufferGeometry {
  return new THREE.ConeGeometry(radius, height, sides).translate(0, at, 0);
}

function lump(radius: number, x: number, y: number, z: number, tall = 1): THREE.BufferGeometry {
  return new THREE.IcosahedronGeometry(radius, 0).scale(1, tall, 1).translate(x, y, z);
}

/** The trunk every tree stands on, whatever its crown, and the colour of its bark. */
export function trunk(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(0.04, 0.06, 0.4, 5).translate(0, 0.2, 0);
}

export const BARK = 0x6b5138;

/** The crowns that keep their needles and their size through the winter. */
export const EVERGREENS: ReadonlySet<string> = new Set(['fir', 'pine']);

/**
 * The crowns of trees. Each stands on a trunk about a third of a tile tall, and is measured
 * from the foot of the tree. The lower parts are a little darker than the upper, as under a
 * high sun.
 */
export const CROWNS: Record<string, () => THREE.BufferGeometry> = {
  /** A fir: three skirts of branches, one over the other. */
  fir: () =>
    join([
      { geometry: cone(0.31, 0.44, 0.44), shade: grey(0.8) },
      { geometry: cone(0.24, 0.4, 0.7), shade: grey(0.92) },
      { geometry: cone(0.16, 0.36, 0.95), shade: grey(1.06) },
    ]),
  /** A pine: tall and narrow, on a longer bare trunk. */
  pine: () =>
    join([
      { geometry: cone(0.21, 0.62, 0.68, 6), shade: grey(0.84) },
      { geometry: cone(0.14, 0.5, 1.04, 6), shade: grey(1.04) },
    ]),
  /** An oak: a broad crown of several rounded masses. */
  oak: () =>
    join([
      { geometry: lump(0.29, 0, 0.58, 0), shade: grey(0.86) },
      { geometry: lump(0.22, 0.19, 0.52, 0.07), shade: grey(0.8) },
      { geometry: lump(0.2, -0.16, 0.55, -0.11), shade: grey(0.9) },
      { geometry: lump(0.2, 0.03, 0.8, 0.02), shade: grey(1.08) },
    ]),
  /** A birch: a slender, upright crown. */
  birch: () =>
    join([
      { geometry: lump(0.2, 0, 0.62, 0, 1.5), shade: grey(0.88) },
      { geometry: lump(0.14, 0.03, 0.93, -0.02, 1.3), shade: grey(1.08) },
    ]),
};

/**
 * A house in two pieces: its walls with all that is on them, in the colours of the houses'
 * painting, and its roof, whose painting is grey and takes the colour of what covers it.
 */
export interface HouseModel {
  walls: THREE.BufferGeometry;
  roof: THREE.BufferGeometry;
  /** What the roof is covered with, which sets its colour. */
  cover: 'tile' | 'thatch';
}

/** The colours of what a roof is covered with: fired tiles, or straw. */
export const HOUSE_COLOURS = { tile: 0xc46f49, thatch: 0xcfb06c } as const;

/**
 * The pieces of the houses' painting, by where each lies in it, counted along its rows from the
 * upper left. What is painted in each is in housepaint.ts.
 */
export const HOUSE_CELLS = {
  frameFront: 0,
  frameBack: 1,
  frameGable: 2,
  tiles: 3,
  thatch: 4,
  stone: 5,
  daub: 6,
  timber: 7,
} as const;
export type HouseCell = keyof typeof HOUSE_CELLS;
export const HOUSE_CELLS_ACROSS = 4;
export const HOUSE_CELLS_DOWN = 2;

export type Point = readonly [x: number, y: number, z: number];
/** A place in a piece of the painting: across it and up it, each from 0 to 1. */
type Place = readonly [across: number, up: number];
/** A part of a piece of the painting: from its left and its foot to its right and its top. */
export type Patch = readonly [left: number, foot: number, right: number, top: number];
const WHOLE: Patch = [0, 0, 1, 1];

/** A shape with the houses' painting on it, built face by face: a house, or the timbers and walls of a mine. */
export class Painted {
  private readonly positions: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colours: number[] = [];
  /** Where the middle of what is being built stands: every corner that follows is moved by this. */
  shift: Point = [0, 0, 0];
  /**
   * For a shape that moves as figures do: the limb every corner that follows belongs to. Once
   * one is named, the shape that is built says for all its corners which limb each moves with.
   */
  limb: Limb | null = null;
  private readonly limbs: number[] = [];
  private jointed = false;

  private corner(point: Point, cell: HouseCell, place: Place, shade: number): void {
    const index = HOUSE_CELLS[cell];
    const column = index % HOUSE_CELLS_ACROSS;
    const row = Math.floor(index / HOUSE_CELLS_ACROSS);
    // A hair inside the piece, so that its neighbours in the painting do not show at its edges.
    const within = (value: number): number => 0.015 + Math.max(0, Math.min(1, value)) * 0.97;
    this.positions.push(point[0] + this.shift[0], point[1] + this.shift[1], point[2] + this.shift[2]);
    this.uvs.push((column + within(place[0])) / HOUSE_CELLS_ACROSS, 1 - (row + 1 - within(place[1])) / HOUSE_CELLS_DOWN);
    this.colours.push(shade, shade, shade);
    const limb = this.limb ?? STIFF;
    if (this.limb) this.jointed = true;
    this.limbs.push(limb[0], limb[1], limb[2]);
  }

  /** A three-cornered face. Its corners go round against the clock as seen from outside. */
  tri(a: Point, atA: Place, b: Point, atB: Place, c: Point, atC: Place, cell: HouseCell, shade = 1): void {
    this.corner(a, cell, atA, shade);
    this.corner(b, cell, atB, shade);
    this.corner(c, cell, atC, shade);
  }

  /**
   * A four-cornered face, with a part of a piece of the painting on it: its lower left, lower
   * right, upper right and upper left corner as seen from outside.
   */
  face(ll: Point, lr: Point, ur: Point, ul: Point, cell: HouseCell, part: Patch = WHOLE, shade = 1): void {
    const [left, foot, right, top] = part;
    this.tri(ll, [left, foot], lr, [right, foot], ur, [right, top], cell, shade);
    this.tri(ll, [left, foot], ur, [right, top], ul, [left, top], cell, shade);
  }

  /** A block standing square to the house, with the same part of the painting on its four sides and its top. */
  block(low: Point, high: Point, cell: HouseCell, part: Patch = WHOLE, shade = 1): void {
    const [x0, y0, z0] = low;
    const [x1, y1, z1] = high;
    this.face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], cell, part, shade);
    this.face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], cell, part, shade);
    this.face([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], cell, part, shade);
    this.face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], cell, part, shade);
    this.face([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], cell, part, shade * 0.9);
  }

  /**
   * A squared timber from one point to another, lying or leaning any way: `wide` is how thick
   * it is upward, or from side to side for one that stands, and `deep` how thick the other
   * way. The painting runs along it on its four sides, and its two ends are a shade darker.
   */
  beam(from: Point, to: Point, wide: number, deep: number, cell: HouseCell, part: Patch = WHOLE, shade = 1): void {
    const long = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    const along: Point = [(to[0] - from[0]) / long, (to[1] - from[1]) / long, (to[2] - from[2]) / long];
    // Square to its length: upward for a timber that lies, sideways for one that stands.
    const toward: Point = Math.abs(along[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const share = toward[0] * along[0] + toward[1] * along[1] + toward[2] * along[2];
    const raw: Point = [toward[0] - along[0] * share, toward[1] - along[1] * share, toward[2] - along[2] * share];
    const size = Math.hypot(raw[0], raw[1], raw[2]);
    const up: Point = [raw[0] / size, raw[1] / size, raw[2] / size];
    const out: Point = [
      along[1] * up[2] - along[2] * up[1],
      along[2] * up[0] - along[0] * up[2],
      along[0] * up[1] - along[1] * up[0],
    ];
    /** A corner of it: at which end, on which of its two sides upward, and on which the other way. */
    const at = (end: number, high: number, far: number): Point => {
      const base = end ? to : from;
      const u = ((high ? 1 : -1) * wide) / 2;
      const o = ((far ? 1 : -1) * deep) / 2;
      return [base[0] + up[0] * u + out[0] * o, base[1] + up[1] * u + out[1] * o, base[2] + up[2] * u + out[2] * o];
    };
    this.face(at(0, 0, 1), at(1, 0, 1), at(1, 1, 1), at(0, 1, 1), cell, part, shade);
    this.face(at(1, 0, 0), at(0, 0, 0), at(0, 1, 0), at(1, 1, 0), cell, part, shade);
    this.face(at(0, 1, 1), at(1, 1, 1), at(1, 1, 0), at(0, 1, 0), cell, part, shade * 0.92);
    this.face(at(0, 0, 0), at(1, 0, 0), at(1, 0, 1), at(0, 0, 1), cell, part, shade * 0.72);
    this.face(at(1, 0, 1), at(1, 0, 0), at(1, 1, 0), at(1, 1, 1), cell, part, shade * 0.8);
    this.face(at(0, 0, 0), at(0, 0, 1), at(0, 1, 1), at(0, 1, 0), cell, part, shade * 0.8);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
    if (this.jointed) geometry.setAttribute('limb', new THREE.Float32BufferAttribute(this.limbs, 3));
    geometry.computeVertexNormals();
    return geometry;
  }
}

/** How a house's walls are built, as which pieces of the painting go on which wall. */
interface Walling {
  front: readonly [HouseCell, Patch];
  back: readonly [HouseCell, Patch];
  end: readonly [HouseCell, Patch];
  /** The three corners of a gable in its piece: the two at the eaves, and the one at the ridge. */
  gable: readonly [HouseCell, readonly [Place, Place, Place]];
}

/** Oak frames filled with plaster, on a footing of stone. */
const FRAMED: Walling = {
  front: ['frameFront', WHOLE],
  back: ['frameBack', WHOLE],
  end: ['frameGable', [0, 0, 1, 0.5]],
  gable: ['frameGable', [[0, 0.5], [1, 0.5], [0.5, 1]]],
};

/** Plain daub. Only the front has the door; the rest is the bare upper left of that piece. */
const DAUBED: Walling = {
  front: ['daub', WHOLE],
  back: ['daub', [0.02, 0.5, 0.4, 0.93]],
  end: ['daub', [0.02, 0.5, 0.4, 0.93]],
  gable: ['daub', [[0.02, 0.52], [0.4, 0.52], [0.21, 0.93]]],
};

/** The four walls of one floor of a house: `long` along x, `wide` along z, from `foot` up to `top`. */
function storey(shape: Painted, walling: Walling, long: number, wide: number, foot: number, top: number): void {
  const x = long / 2;
  const z = wide / 2;
  shape.face([-x, foot, z], [x, foot, z], [x, top, z], [-x, top, z], ...walling.front);
  shape.face([x, foot, -z], [-x, foot, -z], [-x, top, -z], [x, top, -z], ...walling.back);
  shape.face([x, foot, z], [x, foot, -z], [x, top, -z], [x, top, z], ...walling.end);
  shape.face([-x, foot, -z], [-x, foot, z], [-x, top, z], [-x, top, -z], ...walling.end);
}

/** How a roof is laid, by what covers it: how far it reaches past the walls, and how thick it is at its edge. */
const ROOFING = {
  tile: { cell: 'tiles', eave: 0.06, verge: 0.05, thick: 0.024 },
  thatch: { cell: 'thatch', eave: 0.09, verge: 0.06, thick: 0.055 },
} as const;

/**
 * The gables and the roof over walls that end at `top`: two slopes from the ridge down past the
 * walls, the thickness of the roof showing at its edges, and a cap along the ridge. A tiled
 * roof has oak boards along its sloping edges, which belong to the walls; a thatched one shows
 * its straw there.
 */
function roofOver(
  walls: Painted,
  roof: Painted,
  walling: Walling,
  long: number,
  wide: number,
  top: number,
  rise: number,
  cover: 'tile' | 'thatch',
): void {
  const { cell, eave, verge, thick } = ROOFING[cover];
  const x = long / 2;
  const z = wide / 2;
  const ridge = top + rise;
  const [gableCell, [atLeft, atRight, atRidge]] = walling.gable;
  walls.tri([x, top, z], atLeft, [x, top, -z], atRight, [x, ridge, 0], atRidge, gableCell);
  walls.tri([-x, top, -z], atLeft, [-x, top, z], atRight, [-x, ridge, 0], atRidge, gableCell);

  const end = x + verge;
  const out = z + eave;
  const low = top - (eave * rise) / z;
  for (const side of [1, -1]) {
    // The slope, from the eaves up to the ridge; then the edge of the roof under the eaves.
    roof.face([-end * side, low, out * side], [end * side, low, out * side], [end * side, ridge, 0], [-end * side, ridge, 0], cell);
    roof.face(
      [-end * side, low - thick, out * side],
      [end * side, low - thick, out * side],
      [end * side, low, out * side],
      [-end * side, low, out * side],
      cell,
      [0, 0, 1, 0.1],
      0.6,
    );
    // The sloping edges at either end: boards on a tiled roof, the straw itself on a thatched one.
    const edge = cover === 'tile' ? walls : roof;
    const board: HouseCell = cover === 'tile' ? 'timber' : cell;
    const deep = cover === 'tile' ? 0.04 : thick;
    const dim = cover === 'tile' ? 1 : 0.62;
    edge.face([end * side, low - deep, out * side], [end * side, ridge - deep, 0], [end * side, ridge, 0], [end * side, low, out * side], board, [0, 0, 1, 0.14], dim);
    edge.face([-end * side, ridge - deep, 0], [-end * side, low - deep, out * side], [-end * side, low, out * side], [-end * side, ridge, 0], board, [0, 0, 1, 0.14], dim);
  }
  roof.block([-end, ridge - 0.012, -0.024], [end, ridge + 0.02, 0.024], cell, [0, 0.9, 1, 1], 0.72);
}

/** A chimney of rubble stone from `foot` up to `top`, with a cap that stands out a little. */
function stack(shape: Painted, x: number, z: number, foot: number, top: number): void {
  shape.block([x - 0.045, foot, z - 0.045], [x + 0.045, top - 0.022, z + 0.045], 'stone', [0, 0, 0.3, 1]);
  shape.block([x - 0.056, top - 0.022, z - 0.056], [x + 0.056, top, z + 0.056], 'stone', [0, 0, 0.3, 0.12], 0.78);
}

/** What a house is like: its walls, its roof, and whether it has a chimney or a floor above. */
interface HousePlan {
  walling: Walling;
  long: number;
  wide: number;
  /** How high the walls stand, and how much higher the ridge is than the eaves. */
  tall: number;
  rise: number;
  cover: 'tile' | 'thatch';
  /** Where its chimney stands: against one end wall, or through the roof by the ridge. */
  chimney?: 'end' | 'ridge';
  /** A floor above, which juts out over the one below on every side. */
  upper?: { long: number; wide: number; tall: number };
}

/**
 * A house of the Middle Ages. It stands on the ground with its middle at the origin, its ridge
 * along x and its door in the long wall that faces +z. Its roof is steep, as roofs were that
 * had to shed rain from tiles or straw.
 */
function medieval(plan: HousePlan): HouseModel {
  const walls = new Painted();
  const roof = new Painted();
  storey(walls, plan.walling, plan.long, plan.wide, 0, plan.tall);
  let { long, wide } = plan;
  let top = plan.tall;
  if (plan.upper) {
    // The floor above rests on a beam that runs all round, proud of the wall below.
    long = plan.upper.long;
    wide = plan.upper.wide;
    walls.block([-long / 2, top - 0.02, -wide / 2], [long / 2, top + 0.015, wide / 2], 'timber', [0, 0, 1, 0.12]);
    storey(walls, FRAMED, long, wide, top + 0.015, top + plan.upper.tall);
    top += plan.upper.tall;
  }
  roofOver(walls, roof, plan.upper ? FRAMED : plan.walling, long, wide, top, plan.rise, plan.cover);
  if (plan.chimney === 'end') stack(walls, long / 2 + 0.04, -wide * 0.08, 0, top + plan.rise + 0.09);
  if (plan.chimney === 'ridge') stack(walls, long * 0.22, -wide * 0.16, top, top + plan.rise + 0.1);
  return { walls: walls.build(), roof: roof.build(), cover: plan.cover };
}

/**
 * The town hall: a house of two floors, timber framing over stone, under a roof of tiles, from
 * the top of which the banner of whoever holds the place flies. It stands on the ground with
 * its middle over the origin and its door to +z. It comes in two pieces, walls and roof: the
 * roof is drawn in white, to be given its colour, and its snow, by what it is drawn with.
 */
export function townHall(): HallModel {
  // Quaternius's Fantasy House: two floors of timber framing over stone, under a roof of
  // tiles, its door at +z. Its file stands it on the ground, its middle over the origin.
  const name = 'fantasy-house';
  const span = Math.max(...importedSpan(name).filter((_, axis) => axis !== 1));
  const scale = HALL_LONG / span;
  const fit = (geometry: THREE.BufferGeometry): THREE.BufferGeometry => {
    geometry.computeBoundingBox();
    return geometry;
  };
  const walls = fit(importedGeometry(name, { except: [HALL_ROOF] }).scale(scale, scale, scale));
  // The roof is drawn in white, and takes its colour, and the snow, from what it is drawn with.
  const roofColour = new THREE.Color();
  const roof = fit(
    importedGeometry(name, {
      only: [HALL_ROOF],
      recolour: (shade) => {
        roofColour.setRGB(shade[0], shade[1], shade[2], THREE.SRGBColorSpace);
        return [1, 1, 1];
      },
    }).scale(scale, scale, scale),
  );
  // The banner flies from the highest point of the roof.
  const corners = roof.getAttribute('position');
  let top: Point = [0, 0, 0];
  for (let n = 0; n < corners.count; n++) {
    if (corners.getY(n) > top[1]) top = [corners.getX(n), corners.getY(n), corners.getZ(n)];
  }
  return { walls, roof, roofColour, top };
}

/** How long a town hall of a village is, along its longer side, in tiles: a hamlet's is smaller, a town's larger. */
const HALL_LONG = 0.8;
/** The material of the Fantasy House that is its roof. */
const HALL_ROOF = 'RoofTiles';

/** A town hall: its walls in their own colours, its roof, the colour of the roof, and where on it the banner stands. */
export interface HallModel {
  walls: THREE.BufferGeometry;
  roof: THREE.BufferGeometry;
  roofColour: THREE.Color;
  top: Point;
}

/** How tall a windmill stands, to the tip of its highest sail, in tiles. */
const MILL_TALL = 1.7;
/** Where the middle of the windmill's tower is, in the measure of its file, seen from above. */
const MILL_FOOT = [-0.754, 0.748] as const;

/**
 * A windmill of the countryside, in the colours it came with: a round tower under a cap, and
 * four sails, which stand still. It stands on the ground with its tower over the origin.
 */
export function windmill(): THREE.BufferGeometry {
  const name = 'windmill';
  const span = importedSpan(name);
  const scale = MILL_TALL / span[1]!;
  const geometry = importedGeometry(name);
  geometry.computeBoundingBox();
  const low = geometry.boundingBox!.min.y;
  return geometry.translate(-MILL_FOOT[0], -low, -MILL_FOOT[1]).scale(scale, scale, scale);
}

/** How long a sheep is, nose to tail, in tiles: three quarters of the height of a man. */
const SHEEP_LONG = 0.3;

/** A sheep, white with a black face: standing on the ground, its middle over the origin, its head to +z. */
export function sheepModel(): THREE.BufferGeometry {
  const name = 'sheep';
  const scale = SHEEP_LONG / importedSpan(name)[2]!;
  const geometry = importedGeometry(name);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  return geometry
    .translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2)
    .scale(scale, scale, scale);
}

/** The houses of a settlement. Each fits on one tile, with room to walk around it. */
export const HOUSES: Record<string, () => HouseModel> = {
  /** A timber-framed cottage under a steep tiled roof, its chimney against one end. */
  cottage: () => medieval({ walling: FRAMED, long: 0.5, wide: 0.4, tall: 0.25, rise: 0.27, cover: 'tile', chimney: 'end' }),
  /** A long, low timber-framed house under thatch. */
  longhouse: () => medieval({ walling: FRAMED, long: 0.68, wide: 0.36, tall: 0.2, rise: 0.25, cover: 'thatch' }),
  /** A small hut of daub under thatch that comes down low. */
  hut: () => medieval({ walling: DAUBED, long: 0.42, wide: 0.36, tall: 0.19, rise: 0.26, cover: 'thatch' }),
  /** A house of two floors, the upper jutting out over the lower, under tiles. */
  townhouse: () =>
    medieval({
      walling: FRAMED,
      long: 0.42,
      wide: 0.36,
      tall: 0.24,
      rise: 0.3,
      cover: 'tile',
      chimney: 'ridge',
      upper: { long: 0.5, wide: 0.44, tall: 0.22 },
    }),
};

/**
 * A person in two pieces. His clothes take the colour of what he wears, where he is in
 * uniform: a tunic, sleeves, and hose in a darker shade of it. The rest of him keeps colours
 * of its own: head, helmet, hands and belt. His boots and his hair do too, and a villager's
 * clothes, but which colours those are is said for each person as he is drawn, as is which
 * cap he has on, if any: see `GARB`, and `bodies.ts`. Every corner of both pieces says which
 * limb it belongs to, and `figures.ts` moves him by that: he walks, and looks about him when
 * he stands.
 */
export interface FigureModel {
  clothes: THREE.BufferGeometry;
  rest: THREE.BufferGeometry;
}

const SKIN = 0xd9b08c;
const NOSE = 0xc49a78;
const STEEL = 0xaeb6bc;
const LEATHER = 0x4a3524;

/**
 * Where a figure of the usual size is jointed, and where his hands are: how high his hips,
 * his shoulders and his neck are, how far to the side a shoulder is, how far out a hanging
 * arm leans, and how far it is from the shoulder to the middle of the hand.
 */
export const JOINTS = { hip: 0.155, shoulder: 0.285, neck: 0.3, across: 0.1, lean: 0.12, reach: 0.133 } as const;

/** How tall a figure of the usual size stands, to the top of his head. */
export const STATURE = 0.41;

/** How far behind the middle of the head the middle of a cap is: it sits over the hair as well. */
const CAP_BACK = -0.012;

/**
 * The caps of a village, as people of the countryside have them on. Each is made on the head
 * of a figure of the usual size, of shapes in lighter and darker shades of the one colour
 * that is the cap's own; all of them are wide enough to go over the hair.
 */
const CAPS: Record<string, () => Part[]> = {
  /**
   * A šajkača: a cap of cloth shaped like a boat turned over, pointed before and behind,
   * with a fold along its top from front to back between two ridges.
   */
  sajkaca: () => {
    const foot = 0.386;
    const top = 0.446;
    const wide = 0.066;
    const fold = 0.03;
    const at = (share: number): number => CAP_BACK + 0.084 * share;
    const points: Point[] = [
      // Round its edge: the point in front, then by the right to the point behind, and back by the left.
      [0, foot, at(1)],
      [wide, foot, at(0.45)],
      [wide, foot, at(-0.45)],
      [0, foot, at(-1)],
      [-wide, foot, at(-0.45)],
      [-wide, foot, at(0.45)],
      // Round its top the same way: the two peaks, and the ends of the ridges.
      [0, top - 0.008, at(0.9)],
      [wide * 0.66, top, at(0.42)],
      [wide * 0.66, top, at(-0.42)],
      [0, top - 0.008, at(-0.9)],
      [-wide * 0.66, top, at(-0.42)],
      [-wide * 0.66, top, at(0.42)],
      // The two ends of the fold between the ridges.
      [0, top - fold, at(0.42)],
      [0, top - fold, at(-0.42)],
    ];
    const inside: Point = [0, foot + 0.004, CAP_BACK];
    const sides = [0, 1, 2, 3, 4, 5].map((n) => [n, (n + 1) % 6, 6 + ((n + 1) % 6), 6 + n]);
    return [
      { geometry: shell(points, sides, inside), shade: grey(0.86) },
      {
        geometry: shell(points, [[7, 8, 13, 12], [11, 12, 13, 10], [6, 7, 12], [6, 12, 11], [9, 13, 8], [9, 10, 13]], inside),
        shade: grey(1.12),
      },
    ];
  },
  /** A šubara: a tall cap of lambskin, a little narrower at the top than at the brow. */
  subara: () => [
    { geometry: new THREE.CylinderGeometry(0.058, 0.07, 0.07, 6, 1, true).translate(0, 0.419, CAP_BACK) },
    { geometry: new THREE.ConeGeometry(0.058, 0.022, 6, 1, true).translate(0, 0.465, CAP_BACK), shade: grey(0.88) },
  ],
  /** A hat of felt or straw: a low crown, and a brim wide enough to keep the sun off the face. */
  hat: () => [
    // The brim is a cone so low that it is all but flat, highest where the crown stands on it.
    { geometry: new THREE.ConeGeometry(0.11, 0.014, 8).translate(0, 0.395, CAP_BACK), shade: grey(0.82) },
    { geometry: new THREE.CylinderGeometry(0.05, 0.062, 0.05, 6, 1, true).translate(0, 0.417, CAP_BACK) },
    { geometry: new THREE.ConeGeometry(0.05, 0.008, 6, 1, true).translate(0, 0.446, CAP_BACK), shade: grey(0.9) },
  ],
  /** A knitted cap, close on the head: its edge turned up, and rounded off toward the top. */
  knitted: () => [
    { geometry: new THREE.CylinderGeometry(0.07, 0.07, 0.016, 6, 1, true).translate(0, 0.388, CAP_BACK), shade: grey(0.78) },
    { geometry: new THREE.CylinderGeometry(0.05, 0.07, 0.03, 6, 1, true).translate(0, 0.411, CAP_BACK) },
    { geometry: new THREE.ConeGeometry(0.05, 0.02, 6, 1, true).translate(0, 0.436, CAP_BACK), shade: grey(0.92) },
  ],
};

/** The kinds of cap there are, in the order `GARB.cap` counts them in. */
export const CAP_KINDS: readonly string[] = Object.keys(CAPS);

/**
 * A person some four tenths of a tile tall, standing on the ground at the origin and looking
 * along +z: boots, legs, a belted tunic, arms that hang a little out from his sides and end
 * in hands, and a head with a face to it, under hair or under a helmet. His right is at -x.
 * With `caps` he has every kind of cap on his head at once: of those, only the one that is
 * his is drawn, or none.
 */
function person(helmet: boolean, size = 1, caps = false): FigureModel {
  const { hip, shoulder, neck, across, lean, reach } = JOINTS;
  const hips = (side: number): Limb => [hip * size, LIMB.leg, side];
  const shoulders = (side: number): Limb => [shoulder * size, LIMB.arm, side];
  const head: Limb = [neck * size, LIMB.head, 0];
  /** Something of an arm: made hanging straight down from the shoulder, then leant out and put in its place. */
  const onArm = (side: number, shape: THREE.BufferGeometry): THREE.BufferGeometry =>
    shape.rotateZ(side * lean).translate(side * across, shoulder, 0);

  const clothes: Part[] = [
    // The tunic: flat in front and behind, wider at the hem. A soldier is broader in the shoulder.
    {
      geometry: new THREE.CylinderGeometry(helmet ? 0.08 : 0.07, 0.09, 0.17, 6)
        .rotateY(Math.PI / 6)
        .scale(1, 1, 0.74)
        .translate(0, 0.215, 0),
      limb: STIFF,
      garb: GARB.tunic,
    },
  ];
  const rest: Part[] = [
    {
      geometry: new THREE.CylinderGeometry(0.086, 0.089, 0.024, 6, 1, true)
        .rotateY(Math.PI / 6)
        .scale(1, 1, 0.76)
        .translate(0, 0.176, 0),
      shade: LEATHER,
      limb: STIFF,
    },
    // Few faces to a head: there are many heads, and each is small in the picture.
    { geometry: new THREE.IcosahedronGeometry(0.058, 0).translate(0, 0.352, 0), shade: SKIN, limb: head },
  ];
  for (const side of [-1, 1]) {
    clothes.push(
      // The hose are painted as light as the tunic: a uniform's are made darker as they are drawn.
      { geometry: new THREE.BoxGeometry(0.046, 0.13, 0.05).translate(side * 0.034, 0.095, 0), limb: hips(side), garb: GARB.hose },
      {
        geometry: onArm(side, new THREE.BoxGeometry(0.036, 0.115, 0.042).translate(0, -0.0575, 0)),
        shade: grey(0.82),
        limb: shoulders(side),
        garb: GARB.tunic,
      },
    );
    rest.push(
      // A boot reaches forward of the leg: that is what shows which way he walks.
      { geometry: new THREE.BoxGeometry(0.05, 0.04, 0.082).translate(side * 0.034, 0.02, 0.013), limb: hips(side), garb: GARB.shoes },
      { geometry: onArm(side, new THREE.BoxGeometry(0.03, 0.036, 0.036).translate(0, -reach, 0)), shade: SKIN, limb: shoulders(side) },
    );
  }
  if (helmet) {
    rest.push(
      // A pointed steel cap, a guard for the neck behind and one for the nose in front.
      { geometry: new THREE.CylinderGeometry(0.02, 0.068, 0.062, 6).translate(0, 0.397, -0.003), shade: STEEL, limb: head },
      { geometry: new THREE.BoxGeometry(0.1, 0.05, 0.026).translate(0, 0.348, -0.049), shade: STEEL, limb: head },
      { geometry: new THREE.BoxGeometry(0.014, 0.046, 0.014).translate(0, 0.356, 0.058), shade: STEEL, limb: head },
    );
  } else {
    rest.push(
      // Hair over the top of the head and down the back of it: the face is what it leaves bare.
      { geometry: new THREE.IcosahedronGeometry(0.062, 0).scale(1, 0.7, 1).translate(0, 0.374, -0.016), limb: head, garb: GARB.hair },
      { geometry: new THREE.BoxGeometry(0.014, 0.02, 0.016).translate(0, 0.346, 0.058), shade: NOSE, limb: head },
    );
    if (caps) {
      CAP_KINDS.forEach((kind, nth) => {
        for (const part of CAPS[kind]!()) rest.push({ ...part, limb: head, garb: GARB.cap + nth });
      });
    }
  }
  const model = { clothes: join(clothes, hip * size), rest: join(rest, hip * size) };
  if (size !== 1) {
    model.clothes.scale(size, size, size);
    model.rest.scale(size, size, size);
  }
  return model;
}

/** How much taller than his men a captain is: his boat is as much bigger than theirs. */
export const CAPTAIN_SIZE = 1.4;

/**
 * Where a man of the usual size sits in his boat to row: this far below where he would stand
 * on the water, so that his hips are on the thwart, and this far forward of the middle of
 * the boat, his back to the bow.
 */
export const SEAT = { down: 0.07, forward: 0.08 } as const;

/** The people of the island. A fresh pair of pieces is made for whoever asks. */
export const FIGURES = {
  /** Somebody of a settlement: bare-headed, or in whichever cap is his. */
  villager: (): FigureModel => person(false, 1, true),
  /** A soldier, in a helmet. */
  soldier: (): FigureModel => person(true),
  /** A messenger: slighter than a soldier, and bare-headed. */
  runner: (): FigureModel => person(false, 0.87),
  /** The captain of an army on the map: a soldier, and taller than his men. */
  captain: (): FigureModel => person(true, CAPTAIN_SIZE),
};

/**
 * How far forward an archer holds out the arm with the bow when he shoots, as a turn of the
 * arm about the shoulder; and how far a man lifts the arm he carries a load with.
 */
export const BOW_ARM = 1.45;
export const LOAD_ARM = 2.5;

/** How far forward of upright a thing in the hand is held when the arm hangs: it points ahead and a little up. */
const HELD = 1;

/**
 * Puts something into the right hand of a figure of the usual size. It is given standing on
 * end, the hand around it at the origin, and is held low, pointing forward and a little up.
 * It moves with the arm: as the arm comes up it stands on end and then lies back over the
 * shoulder, ready to come down. `size` makes it for a bigger man.
 */
function inRightHand(parts: readonly Part[], size = 1): THREE.BufferGeometry {
  const { shoulder, across, lean, reach } = JOINTS;
  const limb: Limb = [shoulder * size, LIMB.arm, -1];
  const made = join(parts.map((part) => ({ ...part, limb })), JOINTS.hip * size)
    .rotateX(HELD)
    .translate(-across - Math.sin(lean) * reach, shoulder - Math.cos(lean) * reach, 0.012);
  if (size !== 1) made.scale(size, size, size);
  return made;
}

/**
 * A model made from a file, put as the game wants it: the point `grip` of it, in the file's
 * own measure, at the origin; turned from how the file lies to how the game wants it; and made
 * `scale` times as large. `taking` says which of its triangles, and in what colours.
 */
function fromFile(name: string, grip: Point, turn: THREE.Matrix4, scale: number, taking?: Taking): THREE.BufferGeometry {
  return importedGeometry(name, taking)
    .translate(-grip[0], -grip[1], -grip[2])
    .applyMatrix4(turn)
    .scale(scale, scale, scale);
}

/** As a file lies, unturned. */
const AS_IT_IS = new THREE.Matrix4();

/** Zsky's bow: the middle of its grip, and how long it is from tip to tip, in its file's measure; and how long it is in tiles. */
const BOW_GRIP: Point = [-0.28, 0, 0];
const BOW_SPAN = 4.764;
const BOW_LONG = 0.22;

/**
 * The short sword of joney_lol: standing on end in its file, its blade's flat facing +z. The
 * middle of its grip, and how long its blade is from the guard to the point, in its measure.
 */
const SWORD_GRIP: Point = [4.042, -0.264, -0.355];
const SWORD_BLADE = 2.54;
/** How long the blade of a sword of steel is, and of one of wood, in tiles. */
const STEEL_BLADE = 0.22;
const WOODEN_BLADE = 0.18;
/** The woods of a sword whittled to the same shape: pale where its blade is cut, darker at the guard and the grip. */
const WHITTLED: Readonly<Record<'blade' | 'guard' | 'grip', Shade>> = {
  blade: [0.765, 0.608, 0.384],
  guard: [0.561, 0.424, 0.259],
  grip: [0.42, 0.318, 0.22],
};

/** A shade of the steel sword as the same part of one of wood: its light blade, its brown grip, its dark guard and pommel. */
function whittled(shade: Shade): Shade {
  const [r, g, b] = shade;
  if ((r + g + b) / 3 > 0.45) return WHITTLED.blade;
  return r > b + 0.12 ? WHITTLED.grip : WHITTLED.guard;
}

/** How a thing of steel is drawn, so that it shines a little: for the batch a sword of steel is shown in. */
export const STEEL_LOOK = { roughness: 0.45, metalness: 0.4 } as const;

/**
 * What a figure of the usual size carries, or sits in. Each is made where it is when he stands
 * at ease, and moves with a limb of his: a sword with his right arm, a bow with his left.
 */
export const CARRIED = {
  /**
   * A sword of steel, as a settlement with a mine makes them: a short sword with a pointed
   * blade, a curved guard, a wrapped grip and a pommel (joney_lol's, from a file), a little
   * longer than the wooden one it takes the place of. In the right hand, as `inRightHand`
   * says. `size` makes one for a bigger man.
   */
  sword(size = 1): THREE.BufferGeometry {
    return inRightHand([{ geometry: fromFile('short-sword', SWORD_GRIP, AS_IT_IS, STEEL_BLADE / SWORD_BLADE) }], size);
  },
  /**
   * The sword every soldier begins with: the same shape whittled from wood, pale where it is
   * cut, and a little shorter than one of steel. It strikes as hard as his bare hands did:
   * the rules know only of swords of steel.
   */
  woodenSword(size = 1): THREE.BufferGeometry {
    const geometry = fromFile('short-sword', SWORD_GRIP, AS_IT_IS, WOODEN_BLADE / SWORD_BLADE, { recolour: whittled });
    return inRightHand([{ geometry }], size);
  },
  /**
   * A bow in the left hand: Zsky's, from a file, with a grip and a string. It is made as the
   * archer holds it to shoot, upright at arm's length, and then let down with the arm:
   * carried, it lies level at his side.
   */
  bow(): THREE.BufferGeometry {
    const { hip, shoulder, across, lean, reach } = JOINTS;
    const limb: Limb = [shoulder, LIMB.arm, 1];
    // Where the hand is with the arm held out, measured from the shoulder joint's height.
    const drop = Math.cos(lean) * reach;
    const handY = shoulder - drop * Math.cos(BOW_ARM);
    const handZ = drop * Math.sin(BOW_ARM);
    // In its file the bow stands on end with its string at +x: turned, its grip is furthest
    // forward and its string toward the archer.
    const geometry = fromFile('longbow', BOW_GRIP, new THREE.Matrix4().makeRotationY(Math.PI / 2), BOW_LONG / BOW_SPAN);
    const made = join([{ geometry, limb }], hip);
    return made
      .translate(across + Math.sin(lean) * reach, handY, handZ)
      .translate(0, -shoulder, 0)
      .rotateX(BOW_ARM)
      .translate(0, shoulder, 0);
  },
  /** What a man brings home on his right shoulder: a short log, or as much ore. */
  load(): THREE.BufferGeometry {
    return join([{ geometry: new THREE.BoxGeometry(0.062, 0.062, 0.22).translate(-0.072, 0.335, 0.01), limb: STIFF }], JOINTS.hip);
  },
  /**
   * A rowing boat for one, built of overlapping planks as boats of the north were: pointed at
   * both ends, where stem and stern post stand up high, two planks to a side under a rail,
   * boards in the bottom, a thwart to sit on and one more aft, and a pair of oars on their
   * pins. Its bow is at +z. It wears the houses' painting, as oak, and is seen from within
   * as from without. `size` makes one for a bigger man.
   */
  boat(size = 1): THREE.BufferGeometry {
    const built = new Painted();
    // From stern to bow, station by station: where along the boat, half its breadth there,
    // how high its side stands, how high the turn of its bilge is, and how deep its keel.
    const stations = [
      [-0.27, 0, 0.19, 0.1, 0.03],
      [-0.18, 0.072, 0.124, 0.052, -0.018],
      [-0.065, 0.115, 0.105, 0.04, -0.035],
      [0.065, 0.115, 0.105, 0.04, -0.035],
      [0.18, 0.072, 0.124, 0.052, -0.018],
      [0.27, 0, 0.2, 0.1, 0.03],
    ] as const;
    for (let n = 0; n + 1 < stations.length; n++) {
      const [z0, wide0, side0, bilge0, keel0] = stations[n]!;
      const [z1, wide1, side1, bilge1, keel1] = stations[n + 1]!;
      const from = n / (stations.length - 1);
      const to = (n + 1) / (stations.length - 1);
      for (const hand of [-1, 1]) {
        const low0: Point = [hand * wide0 * 0.8, bilge0, z0];
        const low1: Point = [hand * wide1 * 0.8, bilge1, z1];
        const top0: Point = [hand * wide0, side0, z0];
        const top1: Point = [hand * wide1, side1, z1];
        // The lower plank, from the keel to the turn of the bilge, and the upper, lighter, to the rail.
        built.face([0, keel0, z0], [0, keel1, z1], low1, low0, 'timber', [from, 0, to, 0.3], 2);
        built.face(low0, low1, top1, top0, 'timber', [from, 0.35, to, 0.65], 2.5);
        built.face(
          top0,
          top1,
          [hand * wide1 * 0.84, side1 + 0.006, z1],
          [hand * wide0 * 0.84, side0 + 0.006, z0],
          'timber',
          [from, 0.7, to, 0.78],
          3.3,
        );
      }
      // The boards in the bottom, where the boat is wide enough to have any.
      if (wide0 > 0 && wide1 > 0) {
        built.face(
          [-wide0 * 0.5, 0.02, z0],
          [wide0 * 0.5, 0.02, z0],
          [wide1 * 0.5, 0.02, z1],
          [-wide1 * 0.5, 0.02, z1],
          'timber',
          [from, 0.8, to, 1],
          1.6,
        );
      }
    }
    // Stern post and stem, the stem a little the taller.
    built.beam([0, 0, -0.268], [0, 0.235, -0.286], 0.02, 0.018, 'timber', [0, 0, 0.5, 0.1], 2.1);
    built.beam([0, 0, 0.268], [0, 0.255, 0.288], 0.02, 0.018, 'timber', [0, 0, 0.5, 0.1], 2.1);
    // The thwart he sits on, and one more aft of it.
    built.beam([-0.097, 0.079, SEAT.forward], [0.097, 0.079, SEAT.forward], 0.012, 0.05, 'timber', [0, 0.1, 0.4, 0.2], 3);
    built.beam([-0.062, 0.088, -0.16], [0.062, 0.088, -0.16], 0.012, 0.04, 'timber', [0.5, 0.1, 0.9, 0.2], 2.8);
    // The oars: each lies on its pin on the rail, its loom inboard and its blade out over the water.
    for (const hand of [-1, 1]) {
      built.limb = [0.115 * size, LIMB.oar, hand];
      built.beam([hand * 0.05, 0.133, 0], [hand * 0.33, 0.05, 0], 0.012, 0.012, 'timber', [0, 0.2, 1, 0.24], 3.2);
      built.beam([hand * 0.31, 0.056, 0], [hand * 0.405, 0.027, 0], 0.036, 0.008, 'timber', [0, 0.3, 0.3, 0.4], 3.5);
    }
    built.limb = null;
    const shape = built.build();
    if (size !== 1) shape.scale(size, size, size);
    return shape;
  },
};

/** What the tools made in code are made of: the wood of a shaft, and old iron. */
const SHAFT = 0x8f6c42;
const IRON = 0x5c6368;

/** A shaft standing on end through the hand: from so far below it to so far above. */
function shaft(from: number, to: number, thick = 0.018): Part {
  return { geometry: new THREE.BoxGeometry(thick, to - from, thick).translate(0, (from + to) / 2, 0), shade: SHAFT };
}

/**
 * What the people of a village take up when it is attacked: the tools that are in any village.
 * None of them is a weapon, and none adds anything to how its bearer fights. Each is held in
 * the right hand as a sword is, and comes down with the arm. They are made standing on end:
 * what a tool strikes with is at the top, and reaches forward where it has a blade.
 */
export const TOOLS: Record<string, () => THREE.BufferGeometry> = {
  /**
   * A scythe: FloopBadModels123's, from a file, a long crooked snath with a broad curved
   * blade at its end. In its file the snath runs from low behind to high ahead, the blade
   * standing up from its end: it is stood on end, its blade ahead.
   */
  scythe: () =>
    inRightHand([
      {
        geometry: fromFile(
          'scythe',
          SCYTHE_GRIP,
          new THREE.Matrix4().makeRotationY(Math.PI).multiply(new THREE.Matrix4().makeRotationX(SCYTHE_TILT)),
          SCYTHE_SCALE,
        ),
      },
    ]),
  /** A pitchfork: a long shaft, a crosspiece and three tines of iron. */
  pitchfork: () =>
    inRightHand([
      shaft(-0.15, 0.24),
      { geometry: new THREE.BoxGeometry(0.07, 0.012, 0.012).translate(0, 0.24, 0), shade: IRON },
      ...[-0.03, 0, 0.03].map(
        (aside): Part => ({ geometry: new THREE.BoxGeometry(0.011, 0.085, 0.011).translate(aside, 0.282, 0), shade: IRON }),
      ),
    ]),
  /** A hoe: a long shaft with a plate of iron across its end, turned a little back toward the hand. */
  hoe: () =>
    inRightHand([
      shaft(-0.15, 0.25),
      { geometry: new THREE.BoxGeometry(0.05, 0.012, 0.065).rotateX(0.35).translate(0, 0.239, 0.031), shade: IRON },
    ]),
  /**
   * A felling axe: CreativeTrio's, from a file, a long helve and a head with its edge forward.
   * In its file it lies along z, its head at -z and its edge at +x: it is stood on end.
   */
  axe: () =>
    inRightHand([
      {
        geometry: fromFile(
          'felling-axe',
          AXE_GRIP,
          new THREE.Matrix4().set(0, -1, 0, 0, 0, 0, -1, 0, 1, 0, 0, 0, 0, 0, 0, 1),
          AXE_SCALE,
        ),
      },
    ]),
  /** A smith's hammer: a short helve and a heavy head of iron. */
  hammer: () =>
    inRightHand([
      shaft(-0.03, 0.15),
      { geometry: new THREE.BoxGeometry(0.036, 0.042, 0.088).translate(0, 0.16, 0), shade: IRON },
    ]),
  /**
   * A sickle: Pichuliru's, from a file, a short grip and a blade that bows out behind and
   * hooks forward over the top. Its file stands it so already.
   */
  sickle: () => inRightHand([{ geometry: fromFile('sickle', SICKLE_GRIP, AS_IT_IS, SICKLE_SCALE) }]),
};

/**
 * Where the hand goes on each tool made from a file, in the file's measure, and how much
 * smaller it is drawn: the scythe's snath is a little longer than an arm, the axe's helve as
 * long as one, the sickle a short hand tool.
 */
const SCYTHE_GRIP: Point = [0, -0.27, -0.478];
/** The scythe's snath rises this steeply in its file, as a turn about the x axis that stands it up. */
const SCYTHE_TILT = Math.atan2(-4.88, 1.85);
const SCYTHE_SCALE = 0.0805;
const AXE_GRIP: Point = [0.018, 0, 0.8345];
const AXE_SCALE = 0.2034;
const SICKLE_GRIP: Point = [0, -0.138, 0.0055];
const SICKLE_SCALE = 0.4;

/**
 * Which models the game draws. This is the one place to change to try another look: take a
 * name out, put one in, or leave a single one for a kind to have every tree or house alike.
 */
export const IN_USE = {
  conifers: ['fir', 'fir', 'pine'],
  broadleaves: ['oak', 'oak', 'birch'],
  houses: ['cottage', 'cottage', 'longhouse', 'hut', 'townhouse'],
  /** What the fields grow, block by block of four tiles a side: see `fields.ts`. */
  crops: ['corn', 'corn', 'greens'],
  /** What the people of a village take up when it is attacked: each of them one of these. */
  tools: ['scythe', 'pitchfork', 'hoe', 'axe', 'hammer', 'sickle'],
  /** What a villager has on his head, if he has anything on it: each of those one of these. */
  caps: ['sajkaca', 'sajkaca', 'subara', 'hat', 'hat', 'knitted'],
} as const;

/** Which of a kind's models one thing takes: always the same for the same number. */
export function pickModel<T>(models: readonly T[], bits: number): number {
  return models.length === 0 ? 0 : bits % models.length;
}
