import { describe, expect, it } from 'vitest';
import { createCameraRig, onBoardAt, type CameraRig } from '../src/render/camera';
import { surfaceY } from '../src/render/space';
import { createGame } from '../src/sim/state';

const QUARTER = Math.PI / 2;
/** How far an angle is from the nearest quarter of a turn. */
const offSquare = (yaw: number): number => Math.abs(yaw - Math.round(yaw / QUARTER) * QUARTER);

/** A camera over island 14 in the player's window, at the opening zoom. */
function rig(): CameraRig {
  const { world } = createGame(14);
  const half = world.size / 2;
  const made = createCameraRig(world.size, (x, z) => Math.max(0, surfaceY(world, x + half, z + half)));
  made.resize(1520, 664, 46, 40, 142);
  made.focus(0, 0, 33);
  return made;
}

/** Lets the view settle on where it was told to go. */
function settle(camera: CameraRig): void {
  for (let n = 0; n < 60; n++) camera.update(0.1);
}

describe('the board', () => {
  it('turns a quarter of a turn at a time, and comes to rest square with the map', () => {
    // Since 2026-12-13, at the player's word: before, it turned to any angle, and its outline on
    // the small map, which is drawn north up, stood crooked in it.
    const camera = rig();
    // A short drag, in the steps a mouse gives, does not turn it.
    for (let n = 0; n < 10; n++) camera.rotate(0.05);
    expect(camera.pose().yaw).toBe(0);
    // A longer one swings it round a quarter, once more than half a quarter is asked for...
    for (let n = 0; n < 10; n++) camera.rotate(0.05);
    expect(camera.pose().yaw).toBeCloseTo(QUARTER, 12);
    // ...and a hand that trembles there does not swing it back.
    for (const tremble of [-0.1, 0.1, -0.1, 0.1]) camera.rotate(tremble);
    expect(camera.pose().yaw).toBeCloseTo(QUARTER, 12);
    // What was asked for and not used is forgotten after a moment.
    settle(camera);
    for (let n = 0; n < 15; n++) camera.rotate(0.05);
    expect(camera.pose().yaw).toBeCloseTo(QUARTER, 12);
    settle(camera);
    // A drag of half a turn the other way turns it half a turn, a quarter at a time, and the
    // board is never told to rest anywhere but square.
    for (let n = 0; n < 63; n++) {
      camera.rotate(-0.05);
      expect(offSquare(camera.pose().yaw)).toBeLessThan(1e-9);
    }
    expect(camera.pose().yaw).toBeCloseTo(-QUARTER, 12);
    // Q and E ask for a whole quarter at once, and get it.
    settle(camera);
    camera.rotate(QUARTER);
    expect(camera.pose().yaw).toBeCloseTo(0, 12);
    camera.rotate(-QUARTER);
    expect(camera.pose().yaw).toBeCloseTo(-QUARTER, 12);
    // At rest the board lies square with the map: its corners stand two and two at the same
    // east and at the same south, so its outline on the small map is square with that map.
    settle(camera);
    const board = camera.board();
    expect(offSquare(board.yaw)).toBeLessThan(1e-9);
    const corners = [
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ].map(([along, across]) => onBoardAt(board, along!, across!));
    expect(new Set(corners.map(({ x }) => x.toFixed(6))).size).toBe(2);
    expect(new Set(corners.map(({ z }) => z.toFixed(6))).size).toBe(2);
  });

  it('swings round a quarter in a little over half a second, no faster', () => {
    // Since 2026-12-13, at the player's word, "make it a little slower": before, it settled as
    // quickly as the rest of the view, most of the way in a tenth of a second.
    const camera = rig();
    camera.rotate(QUARTER);
    // At 60 frames a second: no more than 3 radians a second on the way...
    for (let frame = 0; frame < 18; frame++) camera.update(1 / 60);
    expect(camera.board().yaw).toBeLessThanOrEqual(0.9 + 1e-9);
    expect(camera.board().yaw).toBeGreaterThan(0.85);
    // ...not there after half a second...
    for (let frame = 18; frame < 30; frame++) camera.update(1 / 60);
    expect(QUARTER - camera.board().yaw).toBeGreaterThan(0.05);
    // ...and there, at rest, within a second.
    for (let frame = 30; frame < 60; frame++) camera.update(1 / 60);
    expect(QUARTER - camera.board().yaw).toBeLessThan(0.01);
  });

  it('comes back square with the map from a view saved while it could be turned to any angle', () => {
    const camera = rig();
    camera.restore({ x: 10, z: -12, yaw: QUARTER / 2 + 0.1, distance: 33 });
    expect(camera.pose().yaw).toBeCloseTo(QUARTER, 12);
    expect(camera.board().yaw).toBeCloseTo(QUARTER, 12);
    camera.restore({ x: 10, z: -12, yaw: -2.9, distance: 33 });
    expect(camera.pose().yaw).toBeCloseTo(-2 * QUARTER, 12);
  });
});
