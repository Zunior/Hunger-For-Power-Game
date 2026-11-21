import * as THREE from 'three';
import { TICKS_PER_SECOND } from '../sim/calendar';
import { GATHER_TICKS, isMined, reachTicks } from '../sim/crafts';
import type { GameState } from '../sim/state';
import { Terrain, type World } from '../sim/world/world';
import { WHO, whoIs, type Apart, type Stand } from './apart';
import { PLAIN, soldierBody, type Body } from './bodies';
import { createBatch, facingAlong } from './figures';
import { MINE_SCALE, createMine, type Mine } from './mine';
import { ownerColour } from './owners';
import { CARRIED, FIGURES, LOAD_ARM } from './models';
import { surfaceY } from './space';
import { alongWay, tautWay, type Along, type TautWay } from './ways';

/**
 * How many soldiers go for wood or ore at a time, how far apart they walk one behind another,
 * and how far to one side of the middle of their way each keeps, in tiles.
 */
const PARTY = 3;
const FILE_GAP = 0.42;
const ABREAST = 0.17;
/** The most figures drawn for all parties together. */
const MAX_SHOWN = 96;
/** What they carry home on their shoulders: wood from the forest, ore from the mine. */
const WOOD = new THREE.Color(0x7a5a3a);
const ORE = new THREE.Color(0x565c63);
/** At the tree a man swings his axe: his arm goes this far up, in radians, and this fast. */
const AXE_ARM = 2.1;
const AXE_RATE = 7;
/** Which of an army's men those of its party are, for what each is like: counted from here, clear of the rest. */
const FETCHERS = 900;

export interface WorksView {
  group: THREE.Group;
  /**
   * Shows the soldiers of every army that is making things as they go for wood or ore, stop at
   * the tree or in the mine, and come back with it, `alpha` of the way from the last tick to the
   * next. The heap of ore in front of a mine shrinks as the mine is emptied.
   */
  update(state: GameState, alpha: number): void;
  /** Lays the snow of a moment of the year on the mines. `snowOn` gives snow per tile. */
  recolour(snowOn: (tileX: number, tileY: number) => number): void;
}

/** A slope gentler than this, in scene units across a tile, does not say which way a mine faces. */
const LEVEL = 0.08;

/**
 * The work of making things, as far as it shows on the map: the mines, which are there from
 * the start, and the soldiers who walk out from a settlement for wood or ore and back.
 */
export function buildWorks(world: World, state: GameState, apart: Apart): WorksView {
  const half = world.size / 2;
  const { size } = world;
  const group = new THREE.Group();
  /** Every mine, with the settlement it belongs to, the tile it stands on, and how much ore it was last shown with. */
  const mines: { mine: Mine; settlement: number; x: number; y: number; shown: number }[] = [];

  for (const settlement of state.settlements) {
    if (settlement.mine < 0) continue;
    const x = settlement.mine % size;
    const y = Math.floor(settlement.mine / size);
    // The rock it is driven into: the mine turns its back to it.
    let toX = 0;
    let toY = -1;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < size && ny < size && world.terrain[ny * size + nx] === Terrain.Rock) {
        toX = dx;
        toY = dy;
        break;
      }
    }
    // It is driven into the hillside, so it looks out downhill; on level ground, away from the rock.
    const cx = x + 0.5;
    const cy = y + 0.5;
    let faceX = surfaceY(world, cx - 0.45, cy) - surfaceY(world, cx + 0.45, cy);
    let faceY = surfaceY(world, cx, cy - 0.45) - surfaceY(world, cx, cy + 0.45);
    if (Math.hypot(faceX, faceY) < LEVEL) {
      faceX = -toX;
      faceY = -toY;
    }
    const steep = Math.hypot(faceX, faceY);
    faceX /= steep;
    faceY /= steep;
    const mine = createMine();
    // A little back from the middle of its tile, where the soldiers who fetch the ore come to.
    const mx = cx - faceX * 0.15;
    const my = cy - faceY * 0.15;
    const foot = Math.max(0, surfaceY(world, mx, my));
    const turn = Math.atan2(faceX, faceY);
    mine.group.position.set(mx - half, foot, my - half);
    mine.group.rotation.y = turn;
    mine.group.scale.setScalar(MINE_SCALE);
    // What lies in front of it is laid on the ground it finds there, and its track runs down it.
    mine.settle((lx, lz) => {
      const wx = mx + (lx * Math.cos(turn) + lz * Math.sin(turn)) * MINE_SCALE;
      const wy = my + (lz * Math.cos(turn) - lx * Math.sin(turn)) * MINE_SCALE;
      return (Math.max(0, surfaceY(world, wx, wy)) - foot) / MINE_SCALE;
    });
    group.add(mine.group);
    mines.push({ mine, settlement: settlement.id, x, y, shown: -1 });
  }

  const figure = FIGURES.soldier();
  const men = createBatch([figure.clothes, figure.rest], MAX_SHOWN, { tinted: true });
  // What a man carries back: a short log or a lump of ore on his shoulder.
  const loads = createBatch([CARRIED.load()], MAX_SHOWN, { tinted: true });
  group.add(...men.meshes, ...loads.meshes);
  const colour = new THREE.Color();
  const body: Body = { ...PLAIN };
  /**
   * The way each settlement's party goes, drawn tight: straight across open ground, its
   * corners taken wide. Found anew when the way itself is another.
   */
  const ways = new Map<number, { from: number; to: number; steps: number; way: TautWay }>();
  const along: Along = { x: 0, y: 0, aheadX: 0, aheadY: 1 };
  const stand: Stand = { x: 0, y: 0, pace: 0 };

  return {
    group,
    update(current, alpha) {
      const time = (current.tick + alpha) / TICKS_PER_SECOND;
      men.clear();
      loads.clear();

      for (const each of mines) {
        const settlement = current.settlements[each.settlement];
        const full = settlement?.lode ?? 0;
        const left = settlement && full > 0 ? settlement.ore / full : 0;
        if (left === each.shown) continue;
        each.shown = left;
        each.mine.show(left);
      }

      for (const army of current.armies) {
        const order = army.order;
        if (!order || order.kind !== 'produce' || army.fetching <= 0) continue;
        const settlement = current.settlements[order.settlement];
        if (!settlement || settlement.makes === null || settlement.fetch.length < 2) continue;
        const steps = settlement.fetch.length - 1;
        let known = ways.get(settlement.id);
        if (!known || known.steps !== steps || known.from !== settlement.fetch[0] || known.to !== settlement.fetch[steps]) {
          known = { from: settlement.fetch[0]!, to: settlement.fetch[steps]!, steps, way: tautWay(world, settlement.fetch) };
          ways.set(settlement.id, known);
        }
        const { way } = known;
        const reach = reachTicks(settlement);
        const mined = isMined(settlement);
        // Ticks since the party left the square, and since it turned for home.
        const gone = army.fetching - 1 + alpha;
        const back = gone - reach - GATHER_TICKS;
        // They walk in file: each sets out a moment after the one before him, and steps out a
        // little faster for it, so that the last is there, and home again, when the first is due.
        const lag = Math.min((FILE_GAP * reach) / steps, reach / (2 * (PARTY - 1)));
        const walk = reach - lag * (PARTY - 1);
        colour.setHex(ownerColour(army.owner));
        const load = mined ? ORE : WOOD;
        for (let n = 0; n < PARTY; n++) {
          // How much of the way out this one has behind him: all of it while he is at the
          // tree or in the mine.
          const walked = Math.max(0, Math.min(1, ((back >= 0 ? back : gone) - n * lag) / walk));
          const share = back >= 0 ? 1 - walked : walked;
          const there = share >= 1;
          // Whoever is in the mine is out of sight.
          if (there && mined) continue;
          // He faces along the way: out toward the tree or the mine, or back home. And he
          // keeps to his own side of the middle of it, so that the three do not tread in
          // one another's steps.
          alongWay(way, share, along);
          const homeward = back >= 0 && !there;
          const goesX = homeward ? -along.aheadX : along.aheadX;
          const goesY = homeward ? -along.aheadY : along.aheadY;
          const aside = (n - (PARTY - 1) / 2) * ABREAST;
          const at = apart.place(whoIs(WHO.fetcher, army.id, n), along.x - goesY * aside, along.y + goesX * aside, stand);
          const x = at.x;
          const y = at.y;
          const ground = Math.max(0, surfaceY(world, x, y));
          const facing = facingAlong(goesX, goesY);
          // He walks while he is on the way; before he sets out and once he is back he stands.
          const stride = walked > 0 && walked < 1 ? 1 : 0;
          // At the tree he swings his axe; on the way home an arm is up to the load on his shoulder.
          const arm = there ? AXE_ARM * Math.abs(Math.sin(time * AXE_RATE + n * 1.7)) : back >= 0 ? LOAD_ARM : 0;
          const own = army.id * 3.1 + n * 2.1;
          soldierBody(army.id, FETCHERS + n, body);
          if (!men.add(x - half, ground, y - half, facing, stride, own, arm, colour, body)) break;
          // Only on the way home is there anything on his shoulder.
          if (back >= 0) loads.add(x - half, ground, y - half, facing, stride, own, 0, load, body);
        }
      }
      men.done();
      loads.done();
    },
    recolour(snowOn) {
      for (const each of mines) each.mine.snow(snowOn(each.x, each.y));
    },
  };
}
