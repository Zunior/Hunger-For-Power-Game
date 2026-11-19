import * as THREE from 'three';
import { SEA_LEVEL, TREES_PER_TILE, Terrain, terrainAt, tileLevel, type World } from '../sim/world/world';
import { TREE_DETAIL, foliageMaterial, leafSize, woodMaterial } from './foliage';
import { BARK, CROWNS, IN_USE, pickModel, trunk } from './models';
import { SNOW, type SeasonLook } from './seasons';
import { scramble, surfaceY } from './space';

/** Above this height over the sea, most trees are conifers; below it, most are broadleaf. */
const CONIFER_ABOVE = 16;
/** How much of its trunk a felled tree leaves standing. */
const STUMP = 0.3;
/**
 * From close by a tree is drawn with its boughs and its leaves: see foliage.ts. That is done
 * square by square of the map, each `PATCH` tiles a side, and only for the squares around the
 * spot that is looked at: within `NEAR_REACH` tiles of it, and `NEAR_SPREAD` more for every
 * tile the eye is off. With the eye further off than `NEAR_EYE`, no tree is drawn so: a tree
 * is then too small in the picture for its leaves to be told apart, and drawing them all
 * would halve the pictures a second on a small machine.
 */
const PATCH = 16;
const NEAR_EYE = 36;
const NEAR_REACH = 9;
const NEAR_SPREAD = 0.5;

const TRUNK = new THREE.Color(BARK);
const BLOSSOM = new THREE.Color(0xf2d6e0);

interface Tree {
  tileX: number;
  tileY: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  turn: number;
  /** Brightness multiplier, a little different for every tree. */
  shade: number;
  /** Where this tree's crown sits between the season's two crown colours, from 0 to 1. */
  tone: number;
  /** Trees with the lowest values here are the ones that blossom in spring. */
  blossomRank: number;
  /** It has been cut down for its wood: only a stump is left. */
  felled: boolean;
}

/** All the trees that wear one model of crown, and the batch they are drawn in. */
interface Stand {
  conifer: boolean;
  trees: Tree[];
  crowns: THREE.InstancedMesh;
}

/** The trees of one model in one square of the map, as they are drawn from close by. */
interface Grove {
  conifer: boolean;
  trees: Tree[];
  wood: THREE.InstancedMesh;
  leaves: THREE.InstancedMesh;
}

/** One square of the map: where its middle is in the scene, and its trees from close by. */
interface Patch {
  x: number;
  z: number;
  group: THREE.Group;
  groves: Grove[];
}

export interface TreesView {
  group: THREE.Group;
  /** Recolours and resizes the crowns for a moment of the year. `snowOn` gives snow per tile. */
  recolour(look: SeasonLook, snowOn: (tileX: number, tileY: number) => number): void;
  /**
   * Cuts down the trees that have been felled since the last call. `felled` is the list the
   * rules keep: the tile of every tree felled so far, in the order they fell.
   */
  fell(felled: readonly number[]): void;
  /**
   * Draws the trees around a spot of the scene with their boughs and leaves, and the rest
   * plainly. `eye` is how far off the spot is looked at from.
   */
  near(x: number, z: number, eye: number): void;
}

/**
 * One trunk and one crown for every tree on the island. The trunks are one batch, and the
 * crowns one batch for each model in use: see `IN_USE`. That is all of a tree from far off.
 * From close by its boughs and leaves are drawn around that, square by square of the map.
 * `felled` lists the tiles of the trees that are down already: of those only the stumps are
 * drawn.
 */
export function buildTrees(world: World, felled: readonly number[]): TreesView {
  /** The trees by the model of their crown, and by the square of the map they stand in. */
  const byModel = new Map<string, { conifer: boolean; trees: Tree[] }>();
  const bySquare = new Map<number, Map<string, Tree[]>>();
  const all: Tree[] = [];
  /** The trees of every tile, in the order they are felled. */
  const onTile = new Map<number, Tree[]>();
  const half = world.size / 2;
  // A tile that has lost all its trees is grassland by now, and still has their stumps.
  const cleared = new Set(felled);

  for (let tileY = 0; tileY < world.size; tileY++) {
    for (let tileX = 0; tileX < world.size; tileX++) {
      const tile = tileY * world.size + tileX;
      if (terrainAt(world, tileX, tileY) !== Terrain.Forest && !cleared.has(tile)) continue;
      const high = tileLevel(world, tileX, tileY) / 4 > SEA_LEVEL + CONIFER_ABOVE;
      const here: Tree[] = [];
      for (let n = 0; n < TREES_PER_TILE; n++) {
        const bits = scramble(tileX, tileY, n);
        const more = scramble(tileX, tileY, n + 16);
        const x = tileX + 0.15 + ((bits & 0xff) / 255) * 0.7;
        const y = tileY + 0.15 + (((bits >>> 8) & 0xff) / 255) * 0.7;
        // One tree in four is the kind that is unusual for its altitude.
        const conifer = ((bits >>> 28) & 3) === 0 ? !high : high;
        const tree: Tree = {
          tileX,
          tileY,
          x: x - half,
          y: surfaceY(world, x, y),
          z: y - half,
          scale: 0.75 + (((bits >>> 16) & 0xff) / 255) * 0.6,
          turn: (((bits >>> 20) & 0xff) / 255) * Math.PI * 2,
          shade: 0.85 + (((bits >>> 12) & 0xff) / 255) * 0.3,
          tone: (more & 0xff) / 255,
          blossomRank: ((more >>> 8) & 0xff) / 255,
          felled: false,
        };
        // Which model of crown it wears: one of those in use for its kind, always the same one.
        const models: readonly string[] = conifer ? IN_USE.conifers : IN_USE.broadleaves;
        const model = models[pickModel(models, (more >>> 16) & 0xff)] ?? (conifer ? 'fir' : 'oak');
        const stand = byModel.get(model) ?? { conifer, trees: [] };
        byModel.set(model, stand);
        stand.trees.push(tree);
        const square = Math.floor(tileY / PATCH) * 4096 + Math.floor(tileX / PATCH);
        const groves = bySquare.get(square) ?? new Map<string, Tree[]>();
        bySquare.set(square, groves);
        const grove = groves.get(model) ?? [];
        groves.set(model, grove);
        grove.push(tree);
        all.push(tree);
        here.push(tree);
      }
      onTile.set(tile, here);
    }
  }

  const trunks = batch(trunk(), all, new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 }));
  /**
   * In winter a broad tree's plain crown is a knot of twigs, which stands for the bare tree
   * from far off. Close by, the tree is drawn in its bare boughs, and the knot would sit in
   * them like a ball: nearer the eye than this many tiles it is not drawn.
   */
  const bareWithin = { value: 0 };
  const stands: Stand[] = [...byModel].map(([model, stand]) => {
    const material = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1, vertexColors: true });
    if (!stand.conifer) {
      material.onBeforeCompile = (shader) => {
        shader.uniforms.bareWithin = bareWithin;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float bareWithin;')
          .replace(
            '#include <clipping_planes_fragment>',
            '#include <clipping_planes_fragment>\nif ( length( vViewPosition ) < bareWithin ) discard;',
          );
      };
    }
    return { ...stand, crowns: batch((CROWNS[model] ?? CROWNS.fir!)(), stand.trees, material) };
  });

  // From close by: one shape of wood and one of leaves for every model, shared by all squares.
  const detail = new Map([...byModel.keys()].map((model) => [model, (TREE_DETAIL[model] ?? TREE_DETAIL.fir!)()]));
  const bark = woodMaterial();
  const foliage = { needles: foliageMaterial(true), leaves: foliageMaterial(false) };
  const patches: Patch[] = [...bySquare].map(([square, groves]) => {
    const group = new THREE.Group();
    group.visible = false;
    const made: Grove[] = [...groves].map(([model, trees]) => {
      const shape = detail.get(model)!;
      const grove: Grove = {
        conifer: byModel.get(model)!.conifer,
        trees,
        wood: batch(shape.wood, trees, bark),
        leaves: batch(shape.leaves, trees, shape.needles ? foliage.needles : foliage.leaves),
      };
      // They throw no shadows of their own, and none falls on them: the plain crown inside
      // each tree throws the tree's shadow, and to draw every leaf a second time for it
      // costs more than it shows.
      grove.wood.userData.unshaded = grove.leaves.userData.unshaded = true;
      group.add(grove.wood, grove.leaves);
      return grove;
    });
    return {
      x: ((square % 4096) + 0.5) * PATCH - half,
      z: (Math.floor(square / 4096) + 0.5) * PATCH - half,
      group,
      groves: made,
    };
  });

  const tint = new THREE.Color();
  all.forEach((tree, index) => {
    trunks.setColorAt(index, tint.copy(TRUNK).multiplyScalar(tree.shade));
  });
  for (const patch of patches) {
    for (const grove of patch.groves) {
      grove.trees.forEach((tree, index) => grove.wood.setColorAt(index, tint.setScalar(tree.shade)));
    }
  }

  /** How big the crowns of the broadleaves are at this time of year. */
  let crownSize = 1;
  /** How many entries of the rules' list have been dealt with. */
  let seen = 0;

  function placeAll(): void {
    place(trunks, all, 1, STUMP);
    // Bare winter trees keep only a small knot of twigs; the conifers stay as they are.
    for (const stand of stands) place(stand.crowns, stand.trees, stand.conifer ? 1 : crownSize, 0);
    for (const patch of patches) {
      for (const grove of patch.groves) {
        // Of a felled tree the stump is all there is, and that is the plain trunk's.
        place(grove.wood, grove.trees, 1, 0);
        place(grove.leaves, grove.trees, grove.conifer ? 1 : leafSize(crownSize), 0);
      }
    }
  }

  function fell(list: readonly number[]): void {
    if (list.length === seen) return;
    for (let n = seen; n < list.length; n++) {
      const next = onTile.get(list[n]!)?.find((tree) => !tree.felled);
      if (next) next.felled = true;
    }
    seen = list.length;
    placeAll();
  }

  placeAll();
  fell(felled);

  const group = new THREE.Group();
  group.add(trunks, ...stands.map((stand) => stand.crowns), ...patches.map((patch) => patch.group));

  /** The colour of a tree's crown at a moment of the year, with what snow lies on it. */
  function crownTint(
    tree: Tree,
    conifer: boolean,
    look: SeasonLook,
    snowOn: (tileX: number, tileY: number) => number,
  ): THREE.Color {
    if (conifer) tint.copy(look.conifer);
    else if (tree.blossomRank < look.blossom) tint.copy(BLOSSOM);
    else tint.copy(look.broadleaf).lerp(look.broadleafAlt, tree.tone);
    tint.multiplyScalar(tree.shade);
    return tint.lerp(SNOW, snowOn(tree.tileX, tree.tileY) * (conifer ? 0.55 : 0.4));
  }

  return {
    group,
    fell,
    recolour(look, snowOn) {
      const resized = look.crownSize !== crownSize;
      crownSize = look.crownSize;
      for (const stand of stands) {
        stand.trees.forEach((tree, index) => {
          stand.crowns.setColorAt(index, crownTint(tree, stand.conifer, look, snowOn));
        });
        if (stand.crowns.instanceColor) stand.crowns.instanceColor.needsUpdate = true;
        if (resized && !stand.conifer) place(stand.crowns, stand.trees, crownSize, 0);
      }
      for (const patch of patches) {
        for (const grove of patch.groves) {
          grove.trees.forEach((tree, index) => {
            grove.leaves.setColorAt(index, crownTint(tree, grove.conifer, look, snowOn));
          });
          if (grove.leaves.instanceColor) grove.leaves.instanceColor.needsUpdate = true;
          // A broad tree loses its leaves for the winter, and stands in its bare boughs.
          if (resized && !grove.conifer) place(grove.leaves, grove.trees, leafSize(crownSize), 0);
        }
      }
    },
    near(x, z, eye) {
      const close = eye < NEAR_EYE;
      const around = NEAR_REACH + eye * NEAR_SPREAD;
      for (const patch of patches) {
        patch.group.visible = close && Math.hypot(patch.x - x, patch.z - z) < around + PATCH * 0.71;
      }
      // The trees that stand in their bare boughs are about as far from the eye as the spot
      // that is looked at, and those beyond it most of `around` further.
      bareWithin.value = close && leafSize(crownSize) < 0.5 ? eye + around * 0.8 : 0;
    },
  };
}

/** One batch of a part of many trees. */
function batch(geometry: THREE.BufferGeometry, trees: Tree[], material: THREE.Material): THREE.InstancedMesh {
  return new THREE.InstancedMesh(geometry, material, Math.max(1, trees.length));
}

const holder = new THREE.Object3D();

/**
 * Puts one part of every tree in its place, `size` times as big as the tree is. Of a felled
 * tree the part stands `felledHeight` as tall as it did: nothing of a crown, a stump of a trunk.
 */
function place(mesh: THREE.InstancedMesh, trees: Tree[], size: number, felledHeight: number): void {
  mesh.count = trees.length;
  trees.forEach((tree, index) => {
    const width = tree.felled && felledHeight === 0 ? 0 : tree.scale * size;
    holder.position.set(tree.x, tree.y, tree.z);
    holder.rotation.y = tree.turn;
    holder.scale.set(width, tree.felled ? tree.scale * size * felledHeight : tree.scale * size, width);
    holder.updateMatrix();
    mesh.setMatrixAt(index, holder.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  // Crowns grow and shrink with the season, so the batch's outline has to be measured again.
  mesh.computeBoundingSphere();
}
