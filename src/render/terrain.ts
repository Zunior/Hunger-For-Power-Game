import * as THREE from 'three';
import {
  SEA_LEVEL,
  Terrain,
  cornerHeight,
  terrainAt,
  tileLevel,
  type World,
} from '../sim/world/world';
import { RELIEF_TILES, reliefPicture, ripplePicture, withGrain } from './ground';
import { SNOW, snowCover, type SeasonLook } from './seasons';
import { onBoardAt, type Board } from './camera';
import { cutsFromOrigin, heightToY, scramble, surfaceY } from './space';

/** How far the block of earth continues under the deepest possible seabed. */
const BASE_THICKNESS = 5;
export const BASE_Y = heightToY(0) - BASE_THICKNESS;
/** Below this the cut faces show bedrock, above it soil. It lies under the deepest seabed. */
const BEDROCK_TOP = heightToY(0) - 1.2;

const SAND = new THREE.Color(0xd3c391);
const SEABED = new THREE.Color(0xb9a878);
const DEEP_SEABED = new THREE.Color(0x3f5a5c);
const ROCK = new THREE.Color(0x8b8983);
const PEAK = new THREE.Color(0xc9c8c4);
const RIVER = new THREE.Color(0x4f8fb8);
const ICE = new THREE.Color(0xcfe1ea);
const SOIL = new THREE.Color(0xa88660);
const SUBSOIL = new THREE.Color(0x7d6248);
const BEDROCK = new THREE.Color(0x5f524a);
const DEEP_BEDROCK = new THREE.Color(0x463c36);
/** How much of the sea's own colour lies over what is under it. */
const SEA_OPACITY = 0.72;
/** How high the swell of the sea stands, in tiles, and how many tiles one piece of its sheet is across. */
const SWELL = 0.035;
const FACET = 4;
/** How many tiles one repeat of the ripples covers, and how strongly they turn the light. */
const RIPPLE_TILES = 7;
const RIPPLE = 0.55;
/**
 * Meadow, wood and hill are not one colour all over: across patches of this many tiles they
 * turn a little greener or drier, lighter or darker.
 */
const PATCH = 7;
/** How strongly the small ups and downs of the ground catch the light. */
const RELIEF = 2.5;
/** Which corner of its tile each of a tile's six points stands on, for either way the tile is cut. */
const CUT_FROM_ORIGIN = [0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0] as const;
const CUT_ACROSS = [0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1] as const;

export interface TerrainView {
  group: THREE.Group;
  /** The land and seabed surface, used to find the tile under the pointer. */
  land: THREE.Mesh;
  /** The sea's material, so its colour can follow the season. */
  water: THREE.MeshStandardMaterial;
  /**
   * The earth and the sea where the board cuts the island off on its near side, drawn as the
   * edge of the map is. Drawn whole: what lies outside the board is cut away, not this.
   */
  boardCut: THREE.Group;
  /** Lays the cut faces of the board along its near side as the board is now. */
  cutBoard(board: Board): void;
  /** Lets the swell of the sea run on by so many seconds. */
  swell(seconds: number): void;
  /**
   * Repaints the land for a moment of the year. `fields` holds the farmed tiles, whose ground
   * shows as earth between the rows of crops drawn on top.
   */
  recolour(look: SeasonLook, fields: { has(tile: number): boolean }): void;
  /** How much snow lies on a tile, from 0 to 1. */
  snowOn(look: SeasonLook, x: number, y: number): number;
  /**
   * Paints the land as a map seen from straight above, in the colours it has in the picture:
   * every tile, row by row, as red, green, blue and opacity from 0 to 255.
   */
  paint(look: SeasonLook, fields: { has(tile: number): boolean }, pixels: Uint8ClampedArray): void;
}

/**
 * The island as a solid block: the land surface, the earth showing where the block is cut off
 * at the edge of the map, and the sea filling it up to the waterline.
 */
export function buildTerrain(world: World): TerrainView {
  const { size } = world;
  const land = buildLand(world);
  const sea = buildSea(world);
  const cut = buildCutFaces(world);
  // The land shades itself: a hill throws its shadow into the valley behind it.
  land.castShadow = land.receiveShadow = true;
  cut.castShadow = cut.receiveShadow = true;
  const group = new THREE.Group();
  group.add(land, cut, sea.group);
  const boardCut = buildBoardCut(world, sea.sides);

  const colours = land.geometry.getAttribute('color') as THREE.BufferAttribute;
  const kinds = land.geometry.getAttribute('ground') as THREE.BufferAttribute;
  const colour = new THREE.Color();
  const kind: [number, number, number] = [0, 0, 0];
  // Every tile's own colour; whether it keeps that colour right up to its edges; and for every
  // corner of the map the colours of the tiles that meet there, added up and counted.
  const own = new Float32Array(size * size * 3);
  const crisp = new Uint8Array(size * size);
  const met = new Float32Array((size + 1) * (size + 1) * 3);
  const meeting = new Uint8Array((size + 1) * (size + 1));
  // The same for what kind of ground it is: how much turf, rock, and sand or earth.
  const ownKind = new Float32Array(size * size * 3);
  const metKind = new Float32Array((size + 1) * (size + 1) * 3);

  function snowOn(look: SeasonLook, x: number, y: number): number {
    if (terrainAt(world, x, y) === Terrain.Sea) return 0;
    const above = tileLevel(world, x, y) / 4 - SEA_LEVEL;
    return snowCover(look, above, ((scramble(x, y, 7) & 0xff) / 255 - 0.5) * 8);
  }

  return {
    group,
    land,
    water: sea.material,
    boardCut: boardCut.group,
    cutBoard: boardCut.update,
    swell: sea.swell,
    snowOn,
    recolour(look, fields) {
      sea.sides.color.copy(look.water);
      // Where two kinds of land meet, the one runs into the other: every corner of the map
      // has the colours of the tiles around it mixed. A field and a river keep their own
      // colour to their edges, and give none of it to their neighbours.
      met.fill(0);
      metKind.fill(0);
      meeting.fill(0);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const tile = y * size + x;
          const farmed = fields.has(tile);
          const snow = snowOn(look, x, y);
          tileColour(world, look, farmed, snow, x, y, colour);
          tileGround(terrainAt(world, x, y), farmed, snow, kind);
          own[tile * 3] = colour.r;
          own[tile * 3 + 1] = colour.g;
          own[tile * 3 + 2] = colour.b;
          ownKind[tile * 3] = kind[0];
          ownKind[tile * 3 + 1] = kind[1];
          ownKind[tile * 3 + 2] = kind[2];
          crisp[tile] = farmed || terrainAt(world, x, y) === Terrain.River ? 1 : 0;
          if (crisp[tile]) continue;
          for (let corner = 0; corner < 4; corner++) {
            const at = (y + (corner >> 1)) * (size + 1) + x + (corner & 1);
            met[at * 3]! += colour.r;
            met[at * 3 + 1]! += colour.g;
            met[at * 3 + 2]! += colour.b;
            metKind[at * 3]! += kind[0];
            metKind[at * 3 + 1]! += kind[1];
            metKind[at * 3 + 2]! += kind[2];
            meeting[at]! += 1;
          }
        }
      }
      const data = colours.array as Float32Array;
      const grounds = kinds.array as Float32Array;
      let to = 0;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const tile = y * size + x;
          const points = cutsFromOrigin(x, y) ? CUT_FROM_ORIGIN : CUT_ACROSS;
          // Six points of two triangles, each with the colour of the corner it stands on.
          for (let point = 0; point < 6; point++) {
            const at = (y + points[point * 2 + 1]!) * (size + 1) + x + points[point * 2]!;
            const count = crisp[tile] ? 0 : meeting[at]!;
            if (count === 0) {
              data[to] = own[tile * 3]!;
              data[to + 1] = own[tile * 3 + 1]!;
              data[to + 2] = own[tile * 3 + 2]!;
              grounds[to] = ownKind[tile * 3]!;
              grounds[to + 1] = ownKind[tile * 3 + 1]!;
              grounds[to + 2] = ownKind[tile * 3 + 2]!;
            } else {
              data[to] = met[at * 3]! / count;
              data[to + 1] = met[at * 3 + 1]! / count;
              data[to + 2] = met[at * 3 + 2]! / count;
              grounds[to] = metKind[at * 3]! / count;
              grounds[to + 1] = metKind[at * 3 + 1]! / count;
              grounds[to + 2] = metKind[at * 3 + 2]! / count;
            }
            to += 3;
          }
        }
      }
      colours.needsUpdate = true;
      kinds.needsUpdate = true;
    },
    paint(look, fields, pixels) {
      let at = 0;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          tileColour(world, look, fields.has(y * size + x), snowOn(look, x, y), x, y, colour);
          // Seen from above, the sea lies over its bed.
          if (terrainAt(world, x, y) === Terrain.Sea) colour.lerp(look.water, SEA_OPACITY);
          const hex = colour.getHex();
          pixels[at] = hex >> 16;
          pixels[at + 1] = (hex >> 8) & 0xff;
          pixels[at + 2] = hex & 0xff;
          pixels[at + 3] = 255;
          at += 4;
        }
      }
    },
  };
}

/**
 * The land: two triangles to a tile. It is lit as rolling ground, each corner facing the way
 * the land around it lies, and not as the flat pieces it is made of.
 */
function buildLand(world: World): THREE.Mesh {
  const { size } = world;
  const half = size / 2;
  const positions = new Float32Array(size * size * 18);
  const normals = new Float32Array(size * size * 18);
  const uvs = new Float32Array(size * size * 12);
  const high = (x: number, y: number): number =>
    heightToY(cornerHeight(world, Math.max(0, Math.min(size, x)), Math.max(0, Math.min(size, y))));
  const facing = new THREE.Vector3();
  let at = 0;
  let uvAt = 0;
  const put = (x: number, y: number): void => {
    positions[at] = x - half;
    positions[at + 1] = heightToY(cornerHeight(world, x, y));
    positions[at + 2] = y - half;
    // The lie of the land about this corner, from its neighbours to either side.
    const acrossX = Math.min(size, x + 1) - Math.max(0, x - 1);
    const acrossY = Math.min(size, y + 1) - Math.max(0, y - 1);
    facing
      .set(-(high(x + 1, y) - high(x - 1, y)) / acrossX, 1, -(high(x, y + 1) - high(x, y - 1)) / acrossY)
      .normalize();
    normals[at] = facing.x;
    normals[at + 1] = facing.y;
    normals[at + 2] = facing.z;
    uvs[uvAt] = x / RELIEF_TILES;
    uvs[uvAt + 1] = y / RELIEF_TILES;
    at += 3;
    uvAt += 2;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Corner order keeps every triangle facing up.
      if (cutsFromOrigin(x, y)) {
        put(x, y);
        put(x, y + 1);
        put(x + 1, y + 1);
        put(x, y);
        put(x + 1, y + 1);
        put(x + 1, y);
      } else {
        put(x, y);
        put(x, y + 1);
        put(x + 1, y);
        put(x + 1, y);
        put(x, y + 1);
        put(x + 1, y + 1);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  // Filled in by `recolour` before the first frame.
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(size * size * 18), 3));
  geometry.setAttribute('ground', new THREE.BufferAttribute(new Float32Array(size * size * 18), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  const relief = reliefPicture();
  return new THREE.Mesh(
    geometry,
    withGrain(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, bumpMap: relief, bumpScale: RELIEF })),
  );
}

/**
 * What kind of ground a tile is, as how much of it is turf, rock, and sand or bare earth. Under
 * snow it is less of any of them: snow lies smooth.
 */
function tileGround(terrain: Terrain, farmed: boolean, snow: number, out: [number, number, number]): void {
  let turf = 0;
  let rock = 0;
  let sand = 0;
  if (terrain === Terrain.Rock) rock = 1;
  else if (terrain === Terrain.Sea || terrain === Terrain.Shore || farmed) sand = 1;
  else if (terrain !== Terrain.River) turf = 1;
  const bare = 1 - snow * 0.8;
  out[0] = turf * bare;
  out[1] = rock * bare;
  out[2] = sand * bare;
}

function tileColour(
  world: World,
  look: SeasonLook,
  farmed: boolean,
  snow: number,
  x: number,
  y: number,
  out: THREE.Color,
): void {
  const level = tileLevel(world, x, y) / 4;
  switch (terrainAt(world, x, y)) {
    case Terrain.Sea:
      out.copy(SEABED).lerp(DEEP_SEABED, Math.min(1, (SEA_LEVEL - level) / (SEA_LEVEL * 0.7)));
      break;
    case Terrain.Shore:
      out.copy(SAND);
      break;
    case Terrain.Grass:
      if (farmed) out.copy(look.soil);
      else patchy(out.copy(look.grass), x, y);
      break;
    case Terrain.Plot:
      // The ground under and between the houses is plain meadow.
      patchy(out.copy(look.grass), x, y);
      break;
    case Terrain.Forest:
      patchy(out.copy(look.forestFloor), x, y);
      break;
    case Terrain.Hill:
      patchy(out.copy(look.hill), x, y);
      break;
    case Terrain.Rock:
      out.copy(ROCK).lerp(PEAK, Math.max(0, Math.min(1, (level - SEA_LEVEL - 40) / 25)));
      break;
    case Terrain.River:
      // Rivers freeze over once the snow has reached them.
      out.copy(RIVER).lerp(ICE, snow * 0.8);
      snow = 0;
      break;
  }
  out.lerp(SNOW, snow);
  // A little tile-to-tile variation, so large areas do not look painted flat.
  out.multiplyScalar(0.94 + ((scramble(x, y) & 0xff) / 255) * 0.12);
}

/** A repeatable number from -1 to 1 for a point of a coarse grid laid over the map. */
function knot(x: number, y: number): number {
  return ((scramble(x, y, 31) & 0xffff) / 0xffff) * 2 - 1;
}

/**
 * Turns a colour of grown ground a little greener or drier, lighter or darker, by where on the
 * map it is: smoothly from patch to patch, so that a meadow is not one flat green.
 */
function patchy(out: THREE.Color, x: number, y: number): THREE.Color {
  const px = x / PATCH;
  const py = y / PATCH;
  const gx = Math.floor(px);
  const gy = Math.floor(py);
  const u = THREE.MathUtils.smoothstep(px - gx, 0, 1);
  const v = THREE.MathUtils.smoothstep(py - gy, 0, 1);
  const top = knot(gx, gy) + (knot(gx + 1, gy) - knot(gx, gy)) * u;
  const bottom = knot(gx, gy + 1) + (knot(gx + 1, gy + 1) - knot(gx, gy + 1)) * u;
  const turn = top + (bottom - top) * v;
  // Toward yellow where it is drier, toward blue-green where it is lusher.
  return out.offsetHSL(turn * 0.018, turn * -0.04, turn * 0.028);
}

/** The four border lines of the map as corner coordinates, each running along one edge. */
function borders(size: number): ((i: number) => [number, number])[] {
  return [(i) => [i, 0], (i) => [i, size], (i) => [0, i], (i) => [size, i]];
}

/**
 * The earth exposed where the block is cut off, from the surface down to the flat underside:
 * a band of bedrock along the bottom and soil above it, rising and falling with the land.
 */
function buildCutFaces(world: World): THREE.Mesh {
  const { size } = world;
  const half = size / 2;
  const positions: number[] = [];
  const colours: number[] = [];
  const colour = new THREE.Color();
  const put = (x: number, y: number, height: number, tint: THREE.Color): void => {
    positions.push(x - half, height, y - half);
    colours.push(tint.r, tint.g, tint.b);
  };
  /** One upright four-cornered piece between two neighbouring border corners. */
  const strip = (
    a: [number, number],
    b: [number, number],
    topA: number,
    topB: number,
    bottom: number,
    topTint: (height: number) => THREE.Color,
    bottomTint: THREE.Color,
  ): void => {
    put(a[0], a[1], topA, topTint(topA));
    put(b[0], b[1], topB, topTint(topB));
    put(b[0], b[1], bottom, bottomTint);
    put(a[0], a[1], topA, topTint(topA));
    put(b[0], b[1], bottom, bottomTint);
    put(a[0], a[1], bottom, bottomTint);
  };
  // Soil pales toward the surface; the taller the hill, the more of it shows.
  const soilAt = (height: number): THREE.Color =>
    colour.copy(SUBSOIL).lerp(SOIL, Math.max(0, Math.min(1, (height - BEDROCK_TOP) / 6)));

  for (const border of borders(size)) {
    for (let i = 0; i < size; i++) {
      const a = border(i);
      const b = border(i + 1);
      const topA = heightToY(cornerHeight(world, a[0], a[1]));
      const topB = heightToY(cornerHeight(world, b[0], b[1]));
      strip(a, b, topA, topB, BEDROCK_TOP, soilAt, SUBSOIL);
      strip(a, b, BEDROCK_TOP, BEDROCK_TOP, BASE_Y, () => BEDROCK, DEEP_BEDROCK);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 1,
      side: THREE.DoubleSide,
    }),
  );
}

/** Soil pales toward the surface; the taller the hill, the more of it shows. */
function soilAt(height: number, out: THREE.Color): THREE.Color {
  return out.copy(SUBSOIL).lerp(SOIL, Math.max(0, Math.min(1, (height - BEDROCK_TOP) / 6)));
}

/**
 * Where a straight line across the map, from one point to another in tiles from its corner,
 * crosses the edges and the diagonals of its tiles: as shares of the way from the one end to
 * the other, both ends included, in order. Between two of them the land is one flat piece, so
 * the cut along the line follows it exactly.
 */
function crossings(ax: number, ay: number, bx: number, by: number): number[] {
  const out = [0, 1];
  const lines = (from: number, to: number): void => {
    if (from === to) return;
    const low = Math.min(from, to);
    const high = Math.max(from, to);
    for (let at = Math.ceil(low); at <= Math.floor(high); at++) out.push((at - from) / (to - from));
  };
  lines(ax, bx);
  for (let at = Math.ceil(Math.min(ay, by)); at <= Math.floor(Math.max(ay, by)) && ay !== by; at++) out.push((at - ay) / (by - ay));
  out.sort((a, b) => a - b);
  const all: number[] = [];
  for (let n = 0; n < out.length; n++) {
    const t = out[n]!;
    if (t < 0 || t > 1 || (all.length > 0 && t - all[all.length - 1]! < 1e-9)) continue;
    // Within the tile between this crossing and the last, the line may cross its diagonal.
    const last = all[all.length - 1];
    if (last !== undefined) {
      const middle = (last + t) / 2;
      const tx = Math.floor(ax + (bx - ax) * middle);
      const ty = Math.floor(ay + (by - ay) * middle);
      const across = (s: number): number => {
        const u = ax + (bx - ax) * s - tx;
        const v = ay + (by - ay) * s - ty;
        return cutsFromOrigin(tx, ty) ? u - v : u + v - 1;
      };
      const from = across(last);
      const to = across(t);
      if (from * to < 0) all.push(last + ((t - last) * from) / (from - to));
    }
    all.push(t);
  }
  return all;
}

/**
 * The faces where the board cuts the island off on its two near sides, which meet at its near
 * corner: earth from the surface down to the underside of the block, and the sea from the
 * waterline down to its bed, as at the edge of the map. They are laid anew whenever the board
 * moves. Where the board's side runs along the edge of the map, the map's own cut faces are
 * there already. The other two sides are seen from inside the board, where their cut is behind
 * the land. The table round the board hides what of them is lower than its top.
 */
function buildBoardCut(world: World, waterSides: THREE.Material): { group: THREE.Group; update(board: Board): void } {
  const { size } = world;
  const half = size / 2;
  // The side of the board crosses at most so many tile edges and diagonals.
  const pieces = 6 * size + 16;
  const earthPositions = new Float32Array(pieces * 12 * 3);
  const earthColours = new Float32Array(pieces * 12 * 3);
  const waterPositions = new Float32Array(pieces * 6 * 3);
  const earthGeometry = new THREE.BufferGeometry();
  const earthPosition = new THREE.BufferAttribute(earthPositions, 3).setUsage(THREE.DynamicDrawUsage);
  const earthColour = new THREE.BufferAttribute(earthColours, 3).setUsage(THREE.DynamicDrawUsage);
  earthGeometry.setAttribute('position', earthPosition);
  earthGeometry.setAttribute('color', earthColour);
  const waterGeometry = new THREE.BufferGeometry();
  const waterPosition = new THREE.BufferAttribute(waterPositions, 3).setUsage(THREE.DynamicDrawUsage);
  waterGeometry.setAttribute('position', waterPosition);
  const earth = new THREE.Mesh(
    earthGeometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, side: THREE.DoubleSide }),
  );
  const water = new THREE.Mesh(waterGeometry, waterSides);
  // They move with the board, wherever it goes.
  earth.frustumCulled = water.frustumCulled = false;
  earth.receiveShadow = true;
  const group = new THREE.Group();
  group.add(earth, water);

  let earthAt = 0;
  let waterAt = 0;
  const putEarth = (x: number, height: number, z: number, tint: THREE.Color): void => {
    earthPositions[earthAt] = x;
    earthPositions[earthAt + 1] = height;
    earthPositions[earthAt + 2] = z;
    earthColours[earthAt] = tint.r;
    earthColours[earthAt + 1] = tint.g;
    earthColours[earthAt + 2] = tint.b;
    earthAt += 3;
  };
  const putWater = (x: number, height: number, z: number): void => {
    waterPositions[waterAt] = x;
    waterPositions[waterAt + 1] = height;
    waterPositions[waterAt + 2] = z;
    waterAt += 3;
  };
  const tintA = new THREE.Color();
  const tintB = new THREE.Color();
  /** One upright four-cornered piece of earth between two points of the cut, in the scene. */
  const strip = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    topA: number,
    topB: number,
    bottom: number,
    topTintA: THREE.Color,
    topTintB: THREE.Color,
    bottomTint: THREE.Color,
  ): void => {
    putEarth(ax, topA, az, topTintA);
    putEarth(bx, topB, bz, topTintB);
    putEarth(bx, bottom, bz, bottomTint);
    putEarth(ax, topA, az, topTintA);
    putEarth(bx, bottom, bz, bottomTint);
    putEarth(ax, bottom, az, bottomTint);
  };
  /** The cut along one side of the board, from one corner to the next, in the scene. */
  function side(fromX: number, fromZ: number, toX: number, toZ: number): void {
    // Only the part of it over the map: the line is clipped to the map's square.
    let t0 = 0;
    let t1 = 1;
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    for (const [p, q] of [
      [-dx, fromX + half],
      [dx, half - fromX],
      [-dz, fromZ + half],
      [dz, half - fromZ],
    ] as const) {
      if (Math.abs(p) < 1e-12) {
        if (q < 0) return;
        continue;
      }
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
    if (t1 - t0 < 1e-6) return;
    const ax = fromX + dx * t0 + half;
    const ay = fromZ + dz * t0 + half;
    const bx = fromX + dx * t1 + half;
    const by = fromZ + dz * t1 + half;
    // Along the edge of the map the map's own cut faces stand already.
    const onEdge = (a: number, b: number): boolean =>
      (Math.abs(a) < 1e-3 && Math.abs(b) < 1e-3) || (Math.abs(a - size) < 1e-3 && Math.abs(b - size) < 1e-3);
    if (onEdge(ax, bx) || onEdge(ay, by)) return;
    const along = crossings(ax, ay, bx, by);
    let lastX = ax;
    let lastY = ay;
    let lastTop = surfaceY(world, ax, ay);
    for (let n = 1; n < along.length; n++) {
      const t = along[n]!;
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      const top = surfaceY(world, x, y);
      if (earthAt + 12 * 3 > earthPositions.length) break;
      const sx0 = lastX - half;
      const sz0 = lastY - half;
      const sx1 = x - half;
      const sz1 = y - half;
      strip(sx0, sz0, sx1, sz1, lastTop, top, BEDROCK_TOP, soilAt(lastTop, tintA), soilAt(top, tintB), SUBSOIL);
      strip(sx0, sz0, sx1, sz1, BEDROCK_TOP, BEDROCK_TOP, BASE_Y, BEDROCK, BEDROCK, DEEP_BEDROCK);
      const bed0 = Math.min(0, lastTop);
      const bed1 = Math.min(0, top);
      // Where the land stands above the waterline, there is no water to show.
      if ((bed0 < 0 || bed1 < 0) && waterAt + 6 * 3 <= waterPositions.length) {
        putWater(sx0, 0, sz0);
        putWater(sx1, 0, sz1);
        putWater(sx1, bed1, sz1);
        putWater(sx0, 0, sz0);
        putWater(sx1, bed1, sz1);
        putWater(sx0, bed0, sz0);
      }
      lastX = x;
      lastY = y;
      lastTop = top;
    }
  }

  let laid = '';
  return {
    group,
    update(board) {
      const key = `${board.x.toFixed(4)} ${board.z.toFixed(4)} ${board.yaw.toFixed(5)} ${board.reach.toFixed(4)}`;
      if (key === laid) return;
      laid = key;
      earthAt = 0;
      waterAt = 0;
      // The board is seen corner on: the sides from its left corner to its near corner and from
      // there to its right corner face the eye.
      const left = onBoardAt(board, -1, -1);
      const near = onBoardAt(board, 1, -1);
      const right = onBoardAt(board, 1, 1);
      side(left.x, left.z, near.x, near.z);
      side(near.x, near.z, right.x, right.z);
      earthGeometry.setDrawRange(0, earthAt / 3);
      waterGeometry.setDrawRange(0, waterAt / 3);
      earthPosition.needsUpdate = earthColour.needsUpdate = waterPosition.needsUpdate = true;
      earthGeometry.computeVertexNormals();
      waterGeometry.computeVertexNormals();
    },
  };
}

/**
 * The sea: its surface across the whole map and its cut faces down to the seabed at the edge.
 * The surface rises and falls a little in a slow swell, and is covered in ripples that run
 * across it two ways at once and catch the sun. Looked at from low down it mirrors the sky
 * and hides what is under it; looked at from above it is clear down to the bed. At the edge
 * of the map it lies still, so that it meets its cut faces.
 */
function buildSea(world: World): {
  group: THREE.Group;
  material: THREE.MeshStandardMaterial;
  sides: THREE.MeshStandardMaterial;
  swell(seconds: number): void;
} {
  const { size } = world;
  const half = size / 2;
  const water = {
    transparent: true,
    opacity: SEA_OPACITY,
    roughness: 0.7,
    side: THREE.DoubleSide,
    // The seabed must stay visible through the water.
    depthWrite: false,
  } as const;
  const ripples = ripplePicture();
  ripples.repeat.set(size / RIPPLE_TILES, size / RIPPLE_TILES);
  // Smooth enough to glint where the sun strikes a ripple, not so smooth as to glare.
  const material = new THREE.MeshStandardMaterial({
    ...water,
    roughness: 0.32,
    normalMap: ripples,
    normalScale: new THREE.Vector2(RIPPLE, RIPPLE),
  });
  const sideMaterial = new THREE.MeshStandardMaterial({ ...water, roughness: 0.85 });
  // How far the swell has run, for the program that draws the surface.
  const run = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.swellRun = run;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float swellRun;')
      .replace(
        '#include <normal_fragment_maps>',
        [
          // The ripples twice over, one sheet of them running across the other.
          'vec3 mapN = texture2D( normalMap, vNormalMapUv + swellRun * vec2( 0.021, 0.013 ) ).xyz',
          '  + texture2D( normalMap, vNormalMapUv * 1.83 - swellRun * vec2( 0.017, 0.026 ) ).xyz - 1.0;',
          'mapN.xy *= normalScale;',
          'normal = normalize( tbn * mapN );',
          // Seen at a low angle water mirrors the sky, and hides its bed.
          'float skim = pow( 1.0 - clamp( abs( dot( normal, normalize( vViewPosition ) ) ), 0.0, 1.0 ), 3.0 );',
          'diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.78, 0.87, 0.93 ), skim * 0.5 );',
          'diffuseColor.a = mix( diffuseColor.a, 0.96, skim );',
        ].join('\n'),
      );
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float swellRun;')
      .replace(
        '#include <begin_vertex>',
        [
          '#include <begin_vertex>',
          // The sheet lies in x and y until it is laid flat: z is up. Three swells cross it.
          'float swellCalm = smoothstep(0.0, 0.04, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));',
          'float swellHeight = sin(position.x * 0.55 + swellRun * 1.1) * 0.45',
          '  + sin(position.y * 0.8 - swellRun * 1.5) * 0.3',
          '  + sin((position.x + position.y) * 0.33 + swellRun * 0.7) * 0.35;',
          `transformed.z += swellCalm * swellHeight * ${SWELL.toFixed(4)};`,
        ].join('\n'),
      );
  };

  const facets = Math.max(1, Math.round(size / FACET));
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(size, size, facets, facets), material);
  surface.rotation.x = -Math.PI / 2;
  // The shadow of a hill or a wood by the shore lies on the water too.
  surface.receiveShadow = true;

  const positions: number[] = [];
  for (const border of borders(size)) {
    for (let i = 0; i < size; i++) {
      const [x0, y0] = border(i);
      const [x1, y1] = border(i + 1);
      const bed0 = Math.min(0, heightToY(cornerHeight(world, x0, y0)));
      const bed1 = Math.min(0, heightToY(cornerHeight(world, x1, y1)));
      // Where the land stands above the waterline at the edge, there is no water to show.
      if (bed0 === 0 && bed1 === 0) continue;
      positions.push(x0 - half, 0, y0 - half, x1 - half, 0, y1 - half, x1 - half, bed1, y1 - half);
      positions.push(x0 - half, 0, y0 - half, x1 - half, bed1, y1 - half, x0 - half, bed0, y0 - half);
    }
  }
  const sides = new THREE.BufferGeometry();
  sides.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  sides.computeVertexNormals();

  const group = new THREE.Group();
  group.add(surface, new THREE.Mesh(sides, sideMaterial));
  return {
    group,
    material,
    sides: sideMaterial,
    swell(seconds) {
      run.value += seconds;
    },
  };
}
