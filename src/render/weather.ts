import * as THREE from 'three';
import { Sky } from '../sim/weather';

/** How many drops of rain and flakes of snow are in the air when it falls at its thickest. */
const DROPS = 700;
const FLAKES = 450;
/**
 * The space in front of the eye that they fall through, in the camera's own measure: so many
 * units to either side, up and down, and from so near to so far.
 */
const HALF_WIDTH = 15;
const HALF_HEIGHT = 7;
const NEAREST = 3;
const FURTHEST = 15;
/** How far the rain leans with the wind, in radians, and how fast it comes down, in units a second. */
const LEAN = 0.16;
const RAIN_SPEED = 17;
/** Snow comes down slowly, and wavers from side to side as it does. */
const SNOW_SPEED = 1.5;
const SNOW_SWAY = 0.45;
/** How quickly rain or snow sets in and thins out, as a rate per second. */
const SET_IN = 0.9;

export interface WeatherView {
  /** To be hung on the camera: what falls is drawn in front of the eye, wherever it looks. */
  group: THREE.Group;
  /**
   * Shows what is falling from the sky. `seconds` is the game time that has passed since the
   * last call: while the game stands still, so do the rain and the snow.
   */
  update(sky: Sky, seconds: number): void;
}

/** One kind of thing that falls: where each piece is, and how much of it is in the air. */
interface Fall {
  mesh: THREE.InstancedMesh;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** Where each piece is in its swaying, for snow. */
  phase: Float32Array;
  /** From 0, none of it, to 1, all of it. */
  thick: number;
}

function between(least: number, most: number): number {
  return least + Math.random() * (most - least);
}

function createFall(geometry: THREE.BufferGeometry, colour: number, opacity: number, count: number, lean: number): Fall {
  const material = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  const fall: Fall = {
    mesh,
    x: new Float32Array(count),
    y: new Float32Array(count),
    z: new Float32Array(count),
    phase: new Float32Array(count),
    thick: 0,
  };
  // Every piece is turned alike once and for all; only where it is changes from frame to frame.
  const turned = new THREE.Matrix4().makeRotationZ(lean);
  for (let index = 0; index < count; index++) {
    fall.x[index] = between(-HALF_WIDTH, HALF_WIDTH);
    fall.y[index] = between(-HALF_HEIGHT, HALF_HEIGHT);
    fall.z[index] = -between(NEAREST, FURTHEST);
    fall.phase[index] = between(0, Math.PI * 2);
    mesh.setMatrixAt(index, turned);
  }
  return fall;
}

/** Moves the pieces of a fall that are in the air, and writes where they are now. */
function move(fall: Fall, total: number, dx: number, dy: number, sway: number, time: number): void {
  const shown = Math.round(total * fall.thick);
  fall.mesh.count = shown;
  fall.mesh.visible = shown > 0;
  if (shown === 0) return;
  const at = fall.mesh.instanceMatrix.array;
  for (let index = 0; index < shown; index++) {
    let x = fall.x[index]! + dx;
    let y = fall.y[index]! + dy;
    if (y < -HALF_HEIGHT) {
      // Out at the bottom: in again at the top, somewhere else.
      y += 2 * HALF_HEIGHT;
      x = between(-HALF_WIDTH, HALF_WIDTH);
      fall.z[index] = -between(NEAREST, FURTHEST);
    }
    if (x < -HALF_WIDTH) x += 2 * HALF_WIDTH;
    fall.x[index] = x;
    fall.y[index] = y;
    at[index * 16 + 12] = x + Math.sin(time * 1.3 + fall.phase[index]!) * sway;
    at[index * 16 + 13] = y;
    at[index * 16 + 14] = fall.z[index]!;
  }
  fall.mesh.instanceMatrix.needsUpdate = true;
}

/**
 * Rain and snow, drawn in front of the eye: thin grey streaks that lean with the wind, and
 * white flakes that drift down. They set in and thin out over a second or two.
 */
export function buildWeather(): WeatherView {
  const rain = createFall(new THREE.BoxGeometry(0.014, 0.55, 0.014), 0xd3e2ee, 0.5, DROPS, -LEAN);
  const snow = createFall(new THREE.IcosahedronGeometry(0.045, 0), 0xffffff, 0.9, FLAKES, 0);
  const group = new THREE.Group();
  group.add(rain.mesh, snow.mesh);
  let time = 0;

  return {
    group,
    update(sky, seconds) {
      time += seconds;
      const ease = Math.min(1, seconds * SET_IN);
      rain.thick += ((sky === Sky.Rain ? 1 : 0) - rain.thick) * ease;
      snow.thick += ((sky === Sky.Snow ? 1 : 0) - snow.thick) * ease;
      // Rain comes down along its own lean; snow straight, wavering as it goes.
      move(rain, DROPS, -Math.sin(LEAN) * RAIN_SPEED * seconds, -Math.cos(LEAN) * RAIN_SPEED * seconds, 0, time);
      move(snow, FLAKES, 0, -SNOW_SPEED * seconds, SNOW_SWAY, time);
    },
  };
}
