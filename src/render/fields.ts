import * as THREE from 'three';
import { IN_USE, join, pickModel } from './models';
import { SNOW, type SeasonLook } from './seasons';
import { scramble } from './space';

/**
 * The fields: what grows on every farmed tile. A tile is ploughed in rows, and each row is a
 * low ridge of crop that follows the ground: narrow at the top, shaded toward its foot, and
 * painted with stalks on its sides and ears on top, so that from afar a field is a striped
 * cloth and not a stack of planks. From close by, stalks stand out of every row on sheets
 * with ears, blades or leaves painted on them, and sway in the wind. After the harvest the
 * corn stands in sheaves on the stubble for a while.
 *
 * There is more than one crop: corn, which ripens to gold and is cut, and greens, which stay
 * low and green. Which a field grows is settled by where it lies, block by block, out of the
 * list `IN_USE.crops`.
 */

/**
 * Rows of crops across one farmed tile, and how much of the tile's width and length they take:
 * all of its length, so that the rows of one tile run on into those of the next.
 */
const ROWS = 6;
const ROW_WIDTH = 0.125;
const ROW_LENGTH = 1;
/**
 * Each row is laid in this many pieces end to end, so it follows the ground where a tile is
 * folded along its diagonal.
 */
const PIECES = 2;
const PER_TILE = ROWS * PIECES;
/** Room for this many farmed tiles; any beyond that are left without rows. */
const MAX_TILES = 1200;
/** The rows of a stripped field are no more than furrows: this high, and darker than the soil. */
const FURROW_HEIGHT = 0.02;
const FURROW_SHADE = 0.7;
/** How narrow a row is at its top, as a share of its width at the foot. */
const ROW_TOP = 0.62;
/** Greens never grow taller than this, in tiles. */
const GREENS_TALL = 0.085;
/** Corn taller than this, in tiles, is in the ear; lower, it is in the blade or it is stubble. */
const IN_EAR = 0.14;
/**
 * From close by, stalks stand out of the rows: this much taller than the row itself, and only
 * where the row is at least so high. They show with the eye nearer than `NEAR_EYE` tiles, on
 * the fields within `NEAR_REACH` tiles of the spot that is looked at, on `NEAR_TILES` tiles at
 * most; they are picked anew when that spot has moved `NEAR_STEP` tiles.
 */
const STALKS_OVER = 1.35;
const LEAST_STALKS = 0.04;
const NEAR_EYE = 27;
const NEAR_REACH = 13;
const NEAR_TILES = 600;
const NEAR_STEP = 2;
/** How many sheaves stand on a tile of corn after the harvest. */
const SHEAVES = 2;
/** How many points a painting is across. */
const PAINT = 64;

export type CropName = (typeof IN_USE.crops)[number];

/** The ground fields lie on: how many tiles a side, and how high it is at a spot, in tiles from its corner. */
export interface FieldGround {
  size: number;
  heightAt(x: number, y: number): number;
}

export interface FieldOptions {
  /** Room for this many farmed tiles; the whole map's worth unless said. */
  most?: number;
  /** Every field grows this crop, wherever it lies: for showing one crop by itself. */
  only?: CropName;
}

export interface FieldsView {
  group: THREE.Group;
  /**
   * Draws the crops on the farmed tiles as they stand at this moment of the year: low green
   * shoots in spring, tall ripe corn in summer, stubble and sheaves in autumn, almost nothing
   * in winter. Each tile comes with how far its crop has grown, from 0 for a field just
   * stripped, which shows only dark furrows, to 1 for a crop standing as high as the season
   * has it.
   */
  update(
    tiles: ReadonlyMap<number, number>,
    look: SeasonLook,
    snowOn: (tileX: number, tileY: number) => number,
  ): void;
  /** Shows the stalks around a spot of the scene. `eye` is how far off the spot is looked at from. */
  near(x: number, z: number, eye: number): void;
  /** Lets the wind in the stalks blow on to this moment, in seconds of game time. */
  sway(seconds: number): void;
}

/** A repeatable number from 0 to 1. */
function roll(a: number, b: number, which: number): number {
  return (scramble(a, b, which) & 0xffff) / 0xffff;
}

/** A painting made ready to be drawn with: it repeats along a row. */
function asPainting(points: Uint8Array): THREE.DataTexture {
  const painting = new THREE.DataTexture(points, PAINT, PAINT, THREE.RGBAFormat);
  painting.colorSpace = THREE.SRGBColorSpace;
  painting.wrapS = THREE.RepeatWrapping;
  painting.generateMipmaps = true;
  painting.minFilter = THREE.LinearMipmapLinearFilter;
  painting.magFilter = THREE.LinearFilter;
  painting.needsUpdate = true;
  return painting;
}

/**
 * What the rows are painted with, in shades that the colour of the crop is multiplied with: in
 * its lower half the side of a row, stalk beside stalk, and in its upper half the top of one,
 * a mottle of ears.
 */
function rowPainting(): THREE.DataTexture {
  const points = new Uint8Array(PAINT * PAINT * 4);
  for (let y = 0; y < PAINT; y++) {
    for (let x = 0; x < PAINT; x++) {
      const fleck = roll(x, y, 62) * 0.05;
      const light =
        y < PAINT / 2 ? 0.7 + roll(x >> 1, 7, 61) * 0.25 + fleck : 0.76 + roll(x >> 1, y >> 2, 63) * 0.19 + fleck;
      const at = (y * PAINT + x) * 4;
      points[at] = Math.round(255 * light);
      points[at + 1] = Math.round(250 * light);
      points[at + 2] = Math.round(234 * light);
      points[at + 3] = 255;
    }
  }
  return asPainting(points);
}

/**
 * A painting of what stands out of a row, on nothing. `draw` is called for every place across
 * it that something stands, also just off either edge, so that the painting runs on into
 * itself where it is laid end to end along a row.
 */
function standing(
  bare: readonly [number, number, number],
  places: number,
  draw: (pen: CanvasRenderingContext2D, foot: number, n: number) => void,
): THREE.DataTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PAINT;
  const pen = canvas.getContext('2d')!;
  pen.lineCap = 'round';
  for (let n = 0; n < places; n++) {
    const foot = (PAINT * (n + 0.5 + (roll(n, 1, 70) - 0.5) * 0.5)) / places;
    for (const over of [-PAINT, 0, PAINT]) draw(pen, foot + over, n);
  }
  const painted = pen.getImageData(0, 0, PAINT, PAINT).data;
  const points = new Uint8Array(painted.length);
  // The picture is kept the other way up than it is painted: its first row is its foot.
  for (let y = 0; y < PAINT; y++) {
    for (let x = 0; x < PAINT; x++) {
      const from = ((PAINT - 1 - y) * PAINT + x) * 4;
      const to = (y * PAINT + x) * 4;
      const there = painted[from + 3]! > 0;
      // Where nothing is painted the colour is still the crop's, so that the edges do not darken.
      points[to] = there ? painted[from]! : bare[0];
      points[to + 1] = there ? painted[from + 1]! : bare[1];
      points[to + 2] = there ? painted[from + 2]! : bare[2];
      points[to + 3] = painted[from + 3]!;
    }
  }
  return asPainting(points);
}

const shadeOf = (light: number, warm = 0.86): string =>
  `rgb(${Math.round(light)}, ${Math.round(light * 0.97)}, ${Math.round(light * warm)})`;

/** Corn in the ear: a stalk, and at its top an ear with its beard. */
function paintEars(): THREE.DataTexture {
  return standing([232, 222, 190], 10, (pen, foot, n) => {
    const tall = PAINT * (0.74 + roll(n, 2, 71) * 0.2);
    const lean = (roll(n, 3, 71) - 0.5) * 0.28;
    const light = 205 + roll(n, 4, 71) * 50;
    const neckX = foot + lean * tall * 0.8;
    const neckY = PAINT - tall * 0.76;
    const tipX = foot + lean * tall * 1.15;
    const tipY = PAINT - tall;
    pen.strokeStyle = shadeOf(light * 0.86);
    pen.lineWidth = 1.7;
    pen.beginPath();
    pen.moveTo(foot, PAINT);
    pen.quadraticCurveTo(foot + lean * tall * 0.2, PAINT - tall * 0.45, neckX, neckY);
    pen.stroke();
    // The ear, thick with grain, and the beard that stands off it.
    pen.strokeStyle = shadeOf(light);
    pen.lineWidth = 4.4;
    pen.beginPath();
    pen.moveTo(neckX, neckY);
    pen.lineTo(tipX, tipY + 1.5);
    pen.stroke();
    pen.lineWidth = 0.9;
    for (const aside of [-1, 1]) {
      pen.beginPath();
      pen.moveTo((neckX + tipX) / 2, (neckY + tipY) / 2);
      pen.lineTo(tipX + aside * 3.4, tipY - 3.5);
      pen.stroke();
    }
  });
}

/** Corn in the blade, and stubble: blades standing close, each bent a little at its tip. */
function paintBlades(): THREE.DataTexture {
  return standing([196, 214, 168], 26, (pen, foot, n) => {
    const tall = PAINT * (0.5 + roll(n, 2, 72) * 0.46);
    const lean = (roll(n, 3, 72) - 0.5) * 0.9;
    pen.strokeStyle = shadeOf(190 + roll(n, 4, 72) * 62, 0.8);
    pen.lineWidth = 2 + roll(n, 5, 72) * 1.2;
    pen.beginPath();
    pen.moveTo(foot, PAINT);
    pen.quadraticCurveTo(foot + lean * tall * 0.12, PAINT - tall * 0.6, foot + lean * tall * 0.4, PAINT - tall);
    pen.stroke();
  });
}

/** Greens: heads of broad leaves that fan out from the ground. */
function paintLeaves(): THREE.DataTexture {
  return standing([190, 212, 164], 5, (pen, foot, n) => {
    for (let leaf = 0; leaf < 6; leaf++) {
      const turn = ((leaf + 0.5) / 6 - 0.5) * 2.2 + (roll(n, leaf, 73) - 0.5) * 0.3;
      const long = PAINT * (0.34 + roll(n, leaf, 74) * 0.2);
      const light = 180 + roll(n, leaf, 75) * 70;
      pen.save();
      pen.translate(foot, PAINT);
      pen.rotate(turn);
      pen.fillStyle = shadeOf(light, 0.8);
      pen.beginPath();
      pen.ellipse(0, -long * 0.55, PAINT * 0.075, long * 0.5, 0, 0, Math.PI * 2);
      pen.fill();
      // The rib down the middle of the leaf.
      pen.strokeStyle = shadeOf(light * 0.8, 0.8);
      pen.lineWidth = 1;
      pen.beginPath();
      pen.moveTo(0, 0);
      pen.lineTo(0, -long * 0.95);
      pen.stroke();
      pen.restore();
    }
  });
}

/** One corner of a face: where it is, where in the painting, and how light. */
type Corner = readonly [x: number, y: number, z: number, u: number, v: number, shade: number];

/**
 * The shape of one piece of a row: one unit long along x, one high and one wide at its foot,
 * to be stretched into place. It is narrower at the top than at the foot, and darker toward
 * the foot, where less light gets in between the rows.
 */
function rowShape(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const shades: number[] = [];
  const top = ROW_TOP / 2;
  /** A face with four corners, given from its lower left as it is looked at, and round against the clock. */
  const face = (corners: readonly [Corner, Corner, Corner, Corner]): void => {
    for (const n of [0, 1, 2, 0, 2, 3] as const) {
      const [x, y, z, u, v, shade] = corners[n];
      positions.push(x, y, z);
      uvs.push(u, v);
      shades.push(shade, shade, shade);
    }
  };
  // The top, in the upper half of the painting: ears.
  face([
    [-0.5, 1, top, 0, 0.52, 1],
    [0.5, 1, top, 2, 0.52, 1],
    [0.5, 1, -top, 2, 0.98, 1],
    [-0.5, 1, -top, 0, 0.98, 1],
  ]);
  // The two long sides, in the lower half of it: stalks, darker toward the foot.
  face([
    [-0.5, 0, 0.5, 0, 0.02, 0.58],
    [0.5, 0, 0.5, 2, 0.02, 0.58],
    [0.5, 1, top, 2, 0.48, 0.9],
    [-0.5, 1, top, 0, 0.48, 0.9],
  ]);
  face([
    [0.5, 0, -0.5, 0, 0.02, 0.5],
    [-0.5, 0, -0.5, 2, 0.02, 0.5],
    [-0.5, 1, -top, 2, 0.48, 0.8],
    [0.5, 1, -top, 0, 0.48, 0.8],
  ]);
  // The two ends.
  face([
    [0.5, 0, 0.5, 0, 0.02, 0.52],
    [0.5, 0, -0.5, 0.3, 0.02, 0.52],
    [0.5, 1, -top, 0.25, 0.48, 0.82],
    [0.5, 1, top, 0.05, 0.48, 0.82],
  ]);
  face([
    [-0.5, 0, -0.5, 0, 0.02, 0.52],
    [-0.5, 0, 0.5, 0.3, 0.02, 0.52],
    [-0.5, 1, top, 0.25, 0.48, 0.82],
    [-0.5, 1, -top, 0.05, 0.48, 0.82],
  ]);
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  shape.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  shape.computeVertexNormals();
  return shape;
}

/**
 * The stalks of one piece of a row: two sheets standing along it, a little to either side of
 * its middle, one unit long and one high, lit from above as the ground is.
 */
function stalkShape(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (const [aside, start] of [[-0.028, 0], [0.03, 0.37]] as const) {
    for (const [along, up] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] as const) {
      positions.push(along - 0.5, up, aside);
      normals.push(0, 1, 0);
      uvs.push(start + along, up);
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shape.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return shape;
}

/**
 * Sheaves of corn stood together to dry: broad where their cut ends stand on the stubble,
 * drawn in to where they are bound, and above that a small head of ears.
 */
function sheafShape(): THREE.BufferGeometry {
  return join([
    { geometry: new THREE.CylinderGeometry(0.022, 0.088, 0.175, 7).translate(0, 0.0875, 0), shade: 0xd9d0b4 },
    { geometry: new THREE.CylinderGeometry(0.027, 0.027, 0.018, 7).translate(0, 0.168, 0), shade: 0x857552 },
    { geometry: new THREE.CylinderGeometry(0.046, 0.022, 0.05, 7).translate(0, 0.2, 0), shade: 0xffffff },
  ]);
}

/** The gold of ripe corn, which the sheaves keep after the stubble has paled. */
const RIPE = new THREE.Color(0xdcb649);

/** One farmed tile as it was last drawn: where it is, what grows on it, and where its rows are kept. */
interface Plot {
  x: number;
  z: number;
  corn: boolean;
  /** The first of its pieces among all pieces. */
  from: number;
  /** Whether its crop is tall enough for stalks to stand out of it, and their colour. */
  stalks: boolean;
  tint: THREE.Color;
}

/**
 * The crops on every farmed tile of some ground. In the game that is the map; the page of
 * models lays a few tiles out flat.
 */
export function buildFields(ground: FieldGround, options: FieldOptions = {}): FieldsView {
  const { size } = ground;
  const half = size / 2;
  const most = options.most ?? MAX_TILES;
  const kinds: readonly CropName[] = IN_USE.crops;
  const wind = { value: 0 };

  const rows = new THREE.InstancedMesh(
    rowShape(),
    new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1, vertexColors: true, map: rowPainting() }),
    most * PER_TILE,
  );
  rows.count = 0;

  const ears = paintEars();
  const blades = paintBlades();
  /** What stalks are drawn with: a painting on a sheet, see-through around it, swaying at the top. */
  const stalkMaterial = (painting: THREE.Texture): THREE.MeshLambertMaterial => {
    const material = new THREE.MeshLambertMaterial({ map: painting, alphaTest: 0.3, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.fieldWind = wind;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float fieldWind;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
          {
            // Gusts run over the field; the taller the stalk, the further its top is blown.
            vec3 spot = instanceMatrix[3].xyz;
            float gust = sin(fieldWind * 1.6 + spot.x * 0.9 + spot.z * 1.3)
              + 0.5 * sin(fieldWind * 2.9 + spot.x * 2.1 - transformed.x * 5.0);
            transformed.z += gust * 0.085 * length(instanceMatrix[1].xyz) * uv.y * uv.y;
          }
          #endif`,
        );
      // A sheet is lit the same from both sides: see the leaves of the trees.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        'float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;',
      );
    };
    return material;
  };
  const near = Math.min(most, NEAR_TILES);
  const cornStalks = new THREE.InstancedMesh(stalkShape(), stalkMaterial(ears), near * PER_TILE);
  const greenStalks = new THREE.InstancedMesh(stalkShape(), stalkMaterial(paintLeaves()), near * PER_TILE);
  for (const mesh of [cornStalks, greenStalks]) {
    mesh.count = 0;
    mesh.visible = false;
    // They are picked around the spot that is looked at, so they are never skipped as off-screen.
    mesh.frustumCulled = false;
    // Many sheets, each see-through: they throw no shadows and take none, like the leaves of the trees.
    mesh.userData.unshaded = true;
  }

  const sheaves = new THREE.InstancedMesh(
    sheafShape(),
    new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1, vertexColors: true }),
    most * SHEAVES,
  );
  sheaves.count = 0;

  const group = new THREE.Group();
  group.add(rows, cornStalks, greenStalks, sheaves);

  /** Where the stalks of every piece of every row would stand, sixteen numbers to a piece. */
  const stalkPlaces = new Float32Array(most * PER_TILE * 16);
  const plots: Plot[] = [];
  /** The spot the stalks were last picked around, and whether the fields have changed since. */
  let pickedAt: { x: number; z: number } | null = null;
  let changed = true;

  const holder = new THREE.Object3D();
  const along = new THREE.Vector3();
  const flat = new THREE.Vector3(1, 0, 0);
  const tint = new THREE.Color();
  const furrow = new THREE.Color();
  const greens = new THREE.Color();
  const straw = new THREE.Color();

  return {
    group,
    update(tiles, look, snowOn) {
      let index = 0;
      let bound = 0;
      plots.length = 0;
      furrow.copy(look.soil).multiplyScalar(FURROW_SHADE);
      // Greens are the dark green of leaves that are grown for the pot, whatever the season.
      greens.copy(look.conifer).lerp(look.grass, 0.6);
      cornStalks.material.map = look.cropHeight > IN_EAR ? ears : blades;
      // After the harvest the corn stands in sheaves: none before it, and none once it is carted home.
      const sheafSize = Math.min(1, look.sheaves * 1.6);
      for (const [tile, grown] of tiles) {
        if (index + PER_TILE > rows.instanceMatrix.count) break;
        const tileX = tile % size;
        const tileY = (tile - tileX) / size;
        const bits = scramble(tileX, tileY, 11);
        // Neighbouring tiles in a block of two by two are ploughed the same way, the next
        // block perhaps the other way: a patchwork of strips rather than one sheet.
        const eastWest = (scramble(tileX >> 1, tileY >> 1, 12) & 1) === 0;
        // And a block of four by four grows one crop.
        const kind = options.only ?? kinds[pickModel(kinds, scramble(tileX >> 2, tileY >> 2, 13))]!;
        const corn = kind === 'corn';
        const snow = snowOn(tileX, tileY);
        tint.copy(furrow).lerp(corn ? look.crop : greens, grown).multiplyScalar(0.9 + ((bits & 0xff) / 255) * 0.2);
        tint.lerp(SNOW, snow * 0.7);
        // Crops on one tile stand a little taller or shorter than on the next.
        const full = corn ? look.cropHeight : Math.min(look.cropHeight, GREENS_TALL);
        const height = Math.max(FURROW_HEIGHT, full * grown * (0.85 + (((bits >>> 8) & 0xff) / 255) * 0.3));
        plots.push({
          x: tileX + 0.5 - half,
          z: tileY + 0.5 - half,
          corn,
          from: index,
          stalks: height >= LEAST_STALKS,
          // What stands out of the rows catches more light than the rows do, broad leaves most of all.
          tint: tint.clone().multiplyScalar(corn ? 1.12 : 1.3),
        });

        for (let row = 0; row < ROWS; row++) {
          const across = (row + 0.5) / ROWS;
          for (let piece = 0; piece < PIECES; piece++) {
            const from = (1 - ROW_LENGTH) / 2 + (ROW_LENGTH * piece) / PIECES;
            const to = from + ROW_LENGTH / PIECES;
            const x0 = tileX + (eastWest ? from : across);
            const y0 = tileY + (eastWest ? across : from);
            const x1 = tileX + (eastWest ? to : across);
            const y1 = tileY + (eastWest ? across : to);
            const ground0 = ground.heightAt(x0, y0);
            const ground1 = ground.heightAt(x1, y1);
            along.set(x1 - x0, ground1 - ground0, y1 - y0);
            const length = along.length();
            holder.position.set((x0 + x1) / 2 - half, (ground0 + ground1) / 2, (y0 + y1) / 2 - half);
            // Turned and tipped so the piece lies along the slope from one end to the other.
            holder.quaternion.setFromUnitVectors(flat, along.divideScalar(length));
            holder.scale.set(length, height, ROW_WIDTH);
            holder.updateMatrix();
            rows.setMatrixAt(index, holder.matrix);
            rows.setColorAt(index, tint);
            // Its stalks stand in the same place, taller, and as wide as they are made.
            holder.scale.set(length, height * STALKS_OVER, 1);
            holder.updateMatrix();
            holder.matrix.toArray(stalkPlaces, index * 16);
            index += 1;
          }
        }

        // Sheaves stand only where corn was cut, not where an army took it.
        if (!corn || grown < 0.98 || sheafSize < 0.08) continue;
        straw.copy(look.crop).lerp(RIPE, 0.6).lerp(SNOW, snow * 0.5);
        for (let n = 0; n < SHEAVES && bound < sheaves.instanceMatrix.count; n++) {
          const where = scramble(tileX, tileY, 20 + n);
          const x = tileX + 0.18 + ((where & 0xff) / 255) * 0.64;
          const y = tileY + 0.18 + (((where >>> 8) & 0xff) / 255) * 0.64;
          holder.position.set(x - half, ground.heightAt(x, y), y - half);
          holder.rotation.set(0, (((where >>> 16) & 0xff) / 255) * Math.PI, 0);
          holder.scale.setScalar(sheafSize * (0.85 + (((where >>> 24) & 0xff) / 255) * 0.35));
          holder.updateMatrix();
          sheaves.setMatrixAt(bound, holder.matrix);
          sheaves.setColorAt(bound, straw);
          bound += 1;
        }
      }
      rows.count = index;
      rows.instanceMatrix.needsUpdate = true;
      if (rows.instanceColor) rows.instanceColor.needsUpdate = true;
      rows.computeBoundingSphere();
      sheaves.count = bound;
      sheaves.instanceMatrix.needsUpdate = true;
      if (sheaves.instanceColor) sheaves.instanceColor.needsUpdate = true;
      sheaves.computeBoundingSphere();
      changed = true;
    },
    near(x, z, eye) {
      if (eye >= NEAR_EYE) {
        cornStalks.visible = false;
        greenStalks.visible = false;
        return;
      }
      const moved = pickedAt === null || Math.hypot(x - pickedAt.x, z - pickedAt.z) >= NEAR_STEP;
      if (changed || moved) {
        // The fields within reach of the spot, each with all the stalks of its rows.
        let taken = 0;
        let inCorn = 0;
        let inGreens = 0;
        for (const plot of plots) {
          if (taken === near) break;
          if (!plot.stalks || Math.hypot(plot.x - x, plot.z - z) > NEAR_REACH + NEAR_STEP) continue;
          const mesh = plot.corn ? cornStalks : greenStalks;
          const at = plot.corn ? inCorn : inGreens;
          mesh.instanceMatrix.array.set(stalkPlaces.subarray(plot.from * 16, (plot.from + PER_TILE) * 16), at * 16);
          for (let n = 0; n < PER_TILE; n++) mesh.setColorAt(at + n, plot.tint);
          if (plot.corn) inCorn += PER_TILE;
          else inGreens += PER_TILE;
          taken += 1;
        }
        cornStalks.count = inCorn;
        greenStalks.count = inGreens;
        for (const mesh of [cornStalks, greenStalks]) {
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
        pickedAt = { x, z };
        changed = false;
      }
      cornStalks.visible = cornStalks.count > 0;
      greenStalks.visible = greenStalks.count > 0;
    },
    sway(seconds) {
      wind.value = seconds % 3600;
    },
  };
}
