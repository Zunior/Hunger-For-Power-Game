import * as THREE from 'three';
import { CAPTAIN_ROOM } from './captains';

const FIELD_OF_VIEW = 65;
const HALF_VIEW = THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2);
/**
 * Closest zoom: how far the eye is from the middle of the board, in tiles (since 2026-12-12,
 * when the board came to be drawn half as wide again and the eye a quarter nearer to it, 6,
 * so that it holds about as much of the map as before; before, 8).
 */
const MIN_DISTANCE = 6;
/**
 * The board, the part of the island in the picture, is a square seen at a slant, turned this far
 * from square on: its near left corner is nearest the eye and on the lower edge of the picture,
 * its near side rises a little to the right and its right side runs down to the right, and the
 * table it lies in is all round it, with the captains behind the table's far side and its right
 * side (since 2026-12-12, at the player's word, after a picture of a map on a table seen so,
 * turned about so far; from 2026-11-30 it was seen square on, with the captains at its left and
 * right sides and no table; before that, as a diamond with the captains behind its far sides).
 * It stays where it is on screen; panning, zooming and turning move the island under it.
 */
const TURN = THREE.MathUtils.degToRad(22);
/**
 * The middle of the picture is seen this far below level (since 2026-12-12, at the player's
 * word, with the board seen corner on, as low as in his picture; from 2026-11-29, 38 degrees;
 * before, the eye looked down 28 to 48 degrees, by how far out it was, at the whole island).
 */
const PITCH = THREE.MathUtils.degToRad(24);
/** How much taller than the captains the room over the board is left for them, as a share of their height. */
const HEADROOM = 1.12;
/**
 * How high above the middle of the board the room over its far corner reaches, as a share of the
 * board's reach: for what stands there, hills and all.
 */
const FAR_RISE = 0.15;
/**
 * The table lies as low as the lowest point of the board's rim, and this much lower, in tiles: a
 * hair, so that the rim between two of the points it is looked at is not under the table either.
 */
const RIM_SINK = 0.05;
/**
 * But never lower than this far below the ground in the middle of the board, as a share of its
 * reach, nor higher than that ground: close in, on a hillside, the map lies sunk in the table
 * there, as in a tray, and the captains stand no lower than that.
 */
const DEEPEST = 0.3;
/**
 * Nor so low that land on the board stands more than `TALLEST` of its reach above the table,
 * though that sinks the ground in the middle in it, at most `SUNK` of the reach (since
 * 2026-12-12, when the eye came to stand over the table and a quarter nearer to it: a hill on the
 * board rose over the eye, hid the captains behind it and filled the picture).
 */
const TALLEST = 0.5;
const SUNK = 0.5;
/**
 * Where the sea is on the board, the table lies level with it, `RIM_SINK` lower, and the sea
 * fills the hole up to the stones (since 2026-12-12, at the player's word: "The water level
 * should always be on the table level"; before, the table could lie above the sea, with the sea
 * sunk in it, where land on the board stood high). Where the lowest land on the board stands
 * above the sea, the table lies at most `SHORE` times as high above the sea as that land does:
 * so it comes down to the sea smoothly as a shore comes onto the board, and the island does not
 * jump in the picture.
 */
const SHORE = 4;
/**
 * Land on the board stands no more than about this far above the table, as a share of the
 * board's reach, a little under the eye: where it would, as it may by the sea, close in, the eye
 * stays further off, at the nearest distance where the land fits (since 2026-12-12; else a hill
 * by the sea rose over the eye and filled the picture). Since 2026-12-14, at the player's word
 * (over a town by the sea the picture flickered, and the wheel had to be turned several times
 * before the view came in), that distance is settled where the view is headed, and the view
 * glides to it as it glides anywhere; and a turn of the wheel inward that would end where the
 * land does not fit goes on in to the nearest distance where it does, or, where it fits nowhere
 * nearer, comes in as asked all the same: see `pressedIn`. Before, the board was made bigger in
 * every picture, by looks that came out differently from one picture to the next.
 */
const HIGHEST = 0.85;
/**
 * The nearest distance where the land fits is looked for in steps of `FIT_STEP` times the
 * distance, and then, between the last two looks, by halves `FIT_SPLITS` times.
 */
const FIT_STEP = 1.2;
const FIT_SPLITS = 5;
/** The rim is looked at about so many times a tile along each side of the board. */
const RIM_LOOKS = 4;
/** The land on the board is looked at so many times along each side, at points in rows across it. */
const LAND_LOOKS = 24;
/**
 * The board turns a quarter of a turn at a time, so that its sides always lie along the edges of
 * the map and its outline on the small map is square with that map (since 2026-12-13, at the
 * player's word: "should be aligned with that map in parallel, and not by some angle"; before,
 * it turned to any angle). A turn asked for is gathered up, and once it comes to `QUARTER_STEP`
 * of a quarter the board swings round a quarter that way and the rest is kept: so a drag of a
 * quarter turn turns it a quarter, and a hand that trembles at the step does not swing it to and
 * fro. What is gathered and not used is forgotten `TWIST_FORGET` seconds after the last of it.
 */
const QUARTER = Math.PI / 2;
const QUARTER_STEP = 0.6;
const TWIST_FORGET = 0.4;
/** How quickly the view settles on where it was told to go; higher is snappier. */
const EASE = 12;
/** A glide to another part of the map is slower, so that the eye can follow it. */
const GLIDE_EASE = 4;
/**
 * The board swings round no faster than this, in radians a second: a quarter turn in about 0.6
 * seconds (since 2026-12-13, at the player's word, "make it a little slower, so the rotation dont
 * be fast"; before, it settled as quickly as the rest of the view, in about a quarter of a second).
 */
const SWING_SPEED = 3;

const BELOW = Math.tan(PITCH + HALF_VIEW);
const CROWN = CAPTAIN_ROOM.crown * HEADROOM;

/**
 * Where a point of a board that reaches one tile from its middle to each side is, as the eye
 * sees it: so far toward the far side of the picture from the middle of the board, and so far to
 * its right. The point is given so far across the board and so far along it, as `onBoardAt`
 * has them.
 */
function seen(across: number, along: number): { toward: number; aside: number } {
  return {
    toward: across * Math.sin(TURN) - along * Math.cos(TURN),
    aside: along * Math.sin(TURN) + across * Math.cos(TURN),
  };
}
/** The board's corners as the eye sees them: near (and on the left), right, far and left. */
const NEAR_CORNER = seen(-1, 1);
const RIGHT_CORNER = seen(1, 1);
const FAR_CORNER = seen(1, -1);
const LEFT_CORNER = seen(-1, -1);
/** How far the near corner of the board is toward the eye from its middle. */
const NEAR = -NEAR_CORNER.toward;

/** Where the eye stands for a board reaching one tile from its middle to each side. */
interface Fit {
  /** So far back from the middle of the board, toward the eye. */
  back: number;
  /** So high above the middle of the board. */
  up: number;
  /** So far from the middle of the board. */
  eye: number;
}

/**
 * Where the eye stands so that the lower edge of the picture meets the near corner of the board;
 * the crowns of the first four captains, with `HEADROOM` to spare, are `plates` of the picture's
 * height below its upper edge, so that the bar along the upper edge of the window does not hide
 * their faces; the room over the far corner, `FAR_RISE`, is `bar` of it below that edge, under
 * the bar (both shares of the picture's height); and in a picture `aspect` times as wide as
 * high, the corners of the board are inside its left and right edges, and those four captains
 * inside its right edge and `side` of its width in from its left one, clear of the name plates
 * there. Where the picture is wide enough, that last does not matter; where it is narrower, the
 * eye stands further back. All heights are counted from the top of the table.
 */
function fitFor(plates: number, bar: number, aspect: number, side: number): Fit {
  /** How far back the eye has to be for a point so far toward the far corner from the middle and so high to be `free` below the upper edge. */
  const backFor = (toward: number, height: number, free: number): number => {
    // How far below level the eye sees the line `free` of the picture down from its upper edge.
    const above = Math.tan(PITCH - Math.atan((1 - 2 * free) * Math.tan(HALF_VIEW)));
    return (NEAR * BELOW + height + toward * above) / (BELOW - above);
  };
  // How far ahead of the eye, along the middle of the picture, a point of the table's level is
  // grows by this much for every tile further back the eye stands.
  const along = Math.cos(PITCH) + BELOW * Math.sin(PITCH);
  /**
   * How far back the eye has to be for a point so far toward the far corner, so high and so far
   * to the side to be in the picture, or in the share `room` of its half on that side nearest its middle.
   */
  const backAside = (toward: number, height: number, aside: number, room = 1): number =>
    (Math.abs(aside) / (Math.tan(HALF_VIEW) * aspect * room) -
      toward * Math.cos(PITCH) +
      (NEAR * BELOW + height) * Math.sin(PITCH)) /
    along;
  const backs = [backFor(FAR_CORNER.toward, FAR_RISE, bar)];
  for (const corner of [NEAR_CORNER, RIGHT_CORNER, FAR_CORNER, LEFT_CORNER]) backs.push(backAside(corner.toward, 0, corner.aside));
  for (const { x, z } of CAPTAIN_ROOM.stations) {
    const { toward, aside } = seen(x, z);
    const out = Math.abs(aside) + CAPTAIN_ROOM.wide;
    const room = aside < 0 ? 1 - 2 * side : 1;
    backs.push(backFor(toward, CROWN, plates), backAside(toward, 0, out, room), backAside(toward, CROWN, out, room));
  }
  const back = Math.max(...backs);
  const up = (back - NEAR) * BELOW;
  return { back, up, eye: Math.hypot(back, up) };
}

/**
 * The part of the island in the picture: a square, `reach` tiles from its middle to each side
 * (as far as the eye is off, which is further than the zoom has it where land on the board would
 * otherwise stand more than `HIGHEST` of its reach above the table), its middle at `x` and `z` and level with the ground
 * there, `y`, turned by `yaw`: the way along it toward one side is (sin yaw, cos yaw), and the
 * way toward the next (cos yaw, -sin yaw). The eye looks at it turned by `TURN`, the corner at
 * (1, -1) as `onBoardAt` has it nearest. `table` is the height of the top of the table it lies
 * in: as low as the lowest point of its rim, so that the table lies over the map nowhere, but
 * not more than `DEEPEST` of its reach below `y`, and not above it; where land on the board
 * stands more than `TALLEST` of its reach above that, higher, up to `SUNK` of its reach above
 * `y`; but where the sea is on the board, level with the sea, as `SHORE` has it. The eye stands
 * as high over the table wherever the board is, so that the table and the captains at it stay
 * where they are in the picture while the map moves under them. Where the view glides, the table
 * glides to its height too, a little behind it: see `place`.
 */
export interface Board {
  x: number;
  z: number;
  y: number;
  yaw: number;
  reach: number;
  table: number;
}

/** A point of the scene, as seen from above. */
export interface Spot {
  x: number;
  z: number;
}

/**
 * Where a point of a board lies in the scene: so far toward the side the board's yaw points to,
 * `along`, and so far toward the next side, `across`, in reaches of the board from its middle.
 * The board's near corner is at (1, -1), its right corner at (1, 1), its far corner at (-1, 1)
 * and its left corner at (-1, -1), as the eye sees it.
 */
export function onBoardAt(board: Board, along: number, across: number, out: Spot = { x: 0, z: 0 }): Spot {
  const { x, z, yaw, reach } = board;
  out.x = x + (along * Math.sin(yaw) + across * Math.cos(yaw)) * reach;
  out.z = z + (along * Math.cos(yaw) - across * Math.sin(yaw)) * reach;
  return out;
}

export interface CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  /** Which way the board is turned at this moment, as an angle about the upright. */
  readonly yaw: number;
  /** The board as it is in the picture at this moment. */
  board(): Board;
  /** Slides the view so the ground follows a drag of this many screen pixels. */
  pan(dxPixels: number, dyPixels: number): void;
  /** Turns the island clockwise on screen by this angle, a quarter of a turn at a time: see `QUARTER`. */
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
   * takes `bar` of them, and the captains' crowns keep `plates` of them below that edge; their
   * name plates take `side` of them along its left edge.
   */
  resize(width: number, height: number, plates?: number, bar?: number, side?: number): void;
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
 * A camera over a board of the island. `groundY` gives the height of the ground, or of the sea
 * over it, at a scene position: the board is level with the ground in its middle, and the table
 * it lies in as low as the lowest point of its rim, or higher, as `Board` has it.
 */
export function createCameraRig(mapSize: number, groundY: (x: number, z: number) => number): CameraRig {
  const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.5, 2000);
  const half = mapSize / 2;
  let fit = fitFor(0, 0, 2, 0);
  /**
   * Furthest out, the board holds the whole map, seen as it is turned at the start: its sides
   * along the edges of the map, north toward the upper left, its northern side the one behind
   * which the player stands.
   */
  let maxDistance = half * fit.eye;
  const goal: Pose = { x: 0, z: 0, yaw: 0, distance: maxDistance };
  const now: Pose = { ...goal };
  const current: Board = { x: 0, z: 0, y: 0, yaw: goal.yaw, reach: half, table: 0 };
  const ahead = new THREE.Vector3();
  const rim: Spot = { x: 0, z: 0 };
  let viewportHeight = 1;
  /**
   * What the fit was worked out for: the shares of the picture's height kept free over the
   * captains' heads and over the far side, its shape, and the share of its width kept at its left.
   */
  let fitted = '';
  /** How quickly the view is settling just now: slower while it glides somewhere. */
  let ease = EASE;
  /** The turn asked for that has not yet come to a quarter, and how long ago the last of it was asked for. */
  let twist = 0;
  let twistAge = 0;
  /** The quarter turn nearest to an angle. */
  const squared = (yaw: number): number => Math.round(yaw / QUARTER) * QUARTER;

  /**
   * How high and how low the land on the board last measured is, at its highest and at its
   * lowest; the sea is level, at 0.
   */
  const land = { highest: 0, lowest: 0 };
  function measureLand(board: Board): void {
    land.highest = -Infinity;
    land.lowest = Infinity;
    for (let row = 0; row <= LAND_LOOKS; row++) {
      for (let column = 0; column <= LAND_LOOKS; column++) {
        onBoardAt(board, (2 * row) / LAND_LOOKS - 1, (2 * column) / LAND_LOOKS - 1, rim);
        const height = groundY(rim.x, rim.z);
        land.highest = Math.max(land.highest, height);
        land.lowest = Math.min(land.lowest, height);
      }
    }
  }

  /** How low the rim of a board is, at its lowest. */
  function lowestRim(board: Board): number {
    const looks = Math.max(8, Math.ceil(2 * board.reach * RIM_LOOKS));
    let lowest = Infinity;
    // Round the rim, from corner to corner: near, right, far, left.
    const corners = [
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ] as const;
    corners.forEach(([along, across], side) => {
      const [toAlong, toAcross] = corners[(side + 1) % corners.length]!;
      for (let n = 0; n < looks; n++) {
        const share = n / looks;
        onBoardAt(board, along + (toAlong - along) * share, across + (toAcross - across) * share, rim);
        lowest = Math.min(lowest, groundY(rim.x, rim.z));
      }
    });
    return lowest;
  }

  /** Where the table lies under a board, its reach and all: see `Board`. It measures the land on it. */
  function layTable(board: Board): void {
    const { reach, y } = board;
    measureLand(board);
    const edge = lowestRim(board);
    const flush = Math.max(y - DEEPEST * reach, Math.min(y, edge - RIM_SINK));
    const lifted = Math.min(y + SUNK * reach, Math.max(flush, land.highest - TALLEST * reach));
    board.table = Math.min(lifted, SHORE * Math.min(edge, land.lowest) - RIM_SINK);
  }

  /**
   * Draws the board as the view is now. The table goes this share of the way from the height it
   * was drawn at to the height it is laid at: all of it where the view jumps, and as the view
   * settles where it glides (since 2026-12-14, at the player's word: where the sea came onto
   * the board or left it as the view came in, the table jumped from one picture to the next).
   */
  function place(tableShare = 1): void {
    const drawnAt = current.table;
    current.x = now.x;
    current.z = now.z;
    current.yaw = now.yaw;
    current.y = groundY(now.x, now.z);
    // How much of the map the board holds: as far as the eye is off. Where the land would stand
    // too high over the table, the eye was sent further off where the view is headed: see `HIGHEST`.
    const reach = now.distance / fit.eye;
    current.reach = reach;
    layTable(current);
    current.table = drawnAt + (current.table - drawnAt) * tableShare;
    // The eye looks at the board turned by `TURN`, its near corner nearest, from over the table:
    // as the map moves, the land in it rises and falls, but the table stays where it is in the
    // picture (since 2026-12-12, at the player's word; before, the eye stood over the ground in
    // the middle of the board, and the table rose and fell in the picture as that ground did).
    const backX = Math.sin(now.yaw - TURN);
    const backZ = Math.cos(now.yaw - TURN);
    camera.position.set(
      now.x + backX * fit.back * reach,
      current.table + fit.up * reach,
      now.z + backZ * fit.back * reach,
    );
    // The middle of the picture is seen at the pitch, straight ahead.
    ahead.set(-backX * Math.cos(PITCH), -Math.sin(PITCH), -backZ * Math.cos(PITCH)).add(camera.position);
    camera.lookAt(ahead);
    // Near and far as far off as the board is big, so that the depth of what is drawn keeps its sharpness.
    camera.near = Math.max(0.05, reach * 0.1);
    camera.far = Math.max(2000, reach * 40);
    camera.updateProjectionMatrix();
  }

  const clampOut = (distance: number): number => Math.max(MIN_DISTANCE, Math.min(maxDistance, distance));
  /** How far a corner of the board is from its middle, along either edge of the map, for a board reaching one tile. */
  const spreadOf = (yaw: number): number => Math.abs(Math.sin(yaw)) + Math.abs(Math.cos(yaw));
  /** How far off the eye can be, the board turned as the view is headed, with the whole board over the map. */
  const furthest = (): number => (half / spreadOf(goal.yaw)) * fit.eye;
  /** How far the middle of a board this far off may be from the middle of the map, along either edge of it. */
  const roomFor = (distance: number): number => Math.max(0, half - (distance / fit.eye) * spreadOf(goal.yaw));

  /**
   * The distance the player has asked for. Where the view is headed, the eye stands as far off,
   * or further where the land does not fit there: see `HIGHEST` and `settle`.
   */
  let wanted = goal.distance;
  /**
   * Set when the player turned the wheel inward where the land fits nowhere nearer: the eye then
   * stands as far off as asked all the same, until the wheel is turned outward or the view is
   * sent elsewhere, so that the wheel brings the view in everywhere.
   */
  let pressedIn = false;
  /** Set when where the view is headed has changed, and the land has not been looked at there since. */
  let unsettled = false;
  /** A board looked at only to see whether the land fits on it. */
  const trial: Board = { x: 0, z: 0, y: 0, yaw: 0, reach: 1, table: 0 };

  /**
   * Whether the land fits on the board where the view is headed, with the eye this far off: none
   * of it stands more than `HIGHEST` of the board's reach above the table.
   */
  function fits(distance: number): boolean {
    const room = roomFor(distance);
    trial.x = Math.max(-room, Math.min(room, goal.x));
    trial.z = Math.max(-room, Math.min(room, goal.z));
    trial.yaw = goal.yaw;
    trial.y = groundY(trial.x, trial.z);
    trial.reach = distance / fit.eye;
    layTable(trial);
    return land.highest - trial.table <= HIGHEST * trial.reach;
  }

  /** Between a distance where the land does not fit and one where it does, the one where it does that is nearest the other. */
  function edgeOfFit(misfit: number, fitting: number): number {
    for (let split = 0; split < FIT_SPLITS; split++) {
      const middle = (misfit + fitting) / 2;
      if (fits(middle)) fitting = middle;
      else misfit = middle;
    }
    return fitting;
  }

  /** The nearest distance where the land fits, at `from` or further off; the furthest there is if it fits nowhere nearer. */
  function fitOutward(from: number): number {
    const most = furthest();
    if (from >= most) return most;
    if (fits(from)) return from;
    let misfit = from;
    let next = Math.min(most, from * FIT_STEP);
    while (next < most && !fits(next)) {
      misfit = next;
      next = Math.min(most, next * FIT_STEP);
    }
    return next < most || fits(most) ? edgeOfFit(misfit, next) : most;
  }

  /** The furthest distance where the land fits, at `from` or nearer, down to the closest zoom; none if it fits nowhere there. */
  function fitInward(from: number): number | undefined {
    if (fits(from)) return from;
    let misfit = from;
    let next = Math.max(MIN_DISTANCE, from / FIT_STEP);
    while (!fits(next)) {
      if (next <= MIN_DISTANCE) return undefined;
      misfit = next;
      next = Math.max(MIN_DISTANCE, next / FIT_STEP);
    }
    return edgeOfFit(misfit, next);
  }

  /**
   * Keeps the board over the map, so that none of it hangs over nothing: it is never bigger
   * than the map, turned as it is, and its middle is held as far in from each edge of the map
   * as the board reaches that way. Turned as at the start, or by a quarter turn, it can hold the
   * whole map; turned otherwise, the corners of the map are left out.
   */
  function keepOver(): void {
    goal.distance = Math.min(goal.distance, furthest());
    const room = roomFor(goal.distance);
    goal.x = Math.max(-room, Math.min(room, goal.x));
    goal.z = Math.max(-room, Math.min(room, goal.z));
  }

  /** Keeps the board over the map at once, and has the land looked at where the view is headed before the next picture. */
  function hold(): void {
    wanted = Math.min(wanted, furthest());
    keepOver();
    unsettled = true;
  }

  /** Puts the eye as far off as the player wants it, or further where the land does not fit: see `HIGHEST`. */
  function settle(): void {
    if (!unsettled) return;
    unsettled = false;
    goal.distance = pressedIn ? wanted : fitOutward(wanted);
    keepOver();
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
      // Across and along the picture, which looks at the board turned by `TURN`.
      const looking = goal.yaw - TURN;
      goal.x += Math.cos(looking) * across - Math.sin(looking) * along;
      goal.z += -Math.sin(looking) * across - Math.cos(looking) * along;
      hold();
    },
    rotate(radians) {
      ease = EASE;
      twist += radians;
      twistAge = 0;
      while (Math.abs(twist) >= QUARTER_STEP * QUARTER) {
        const way = Math.sign(twist);
        goal.yaw = squared(goal.yaw + way * QUARTER);
        twist -= way * QUARTER;
      }
      hold();
    },
    zoom(factor) {
      ease = EASE;
      settle();
      const asked = clampOut(goal.distance / factor);
      if (factor <= 1) {
        wanted = asked;
        pressedIn = false;
      } else if (!pressedIn) {
        // Inward, a turn of the wheel that would end where the land does not fit goes on in to
        // where it does; where it fits nowhere nearer, the view comes in as asked all the same.
        const inward = fitInward(asked);
        pressedIn = inward === undefined;
        wanted = inward ?? asked;
      } else {
        wanted = asked;
      }
      hold();
    },
    focus(x, z, distance) {
      goal.x = x;
      goal.z = z;
      goal.distance = wanted = clampOut(distance);
      pressedIn = false;
      hold();
      settle();
      now.x = goal.x;
      now.z = goal.z;
      now.distance = goal.distance;
      place();
    },
    glideTo(x, z, closeTo) {
      ease = GLIDE_EASE;
      goal.x = x;
      goal.z = z;
      if (closeTo !== undefined) wanted = clampOut(Math.min(wanted, closeTo));
      pressedIn = false;
      hold();
    },
    pose() {
      settle();
      return { ...goal };
    },
    restore(pose) {
      goal.x = pose.x;
      goal.z = pose.z;
      // A view saved while the board could be turned to any angle comes back square with the map.
      goal.yaw = squared(pose.yaw);
      twist = 0;
      goal.distance = wanted = clampOut(pose.distance);
      pressedIn = false;
      hold();
      settle();
      Object.assign(now, goal);
      place();
    },
    resize(width, height, plates = 0, bar = 0, side = 0) {
      viewportHeight = height;
      camera.aspect = width / height;
      // Never more than a third of the picture: the board needs the rest.
      const share = (pixels: number, of = height): number => Math.max(0, Math.min(1 / 3, pixels / of));
      const shape = `${share(plates)} ${share(bar)} ${camera.aspect} ${share(side, width)}`;
      if (shape !== fitted) {
        fitted = shape;
        // The board keeps holding the same piece of the map.
        const was = fit.eye;
        fit = fitFor(share(plates), share(bar), camera.aspect, share(side, width));
        maxDistance = half * fit.eye;
        now.distance *= fit.eye / was;
        goal.distance = clampOut(goal.distance * (fit.eye / was));
        wanted = clampOut(wanted * (fit.eye / was));
        hold();
      }
      place();
    },
    update(dtSeconds) {
      settle();
      twistAge += dtSeconds;
      if (twistAge > TWIST_FORGET) twist = 0;
      const k = 1 - Math.exp(-dtSeconds * ease);
      now.x += (goal.x - now.x) * k;
      now.z += (goal.z - now.z) * k;
      // The board swings round as the rest settles, but no faster than `SWING_SPEED`.
      const swing = (goal.yaw - now.yaw) * k;
      now.yaw += Math.sign(swing) * Math.min(Math.abs(swing), SWING_SPEED * dtSeconds);
      now.distance += (goal.distance - now.distance) * k;
      // The table settles as quickly as the view does where the player moves it, even while the
      // view glides more slowly to another part of the map, so that it is never long off the sea.
      place(1 - Math.exp(-dtSeconds * EASE));
    },
  };
}
