import * as THREE from 'three';
import type { Board } from './camera';

/**
 * The table the map lies in (since 2026-12-12, at the player's word, after a picture of a map on
 * a stone table with the captains standing behind it; before, no table was drawn, only the map
 * and the captains at its sides). It is laid with flagstones of grey stone in rows square with
 * the board, all round it, and the board lies in a square hole in its middle. It reaches
 * `margin` of the board's reach past the board's two far sides, and the captains stand behind
 * those two edges of it; the other ways it reaches `reach` from the middle of the board, out of
 * the picture. It is in keeping with the board, as the captains are: whatever the board holds,
 * it is the same table, as big beside it. Its top lies as low as the lowest point of the
 * board's rim, so that nowhere does it lie over the map: where the rim is the sea, the sea is
 * level with the stones. Close in, on a hillside, it lies a little higher than that (see
 * `Board.table`), and the map is sunk in it there, as in a tray: the hole has walls of stone.
 */
export const TABLE = {
  margin: 0.4,
  reach: 6,
} as const;

/** How big a flagstone is, as a share of the board's reach: the margin is two of them. */
const SLAB = 0.2;
/** The gap between two flagstones, and how far each stands above what fills the gaps. */
const GAP = 0.012;
const THICK = 0.018;
/** How far in from its edges the top of a flagstone begins: the rest slopes down to the gap. */
const BEVEL = 0.014;
const STONE = new THREE.Color(0x8e897f);
/** The ring of flagstones round the hole is of a darker stone, as a frame round the map. */
const KERB = new THREE.Color(0x6b665e);
/** The walls of the hole, and how deep they go: deeper than the rim of the board can lie below the table. */
const WELL = new THREE.Color(0x57534c);
const WELL_DEPTH = 6;
const MORTAR = new THREE.Color(0x3f3b36);

type Corner = readonly [number, number, number];

export interface TableView {
  group: THREE.Group;
  /**
   * The walls of the hole, in the group apart from the stones: they are to be drawn with the
   * island, before the sea, so that where the sea is in the hole they are seen through it, under
   * the water, as the seabed is (since 2026-12-13; drawn after the sea, which leaves nothing
   * behind it for what is drawn later to stand behind, they were drawn over it, and the sea in
   * the hole looked sunk far below the table though it was level with it).
   */
  walls: THREE.Mesh;
  /** Lays the table round the board as it is now. */
  update(board: Board): void;
}

/** A repeatable number from 0 to 1 for one flagstone. */
function grain(column: number, row: number, salt: number): number {
  const mixed = Math.imul(column * 73856093 + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(row * 19349663 + salt, 0xc2b2ae35);
  return ((mixed ^ (mixed >>> 15)) >>> 0) / 0xffffffff;
}

/**
 * The table, made once for a board that reaches one tile from its middle to each side: across
 * it is x, the way the board's next side lies, and along it z, the way its yaw points (see
 * `onBoardAt` in camera.ts). Where the board is, it is turned and stretched to fit.
 */
export function buildTable(): TableView {
  const positions: number[] = [];
  const colours: number[] = [];
  const tint = new THREE.Color();
  const put = (x: number, y: number, z: number, colour: THREE.Color): void => {
    positions.push(x, y, z);
    colours.push(colour.r, colour.g, colour.b);
  };
  /** A face of four corners, in order round it, counter-clockwise as seen from outside. */
  const face = (corners: readonly [Corner, Corner, Corner, Corner], colour: THREE.Color): void => {
    const [a, b, c, d] = corners;
    for (const [x, y, z] of [a, b, c, a, c, d]) put(x, y, z, colour);
  };

  // Flagstone n of a row or column lies from -1 + n * SLAB to the next, so that the gaps run
  // along the sides of the board. Across, the table reaches far out to the left and a little
  // past the board's right side, the far side to the right; along, a little past its far side
  // and far out toward the eye.
  const far = 1 + TABLE.margin;
  const columnsFrom = Math.round((1 - TABLE.reach) / SLAB);
  const columnsTo = Math.round((far + 1) / SLAB);
  const rowsFrom = Math.round((1 - far) / SLAB);
  const rowsTo = Math.round((TABLE.reach + 1) / SLAB);
  // The board's own square, where no stone lies: from -1 to 1 both ways.
  const holeFirst = 0;
  const holeLast = Math.round(2 / SLAB) - 1;
  const inHole = (n: number): boolean => n >= holeFirst && n <= holeLast;
  for (let column = columnsFrom; column < columnsTo; column++) {
    for (let row = rowsFrom; row < rowsTo; row++) {
      if (inHole(column) && inHole(row)) continue;
      const x0 = -1 + column * SLAB + GAP / 2;
      const x1 = -1 + (column + 1) * SLAB - GAP / 2;
      const z0 = -1 + row * SLAB + GAP / 2;
      const z1 = -1 + (row + 1) * SLAB - GAP / 2;
      const kerb = column >= holeFirst - 1 && column <= holeLast + 1 && row >= holeFirst - 1 && row <= holeLast + 1;
      tint.copy(kerb ? KERB : STONE).multiplyScalar(0.88 + grain(column, row, 1) * 0.2);
      // A few stones are a little warmer or cooler than the rest.
      tint.offsetHSL((grain(column, row, 2) - 0.5) * 0.02, (grain(column, row, 3) - 0.5) * 0.04, 0);
      const top = 0;
      const foot = -THICK;
      const ix0 = x0 + BEVEL;
      const ix1 = x1 - BEVEL;
      const iz0 = z0 + BEVEL;
      const iz1 = z1 - BEVEL;
      face(
        [
          [ix0, top, iz0],
          [ix0, top, iz1],
          [ix1, top, iz1],
          [ix1, top, iz0],
        ],
        tint,
      );
      // The four slopes from the top down to the gap round it.
      face(
        [
          [x0, foot, z0],
          [x0, foot, z1],
          [ix0, top, iz1],
          [ix0, top, iz0],
        ],
        tint,
      );
      face(
        [
          [ix1, top, iz0],
          [ix1, top, iz1],
          [x1, foot, z1],
          [x1, foot, z0],
        ],
        tint,
      );
      face(
        [
          [x0, foot, z0],
          [ix0, top, iz0],
          [ix1, top, iz0],
          [x1, foot, z0],
        ],
        tint,
      );
      face(
        [
          [ix0, top, iz1],
          [x0, foot, z1],
          [x1, foot, z1],
          [ix1, top, iz1],
        ],
        tint,
      );
    }
  }
  // What fills the gaps, under the stones: the table but for the hole, in four pieces.
  const out = TABLE.reach;
  const bed = -THICK;
  // From x to x and from z to z: behind the far side, toward the eye, left of the hole, right of it.
  const pieces: [number, number, number, number][] = [
    [-out, far, -far, -1],
    [-out, far, 1, out],
    [-out, -1, -1, 1],
    [1, far, -1, 1],
  ];
  for (const [xa, xb, za, zb] of pieces) {
    face(
      [
        [xa, bed, za],
        [xa, bed, zb],
        [xb, bed, zb],
        [xb, bed, za],
      ],
      MORTAR,
    );
  }

  // The walls of the hole, each facing its middle: from here on, what is put is a wall.
  const stonesEnd = positions.length;
  const wall = (ax: number, az: number, bx: number, bz: number): void => {
    // Seen from the middle of the hole, a is to the right and b to the left, so that the face is turned toward it.
    face(
      [
        [ax, 0, az],
        [ax, -WELL_DEPTH, az],
        [bx, -WELL_DEPTH, bz],
        [bx, 0, bz],
      ],
      WELL,
    );
  };
  wall(-1, 1, -1, -1);
  wall(-1, -1, 1, -1);
  wall(1, -1, 1, 1);
  wall(1, 1, -1, 1);

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92 });
  /** A mesh of what was put from one place in the lists to another. */
  const meshOf = (from: number, to: number): THREE.Mesh => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions.slice(from, to), 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours.slice(from, to), 3));
    geometry.computeVertexNormals();
    return new THREE.Mesh(geometry, material);
  };
  const walls = meshOf(stonesEnd, positions.length);
  const group = new THREE.Group();
  group.add(meshOf(0, stonesEnd), walls);
  return {
    group,
    walls,
    update(board) {
      group.position.set(board.x, board.table, board.z);
      group.rotation.set(0, board.yaw, 0);
      group.scale.setScalar(board.reach);
    },
  };
}
