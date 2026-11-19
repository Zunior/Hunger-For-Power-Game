import * as THREE from 'three';
import { TICKS_PER_SECOND } from '../sim/calendar';
import { houseCount, type Settlement } from '../sim/settlements';
import type { GameState } from '../sim/state';
import { POINTS_PER_TILE, type World } from '../sim/world/world';
import { WHO, whoIs, type Apart, type Stand } from './apart';
import { frontOf } from './battles';
import { PLAIN, villagerBody, type Body } from './bodies';
import { createCrowd, cull, moveCrowd, sideOfArmy, sideOfPlace, type Crowd, type Side, type Sides, type Spot } from './crowd';
import { wayToDoor } from './doors';
import { createBatch, facingAlong, type Batch } from './figures';
import { GUARDS_SHOWN, guardBody } from './garrison';
import { createHomes, type Homes } from './homes';
import { ownerColour, spiritColour } from './owners';
import type { Sighting } from './people';
import { CARRIED, FIGURES, IN_USE, TOOLS, pickModel } from './models';
import { surfaceY } from './space';
import { alongWay, type Along, type TautWay } from './ways';

/** The most villagers under arms drawn for one settlement, and the most figures in all. */
const MILITIA_SHOWN = 96;
const MAX_SHOWN = 1024;
/** The most soldiers of garrisons drawn among them. */
const MAX_GUARDS = 256;
/** At this speed, in tiles a second, a figure is at a full stride; nobody strides out further than the second number. */
const FULL_STRIDE = 0.9;
const MOST_STRIDE = 1.3;
/** The most game time one frame may account for, so a long stall does not fling figures about. */
const MAX_ELAPSED = 0.5;
/** A villager seen in the fields within this many ticks of the alarm comes running from there. */
const JUST_SEEN = 40;
/**
 * How fast those who are left go home when the fight is over, and how fast a villager who flees
 * while it still lasts runs there, beaten or in fear, in tiles a second of game time.
 */
const HOMEWARD_SPEED = 2.2;
const FLEEING_SPEED = 2.6;
/** A villager who has come this close to the middle of a house has gone in. */
const DOORSTEP = 0.38;
/** Nobody takes longer than this to get home once the fight is over, in seconds of game time. */
const HOMEWARD_LIMIT = 20;

export interface DefendersView {
  group: THREE.Group;
  /**
   * Shows the defenders of every settlement that is being attacked. Its people come running
   * from the fields and out of their houses to meet the army where it has stopped, fight
   * there, and those who are left go back into their houses when it is over: each out of his
   * own house, and back into it. `fallen` says how
   * many of each settlement's defenders have been killed since the last frame; `raise` is
   * called with the spot of each of them and the colour of their side. `spared` says how many
   * have fled, beaten or in fear: they leave the fight and run home. `lastSeen`
   * says where a villager was last drawn out of doors.
   */
  update(
    state: GameState,
    alpha: number,
    fallen: ReadonlyMap<number, number>,
    spared: ReadonlyMap<number, number>,
    raise: (x: number, y: number, colour: number) => void,
    lastSeen: (villagerId: number) => Sighting | null,
  ): void;
}

/**
 * A villager on his way home: where he is, the house he is making for, and what he wears. `way`
 * is his way to its door, round whatever stands between, and `far` how much of that he has
 * behind him; where no such way was found he makes straight for the house.
 */
interface Walker {
  x: number;
  y: number;
  door: Spot;
  tag: number;
  speed: number;
  way: TautWay | null;
  far: number;
}

/** The defenders of one settlement, out against an attack or on their way home from it. */
interface Band {
  crowd: Crowd;
  /** What the army that attacks is told of them, so that every man of the two sides has his own man. */
  side: Side;
  /** Where each figure came from when the alarm was raised. */
  starts: (Spot | null)[];
  /**
   * Which villager each figure is, by the number he is known by, so that he looks under arms as
   * he did at his work: -1 for a soldier of the garrison.
   */
  who: number[];
  /** Soldiers of the garrison among them, who come first in the crowd, and their colour. */
  guards: number;
  colour: number;
  /** The colour the spirits of its dead rise in. */
  spirit: number;
  /** The middle of every house that is lived in. */
  houses: Spot[];
  /** Where the attackers stand. */
  foe: Spot | null;
  /** Game time at which the fight ended, or -1 while it lasts. */
  over: number;
  /**
   * Villagers going home: while the fight lasts, those who have fled; once
   * it is over, everyone who is left.
   */
  walkers: Walker[];
}

/** The middle of every house of a settlement that is lived in, in tiles from the map's corner. */
function housesOf(world: World, settlement: Settlement): Spot[] {
  return settlement.houseTiles
    .slice(0, houseCount(settlement))
    .map((tile) => ({ x: (tile % world.size) + 0.5, y: Math.floor(tile / world.size) + 0.5 }));
}

export function buildDefenders(world: World, apart: Apart, sides: Sides, homes: Homes = createHomes()): DefendersView {
  const half = world.size / 2;
  const group = new THREE.Group();
  // The villagers under arms, each in his own clothes, and the soldiers of the garrison who
  // stand with them.
  const villager = FIGURES.villager();
  const militia = createBatch([villager.clothes, villager.rest], MAX_SHOWN);
  const soldier = FIGURES.soldier();
  const guardsmen = createBatch([soldier.clothes, soldier.rest], MAX_GUARDS, { tinted: true });
  // What they have in their hands: a soldier his wooden sword, a villager one of the tools
  // of the village, whichever was nearest to hand.
  const swords = createBatch([CARRIED.woodenSword()], MAX_GUARDS);
  const tools = new Map<string, Batch>();
  for (const name of IN_USE.tools) {
    if (!tools.has(name)) tools.set(name, createBatch([TOOLS[name]!()], MAX_SHOWN));
  }
  const held = [swords, ...tools.values()];
  group.add(...militia.meshes, ...guardsmen.meshes, ...held.flatMap((batch) => batch.meshes));

  const bands = new Map<number, Band>();
  const colour = new THREE.Color();
  let lastTime: number | null = null;
  const stand: Stand = { x: 0, y: 0, pace: 0 };
  const guardsman: Body = { ...PLAIN };
  const along: Along = { x: 0, y: 0, aheadX: 0, aheadY: 1 };

  /** The middle of the tile a house stands on. */
  const middleOf = (tile: number): Spot => ({ x: (tile % world.size) + 0.5, y: Math.floor(tile / world.size) + 0.5 });

  /** The house that is a figure's own, as the middle of it: null for a soldier, and for a villager nobody knows by number. */
  function ownHouse(band: Band, tag: number): Spot | null {
    const id = band.who[tag];
    const tile = id !== undefined && id >= 0 ? homes.of(id) : -1;
    return tile >= 0 ? middleOf(tile) : null;
  }

  /** Someone who goes home from a spot to a house: by the way to its door where there is one. */
  function walkerTo(settlement: Settlement, x: number, y: number, door: Spot, tag: number, speed: number): Walker {
    const tile = Math.floor(door.y) * world.size + Math.floor(door.x);
    const out = wayToDoor(world, settlement, x, y, tile);
    let way: TautWay | null = null;
    if (out) {
      // The way is found from the door outward: he walks it the other way.
      const points: number[] = [];
      for (let n = out.points.length - 2; n >= 0; n -= 2) points.push(out.points[n]!, out.points[n + 1]!);
      way = { points, length: out.length };
    }
    return { x, y, door, tag, speed, way, far: 0 };
  }

  /**
   * Where everyone was when the alarm was raised: the soldiers on the square, the villagers in
   * the fields where they were last seen, or else in their houses. And who each of them is.
   */
  function musterFrom(
    state: GameState,
    settlement: Settlement,
    houses: readonly Spot[],
    guards: number,
    lastSeen: (villagerId: number) => Sighting | null,
  ): { starts: (Spot | null)[]; who: number[] } {
    const square = { x: settlement.x + 0.5, y: settlement.y + 0.5 };
    const starts: (Spot | null)[] = new Array<Spot | null>(guards).fill(square);
    const who = new Array<number>(guards).fill(-1);
    let indoors = 0;
    for (const villager of state.villagers) {
      if (villager.home !== settlement.id) continue;
      who.push(villager.id);
      const seen = lastSeen(villager.id);
      if (seen && state.tick - seen.tick <= JUST_SEEN) {
        starts.push({ x: seen.x, y: seen.y });
      } else {
        // He was indoors: he comes out of his own house.
        const own = homes.of(villager.id);
        starts.push(own >= 0 ? middleOf(own) : houses.length > 0 ? houses[indoors % houses.length]! : square);
        indoors += 1;
      }
    }
    return { starts, who };
  }

  /**
   * What a villager under arms is like: the one he is, where that is known, and otherwise
   * somebody of his village who is always the same for the same figure.
   */
  function villagerOf(band: Band, settlement: number, tag: number): Readonly<Body> {
    const id = band.who[tag];
    return villagerBody(id !== undefined && id >= 0 ? id : -(settlement * 256 + tag) - 1);
  }

  /** The house nearest to a spot, or null where nobody has a house. */
  function nearestHouse(houses: readonly Spot[], x: number, y: number): Spot | null {
    let best: Spot | null = null;
    let bestGap = Infinity;
    for (const house of houses) {
      const gap = Math.hypot(house.x - x, house.y - y);
      if (gap < bestGap) {
        best = house;
        bestGap = gap;
      }
    }
    return best;
  }

  /**
   * The fight is over: every villager still standing in a band makes for his own house; and
   * one nobody knows the house of for the nearest that still has room, with the houses shared
   * out evenly. Soldiers get none; they are back on the square.
   */
  function sendHome(band: Band, settlement: Settlement): void {
    const { crowd, houses } = band;
    const villagers = crowd.shown - band.guards;
    const room = houses.length > 0 ? Math.ceil(villagers / houses.length) : 0;
    const taken = new Array<number>(houses.length).fill(0);
    for (let n = band.guards; n < crowd.shown; n++) {
      const x = crowd.drawn[n * 3]!;
      const y = crowd.drawn[n * 3 + 1]!;
      const own = ownHouse(band, crowd.tags[n]!);
      if (own) {
        band.walkers.push(walkerTo(settlement, x, y, own, crowd.tags[n]!, HOMEWARD_SPEED));
        continue;
      }
      let best = -1;
      let bestGap = Infinity;
      houses.forEach((house, index) => {
        const gap = Math.hypot(house.x - x, house.y - y);
        if (taken[index]! < room && gap < bestGap) {
          best = index;
          bestGap = gap;
        }
      });
      // Whoever has no house to go to is simply gone.
      if (best < 0) continue;
      taken[best]! += 1;
      band.walkers.push(walkerTo(settlement, x, y, houses[best]!, crowd.tags[n]!, HOMEWARD_SPEED));
    }
    crowd.shown = 0;
  }

  return {
    group,
    update(state, alpha, fallen, spared, raise, lastSeen) {
      homes.update(state);
      const time = (state.tick + alpha) / TICKS_PER_SECOND;
      const elapsed = lastTime === null ? 0 : Math.max(0, Math.min(MAX_ELAPSED, time - lastTime));
      lastTime = time;
      militia.clear();
      guardsmen.clear();
      for (const batch of held) batch.clear();

      /**
       * Draws one figure, clear of everyone else: who he is, where he should be, a soldier of
       * the garrison in `guard` colour or a villager in his own clothes, which way he faces,
       * how fully he strides, the arm he lifts, and what he is like. A soldier has his wooden
       * sword in that hand, a villager the tool that is his, always the same one. `meets` is
       * the man he fights, whom he goes up to and not round.
       */
      const draw = (
        who: number,
        x: number,
        y: number,
        lift: number,
        guard: number | null,
        tag: number,
        facing: number,
        stride: number,
        arm: number,
        body: Readonly<Body>,
        meets = -1,
      ): void => {
        const at = apart.place(who, x, y, stand, undefined, meets);
        const height = surfaceY(world, at.x, at.y) + lift;
        const own = tag * 0.71;
        if (guard !== null) guardsmen.add(at.x - half, height, at.y - half, facing, stride, own, arm, colour.setHex(guard), body);
        else militia.add(at.x - half, height, at.y - half, facing, stride, own, arm, null, body);
        const inHand = guard !== null ? swords : tools.get(IN_USE.tools[pickModel(IN_USE.tools, tag)]!)!;
        inHand.add(at.x - half, height, at.y - half, facing, stride, own, arm, null, body);
      };
      /**
       * Takes the dead out of a band; the spirit of each rises from where he stood. It is the
       * villagers at the front who fall, not those still running in from the fields.
       */
      const mourn = (band: Band, count: number): void => {
        cull(band.crowd, count, band.foe, band.guards, (x, y) => raise(x, y, band.spirit));
      };
      /** Takes those who have fled out of a band: each of them runs home, to his own house. */
      const retire = (band: Band, settlement: Settlement, count: number): void => {
        cull(band.crowd, count, band.foe, band.guards, (x, y, tag) => {
          const door = ownHouse(band, tag) ?? nearestHouse(band.houses, x, y);
          if (door) band.walkers.push(walkerTo(settlement, x, y, door, tag, FLEEING_SPEED));
        });
      };

      for (const battle of state.battles) {
        if (battle.settlement < 0) continue;
        const settlement = state.settlements[battle.settlement]!;
        const army = state.armies.find((candidate) => candidate.id === battle.attacker);
        if (!army) continue;
        // A soldier of the garrison who was spared has left the line as well.
        const guards = Math.min(Math.max(0, settlement.garrison - battle.sparedSoldiers), GUARDS_SHOWN);
        let band = bands.get(settlement.id);
        if (!band || band.over >= 0) {
          const houses = housesOf(world, settlement);
          const crowd = createCrowd(5000 + settlement.id, GUARDS_SHOWN + MILITIA_SHOWN);
          const place = settlement.id;
          band = {
            crowd,
            // None of them is an archer, and they are never in boats.
            side: { crowd, archersFrom: Infinity, afloat: false, fights: null, who: (tag) => whoIs(WHO.defender, place, tag) },
            ...musterFrom(state, settlement, houses, guards, lastSeen),
            guards,
            colour: ownerColour(settlement.owner),
            spirit: spiritColour(settlement.owner),
            houses,
            foe: null,
            over: -1,
            walkers: [],
          };
          bands.set(settlement.id, band);
          sides.set(sideOfPlace(settlement.id), band.side);
        }
        band.guards = guards;
        const figures = guards + Math.min(battle.militia, MILITIA_SHOWN);
        const front = frontOf(world, settlement, army);
        const foe = { x: army.x / POINTS_PER_TILE + 0.5, y: army.y / POINTS_PER_TILE + 0.5 };
        band.foe = foe;
        const starts = band.starts;
        mourn(band, fallen.get(settlement.id) ?? 0);
        retire(band, settlement, spared.get(settlement.id) ?? 0);
        // The army they fight, where it fights them and is on land: then every man has his own man.
        band.side.fights = sideOfArmy(army.id);
        const enemy = sides.get(band.side.fights);
        const against = enemy && !enemy.afloat && enemy.fights === sideOfPlace(settlement.id) ? enemy : undefined;
        moveCrowd(world, band.crowd, figures, front.x, front.y, time, elapsed, foe, (n) => starts[n] ?? null, { against });
        const { drawn, poses, tags, foes: men } = band.crowd;
        for (let n = 0; n < band.crowd.shown; n++) {
          draw(
            whoIs(WHO.defender, settlement.id, tags[n]!),
            drawn[n * 3]!,
            drawn[n * 3 + 1]!,
            drawn[n * 3 + 2]!,
            n < guards ? band.colour : null,
            tags[n]!,
            poses[n * 3]!,
            poses[n * 3 + 1]!,
            poses[n * 3 + 2]!,
            n < guards ? guardBody(settlement.id, tags[n]!, guardsman) : villagerOf(band, settlement.id, tags[n]!),
            against && men[n]! >= 0 ? against.who(men[n]!) : -1,
          );
        }
      }

      for (const [id, band] of bands) {
        const fighting = state.battles.some((battle) => battle.settlement === id);
        if (!fighting && band.over < 0) {
          // The fight has just ended. Those who were killed in its last moment are counted now,
          // and every villager who is left makes for a house.
          band.over = time;
          band.side.fights = null;
          if (sides.get(sideOfPlace(id)) === band.side) sides.delete(sideOfPlace(id));
          mourn(band, fallen.get(id) ?? 0);
          sendHome(band, state.settlements[id]!);
        }
        const walkers = band.walkers;
        for (let n = walkers.length - 1; n >= 0; n--) {
          const walker = walkers[n]!;
          const gap = Math.hypot(walker.door.x - walker.x, walker.door.y - walker.y);
          const { way } = walker;
          if (way ? walker.far >= way.length : gap <= DOORSTEP) {
            // He has gone in.
            walkers[n] = walkers[walkers.length - 1]!;
            walkers.pop();
            continue;
          }
          let facing: number;
          if (way) {
            // By the way to his door, round whatever stands between, at a run.
            walker.far += walker.speed * elapsed;
            alongWay(way, way.length > 0 ? walker.far / way.length : 1, along);
            walker.x = along.x;
            walker.y = along.y;
            facing = facingAlong(along.aheadX, along.aheadY);
          } else {
            // No way to it was found: he makes straight for it.
            const step = Math.min(walker.speed * elapsed, gap - DOORSTEP * 0.9);
            facing = facingAlong(walker.door.x - walker.x, walker.door.y - walker.y);
            walker.x += ((walker.door.x - walker.x) / gap) * step;
            walker.y += ((walker.door.y - walker.y) / gap) * step;
          }
          draw(
            whoIs(WHO.homeward, id, walker.tag),
            walker.x,
            walker.y,
            0,
            null,
            walker.tag,
            facing,
            Math.min(MOST_STRIDE, walker.speed / FULL_STRIDE),
            0,
            villagerOf(band, id, walker.tag),
          );
        }
        if (band.over >= 0 && (walkers.length === 0 || time - band.over > HOMEWARD_LIMIT)) bands.delete(id);
      }

      militia.done();
      guardsmen.done();
      for (const batch of held) batch.done();
    },
  };
}
