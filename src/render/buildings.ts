import * as THREE from 'three';
import { NOBODY, SiteKind, houseCount, type Settlement } from '../sim/settlements';
import type { GameState } from '../sim/state';
import { Terrain, inBounds, terrainAt, type World } from '../sim/world/world';
import { houseTurn } from './doors';
import { housePainting } from './housepaint';
import { HOUSES, HOUSE_COLOURS, IN_USE, pickModel, townHall, windmill, type HouseModel } from './models';
import { ownerColour } from './owners';
import { SNOW, type SeasonLook } from './seasons';
import { scramble, surfaceY } from './space';

/** What a roof is covered with: fired tiles, or straw. */
const TILE = new THREE.Color(HOUSE_COLOURS.tile);
const THATCH = new THREE.Color(HOUSE_COLOURS.thatch);
/** The banner's pole stands this far into the roof it rises from, in tiles, and is this tall. */
const POLE_SUNK = 0.06;
const POLE_TALL = 0.56;

/**
 * A settlement has a windmill once it has this many people, and keeps it until it has fewer
 * than `MILL_ABANDONED`: a mill is not pulled down for a few who have gone to war.
 */
export const MILL_BUILT = 30;
const MILL_ABANDONED = 20;
/** A windmill stands this many tiles from the middle of its settlement, at least and at most. */
const MILL_NEAR = 2;
const MILL_FAR = 5;
/** Every windmill on the island turns its sails the same way: into the wind. */
const MILL_TURN = 0;
/** How much room the foot of a windmill's tower takes, as a round of ground, in tiles. */
export const MILL_ROOM = 0.2;

/**
 * The tile a settlement's windmill stands on, whether it has one yet or not: open grass or a
 * hillside a few tiles out from the middle, where nobody lives, works or walks to work, as
 * near to the middle of its fields as there is one, and clear of houses where it can be.
 * -1 where there is no such tile.
 */
export function millTile(world: World, settlement: Settlement): number {
  const { size } = world;
  const busy = new Set<number>([settlement.hall, ...settlement.houseTiles, ...settlement.fetch]);
  for (const site of settlement.sites) for (const tile of site.path) busy.add(tile);
  const houses = new Set(settlement.houseTiles);
  // Toward the fields, the corn of which it grinds; where there are none, anywhere will do.
  const farms = settlement.sites
    .filter((site) => site.kind === SiteKind.Farm)
    .map((site) => site.path[site.path.length - 1]!);
  const aimX = farms.length > 0 ? farms.reduce((sum, tile) => sum + (tile % size), 0) / farms.length : settlement.x;
  const aimY =
    farms.length > 0 ? farms.reduce((sum, tile) => sum + Math.floor(tile / size), 0) / farms.length : settlement.y;
  let best = -1;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let dy = -MILL_FAR; dy <= MILL_FAR; dy++) {
    for (let dx = -MILL_FAR; dx <= MILL_FAR; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < MILL_NEAR) continue;
      const x = settlement.x + dx;
      const y = settlement.y + dy;
      if (!inBounds(world, x, y)) continue;
      const tile = y * size + x;
      const ground = terrainAt(world, x, y);
      if (busy.has(tile) || (ground !== Terrain.Grass && ground !== Terrain.Hill)) continue;
      let crowded = 0;
      for (let ny = -1; ny <= 1; ny++) {
        for (let nx = -1; nx <= 1; nx++) if (houses.has(tile + ny * size + nx)) crowded += 1;
      }
      const score = (x - aimX) ** 2 + (y - aimY) ** 2 + crowded * 4;
      if (score < bestScore) {
        best = tile;
        bestScore = score;
      }
    }
  }
  return best;
}

/** How large a town hall is drawn for a hamlet, a village and a town. */
function hallSize(population: number): number {
  if (population < 20) return 0.82;
  return population < 60 ? 1 : 1.18;
}

/** All the houses of one model, and the batches its two pieces are drawn in. */
interface Row {
  model: HouseModel;
  walls: THREE.InstancedMesh;
  roofs: THREE.InstancedMesh;
  /** The colour of each roof before any snow lies on it. */
  covers: THREE.Color[];
}

export interface BuildingsView {
  group: THREE.Group;
  /**
   * Shows the town hall of every settlement and as many houses as each has now, with snow on
   * the roofs in winter. A settlement that belongs to a leader flies their banner from the
   * top of its hall. A settlement of many people has a windmill.
   */
  update(state: GameState, look: SeasonLook): void;
  /** Where the windmills stand, in tiles from the corner of the map: x and y of each in turn. */
  readonly mills: readonly number[];
}

/** Every building of every settlement, drawn in a few batches. */
export function buildBuildings(world: World, state: GameState): BuildingsView {
  const half = world.size / 2;
  const room = Math.max(
    1,
    state.settlements.reduce((sum, settlement) => sum + settlement.houseTiles.length, 0),
  );
  const plain = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 });
  /** For a house: the houses' painting, in the colour each piece of each house is given. */
  const painted = (side: THREE.Side = THREE.FrontSide): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ map: housePainting(), flatShading: true, roughness: 1, vertexColors: true, side });

  // The houses: one row of batches for every model in use, as `IN_USE` lists them.
  const rows = new Map<string, Row>();
  for (const name of IN_USE.houses) {
    const make = HOUSES[name];
    if (rows.has(name) || !make) continue;
    const model = make();
    const row: Row = {
      model,
      walls: new THREE.InstancedMesh(model.walls, painted(), room),
      // A roof is two thin slopes, seen from under the eaves as well as from above.
      roofs: new THREE.InstancedMesh(model.roof, painted(THREE.DoubleSide), room),
      covers: [],
    };
    row.walls.count = row.roofs.count = 0;
    rows.set(name, row);
  }

  // The town hall: a house of two floors, timber framing over stone, under a roof of tiles,
  // in the colours it came with. Like a house it is two pieces, walls and roof, so each
  // settlement's hall is one entry in each of two batches. The roofs of all of them are one
  // colour, which whitens under snow.
  const halls = Math.max(1, state.settlements.length);
  const hall = townHall();
  const own = (side: THREE.Side = THREE.FrontSide): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, side });
  const hallRoof = own(THREE.DoubleSide);
  hallRoof.color.copy(hall.roofColour);
  const hallParts = [new THREE.InstancedMesh(hall.walls, own(), halls), new THREE.InstancedMesh(hall.roof, hallRoof, halls)];
  for (const part of hallParts) part.count = 0;

  // The banner of the owner, on a pole at the top of the roof. It shares the hall's placement.
  const [topX, topY, topZ] = hall.top;
  const poleFoot = topY - POLE_SUNK;
  const poles = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.014, 0.014, POLE_TALL, 5).translate(topX, poleFoot + POLE_TALL / 2, topZ),
    new THREE.MeshStandardMaterial({ color: 0x5c4630, flatShading: true, roughness: 1 }),
    halls,
  );
  const banners = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.3, 0.18, 0.02).translate(topX + 0.165, poleFoot + POLE_TALL - 0.1, topZ),
    plain(),
    halls,
  );
  poles.count = 0;
  banners.count = 0;

  // The windmills: where each settlement's would stand is worked out once, and whether it
  // stands there yet goes by how many people the place has.
  const millTiles = state.settlements.map((settlement) => millTile(world, settlement));
  const mills = new THREE.InstancedMesh(windmill(), own(), halls);
  mills.count = 0;
  const milled = new Set<number>();
  const millSpots: number[] = [];

  const group = new THREE.Group();
  for (const row of rows.values()) group.add(row.walls, row.roofs);
  group.add(...hallParts, poles, banners, mills);

  const holder = new THREE.Object3D();
  const tint = new THREE.Color();
  /**
   * Houses per settlement, and the size and owner of each hall, the last time the batches were
   * laid out; and how much snow lay on the roofs the last time they were coloured.
   */
  let shownHouses: number[] = [];
  let shownHalls: number[] = [];
  let shownSnow = -1;

  function tilePlace(tile: number): { x: number; y: number; bits: number } {
    const x = tile % world.size;
    const y = (tile - x) / world.size;
    holder.position.set(x + 0.5 - half, surfaceY(world, x + 0.5, y + 0.5), y + 0.5 - half);
    return { x, y, bits: scramble(x, y, 3) };
  }

  function layOutHouses(state: GameState, counts: number[]): void {
    for (const row of rows.values()) {
      row.walls.count = row.roofs.count = 0;
      row.covers = [];
    }
    holder.scale.setScalar(1);
    state.settlements.forEach((settlement, which) => {
      for (let n = 0; n < counts[which]!; n++) {
        const { x, y, bits } = tilePlace(settlement.houseTiles[n]!);
        // Which model of house stands here: one of those in use, always the same one.
        const name = IN_USE.houses[pickModel(IN_USE.houses, (bits >>> 18) & 0xff)];
        const row = (name ? rows.get(name) : undefined) ?? rows.values().next().value;
        if (!row) continue;
        const index = row.walls.count;
        // Houses face one of four ways, each a touch askew: people go in and out at the door.
        holder.rotation.y = houseTurn(x, y);
        holder.updateMatrix();
        row.walls.setMatrixAt(index, holder.matrix);
        row.roofs.setMatrixAt(index, holder.matrix);
        // The walls have their colours painted on: each house is only a little lighter or darker.
        row.walls.setColorAt(index, tint.setScalar(0.86 + (((bits >>> 10) & 0xff) / 255) * 0.2));
        // No two roofs are quite the same colour.
        const cover = row.model.cover === 'thatch' ? THATCH : TILE;
        row.covers.push(cover.clone().multiplyScalar(0.9 + (((bits >>> 24) & 0xff) / 255) * 0.2));
        row.walls.count = row.roofs.count = index + 1;
      }
    });
    for (const row of rows.values()) {
      for (const part of [row.walls, row.roofs]) {
        part.instanceMatrix.needsUpdate = true;
        part.computeBoundingSphere();
      }
      if (row.walls.instanceColor) row.walls.instanceColor.needsUpdate = true;
    }
    // The roofs are coloured afresh, whatever lay on them before.
    shownSnow = -1;
  }

  function colourRoofs(snow: number): void {
    for (const row of rows.values()) {
      row.covers.forEach((cover, index) => row.roofs.setColorAt(index, tint.copy(cover).lerp(SNOW, snow * 0.85)));
      if (row.roofs.instanceColor) row.roofs.instanceColor.needsUpdate = true;
    }
  }

  function layOutHalls(state: GameState): void {
    let flags = 0;
    state.settlements.forEach((settlement, which) => {
      const { bits } = tilePlace(settlement.hall);
      // A hall stands square to the lanes, its long side one way or the other.
      holder.rotation.y = ((bits & 3) * Math.PI) / 2;
      holder.scale.setScalar(hallSize(settlement.population));
      holder.updateMatrix();
      for (const part of hallParts) part.setMatrixAt(which, holder.matrix);
      if (settlement.owner === NOBODY) return;
      poles.setMatrixAt(flags, holder.matrix);
      banners.setMatrixAt(flags, holder.matrix);
      banners.setColorAt(flags, tint.setHex(ownerColour(settlement.owner)));
      flags += 1;
    });
    for (const part of hallParts) part.count = state.settlements.length;
    poles.count = flags;
    banners.count = flags;
    for (const part of [...hallParts, poles, banners]) {
      part.instanceMatrix.needsUpdate = true;
      part.computeBoundingSphere();
    }
    if (banners.instanceColor) banners.instanceColor.needsUpdate = true;
  }

  /** Puts up the windmill of every settlement that has come to have one, and takes down any that has been abandoned. */
  function layOutMills(state: GameState): void {
    let changed = false;
    state.settlements.forEach((settlement, which) => {
      if (millTiles[which]! < 0) return;
      if (settlement.population >= MILL_BUILT && !milled.has(which)) {
        milled.add(which);
        changed = true;
      } else if (settlement.population < MILL_ABANDONED && milled.has(which)) {
        milled.delete(which);
        changed = true;
      }
    });
    if (!changed) return;
    millSpots.length = 0;
    holder.scale.setScalar(1);
    holder.rotation.y = MILL_TURN;
    let count = 0;
    for (const which of [...milled].sort((a, b) => a - b)) {
      const { x, y } = tilePlace(millTiles[which]!);
      holder.updateMatrix();
      mills.setMatrixAt(count, holder.matrix);
      millSpots.push(x + 0.5, y + 0.5);
      count += 1;
    }
    mills.count = count;
    mills.instanceMatrix.needsUpdate = true;
    mills.computeBoundingSphere();
  }

  const same = (a: number[], b: number[]): boolean => a.length === b.length && a.every((value, index) => value === b[index]);

  return {
    group,
    mills: millSpots,
    update(state, look) {
      layOutMills(state);
      const houses = state.settlements.map(houseCount);
      if (!same(houses, shownHouses)) {
        shownHouses = houses;
        layOutHouses(state, houses);
      }
      // Snow settles on roofs once it has come down to where people live.
      const roofSnow = Math.max(0, Math.min(1, (10 - look.snowLine) / 14));
      hallRoof.color.copy(hall.roofColour).lerp(SNOW, roofSnow * 0.85);
      if (roofSnow !== shownSnow) {
        shownSnow = roofSnow;
        colourRoofs(roofSnow);
      }
      // Size and owner in one number each: the owner counts from -1, so it is moved up by one.
      const halls = state.settlements.map(
        (settlement) => hallSize(settlement.population) + (settlement.owner + 1) * 10,
      );
      if (!same(halls, shownHalls)) {
        shownHalls = halls;
        layOutHalls(state);
      }
    },
  };
}
