import * as THREE from 'three';
import { MUZZLE } from './cannon';
import { scramble } from './space';

/** The most arrows in the air at once; with more, the oldest give way. */
const MAX_ARROWS = 160;
/** How long an arrow flies, in seconds of game time, and how high its arc is for every tile it covers. */
const FLIGHT = 0.55;
const ARC = 0.16;
/** How high above the ground an arrow is loosed and lands. */
const SHOULDER = 0.26;
/** The most cannon shots shown at once. */
const MAX_BLASTS = 8;
/** A ball is in the air this long; the smoke of a shot hangs about this long. */
const BALL_FLIGHT = 0.3;
const SMOKE_LIFE = 3;
/** The fire at the muzzle lasts this long, and the earth thrown up where the ball lands this long. */
const FLASH_LIFE = 0.2;
const DUST_LIFE = 1.1;
/** A shot leaves this many clouds of smoke, one after another, each this much later than the last. */
const SMOKE_CLOUDS = 3;
const CLOUD_APART = 0.07;
/** The way a puff is long when it is made: the fire at the muzzle is turned from this to the way of the shot. */
const ALONG = new THREE.Vector3(0, 0, 1);

/** The ground that things fly over: how many tiles across it is, and how high it is at a spot. */
export interface ShotGround {
  size: number;
  heightAt(x: number, y: number): number;
}

export interface ShotsView {
  group: THREE.Group;
  /** An archer looses an arrow from one spot at another, both in tiles from the corner of the map. */
  arrow(fromX: number, fromY: number, toX: number, toY: number): void;
  /**
   * A cannon whose muzzle is over one spot fires at another: a tongue of fire, a ball, smoke
   * that rolls out before the gun and rises, and earth where the ball lands.
   */
  blast(fromX: number, fromY: number, toX: number, toY: number): void;
  /** Lets everything fly on to a moment, given in seconds of game time. */
  update(seconds: number): void;
}

type Puff = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial | THREE.MeshStandardMaterial>;

/**
 * A lump with flats to it, for smoke and for earth in the air: a ball whose corners are pushed
 * in and out. The light falls on its flats as on everything else, so it has a lit side.
 */
function lump(): THREE.BufferGeometry {
  const shape = new THREE.IcosahedronGeometry(1, 1);
  const corners = shape.getAttribute('position');
  const corner = new THREE.Vector3();
  for (let n = 0; n < corners.count; n++) {
    corner.fromBufferAttribute(corners, n);
    // The same corner is pushed the same way in every flat that shares it, or the lump would gape.
    const key = Math.round(corner.x * 40) * 7919 + Math.round(corner.y * 40) * 104729 + Math.round(corner.z * 40);
    corner.multiplyScalar(0.8 + ((scramble(key, 3, 91) & 0xffff) / 0xffff) * 0.4);
    corners.setXYZ(n, corner.x, corner.y, corner.z);
  }
  shape.computeVertexNormals();
  return shape;
}

interface Blast {
  flash: Puff;
  ball: THREE.Mesh;
  smoke: Puff[];
  dust: Puff;
  /** When it was fired, in game seconds; negative for one that is free. */
  at: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** Which way it was fired, level with the ground, and what is to the left of that. */
  way: THREE.Vector3;
  aside: THREE.Vector3;
}

/**
 * What flies in a fight: arrows from the archers, and the shots of a cannon. All of it is for
 * the eye only; who is hit is the rules' business.
 */
export function buildShots(ground: ShotGround): ShotsView {
  const half = ground.size / 2;
  const group = new THREE.Group();

  // An arrow lies along z, so that it can be turned to point the way it flies.
  const arrows = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.03, 0.03, 0.32),
    new THREE.MeshBasicMaterial({ color: 0xf3ead2 }),
    MAX_ARROWS,
  );
  arrows.frustumCulled = false;
  group.add(arrows);
  /** For every arrow: when it was loosed (negative when free), and where from and where to. */
  const loosed = new Float64Array(MAX_ARROWS).fill(-1);
  const ends = new Float32Array(MAX_ARROWS * 6);
  const holder = new THREE.Object3D();
  const ahead = new THREE.Vector3();
  let nextArrow = 0;
  let flying = 0;
  holder.scale.setScalar(0);
  holder.updateMatrix();
  for (let n = 0; n < MAX_ARROWS; n++) arrows.setMatrixAt(n, holder.matrix);

  const blasts: Blast[] = [];
  const round = new THREE.IcosahedronGeometry(1, 1);
  const cloudy = lump();
  for (let n = 0; n < MAX_BLASTS; n++) {
    /** Smoke, or earth in the air: a lump of a colour, turned its own way. */
    const puff = (colour: number, which: number): Puff => {
      const mesh = new THREE.Mesh(
        cloudy,
        new THREE.MeshStandardMaterial({ color: colour, flatShading: true, roughness: 1, transparent: true, depthWrite: false }),
      );
      mesh.rotation.set(n * 1.3 + which, which * 2.1, n * 0.7);
      mesh.visible = false;
      group.add(mesh);
      return mesh;
    };
    // The fire has no dark side, and adds its light to whatever is behind it.
    const flash: Puff = new THREE.Mesh(
      round,
      new THREE.MeshBasicMaterial({ color: 0xffa838, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    flash.visible = false;
    group.add(flash);
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 1), new THREE.MeshBasicMaterial({ color: 0x1c1c1c }));
    ball.visible = false;
    group.add(ball);
    blasts.push({
      flash,
      ball,
      // The first cloud is the whitest; those after it are greyer.
      smoke: Array.from({ length: SMOKE_CLOUDS }, (_, cloud) => puff(cloud === 0 ? 0xf4f4f2 : cloud === 1 ? 0xe2e3e1 : 0xcfd1d0, cloud)),
      dust: puff(0x8a7556, 5),
      at: -1,
      from: new THREE.Vector3(),
      to: new THREE.Vector3(),
      way: new THREE.Vector3(0, 0, 1),
      aside: new THREE.Vector3(1, 0, 0),
    });
  }
  let nextBlast = 0;
  let now = 0;

  const groundAt = (x: number, y: number): number => Math.max(0, ground.heightAt(x, y));

  return {
    group,
    arrow(fromX, fromY, toX, toY) {
      const n = nextArrow;
      nextArrow = (nextArrow + 1) % MAX_ARROWS;
      if (loosed[n]! < 0) flying += 1;
      loosed[n] = now;
      ends[n * 6] = fromX - half;
      ends[n * 6 + 1] = groundAt(fromX, fromY) + SHOULDER;
      ends[n * 6 + 2] = fromY - half;
      ends[n * 6 + 3] = toX - half;
      ends[n * 6 + 4] = groundAt(toX, toY) + SHOULDER * 0.6;
      ends[n * 6 + 5] = toY - half;
    },
    blast(fromX, fromY, toX, toY) {
      const shot = blasts[nextBlast]!;
      nextBlast = (nextBlast + 1) % MAX_BLASTS;
      shot.at = now;
      shot.from.set(fromX - half, groundAt(fromX, fromY) + MUZZLE.up, fromY - half);
      shot.to.set(toX - half, groundAt(toX, toY) + 0.12, toY - half);
      shot.way.set(toX - fromX, 0, toY - fromY);
      if (shot.way.lengthSq() < 1e-6) shot.way.set(0, 0, 1);
      shot.way.normalize();
      shot.aside.set(shot.way.z, 0, -shot.way.x);
      // The fire is long and narrow, and points the way the gun does.
      shot.flash.quaternion.setFromUnitVectors(ALONG, shot.way);
    },
    update(seconds) {
      now = seconds;
      if (flying > 0) {
        for (let n = 0; n < MAX_ARROWS; n++) {
          const since = loosed[n]!;
          if (since < 0) continue;
          const t = (now - since) / FLIGHT;
          if (t >= 1 || t < 0) {
            loosed[n] = -1;
            flying -= 1;
            holder.scale.setScalar(0);
            holder.updateMatrix();
            arrows.setMatrixAt(n, holder.matrix);
            continue;
          }
          const fx = ends[n * 6]!;
          const fy = ends[n * 6 + 1]!;
          const fz = ends[n * 6 + 2]!;
          const tx = ends[n * 6 + 3]!;
          const ty = ends[n * 6 + 4]!;
          const tz = ends[n * 6 + 5]!;
          const rise = Math.hypot(tx - fx, tz - fz) * ARC;
          // Where it is, and where it will be a moment on: it points along its own flight.
          const at = (s: number, into: THREE.Vector3): THREE.Vector3 =>
            into.set(fx + (tx - fx) * s, fy + (ty - fy) * s + 4 * rise * s * (1 - s), fz + (tz - fz) * s);
          at(t, holder.position);
          at(Math.min(1, t + 0.05), ahead);
          holder.scale.setScalar(1);
          holder.lookAt(ahead);
          holder.updateMatrix();
          arrows.setMatrixAt(n, holder.matrix);
        }
        arrows.instanceMatrix.needsUpdate = true;
      }
      for (const shot of blasts) {
        if (shot.at < 0) continue;
        const age = now - shot.at;
        if (age < 0 || age > SMOKE_LIFE) {
          shot.at = -1;
          shot.flash.visible = shot.ball.visible = shot.dust.visible = false;
          for (const cloud of shot.smoke) cloud.visible = false;
          continue;
        }
        // The fire at the muzzle: it leaps out and is over in a moment.
        const burnt = age / FLASH_LIFE;
        shot.flash.visible = burnt < 1;
        shot.flash.position.copy(shot.from).addScaledVector(shot.way, 0.04 + burnt * 0.13);
        shot.flash.scale.set(0.035 + burnt * 0.05, 0.035 + burnt * 0.05, 0.07 + burnt * 0.15);
        shot.flash.material.opacity = 1 - burnt * burnt;
        const flight = age / BALL_FLIGHT;
        shot.ball.visible = flight < 1;
        shot.ball.position.lerpVectors(shot.from, shot.to, Math.min(1, flight));
        shot.ball.position.y += 0.3 * Math.sin(Math.min(1, flight) * Math.PI);
        // The smoke rolls out before the gun, cloud after cloud, slows, spreads and rises.
        const fade = 1 - age / SMOKE_LIFE;
        shot.smoke.forEach((cloud, nth) => {
          const life = age - nth * CLOUD_APART;
          cloud.visible = life > 0;
          if (life <= 0) return;
          const out = 0.06 + nth * 0.08 + (1 - Math.exp(-life * 2.4)) * (0.15 + nth * 0.07);
          cloud.position
            .copy(shot.from)
            .addScaledVector(shot.way, out)
            .addScaledVector(shot.aside, (nth - 1) * 0.11 * Math.min(1, life * 1.5));
          cloud.position.y += (nth === 1 ? 0.04 : 0) + life * (0.09 + nth * 0.045);
          cloud.scale.setScalar(0.07 + nth * 0.025 + life * (0.085 + nth * 0.02));
          cloud.material.opacity = 0.8 * fade * fade * Math.min(1, life * 12);
        });
        const landed = age - BALL_FLIGHT;
        shot.dust.visible = landed > 0 && landed < DUST_LIFE;
        shot.dust.position.copy(shot.to);
        shot.dust.position.y += 0.08 + landed * 0.3;
        shot.dust.scale.setScalar(0.2 + Math.max(0, landed) * 0.4);
        shot.dust.material.opacity = 0.85 * Math.max(0, 1 - landed / DUST_LIFE);
      }
    },
  };
}
