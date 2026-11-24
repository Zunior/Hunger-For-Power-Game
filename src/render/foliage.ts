import * as THREE from 'three';
import { scramble } from './space';

/**
 * Trees as they are drawn from close by. From far off a tree is a trunk and a crown of a few
 * plain shapes: see `CROWNS` in models.ts. Close by, that crown is the dark heart of the tree,
 * and around it stands what is made here: a trunk that tapers and forks into boughs, and some
 * dozens of small sheets with leaves or needles painted on them, see-through between the
 * leaves, which give the tree its ragged outline. The sheets are shaded as one rounded mass,
 * darker below and inside, so that the crown reads as a crown and not as a heap of cards.
 */

/** A tree from close by: its wood, and its leaves or needles. Both stand on the ground at the origin. */
export interface TreeDetail {
  wood: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
  /** Its leaves are needles, which it keeps all winter. */
  needles: boolean;
}

/** A run of repeatable numbers from 0 to 1, so that a model is the same every time it is made. */
function dice(seed: number): () => number {
  let drawn = 0;
  return () => (scramble(seed, drawn++, 77) & 0xffffff) / 0x1000000;
}

/** A shape as it is built up, piece by piece: every corner with its facing, its place on the painting and its shade. */
class Shape {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colours: number[] = [];

  /** Adds a solid piece, in one colour. */
  solid(geometry: THREE.BufferGeometry, colour: THREE.Color): void {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const corners = flat.getAttribute('position');
    const facing = flat.getAttribute('normal');
    for (let n = 0; n < corners.count; n++) {
      this.positions.push(corners.getX(n), corners.getY(n), corners.getZ(n));
      this.normals.push(facing.getX(n), facing.getY(n), facing.getZ(n));
      this.uvs.push(0, 0);
      this.colours.push(colour.r, colour.g, colour.b);
    }
    if (flat !== geometry) flat.dispose();
    geometry.dispose();
  }

  /**
   * Adds a flat sheet with the whole painting on it: `across` and `up` reach from its middle to
   * the middle of its right and its upper edge. It is lit as if it faced `facing`, whichever
   * way it really lies.
   */
  sheet(middle: THREE.Vector3, across: THREE.Vector3, up: THREE.Vector3, facing: THREE.Vector3, shade: number): void {
    const corners: readonly (readonly [number, number])[] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (const [a, u] of corners) {
      this.positions.push(
        middle.x + across.x * a + up.x * u,
        middle.y + across.y * a + up.y * u,
        middle.z + across.z * a + up.z * u,
      );
      this.normals.push(facing.x, facing.y, facing.z);
      this.uvs.push((a + 1) / 2, (u + 1) / 2);
      this.colours.push(shade, shade, shade);
    }
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
    return geometry;
  }
}

const UPRIGHT = new THREE.Vector3(0, 1, 0);

/** A length of trunk or bough from one point to another, thicker at the first. */
function limb(
  shape: Shape,
  from: THREE.Vector3,
  to: THREE.Vector3,
  thick: number,
  thin: number,
  colour: THREE.Color,
  sides = 6,
): void {
  const way = to.clone().sub(from);
  const long = way.length();
  if (long === 0) return;
  const geometry = new THREE.CylinderGeometry(thin, thick, long, sides, 1, true).translate(0, long / 2, 0);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UPRIGHT, way.normalize()));
  geometry.translate(from.x, from.y, from.z);
  shape.solid(geometry, colour);
}

/** A point in any direction from the middle of a ball, not far below it. */
function anyWay(roll: () => number): THREE.Vector3 {
  for (;;) {
    const way = new THREE.Vector3(roll() * 2 - 1, roll() * 2 - 1, roll() * 2 - 1);
    const long = way.length();
    if (long > 1 || long < 0.2 || way.y / long < -0.55) continue;
    return way.divideScalar(long);
  }
}

/**
 * A mass of leaves: sheets all over a ball that is `wide` across and `tall` times as high, each
 * turned its own way. They are lit as one rounded crown about `heart`.
 */
function leafMass(
  shape: Shape,
  roll: () => number,
  middle: THREE.Vector3,
  wide: number,
  tall: number,
  sheets: number,
  size: number,
  heart: THREE.Vector3,
): void {
  for (let n = 0; n < sheets; n++) {
    const way = anyWay(roll);
    const out = 0.9 + roll() * 0.32;
    const at = new THREE.Vector3(way.x * wide * out, way.y * wide * tall * out, way.z * wide * out).add(middle);
    // The sheet faces more or less outward, and is turned about that at random.
    const facing = way
      .clone()
      .add(new THREE.Vector3(roll() - 0.5, roll() - 0.5, roll() - 0.5).multiplyScalar(0.9))
      .normalize();
    const across = new THREE.Vector3().crossVectors(facing, Math.abs(facing.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UPRIGHT);
    across.normalize().applyAxisAngle(facing, roll() * Math.PI * 2);
    const up = new THREE.Vector3().crossVectors(facing, across);
    const half = (size * (0.75 + roll() * 0.5)) / 2;
    // Lit as part of one crown: outward from its heart, and a little toward the sky.
    const lit = at.clone().sub(heart).normalize().multiplyScalar(0.8).add(new THREE.Vector3(0, 0.45, 0)).normalize();
    // Darker underneath and toward the trunk, lighter on top.
    const shade = 0.72 + 0.5 * Math.max(0, Math.min(1, (way.y + 0.55) / 1.4)) + (roll() - 0.5) * 0.1;
    shape.sheet(at, across.multiplyScalar(half), up.multiplyScalar(half), lit, shade);
  }
}

const OAK_BARK = new THREE.Color(0x5d4a36);
const BIRCH_BARK = new THREE.Color(0xd9d5c9);
const BIRCH_MARK = new THREE.Color(0x4a443c);
const FIR_BARK = new THREE.Color(0x58463a);
const PINE_BARK = new THREE.Color(0x8a5f43);

/** A broad tree: a short trunk that forks into boughs, each carrying a mass of leaves. */
function broadTree(
  seed: number,
  bark: THREE.Color,
  girth: number,
  fork: number,
  masses: readonly (readonly [x: number, y: number, z: number, wide: number, tall: number])[],
  leafSize: number,
): TreeDetail {
  const roll = dice(seed);
  const wood = new Shape();
  const leaves = new Shape();
  const top = new THREE.Vector3((roll() - 0.5) * 0.04, fork, (roll() - 0.5) * 0.04);
  const knee = new THREE.Vector3((roll() - 0.5) * 0.03, fork * 0.5, (roll() - 0.5) * 0.03);
  limb(wood, new THREE.Vector3(0, -0.02, 0), knee, girth, girth * 0.8, bark, 7);
  limb(wood, knee, top, girth * 0.8, girth * 0.62, bark, 7);
  const heart = new THREE.Vector3();
  for (const [x, y, z] of masses) heart.add(new THREE.Vector3(x, y, z));
  heart.divideScalar(masses.length);
  for (const [x, y, z, wide, tall] of masses) {
    const middle = new THREE.Vector3(x, y, z);
    // A bough into the middle of each mass, and two twigs on from there.
    limb(wood, top, middle, girth * 0.5, girth * 0.22, bark, 5);
    for (let n = 0; n < 2; n++) {
      const tip = anyWay(roll).multiplyScalar(wide * 0.8).add(middle);
      limb(wood, middle, tip, girth * 0.22, girth * 0.08, bark, 4);
    }
    leafMass(leaves, roll, middle, wide, tall, Math.round(wide * wide * 450 * tall), leafSize, heart);
  }
  return { wood: wood.build(), leaves: leaves.build(), needles: false };
}

/**
 * A tree of needles: a straight trunk, and ring over ring of boughs that reach out and hang a
 * little, shorter toward the top. Each bough is a sheet with a twig and its needles on it.
 */
function needleTree(
  seed: number,
  bark: THREE.Color,
  tall: number,
  lowest: number,
  reach: number,
  rings: number,
  droop: number,
): TreeDetail {
  const roll = dice(seed);
  const wood = new Shape();
  const leaves = new Shape();
  limb(wood, new THREE.Vector3(0, -0.02, 0), new THREE.Vector3(0, tall * 0.55, 0), 0.052, 0.03, bark, 7);
  limb(wood, new THREE.Vector3(0, tall * 0.55, 0), new THREE.Vector3(0, tall, 0), 0.03, 0.006, bark, 6);
  for (let ring = 0; ring < rings; ring++) {
    const up = ring / (rings - 1);
    const height = lowest + (tall * 0.96 - lowest) * up;
    const long = reach * (1 - up * 0.84);
    const boughs = Math.round(9 - up * 4);
    const start = roll() * Math.PI * 2;
    for (let n = 0; n < boughs; n++) {
      const angle = start + (n / boughs) * Math.PI * 2 + (roll() - 0.5) * 0.5;
      const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const hang = droop + (roll() - 0.5) * 0.2;
      // From the trunk outward and a little down; the sheet lies along that, a hand's breadth wide.
      const along = out.clone().multiplyScalar(Math.cos(hang)).add(new THREE.Vector3(0, -Math.sin(hang), 0));
      const side = new THREE.Vector3(-out.z, 0, out.x);
      const length = long * (0.82 + roll() * 0.36);
      const middle = new THREE.Vector3(0, height, 0).addScaledVector(along, length / 2);
      const lit = out.clone().multiplyScalar(0.55).add(new THREE.Vector3(0, 0.83, 0)).normalize();
      const shade = 0.8 + 0.4 * up + (roll() - 0.5) * 0.1;
      leaves.sheet(middle, along.multiplyScalar(length / 2), side.multiplyScalar(length * 0.42), lit, shade);
    }
  }
  // The leader at the very top: two sheets standing crosswise.
  for (const turn of [0, Math.PI / 2]) {
    const across = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn)).multiplyScalar(reach * 0.13);
    const lit = new THREE.Vector3(0, 1, 0);
    leaves.sheet(new THREE.Vector3(0, tall * 1.02, 0), new THREE.Vector3(0, tall * 0.09, 0), across, lit, 1.05);
  }
  return { wood: wood.build(), leaves: leaves.build(), needles: true };
}

/**
 * The trees from close by, under the names of their crowns in models.ts. Each is built around
 * the plain crown of that name, which stays inside it as its heart.
 */
export const TREE_DETAIL: Record<string, () => TreeDetail> = {
  fir: () => needleTree(3, FIR_BARK, 1.14, 0.2, 0.47, 8, 0.34),
  pine: () => needleTree(5, PINE_BARK, 1.3, 0.46, 0.34, 7, 0.14),
  oak: () =>
    broadTree(
      7,
      OAK_BARK,
      0.07,
      0.4,
      [
        [0, 0.6, 0, 0.3, 1],
        [0.2, 0.53, 0.07, 0.23, 1],
        [-0.17, 0.56, -0.12, 0.21, 1],
        [0.03, 0.82, 0.02, 0.21, 1],
      ],
      0.28,
    ),
  birch: () => {
    const tree = broadTree(
      9,
      BIRCH_BARK,
      0.045,
      0.5,
      [
        [0, 0.64, 0, 0.2, 1.5],
        [0.03, 0.95, -0.02, 0.15, 1.3],
      ],
      0.21,
    );
    // The dark marks on a birch: a few rings about its white trunk.
    const marks = new Shape();
    for (const height of [0.09, 0.2, 0.33]) {
      marks.solid(new THREE.CylinderGeometry(0.043, 0.045, 0.025, 7, 1, true).translate(0, height, 0), BIRCH_MARK);
    }
    const marked = marks.build();
    const wood = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv', 'color'] as const) {
      const a = tree.wood.getAttribute(name);
      const b = marked.getAttribute(name);
      const joined = new Float32Array(a.array.length + b.array.length);
      joined.set(a.array as Float32Array, 0);
      joined.set(b.array as Float32Array, a.array.length);
      wood.setAttribute(name, new THREE.BufferAttribute(joined, a.itemSize));
    }
    tree.wood.dispose();
    marked.dispose();
    return { ...tree, wood };
  },
};

/**
 * How much of its summer size a broad tree's leaves have, by how big the season makes its
 * crown: full through spring, summer and autumn, and gone in winter, when the tree stands bare.
 */
export function leafSize(crownSize: number): number {
  return Math.max(0, Math.min(1, (crownSize - 0.5) / 0.4));
}

const PAINT = 128;

/** A painting of a spray of leaves, on nothing: pale, so that the season can colour it. */
function paintLeaves(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PAINT;
  const pen = canvas.getContext('2d')!;
  const roll = dice(11);
  const count = 64;
  for (let n = 0; n < count; n++) {
    const angle = roll() * Math.PI * 2;
    const reach = Math.sqrt(roll()) * 0.42;
    const long = 13 + roll() * 9;
    const wide = long * (0.42 + roll() * 0.16);
    // The first lie underneath and are darker; the last lie on top, in the light.
    const light = 165 + (n / count) * 80 + roll() * 10;
    pen.save();
    pen.translate((0.5 + Math.cos(angle) * reach) * PAINT, (0.5 + Math.sin(angle) * reach) * PAINT);
    pen.rotate(roll() * Math.PI * 2);
    pen.fillStyle = `rgb(${Math.round(light * 0.9)}, ${Math.round(light)}, ${Math.round(light * 0.78)})`;
    pen.beginPath();
    pen.moveTo(-long / 2, 0);
    pen.quadraticCurveTo(0, -wide, long / 2, 0);
    pen.quadraticCurveTo(0, wide, -long / 2, 0);
    pen.fill();
    pen.strokeStyle = 'rgba(70, 80, 45, 0.4)';
    pen.lineWidth = 1;
    pen.beginPath();
    pen.moveTo(-long / 2, 0);
    pen.lineTo(long / 2, 0);
    pen.stroke();
    pen.restore();
  }
  return canvas;
}

/** A painting of a bough of needles, from the trunk at the left to its tip at the right. */
function paintNeedles(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PAINT;
  const pen = canvas.getContext('2d')!;
  const roll = dice(13);
  const middle = PAINT / 2;
  pen.lineCap = 'round';
  // Three twigs: the bough itself, and one off it to either side.
  const twigs: readonly (readonly [fromX: number, fromY: number, toX: number, toY: number])[] = [
    [2, middle, PAINT - 6, middle],
    [PAINT * 0.28, middle, PAINT * 0.78, middle - PAINT * 0.3],
    [PAINT * 0.34, middle, PAINT * 0.82, middle + PAINT * 0.3],
  ];
  for (const [fromX, fromY, toX, toY] of twigs) {
    const long = Math.hypot(toX - fromX, toY - fromY);
    const wayX = (toX - fromX) / long;
    const wayY = (toY - fromY) / long;
    for (let done = 3; done < long; done += 1.7) {
      const x = fromX + wayX * done;
      const y = fromY + wayY * done;
      const needle = (PAINT * 0.13 + roll() * PAINT * 0.05) * (1 - (done / long) * 0.5);
      for (const side of [-1, 1]) {
        const lean = 0.95 + (roll() - 0.5) * 0.5;
        const outX = wayX * Math.cos(lean) - side * wayY * Math.sin(lean);
        const outY = wayY * Math.cos(lean) + side * wayX * Math.sin(lean);
        const light = 175 + roll() * 80;
        pen.strokeStyle = `rgb(${Math.round(light * 0.86)}, ${Math.round(light)}, ${Math.round(light * 0.8)})`;
        pen.lineWidth = 2.6;
        pen.beginPath();
        pen.moveTo(x, y);
        pen.lineTo(x + outX * needle, y + outY * needle);
        pen.stroke();
      }
    }
    pen.strokeStyle = 'rgb(150, 140, 110)';
    pen.lineWidth = 2.4;
    pen.beginPath();
    pen.moveTo(fromX, fromY);
    pen.lineTo(toX, toY);
    pen.stroke();
  }
  return canvas;
}

/**
 * What the leaves, or the needles, of every tree are drawn with: the painting, see-through
 * where nothing is painted, seen from both sides, in the colour each tree is given.
 */
export function foliageMaterial(needles: boolean): THREE.MeshLambertMaterial {
  // Lit the plain way, without shine: there are many leaves, and each point of each costs.
  const material = new THREE.MeshLambertMaterial({
    map: asPainting(needles ? paintNeedles() : paintLeaves()),
    alphaTest: 0.22,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  // A sheet is lit the same from both sides, as part of its crown: the side that is turned
  // away from the eye is not made to face the other way, as it would be for a wall.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      'float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;',
    );
  };
  return material;
}

/** The colour a painting has where nothing is painted: what the edge of a leaf fades into. */
const UNPAINTED = [190, 215, 165] as const;

/**
 * A painting made ready to be drawn with. Where nothing is painted it is see-through, but it
 * still has the colour of a leaf there: drawn small, the leaves run into what is around them,
 * and would turn black at their edges if that were nothing at all.
 */
function asPainting(canvas: HTMLCanvasElement): THREE.DataTexture {
  const painted = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  const points = new Uint8Array(painted.length);
  for (let at = 0; at < painted.length; at += 4) {
    const there = painted[at + 3]! > 0;
    points[at] = there ? painted[at]! : UNPAINTED[0];
    points[at + 1] = there ? painted[at + 1]! : UNPAINTED[1];
    points[at + 2] = there ? painted[at + 2]! : UNPAINTED[2];
    points[at + 3] = painted[at + 3]!;
  }
  const painting = new THREE.DataTexture(points, canvas.width, canvas.height, THREE.RGBAFormat);
  painting.colorSpace = THREE.SRGBColorSpace;
  painting.generateMipmaps = true;
  painting.minFilter = THREE.LinearMipmapLinearFilter;
  painting.magFilter = THREE.LinearFilter;
  painting.anisotropy = 4;
  painting.needsUpdate = true;
  return painting;
}

/** What the wood of every tree is drawn with: round, in the colours painted on it. */
export function woodMaterial(): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ vertexColors: true });
}
