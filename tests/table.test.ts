import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createCameraRig } from '../src/render/camera';
import { buildCaptains, type CaptainLook } from '../src/render/captains';
import { surfaceY } from '../src/render/space';
import { createGame } from '../src/sim/state';

/** The layer the game draws the captains in, apart from the island. */
const ABOVE_LAYER = 2;

describe('the captains standing at the map', () => {
  it('are met by a press on them, though they are drawn in a layer of their own', () => {
    // Before 2026-11-30 the ray was cast only in the island's layer, met no captain, and a
    // press on one went to the ground behind him instead of to his army.
    const { world } = createGame(14);
    const half = world.size / 2;
    const rig = createCameraRig(world.size, (x, z) => Math.max(0, surfaceY(world, x + half, z + half)));
    rig.resize(1520, 664, 100, 40);
    rig.focus(0, 0, 45);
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
      // A ray from the eye at his chest, as a press on him in the picture is.
      const chest = hips.clone().lerp(crown, 0.45);
      raycaster.set(eye, chest.sub(eye).normalize());
      expect(captains.hit(raycaster)?.id).toBe(look.id);
      // The ray is cast in the layers it was given before, afterwards as before.
      expect(raycaster.layers.mask).toBe(new THREE.Layers().mask);
    }
    // A press on the middle of the map meets none of them.
    raycaster.set(eye, new THREE.Vector3(rig.board().x, rig.board().y, rig.board().z).sub(eye).normalize());
    expect(captains.hit(raycaster)).toBeNull();
  });
});
