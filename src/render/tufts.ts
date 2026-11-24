import * as THREE from 'three';
import { SiteKind } from '../sim/settlements';
import type { GameState } from '../sim/state';
import { SEA_LEVEL, Terrain, terrainAt, tileLevel, type World } from '../sim/world/world';
import { SNOW, type SeasonLook } from './seasons';
import { scramble, surfaceY } from './space';

/**
 * Tufts of grass: what makes a meadow more than a green cloth when it is looked at from close
 * by. Each is two small sheets standing crosswise, with blades painted on them. They stand on
 * meadow and hill, more thinly under trees, and not on fields or among houses. Like the leaves
 * of the trees they are drawn only around the spot that is looked at, and only from close by,
 * square by square of the map: there are many, and each costs a little.
 */

/** The squares the tufts are kept in, in tiles a side; how near the eye has to be, and how far around they show. */
const PATCH = 16;
const NEAR_EYE = 27;
const NEAR_REACH = 13;
/** How many tufts stand on a tile of open ground, and how many under trees. */
const ON_GRASS = 2;
const IN_WOODS = 1;
/** How wide and how tall a tuft is, in tiles, before each is made a little bigger or smaller. */
const WIDE = 0.34;
const TALL = 0.17;
const PAINT = 64;

interface Tuft {
  tileX: number;
  tileY: number;
  /** Which of the season's colours it takes: the meadow's, the hill's or the wood's. */
  ground: 'grass' | 'hill' | 'forestFloor';
  shade: number;
}

export interface TuftsView {
  group: THREE.Group;
  /** Recolours every tuft for a moment of the year. `snowOn` gives snow per tile. */
  recolour(look: SeasonLook, snowOn: (tileX: number, tileY: number) => number): void;
  /** Shows the tufts around a spot of the scene. `eye` is how far off the spot is looked at from. */
  near(x: number, z: number, eye: number): void;
}

/** A painting of a tuft: blades fanning up from the middle of its lower edge, on nothing. */
function paintTuft(): THREE.DataTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PAINT;
  const pen = canvas.getContext('2d')!;
  pen.lineCap = 'round';
  for (let n = 0; n < 30; n++) {
    const roll = (which: number): number => (scramble(n, which, 91) & 0xffff) / 0xffff;
    const foot = PAINT * (0.5 + (roll(0) - 0.5) * 0.5);
    const lean = (roll(1) - 0.5) * 1.5;
    const long = PAINT * (0.5 + roll(2) * 0.45);
    const light = 185 + roll(3) * 70;
    pen.strokeStyle = `rgb(${Math.round(light * 0.9)}, ${Math.round(light)}, ${Math.round(light * 0.74)})`;
    pen.lineWidth = 2.2 + roll(4) * 1.4;
    pen.beginPath();
    pen.moveTo(foot, PAINT);
    // A blade bends over toward its tip.
    pen.quadraticCurveTo(foot + lean * long * 0.25, PAINT - long * 0.6, foot + lean * long * 0.6, PAINT - long);
    pen.stroke();
  }
  const painted = pen.getImageData(0, 0, PAINT, PAINT).data;
  const points = new Uint8Array(painted.length);
  // The picture is kept the other way up than it is painted: its first row is its foot.
  for (let y = 0; y < PAINT; y++) {
    for (let x = 0; x < PAINT; x++) {
      const from = ((PAINT - 1 - y) * PAINT + x) * 4;
      const to = (y * PAINT + x) * 4;
      const there = painted[from + 3]! > 0;
      // Where nothing is painted the colour is still a blade's, so that the edges do not darken.
      points[to] = there ? painted[from]! : 190;
      points[to + 1] = there ? painted[from + 1]! : 212;
      points[to + 2] = there ? painted[from + 2]! : 160;
      points[to + 3] = painted[from + 3]!;
    }
  }
  const painting = new THREE.DataTexture(points, PAINT, PAINT, THREE.RGBAFormat);
  painting.colorSpace = THREE.SRGBColorSpace;
  painting.generateMipmaps = true;
  painting.minFilter = THREE.LinearMipmapLinearFilter;
  painting.magFilter = THREE.LinearFilter;
  painting.needsUpdate = true;
  return painting;
}

/** The shape of a tuft: two sheets standing crosswise on the ground at the origin, lit from above. */
function tuftShape(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (const turn of [0.3, 0.3 + Math.PI / 2]) {
    const x = (Math.cos(turn) * WIDE) / 2;
    const z = (Math.sin(turn) * WIDE) / 2;
    const corners: readonly (readonly [number, number])[] = [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 0],
      [1, 1],
      [-1, 1],
    ];
    for (const [across, up] of corners) {
      positions.push(x * across, TALL * up, z * across);
      // Lit as the ground it stands on is: from above, whichever way the sheet stands.
      normals.push(0, 1, 0);
      uvs.push((across + 1) / 2, up);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geometry;
}

export function buildTufts(world: World, state: GameState): TuftsView {
  const { size } = world;
  const half = size / 2;
  // Fields are ploughed: nothing grows wild on them, in crop or not.
  const tilled = new Set<number>();
  for (const settlement of state.settlements) {
    for (const site of settlement.sites) {
      if (site.kind === SiteKind.Farm) tilled.add(site.path[site.path.length - 1]!);
    }
  }

  const shape = tuftShape();
  const material = new THREE.MeshLambertMaterial({
    map: paintTuft(),
    alphaTest: 0.3,
    side: THREE.DoubleSide,
  });
  // A sheet is lit the same from both sides: see the leaves of the trees.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      'float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;',
    );
  };

  const group = new THREE.Group();
  const patches: { x: number; z: number; mesh: THREE.InstancedMesh; tufts: Tuft[] }[] = [];
  const holder = new THREE.Object3D();
  for (let squareY = 0; squareY * PATCH < size; squareY++) {
    for (let squareX = 0; squareX * PATCH < size; squareX++) {
      const tufts: Tuft[] = [];
      const places: THREE.Matrix4[] = [];
      for (let tileY = squareY * PATCH; tileY < Math.min(size, (squareY + 1) * PATCH); tileY++) {
        for (let tileX = squareX * PATCH; tileX < Math.min(size, (squareX + 1) * PATCH); tileX++) {
          const terrain = terrainAt(world, tileX, tileY);
          if (tilled.has(tileY * size + tileX)) continue;
          const wooded = terrain === Terrain.Forest;
          if (terrain !== Terrain.Grass && terrain !== Terrain.Hill && !wooded) continue;
          // None right at the water's edge, where the meadow runs out into sand.
          if (tileLevel(world, tileX, tileY) / 4 < SEA_LEVEL + 1) continue;
          for (let n = 0; n < (wooded ? IN_WOODS : ON_GRASS); n++) {
            const bits = scramble(tileX, tileY, 40 + n);
            const x = tileX + 0.1 + ((bits & 0xff) / 255) * 0.8;
            const y = tileY + 0.1 + (((bits >>> 8) & 0xff) / 255) * 0.8;
            const grown = 0.7 + (((bits >>> 16) & 0xff) / 255) * 0.75;
            holder.position.set(x - half, surfaceY(world, x, y) - 0.01, y - half);
            holder.rotation.y = (((bits >>> 24) & 0xff) / 255) * Math.PI;
            holder.scale.set(grown, grown * (0.8 + ((bits >>> 4) & 0xf) / 30), grown);
            holder.updateMatrix();
            places.push(holder.matrix.clone());
            tufts.push({
              tileX,
              tileY,
              ground: wooded ? 'forestFloor' : terrain === Terrain.Hill ? 'hill' : 'grass',
              shade: 0.98 + (((bits >>> 12) & 0xff) / 255) * 0.26,
            });
          }
        }
      }
      if (tufts.length === 0) continue;
      const mesh = new THREE.InstancedMesh(shape, material, tufts.length);
      places.forEach((place, index) => mesh.setMatrixAt(index, place));
      mesh.computeBoundingSphere();
      mesh.visible = false;
      group.add(mesh);
      patches.push({ x: (squareX + 0.5) * PATCH - half, z: (squareY + 0.5) * PATCH - half, mesh, tufts });
    }
  }

  const tint = new THREE.Color();
  return {
    group,
    recolour(look, snowOn) {
      for (const patch of patches) {
        patch.tufts.forEach((tuft, index) => {
          tint.copy(look[tuft.ground]).multiplyScalar(tuft.shade).lerp(SNOW, snowOn(tuft.tileX, tuft.tileY));
          patch.mesh.setColorAt(index, tint);
        });
        if (patch.mesh.instanceColor) patch.mesh.instanceColor.needsUpdate = true;
      }
    },
    near(x, z, eye) {
      const close = eye < NEAR_EYE;
      for (const patch of patches) {
        patch.mesh.visible = close && Math.hypot(patch.x - x, patch.z - z) < NEAR_REACH + PATCH * 0.71;
      }
    },
  };
}
