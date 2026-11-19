import * as THREE from 'three';
import { armySpeed } from '../sim/armies';
import type { GameState } from '../sim/state';
import type { World } from '../sim/world/world';
import { PLAIN, soldierBody, type Body } from './bodies';
import { createBatch, facingAlong } from './figures';
import { ownerColour } from './owners';
import { CARRIED, FIGURES } from './models';
import { scramble, surfaceY } from './space';

/** The most soldiers drawn standing guard in one settlement, and in all of them together. */
export const GUARDS_SHOWN = 12;
const MAX_SHOWN = 512;
const GOLDEN_ANGLE = 2.399963229728653;
/** The soldiers of a garrison are counted apart from those of any army, whose numbers are small. */
const GARRISONS = 100000;

/** What one soldier of a settlement's garrison is like: the same on its square and in a fight for it. */
export function guardBody(settlement: number, nth: number, into: Body): Body {
  return soldierBody(GARRISONS + settlement, nth, into);
}

export interface GarrisonView {
  group: THREE.Group;
  /**
   * Shows the soldiers left to hold each settlement, standing about its square with their
   * backs to the middle of it, looking about them. Where a settlement is being attacked they
   * are out with its other defenders, and not shown here.
   */
  update(state: GameState): void;
  /** Where each of them stands, x and y in tiles from the corner of the map, one after another. */
  readonly spots: readonly number[];
}

/** The soldiers of every garrison, drawn as one batch. */
export function buildGarrisons(world: World): GarrisonView {
  const half = world.size / 2;
  const figure = FIGURES.soldier();
  // They are stood up when the day turns, not for every frame: so all of them are always there.
  const batch = createBatch([figure.clothes, figure.rest], MAX_SHOWN, { tinted: true, everywhere: true });
  // Each has a soldier's wooden sword in his hand: what he carried in the army stayed with it.
  const swords = createBatch([CARRIED.woodenSword()], MAX_SHOWN, { everywhere: true });
  const group = new THREE.Group();
  group.add(...batch.meshes, ...swords.meshes);

  const colour = new THREE.Color();
  const body: Body = { ...PLAIN };
  const spots: number[] = [];

  return {
    group,
    spots,
    update(state) {
      batch.clear();
      swords.clear();
      spots.length = 0;
      for (const settlement of state.settlements) {
        if (state.battles.some((battle) => battle.settlement === settlement.id)) continue;
        colour.setHex(ownerColour(settlement.owner));
        const guards = Math.min(settlement.garrison, GUARDS_SHOWN);
        for (let n = 0; n < guards; n++) {
          // A loose ring about the middle of the square, the same every time for this settlement.
          const bits = scramble(settlement.id, n, 21);
          const angle = n * GOLDEN_ANGLE + ((bits & 0xff) / 255 - 0.5) * 0.9;
          const distance = 0.2 + 0.11 * Math.sqrt(n) + (((bits >>> 8) & 0xff) / 255) * 0.06;
          let x = settlement.x + 0.5 + Math.cos(angle) * distance;
          let y = settlement.y + 0.5 + Math.sin(angle) * distance;
          if (armySpeed(world, Math.floor(x), Math.floor(y)) === 0) {
            x = settlement.x + 0.5;
            y = settlement.y + 0.5;
          }
          // He looks outward from the square, a little to one side or the other.
          const facing = facingAlong(Math.cos(angle), Math.sin(angle)) + (((bits >>> 16) & 0xff) / 255 - 0.5) * 1.2;
          const height = surfaceY(world, x, y);
          const own = (bits >>> 24) * 0.37;
          guardBody(settlement.id, n, body);
          batch.add(x - half, height, y - half, facing, 0, own, 0, colour, body);
          swords.add(x - half, height, y - half, facing, 0, own, 0, null, body);
          spots.push(x, y);
        }
      }
      batch.done();
      swords.done();
    },
  };
}
