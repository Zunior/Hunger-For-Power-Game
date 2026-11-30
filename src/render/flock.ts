import * as THREE from 'three';
import { TICKS_PER_SECOND } from '../sim/calendar';
import type { GameState } from '../sim/state';
import { POINTS_PER_TILE, type World } from '../sim/world/world';
import type { Apart } from './apart';
import { facingAlong } from './figures';
import { sheepModel } from './models';
import { surfaceY } from './space';

/** The most sheep drawn at once. */
const MOST_SHOWN = 96;
/** How much room a sheep takes, as a round of ground, in tiles: people walk round it. */
const SHEEP_ROOM = 0.12;
/** How fast a sheep turns to where it is going, as a share of the way per second. */
const TURNING = 3;
/** The most game time one frame may account for, in seconds. */
const MAX_ELAPSED = 0.5;
/** How far a sheep's head bobs as it ambles, in tiles, and how many times a second. */
const BOB = 0.008;
const BOB_RATE = 2.2;

export interface FlockView {
  group: THREE.Group;
  /** Remembers where every sheep is. Call just before the simulation moves them. */
  capture(state: GameState): void;
  /**
   * Shows every sheep, `alpha` of the way from where it was captured to where it is now, facing
   * the way it goes, and asks the people around to walk round it.
   */
  update(state: GameState, alpha: number): void;
}

export function buildFlock(world: World, apart: Apart): FlockView {
  const half = world.size / 2;
  const sheep = new THREE.InstancedMesh(
    sheepModel(),
    new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }),
    MOST_SHOWN,
  );
  sheep.count = 0;
  // They move all over the map: the batch is never left out as a whole.
  sheep.frustumCulled = false;
  const group = new THREE.Group();
  group.add(sheep);

  const before = new Map<number, { x: number; y: number }>();
  /** Which way each sheep faces, as it is drawn: it turns to where it goes, but not at once. */
  const facings = new Map<number, number>();
  const holder = new THREE.Object3D();
  let lastTime: number | null = null;

  return {
    group,
    capture(state) {
      for (const one of state.flock.sheep) {
        const spot = before.get(one.id);
        if (spot) {
          spot.x = one.x;
          spot.y = one.y;
        } else {
          before.set(one.id, { x: one.x, y: one.y });
        }
      }
    },
    update(state, alpha) {
      const time = (state.tick + alpha) / TICKS_PER_SECOND;
      const elapsed = lastTime === null ? 0 : Math.max(0, Math.min(MAX_ELAPSED, time - lastTime));
      lastTime = time;
      const flock = state.flock.sheep;
      const shown = Math.min(flock.length, MOST_SHOWN);
      const alive = new Set<number>();
      for (let n = 0; n < shown; n++) {
        const one = flock[n]!;
        alive.add(one.id);
        const was = before.get(one.id) ?? one;
        const x = (was.x + (one.x - was.x) * alpha) / POINTS_PER_TILE + 0.5;
        const y = (was.y + (one.y - was.y) * alpha) / POINTS_PER_TILE + 0.5;
        apart.block(x, y, SHEEP_ROOM);
        const ambling = one.x !== one.toX || one.y !== one.toY;
        const wanted = ambling ? facingAlong(one.toX - one.x, one.toY - one.y) : undefined;
        let facing = facings.get(one.id) ?? wanted ?? one.id * 2.39996;
        if (wanted !== undefined) {
          // The shorter way round, and only so far in a frame.
          const turn = Math.atan2(Math.sin(wanted - facing), Math.cos(wanted - facing));
          facing += turn * Math.min(1, elapsed * TURNING);
        }
        facings.set(one.id, facing);
        const bob = ambling ? Math.abs(Math.sin((time + one.id * 0.37) * BOB_RATE * Math.PI)) * BOB : 0;
        holder.position.set(x - half, Math.max(0, surfaceY(world, x, y)) + bob, y - half);
        holder.rotation.y = facing;
        holder.updateMatrix();
        sheep.setMatrixAt(n, holder.matrix);
      }
      sheep.count = shown;
      sheep.instanceMatrix.needsUpdate = true;
      for (const id of before.keys()) if (!alive.has(id)) before.delete(id);
      for (const id of facings.keys()) if (!alive.has(id)) facings.delete(id);
    },
  };
}
