import * as THREE from 'three';
import { TICKS_PER_SECOND } from '../sim/calendar';
import type { GameState } from '../sim/state';
import type { World } from '../sim/world/world';
import { surfaceY } from './space';

/** The most spirits in the air at once; with more, the oldest give way. */
const MAX_GHOSTS = 192;
/** How long a spirit takes to rise and fade, in seconds of game time, and how high it gets. */
const LIFE = 7;
const RISE = 9;
/** How far it sways from side to side on the way up, in tiles. */
const SWAY = 0.22;
/** How large it is when it leaves the body, against the figure it leaves, and when it is gone. */
const SIZE_AT_FIRST = 1.35;
const SIZE_AT_LAST = 2.1;
/** For this much of its life a spirit is at its plainest; over the rest it thins to nothing. */
const PLAIN_UNTIL = 0.55;
/**
 * A spirit is of the colour of the side its man fought for, so that it can be told at a glance
 * who is dying: this much of that colour in the middle, the rest pale light, and the full
 * colour, a little brightened, along its edges.
 */
const TINT = 0.5;
const EDGE_GLOW = 1.25;
const PALE = new THREE.Color(0xf6f9ff);

export interface GhostsView {
  group: THREE.Group;
  /**
   * A fighter has fallen at this spot, given in tiles from the corner of the map: his spirit
   * leaves him. `colour` is the colour of the side he fought for.
   */
  raise(x: number, y: number, colour: number): void;
  /** Lets every spirit rise and fade by as much game time as has passed. */
  update(state: GameState, alpha: number): void;
}

/** The outline of a spirit, spun around its axis: a round head over a robe that widens downward. */
const OUTLINE: readonly (readonly [number, number])[] = [
  [0.0, 0.46],
  [0.05, 0.45],
  [0.078, 0.41],
  [0.082, 0.36],
  [0.062, 0.31],
  [0.08, 0.24],
  [0.1, 0.13],
  [0.115, 0.0],
];

/**
 * The spirits of the fallen: figures of light, in the colour of their side, that rise from where
 * a fighter fell, high into the air, swaying, and thin out to nothing. All of them are drawn as
 * one batch.
 */
export function buildGhosts(world: World): GhostsView {
  const half = world.size / 2;
  const shape = new THREE.LatheGeometry(
    OUTLINE.map(([radius, height]) => new THREE.Vector2(radius, height)),
    9,
  );
  const fades = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GHOSTS), 1);
  const tints = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GHOSTS * 3), 3);
  const edges = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GHOSTS * 3), 3);
  fades.setUsage(THREE.DynamicDrawUsage);
  shape.setAttribute('fade', fades);
  shape.setAttribute('tint', tints);
  shape.setAttribute('edge', edges);

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // Seen from every side alike, whichever way the outline was wound.
    side: THREE.DoubleSide,
    // Cut off with the rest of the island at the sides of the board.
    clipping: true,
    vertexShader: `
      attribute float fade;
      attribute vec3 tint;
      attribute vec3 edge;
      varying float vFade;
      varying vec3 vTint;
      varying vec3 vEdge;
      varying float vHeight;
      varying float vFacing;
      #include <clipping_planes_pars_vertex>
      void main() {
        vFade = fade;
        vTint = tint;
        vEdge = edge;
        vHeight = position.y;
        // How squarely this part of the surface faces whoever is looking at it.
        vFacing = abs(normalize(normalMatrix * mat3(instanceMatrix) * normal).z);
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }
    `,
    fragmentShader: `
      varying float vFade;
      varying vec3 vTint;
      varying vec3 vEdge;
      varying float vHeight;
      varying float vFacing;
      #include <clipping_planes_pars_fragment>
      void main() {
        #include <clipping_planes_fragment>
        // Light in the middle and edged in the full colour of its side, so that it stands out
        // against grass, snow and sky alike; thin at the hem, as if the robe trailed off.
        vec3 colour = mix(vEdge, vTint, smoothstep(0.2, 0.8, vFacing));
        float robe = mix(0.3, 1.0, smoothstep(0.0, 0.2, vHeight));
        gl_FragColor = vec4(colour, vFade * robe);
      }
    `,
  });
  const mesh = new THREE.InstancedMesh(shape, material, MAX_GHOSTS);
  mesh.count = MAX_GHOSTS;
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  const group = new THREE.Group();
  group.add(mesh);

  /** When each spirit left its body, in game seconds; negative for a place that is free. */
  const born = new Float64Array(MAX_GHOSTS).fill(-1);
  /** Where it left it: x and y in tiles, and the height of the ground there. */
  const origins = new Float32Array(MAX_GHOSTS * 3);
  const holder = new THREE.Object3D();
  const colour = new THREE.Color();
  let next = 0;
  let now = 0;
  let active = 0;

  // Nothing is in the air at the start: every place is drawn at no size at all.
  holder.scale.setScalar(0);
  holder.updateMatrix();
  for (let n = 0; n < MAX_GHOSTS; n++) mesh.setMatrixAt(n, holder.matrix);

  return {
    group,
    raise(x, y, colourHex) {
      const n = next;
      next = (next + 1) % MAX_GHOSTS;
      if (born[n]! < 0) active += 1;
      // A moment's stagger, so that men who fall in the same instant do not rise as one.
      born[n] = now + (n % 5) * 0.09;
      origins[n * 3] = x;
      origins[n * 3 + 1] = y;
      origins[n * 3 + 2] = Math.max(0, surfaceY(world, x, y));
      colour.setHex(colourHex).multiplyScalar(EDGE_GLOW);
      edges.setXYZ(n, Math.min(1, colour.r), Math.min(1, colour.g), Math.min(1, colour.b));
      colour.setHex(colourHex).lerp(PALE, 1 - TINT);
      tints.setXYZ(n, colour.r, colour.g, colour.b);
      tints.needsUpdate = true;
      edges.needsUpdate = true;
    },
    update(state, alpha) {
      now = (state.tick + alpha) / TICKS_PER_SECOND;
      if (active === 0) return;
      for (let n = 0; n < MAX_GHOSTS; n++) {
        const since = born[n]!;
        if (since < 0) continue;
        const age = (now - since) / LIFE;
        if (age >= 1) {
          born[n] = -1;
          active -= 1;
          fades.setX(n, 0);
          holder.scale.setScalar(0);
          holder.updateMatrix();
          mesh.setMatrixAt(n, holder.matrix);
          continue;
        }
        const t = Math.max(0, age);
        // Slow to leave the body, then quicker and quicker, swaying wider as it goes.
        const lift = RISE * t * (0.3 + 0.7 * t);
        const sway = Math.sin(t * 11 + n) * SWAY * Math.sqrt(t);
        holder.position.set(
          origins[n * 3]! - half + sway,
          origins[n * 3 + 2]! + 0.05 + lift,
          origins[n * 3 + 1]! - half,
        );
        holder.scale.setScalar(age < 0 ? 0 : SIZE_AT_FIRST + (SIZE_AT_LAST - SIZE_AT_FIRST) * t);
        holder.updateMatrix();
        mesh.setMatrixAt(n, holder.matrix);
        // There at once, plain for most of the way up, and gone by the top.
        const leaving = t <= PLAIN_UNTIL ? 1 : 1 - (t - PLAIN_UNTIL) / (1 - PLAIN_UNTIL);
        fades.setX(n, Math.min(1, t / 0.04) * leaving * leaving * 0.95);
      }
      mesh.instanceMatrix.needsUpdate = true;
      fades.needsUpdate = true;
    },
  };
}
