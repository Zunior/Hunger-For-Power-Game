import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createCameraRig, onBoardAt, type Board, type Spot } from '../src/render/camera';
import { buildCaptains, type CaptainLook } from '../src/render/captains';
import { surfaceY } from '../src/render/space';
import { createGame } from '../src/sim/state';

/** The layer the game draws the captains in, apart from the island. */
const ABOVE_LAYER = 2;
/**
 * The player's window, as the game fits the picture to it: the bar along its upper edge takes 40
 * CSS pixels, the captains' crowns keep 6 under it, and their name plates take 142 along its left edge.
 */
const WINDOW = [1520, 664, 46, 40, 142] as const;
/** A point of the scene as the arguments of a look at the ground there. */
const spot = ({ x, z }: Spot): [number, number] => [x, z];

describe('the captains standing at the map', () => {
  it('are met by a press on them, though they are drawn in a layer of their own', () => {
    // Before 2026-11-30 the ray was cast only in the island's layer, met no captain, and a
    // press on one went to the ground behind him instead of to his army.
    const { world } = createGame(14);
    const half = world.size / 2;
    const rig = createCameraRig(world.size, (x, z) => Math.max(0, surfaceY(world, x + half, z + half)));
    rig.resize(...WINDOW);
    rig.focus(0, 0, 33);
    const captains = buildCaptains(world, ABOVE_LAYER);
    const looks: CaptainLook[] = [10, 11, 12].map((id, index) => ({
      id,
      colour: 0xc0392b,
      lead: index === 0,
      stripes: 0,
      bearing: 'standing',
      waiting: false,
      picked: false,
      steel: false,
      army: { x: half, y: half },
    }));
    captains.update(looks, rig.board(), rig.camera.position, 1 / 60);
    captains.group.updateMatrixWorld(true);

    const eye = rig.camera.position;
    const raycaster = new THREE.Raycaster();
    const crown = new THREE.Vector3();
    const hips = new THREE.Vector3();
    for (const look of looks) {
      expect(captains.span(look.id, crown, hips)).toBe(true);
      // A ray from the eye at his face, as a press on him in the picture is: since 2026-12-11
      // the nearer captain at a side stands in front of the lower part of the one behind him.
      const face = hips.clone().lerp(crown, 0.85);
      raycaster.set(eye, face.sub(eye).normalize());
      expect(captains.hit(raycaster)?.id).toBe(look.id);
      // The ray is cast in the layers it was given before, afterwards as before.
      expect(raycaster.layers.mask).toBe(new THREE.Layers().mask);
    }
    // A press on the middle of the map meets none of them.
    raycaster.set(eye, new THREE.Vector3(rig.board().x, rig.board().y, rig.board().z).sub(eye).normalize());
    expect(captains.hit(raycaster)).toBeNull();
  });

  it('are hidden by the edge of the table in front of them from the waist down, wherever the board is', () => {
    // Since 2026-12-12 they stand behind the far and right sides of a table round the board;
    // before, at the edge of the map, as high as it was in front of them. From 2026-12-11 that
    // edge crossed them at the waist; before, anywhere from the chest to below the boots.
    const { world } = createGame(14);
    const half = world.size / 2;
    const rig = createCameraRig(world.size, (x, z) => Math.max(0, surfaceY(world, x + half, z + half)));
    rig.resize(...WINDOW);
    const captains = buildCaptains(world, ABOVE_LAYER);
    const looks: CaptainLook[] = [10, 11, 12, 13].map((id, index) => ({
      id,
      colour: 0xc0392b,
      lead: index === 0,
      stripes: 0,
      bearing: 'standing',
      waiting: false,
      picked: false,
      steel: false,
      army: { x: half, y: half },
    }));
    const crown = new THREE.Vector3();
    const hips = new THREE.Vector3();
    const aim = new THREE.Vector3();
    const raycaster = new THREE.Raycaster();
    /** Which captain a press on a point, as the eye sees it, meets, and how far from the eye. */
    const meets = (eye: THREE.Vector3, point: THREE.Vector3): { id: number; distance: number } | null => {
      raycaster.set(eye, aim.copy(point).sub(eye).normalize());
      return captains.hit(raycaster);
    };
    let looked = 0;
    /** How many of the presses above the buckle met the captain himself, not one in front of him. */
    let himself = 0;
    // Close in and further out, over every part of the island, the sea and the hills with it.
    for (const distance of [6, 33, 90]) {
      for (let x = -48; x <= 48; x += 16) {
        for (let z = -48; z <= 48; z += 16) {
          rig.focus(x, z, distance);
          const board = rig.board();
          const eye = rig.camera.position;
          captains.update(looks, board, eye, 1 / 60);
          captains.group.updateMatrixWorld(true);
          const near = onBoardAt(board, 1, -1);
          for (const look of looks) {
            expect(captains.span(look.id, crown, hips)).toBe(true);
            // The buckle of his belt, as captains.ts has him: his crown is 0.585 of his height
            // above his hips, the buckle 0.035 above them and 0.078 in front of their middle. He
            // faces the near corner of the board.
            const tall = (crown.y - hips.y) / 0.585;
            const facing = Math.atan2(near.x - hips.x, near.z - hips.z);
            const buckle = new THREE.Vector3(
              hips.x + Math.sin(facing) * 0.078 * tall,
              hips.y + 0.035 * tall,
              hips.z + Math.cos(facing) * 0.078 * tall,
            );
            // He stands behind the table, at most as high as its top.
            expect(buckle.y).toBeLessThanOrEqual(board.table + 1e-6);
            // A little below the buckle the table hides him.
            expect(meets(eye, buckle.clone().setY(buckle.y - 0.05 * tall))?.id).not.toBe(look.id);
            // A little above it he is seen, unless the captain beside him stands in front of him there.
            const over = buckle.clone().setY(buckle.y + 0.05 * tall);
            const met = meets(eye, over);
            expect(met).not.toBeNull();
            expect(met!.id === look.id || met!.distance < eye.distanceTo(over)).toBe(true);
            if (met!.id === look.id) himself++;
            looked++;
          }
        }
      }
    }
    expect(looked).toBe(3 * 7 * 7 * looks.length);
    expect(himself).toBeGreaterThan(looked / 2);
  });

  it('stand at a table level with the sea, over the land nowhere but where it stands high, and never under it far', { timeout: 60_000 }, () => {
    // Since 2026-12-12 a table is drawn round the board. Its top is as low as the lowest point
    // of the board's rim, but not more than 0.3 of the board's reach below the ground in the
    // middle: close in, on a hillside, the map lies sunk in it. Since the eye came to stand over
    // the table, the same day, no land on the board stands more than half the reach above it,
    // unless the middle would sink more than that. Then, at the player's word, the sea on the
    // board is always level with the table, and where land by it would stand up to the eye, the
    // board holds more of the map.
    const { world } = createGame(14);
    const half = world.size / 2;
    const ground = (x: number, z: number): number => Math.max(0, surfaceY(world, x + half, z + half));
    const rig = createCameraRig(world.size, ground);
    rig.resize(...WINDOW);
    let wet = 0;
    let level = 0;
    let sunk = 0;
    let raised = 0;
    let backed = 0;
    let views = 0;
    for (const distance of [6, 33, 90, 1e6]) {
      const boards: { board: Board; x: number; z: number }[] = [];
      for (let x = -48; x <= 48; x += 8) {
        for (let z = -48; z <= 48; z += 8) {
          rig.focus(x, z, distance);
          boards.push({ board: { ...rig.board() }, x, z });
        }
      }
      // Holding more of the map only ever makes the board bigger than the zoom has it.
      const zoomed = Math.min(...boards.map(({ board }) => board.reach));
      for (const { board, x, z } of boards) {
        const { reach, y, table } = board;
        views++;
        if (reach > zoomed * 1.001) backed++;
        // The land on the board and its rim, looked at at every point the camera looks at, and more.
        let highest = -Infinity;
        let lowest = Infinity;
        for (let row = 0; row <= 96; row++) {
          for (let column = 0; column <= 96; column++) {
            const height = ground(...spot(onBoardAt(board, row / 48 - 1, column / 48 - 1)));
            highest = Math.max(highest, height);
            lowest = Math.min(lowest, height);
          }
        }
        let rim = Infinity;
        const looks = Math.max(8, Math.ceil(2 * reach * 4));
        for (let n = 0; n <= Math.max(400, looks); n++) {
          for (const share of [(n / Math.max(400, looks)) * 2 - 1, ((n % looks) / looks) * 2 - 1]) {
            for (const [along, across] of [
              [1, share],
              [-1, share],
              [share, 1],
              [share, -1],
            ] as const) {
              rim = Math.min(rim, ground(...spot(onBoardAt(board, along, across))));
            }
          }
        }
        lowest = Math.min(lowest, rim);
        expect(table).toBeLessThanOrEqual(y + 0.5 * reach + 1e-9);
        // No land stands much over 0.85 of the reach above the table, about as high as the eye,
        // unless the board is as big as it can be there.
        const atEdge = reach >= half - Math.max(Math.abs(x), Math.abs(z)) - 1e-6;
        if (!atEdge) expect((highest - table) / reach).toBeLessThan(0.85 + 0.1);
        if (lowest <= 0) {
          // The sea is on the board: it is level with the table, or, where it only just reaches
          // onto the board between two of the points the camera looks at, nearly so.
          wet++;
          if (table <= 0) level++;
          expect(table).toBeLessThan(0.5);
          expect(table).toBeGreaterThan(-0.1);
          continue;
        }
        // On dry land the table is never far under the middle of the board, but for coming down
        // toward the sea as the shore comes near.
        expect(table).toBeGreaterThanOrEqual(Math.min(y - 0.3 * reach, 4 * lowest - 0.05) - 1e-9);
        if (table <= y - 0.3 * reach + 1e-9) {
          // Held up, as far below the middle as it goes, or further by the sea.
          sunk++;
        } else if (table > Math.min(y, rim) + 1e-6) {
          // Raised over the rim for the land that stands high on the board.
          raised++;
          expect(table > y + 0.5 * reach - 1e-9 || (highest - table) / reach > 0.5 - 1e-6).toBe(true);
        } else {
          // Neither raised nor held up: nowhere is the rim under the table, and the table is
          // close under it, or, in a hollow, level with the middle of the board.
          expect(table).toBeLessThanOrEqual(rim + 1e-6);
          expect(table).toBeGreaterThan(Math.min(rim, y) - 0.1);
        }
      }
    }
    // Furthest out the whole island is on the board, its rim the sea, which is level with the table.
    rig.focus(0, 0, 1e6);
    expect(rig.board().reach).toBe(half);
    expect(Math.abs(rig.board().table)).toBeLessThan(0.1);
    // The sea is on many boards; close in the table is held up or raised somewhere, and the
    // board holds more of the map somewhere, but each in only some of the views.
    expect(wet).toBeGreaterThan(views / 4);
    expect(level).toBeGreaterThan(wet * 0.95);
    expect(sunk).toBeGreaterThan(0);
    expect(raised).toBeGreaterThan(0);
    expect(backed).toBeGreaterThan(0);
    expect(sunk + raised + backed).toBeLessThan(views / 2);
  });

  it('and the table stay where they are in the picture while the map moves under them', () => {
    // Since 2026-12-12, at the player's word: before, the eye stood over the ground in the middle
    // of the board, and the table and the captains rose and fell in the picture as it did.
    const { world } = createGame(14);
    const half = world.size / 2;
    const rig = createCameraRig(world.size, (x, z) => Math.max(0, surfaceY(world, x + half, z + half)));
    rig.resize(...WINDOW);
    const captains = buildCaptains(world, ABOVE_LAYER);
    const looks: CaptainLook[] = [10, 11, 12, 13].map((id, index) => ({
      id,
      colour: 0xc0392b,
      lead: index === 0,
      stripes: 0,
      bearing: 'standing',
      waiting: false,
      picked: false,
      steel: false,
      army: { x: half, y: half },
    }));
    const crown = new THREE.Vector3();
    const hips = new THREE.Vector3();
    /** Where points of the table and of the captains are in the picture, from -1 to 1 across and up. */
    const picture = (): number[] => {
      const board = rig.board();
      const eye = rig.camera.position;
      captains.update(looks, board, eye, 0);
      captains.group.updateMatrixWorld(true);
      rig.camera.updateMatrixWorld(true);
      const points: THREE.Vector3[] = [];
      // The corners of the hole the map lies in, and of the table round it.
      for (const reach of [1, 1.4]) {
        for (const [along, across] of [
          [1, -1],
          [1, 1],
          [-1, 1],
          [-1, -1],
        ] as const) {
          const at = onBoardAt(board, along * reach, across * reach);
          points.push(new THREE.Vector3(at.x, board.table, at.z));
        }
      }
      for (const look of looks) {
        expect(captains.span(look.id, crown, hips)).toBe(true);
        points.push(crown.clone(), hips.clone());
      }
      return points.flatMap((point) => {
        point.project(rig.camera);
        return [point.x, point.y];
      });
    };
    rig.focus(0, 0, 33);
    const first = picture();
    let views = 0;
    let rose = 0;
    // Over the hills and the sea, close in and further out: the land under the board rises and
    // falls, and the table with it, but in the picture the table and the captains do not move.
    for (const distance of [6, 33, 90]) {
      for (let x = -48; x <= 48; x += 12) {
        for (let z = -48; z <= 48; z += 12) {
          rig.focus(x, z, distance);
          if (Math.abs(rig.board().table - 0) > 1) rose++;
          picture().forEach((value, index) => expect(value).toBeCloseTo(first[index]!, 6));
          views++;
        }
      }
    }
    expect(views).toBe(3 * 9 * 9);
    // The table did rise and fall in the scene.
    expect(rose).toBeGreaterThan(views / 10);
  });

  it('keep right of their name plates along the left edge of the window, whatever its shape', () => {
    // Since 2026-12-12 the plates are no longer over their heads, but one under another along
    // the left edge of the window, 142 CSS pixels wide with the room beside them.
    const { world } = createGame(14);
    const half = world.size / 2;
    const rig = createCameraRig(world.size, (x, z) => Math.max(0, surfaceY(world, x + half, z + half)));
    const captains = buildCaptains(world, ABOVE_LAYER);
    const looks: CaptainLook[] = [10, 11, 12, 13].map((id, index) => ({
      id,
      colour: 0xc0392b,
      lead: index === 0,
      stripes: 0,
      bearing: 'standing',
      waiting: false,
      picked: false,
      steel: false,
      army: { x: half, y: half },
    }));
    const crown = new THREE.Vector3();
    const hips = new THREE.Vector3();
    const right = new THREE.Vector3();
    let tight = 0;
    for (const [width, height, bar] of [
      [1520, 664, 40],
      [1280, 720, 40],
      [1920, 1080, 40],
      [844, 390, 52],
      [1024, 768, 40],
    ] as const) {
      const side = 142;
      rig.resize(width, height, bar + 6, bar, side);
      rig.focus(0, 0, 33);
      captains.update(looks, rig.board(), rig.camera.position, 0);
      captains.group.updateMatrixWorld(true);
      rig.camera.updateMatrixWorld(true);
      right.setFromMatrixColumn(rig.camera.matrixWorld, 0);
      let leftmost = Infinity;
      for (const look of looks) {
        expect(captains.span(look.id, crown, hips)).toBe(true);
        // As far out to his left as he reaches, arms and cloak with him: a quarter of his height,
        // as captains.ts has it.
        const reach = ((crown.y - hips.y) / 0.585) * 0.25;
        for (const point of [crown, hips]) {
          const out = point.clone().addScaledVector(right, -reach).project(rig.camera);
          leftmost = Math.min(leftmost, ((out.x + 1) / 2) * width);
        }
      }
      expect(leftmost).toBeGreaterThanOrEqual(side - 0.5);
      if (leftmost < side + 20) tight++;
    }
    // In some of these windows it is the plates that hold the captains in.
    expect(tight).toBeGreaterThan(0);
  });
});
