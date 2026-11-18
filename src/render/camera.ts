import * as THREE from 'three';
import { CAPTAIN_ROOM } from './captains';

const FIELD_OF_VIEW = 45;
const HALF_VIEW = THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2);
/** Closest zoom: how far the eye is from the middle of the board, in tiles. */
const MIN_DISTANCE = 8;
/**
 * The board, the part of the island in the picture, is a square seen square on: its near side
 * along the lower edge of the picture, its far side under the upper edge, and the captains
 * standing at its left and right sides (since 2026-11-30, at the player's word; before, it was
 * seen as a diamond, its near corner on the lower edge, the captains behind its far sides and
 * the upper edge of the picture a little above their heads). It stays where it is on screen;
 * panning, zooming and turning move the island under it. The middle of the picture is seen this
 * far below level (since 2026-11-29, at the player's word; before, the eye looked down 28 to 48
 * degrees, by how far out it was, at the whole island).
 */
const PITCH = THREE.MathUtils.degToRad(38);
/** How much taller than the captains the room over the board is left for them, as a share of their height. */
const HEADROOM = 1.12;
/**
 * How high above the middle of the board the room over its far side reaches, as a share of the
 * board's reach: for what stands there, hills and all.
 */
const FAR_RISE = 0.15;
/** How quickly the view settles on where it was told to go; higher is snappier. */
const EASE = 12;
/** A glide to another part of the map is slower, so that the eye can follow it. */
const GLIDE_EASE = 4;

const BELOW = Math.tan(PITCH + HALF_VIEW);
const CROWN = CAPTAIN_ROOM.crown * HEADROOM;

/** Where the eye stands for a board reaching one tile from its middle to each side. */
interface Fit {
  /** So far back from the middle of the board, toward its near side. */
  back: number;
  /** So high above it. */
  up: number;
  /** So far from it. */
  eye: number;
}

/**
 * Where the eye stands so that the lower edge of the picture meets the near side of the board;
 * the crowns of the furthest of the first four captains, with `HEADROOM` to spare, are `plates`
 * of the picture's height below its upper edge, so that what is over them there, the bar along
 * the upper edge of the window and their name plates, does not hide their faces; the room over
 * the far side, `FAR_RISE`, is `bar` of it below that edge, under the bar (both shares of the
 * picture's height); and in a picture `aspect` times as wide as high, the near corners of the
 * board and the nearest captains are inside its left and right edges. Where the picture is
 * wide enough, that last does not matter; where it is narrower, the eye stands further back.
 */
function fitFor(plates: number, bar: number, aspect: number): Fit {
  /** How far back the eye has to be for a point so far toward the far side from the middle and so high to be `free` below the upper edge. */
  const backFor = (toward: number, height: number, free: number): number => {
    // How far below level the eye sees the line `free` of the picture down from its upper edge.
    const above = Math.tan(PITCH - Math.atan((1 - 2 * free) * Math.tan(HALF_VIEW)));
    return (BELOW + height + toward * above) / (BELOW - above);
  };
  // How far ahead of the eye, along the middle of the picture, a point of the board's level is
  // grows by this much for every tile further back the eye stands.
  const along = Math.cos(PITCH) + BELOW * Math.sin(PITCH);
  /** How far back the eye has to be for a point of the board's level so far toward the eye from the middle and so far to the side to be in the picture. */
  const backAside = (nearer: number, aside: number): number =>
    (aside / (Math.tan(HALF_VIEW) * aspect) + nearer * Math.cos(PITCH) + BELOW * Math.sin(PITCH)) / along;
  const back = Math.max(
    backFor(CAPTAIN_ROOM.farthest, CROWN, plates),
    backFor(1, FAR_RISE, bar),
    backAside(1, 1),
    backAside(CAPTAIN_ROOM.nearest, CAPTAIN_ROOM.aside),
  );
  const up = (back - 1) * BELOW;
  return { back, up, eye: Math.hypot(back, up) };
}

/**
 * The part of the island in the picture: a square, `reach` tiles from its middle to each side,
 * its middle at `x` and `z` and level with the ground there, `y`, turned by `yaw` as the eye is.
 * Seen from the eye it is square on, its near side toward the eye: the way back toward the eye
 * is (sin yaw, cos yaw), and the way to the right (cos yaw, -sin yaw).
 */
export interface Board {
  x: number;
  z: number;
  y: number;
  yaw: number;
  reach: number;
}

export interface CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  /** Which side the map is seen from at this moment, as an angle about the upright. */
  readonly yaw: number;
  /** The board as it is in the picture at this moment. */
  board(): Board;
  /** Slides the view so the ground follows a drag of this many screen pixels. */
  pan(dxPixels: number, dyPixels: number): void;
  /** Turns the island clockwise on screen by this angle. */
  rotate(radians: number): void;
  /** Factors above 1 move closer, below 1 further away. */
  zoom(factor: number): void;
  /** Jumps straight to looking at a point on the ground from a given distance. */
  focus(x: number, z: number, distance: number): void;
  /**
   * Glides over to looking at a point on the ground, from the same side as now, and from as
   * far off as now or from `closeTo` if that is nearer: it comes in, and never backs away.
   */
  glideTo(x: number, z: number, closeTo?: number): void;
  /** Where the view is headed. */
  pose(): Pose;
  /** Jumps straight to a pose. */
  restore(pose: Pose): void;
  /**
   * Fits the picture to a window of this size, in CSS pixels: what is drawn over its upper edge
   * takes `bar` of them, and over the captains' heads `plates`, the bar with their name plates.
   */
  resize(width: number, height: number, plates?: number, bar?: number): void;
  update(dtSeconds: number): void;
}

/**
 * How the map is looked at: the point on the ground in the middle of the board, the side it is
 * seen from, and how far the eye is from that point, which sets how much of the map the board
 * holds.
 */
export interface Pose {
  x: number;
  z: number;
  yaw: number;
  distance: number;
}

/**
 * A camera over a board of the island. `groundY` gives the height of the ground at a scene
 * position: the board stands level with the ground in its middle.
 */
export function createCameraRig(mapSize: number, groundY: (x: number, z: number) => number): CameraRig {
  const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.5, 2000);
  const half = mapSize / 2;
  let fit = fitFor(0, 0, 2);
  /**
   * Furthest out, the board holds the whole map, seen as it is turned at the start: north up,
   * as on the small map, its sides along the sides of the board.
   */
  let maxDistance = half * fit.eye;
  const goal: Pose = { x: 0, z: 0, yaw: 0, distance: maxDistance };
  const now: Pose = { ...goal };
  const current: Board = { x: 0, z: 0, y: 0, yaw: goal.yaw, reach: half };
  const ahead = new THREE.Vector3();
  let viewportHeight = 1;
  /** What the fit was worked out for: the shares of the picture's height kept free over the captains' heads and over the far side, and its shape. */
  let fitted = '';
  /** How quickly the view is settling just now: slower while it glides somewhere. */
  let ease = EASE;

  function place(): void {
    const reach = now.distance / fit.eye;
    const level = groundY(now.x, now.z);
    current.x = now.x;
    current.z = now.z;
    current.y = level;
    current.yaw = now.yaw;
    current.reach = reach;
    const backX = Math.sin(now.yaw);
    const backZ = Math.cos(now.yaw);
    camera.position.set(now.x + backX * fit.back * reach, level + fit.up * reach, now.z + backZ * fit.back * reach);
    // The middle of the picture is seen at the pitch, straight toward the middle of the far side.
    ahead.set(-backX * Math.cos(PITCH), -Math.sin(PITCH), -backZ * Math.cos(PITCH)).add(camera.position);
    camera.lookAt(ahead);
    // Near and far as far off as the board is big, so that the depth of what is drawn keeps its sharpness.
    camera.near = Math.max(0.05, reach * 0.1);
    camera.far = Math.max(2000, reach * 40);
    camera.updateProjectionMatrix();
  }

  const clampOut = (distance: number): number => Math.max(MIN_DISTANCE, Math.min(maxDistance, distance));
  /**
   * Keeps the board over the map, so that none of it hangs over nothing: it is never bigger
   * than the map, turned as it is, and its middle is held as far in from each edge of the map
   * as the board reaches that way. Turned as at the start, or by a quarter turn, it can hold the
   * whole map; turned otherwise, the corners of the map are left out.
   */
  function hold(): void {
    // How far a corner of the board is from its middle, along either edge of the map.
    const spread = Math.abs(Math.sin(goal.yaw)) + Math.abs(Math.cos(goal.yaw));
    goal.distance = Math.min(goal.distance, (half / spread) * fit.eye);
    const room = Math.max(0, half - (goal.distance / fit.eye) * spread);
    goal.x = Math.max(-room, Math.min(room, goal.x));
    goal.z = Math.max(-room, Math.min(room, goal.z));
  }

  return {
    camera,
    get yaw() {
      return now.yaw;
    },
    board: () => current,
    pan(dxPixels, dyPixels) {
      ease = EASE;
      const unitsPerPixel = (2 * goal.distance * Math.tan(HALF_VIEW)) / viewportHeight;
      const across = -dxPixels * unitsPerPixel;
      // The ground is seen at a slant, so a pixel up or down the screen covers more of it.
      const along = (dyPixels * unitsPerPixel) / Math.sin(PITCH);
      goal.x += Math.cos(goal.yaw) * across - Math.sin(goal.yaw) * along;
      goal.z += -Math.sin(goal.yaw) * across - Math.cos(goal.yaw) * along;
      hold();
    },
    rotate(radians) {
      ease = EASE;
      goal.yaw += radians;
      hold();
    },
    zoom(factor) {
      ease = EASE;
      goal.distance = clampOut(goal.distance / factor);
      hold();
    },
    focus(x, z, distance) {
      goal.x = x;
      goal.z = z;
      goal.distance = clampOut(distance);
      hold();
      now.x = goal.x;
      now.z = goal.z;
      now.distance = goal.distance;
      place();
    },
    glideTo(x, z, closeTo) {
      ease = GLIDE_EASE;
      goal.x = x;
      goal.z = z;
      if (closeTo !== undefined) goal.distance = clampOut(Math.min(goal.distance, closeTo));
      hold();
    },
    pose: () => ({ ...goal }),
    restore(pose) {
      goal.x = pose.x;
      goal.z = pose.z;
      goal.yaw = pose.yaw;
      goal.distance = clampOut(pose.distance);
      hold();
      Object.assign(now, goal);
      place();
    },
    resize(width, height, plates = 0, bar = 0) {
      viewportHeight = height;
      camera.aspect = width / height;
      // Never more than a third of the picture: the board needs the rest.
      const share = (pixels: number): number => Math.max(0, Math.min(1 / 3, pixels / height));
      const wanted = `${share(plates)} ${share(bar)} ${camera.aspect}`;
      if (wanted !== fitted) {
        fitted = wanted;
        // The board keeps holding the same piece of the map.
        const was = fit.eye;
        fit = fitFor(share(plates), share(bar), camera.aspect);
        maxDistance = half * fit.eye;
        now.distance *= fit.eye / was;
        goal.distance = clampOut(goal.distance * (fit.eye / was));
        hold();
      }
      place();
    },
    update(dtSeconds) {
      const k = 1 - Math.exp(-dtSeconds * ease);
      now.x += (goal.x - now.x) * k;
      now.z += (goal.z - now.z) * k;
      now.yaw += (goal.yaw - now.yaw) * k;
      now.distance += (goal.distance - now.distance) * k;
      place();
    },
  };
}
