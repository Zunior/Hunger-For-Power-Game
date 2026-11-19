import * as THREE from 'three';
import { TICKS_PER_SECOND } from '../sim/calendar';
import { REST_TICKS, WALK_SPEED, type Settlement } from '../sim/settlements';
import type { GameState } from '../sim/state';
import { Phase, type Villager } from '../sim/villagers';
import { POINTS_PER_TILE, type World } from '../sim/world/world';
import { WHO, whoIs, type Apart, type Stand } from './apart';
import { villagerBody } from './bodies';
import { wayToDoor } from './doors';
import { createHomes, type Homes } from './homes';
import { createBatch, eased, facingAlong, turnToward } from './figures';
import { FIGURES } from './models';
import { surfaceY } from './space';
import { alongWay, type Along, type TautWay } from './ways';

/** The most villagers drawn at once; anyone beyond that is simply not shown. */
const MAX_SHOWN = 4096;
/**
 * Larger than any coordinate in points, so two of them fit in one number; and what is added
 * to each first, since a spot on the first row of tiles can lie a little before nought.
 */
const PACK = 65536;
const PACK_SHIFT = POINTS_PER_TILE;
/** The most game time one frame may account for, in seconds. */
const MAX_ELAPSED = 0.5;
/** How quickly a villager turns to face the way he goes, and falls into step or out of it, as rates per second. */
const TURN_RATE = 9;
const STEP_RATE = 10;
/** A villager who was last seen longer ago than this many ticks has been indoors since. */
const OUT_OF_SIGHT = 3;
/** At his work he lifts an arm this far, in radians, and lets it fall, this fast. */
const WORK_ARM = 1.5;
const WORK_RATE = 5;
/**
 * Someone who is shoved along faster than the first of these, in tiles a second, moves his
 * legs for it; at the second and over, at a full stride.
 */
const SHOVED = 0.1;
const SHOVED_FULLY = 0.9;
/** How far a villager walks in a second of game time, in tiles: the pace the rules give him. */
const PACE = (WALK_SPEED / POINTS_PER_TILE) * TICKS_PER_SECOND;
/**
 * Whoever comes out of a door that is further from where he is going than the square is has
 * more ground to cover than the rules gave him time for. He does not run for it: he walks
 * at his own pace and is behind where the rules have him, and makes it up while they have
 * him standing at his work. Only where he is further behind than that will mend, by more
 * than `BEHIND` tiles on his way out or `BEHIND_HOMEWARD` once they have turned him for
 * home, does he step out: by `HURRY_BY_TILE` of his pace for every tile over, and never by
 * more than `HURRY` times it.
 */
const HURRY = 1.3;
const HURRY_BY_TILE = 0.15;
const BEHIND = 4;
const BEHIND_HOMEWARD = 0.5;
/**
 * And whoever comes home to such a door is still on his way to it when the rules have him
 * indoors. He walks so as to be in by the time they can send him out again, which is when
 * he has rested: at his own pace where that will do, and faster where it will not, by no
 * more than `HURRY`. If they have sent him out again before he is in, he goes in at his
 * door first and comes straight out again, late; and if they have him well on his way
 * already, he stays in for that round and is seen again when they send him out the next
 * time. So nobody runs to keep up with the rules, and nobody falls further behind them from
 * one round to the next.
 */
const REST = (REST_TICKS / TICKS_PER_SECOND) * PACE;
/** A villager who is this close behind where the rules have him, in tiles, has caught up. */
const CAUGHT_UP = 0.02;
/**
 * Someone who is at least this far behind, in tiles, when the rules turn him onto the last
 * stretch home does not follow them to the square: he turns for his door where that stretch
 * began.
 */
const LAST_TURN = 0.3;
/** Those who are no more are forgotten every so many frames. */
const FORGET_EVERY = 600;

export interface PeopleView {
  group: THREE.Group;
  /** Remembers where everyone stands. Call just before the simulation moves them. */
  capture(state: GameState): void;
  /** Places everyone who is out of doors, `alpha` of the way from the captured position to now. */
  update(state: GameState, alpha: number): void;
  /**
   * Where a villager was last drawn out of doors, in tiles from the corner of the map, and at
   * which tick of the game; null for one who has never been seen outside.
   */
  lastSeen(villagerId: number): Sighting | null;
}

export interface Sighting {
  x: number;
  y: number;
  tick: number;
}

/**
 * A villager's way between a door and the stretch of his walk that, by the rules, begins or
 * ends on the square: see `doors.ts`. It is found once, when he is first seen on that stretch.
 */
interface Journey {
  /** 1 on his way out, -1 on his way home. */
  bound: 1 | -1;
  /** The stretch it was found for, as the rules have it, in points; and how long that is, in tiles. */
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  ruled: number;
  /** Game time, in seconds, at which he set out on that stretch by the rules. */
  since: number;
  /** How far along his way he is, in tiles, and the game time, in seconds, at which he was last moved along it. */
  far: number;
  at: number;
  /** On his way home: how many times his own pace he walks it at. */
  haste: number;
  /**
   * The way he is drawn by, the way he walks it: from the doorstep, or to it. On the way out
   * the turns of his walk after it are added for as long as he is behind. Null where no door
   * can be walked to: then he is drawn as the rules have him.
   */
  way: TautWay | null;
  /**
   * For one on his way out who was still behind when the rules turned him onto the last
   * stretch home: how long his way is to the turn that stretch began at, and where that turn
   * is. He goes no further than that, and makes for his door from there. -1 until then.
   */
  homeAt: number;
  turnX: number;
  turnY: number;
}

/** No stretch of anybody's walk: what a way home is found for that does not begin where a stretch of the rules does. */
const NO_STRETCH = Number.NaN;

/** The tile a spot given in points is on, along one side of the map. */
function tileOf(points: number): number {
  return Math.floor((points + POINTS_PER_TILE / 2) / POINTS_PER_TILE);
}

/**
 * Whether the stretch a villager is walking begins at home, on the square, or ends there: 1
 * for the first of his way out, -1 for the last of his way back, 0 for any other.
 */
function homeStretch(villager: Villager, home: Settlement): 1 | -1 | 0 {
  if (villager.phase === Phase.WalkingBack) return villager.step === 0 ? -1 : 0;
  if (villager.phase !== Phase.WalkingOut) return 0;
  return tileOf(villager.fromX) === home.x && tileOf(villager.fromY) === home.y ? 1 : 0;
}

/** A villager as he was last drawn: where, and how he held himself. */
interface Seen extends Sighting {
  facing: number;
  stride: number;
}

/**
 * All villagers who are outside. They walk to their work and back facing the way they go; at
 * their work they stand, look about them, and lift an arm to it. Nobody walks through anybody:
 * `apart` says where each is drawn. Each comes out of his own house when he sets out and goes
 * in at it when he is back, though by the rules they leave from the square and come home to
 * it: `homes` says whose house is whose.
 * Each is himself: of his own size, in his own clothes, with his own hair or cap (`bodies.ts`).
 */
export function buildPeople(world: World, apart: Apart, homes: Homes = createHomes()): PeopleView {
  const half = world.size / 2;
  const figure = FIGURES.villager();
  const batch = createBatch([figure.clothes, figure.rest], MAX_SHOWN);
  const group = new THREE.Group();
  group.add(...batch.meshes);

  /** Position before the last tick, by villager id, packed as x * PACK + y, each shifted to be above nought. */
  const before = new Map<number, number>();
  const sightings = new Map<number, Seen>();
  /** By villager id: the way between a door and his walk, for whoever is on one. */
  const journeys = new Map<number, Journey>();
  /** Those who came home too late for the round the rules have them on, and are indoors until the next. */
  const waiting = new Set<number>();
  const along: Along = { x: 0, y: 0, aheadX: 0, aheadY: 1 };
  /** Game time, in seconds, of the last frame drawn. */
  let lastTime: number | null = null;
  let frames = 0;
  const stand: Stand = { x: 0, y: 0, pace: 0 };

  /** How much of the stretch he is on a villager has behind him at a spot given in points, from 0 to 1. */
  function doneOf(villager: Villager, x: number, y: number): number {
    const lineX = villager.toX - villager.fromX;
    const lineY = villager.toY - villager.fromY;
    const square = lineX * lineX + lineY * lineY;
    if (square === 0) return 1;
    return Math.max(0, Math.min(1, ((x - villager.fromX) * lineX + (y - villager.fromY) * lineY) / square));
  }

  /** The way between a villager's door and a spot, as he walks it: from the doorstep, or, home, to it. */
  function doorWay(villager: Villager, place: Settlement, bound: 1 | -1, farX: number, farY: number): TautWay | null {
    const way = wayToDoor(world, place, farX, farY, homes.of(villager.id));
    if (!way || bound === 1) return way;
    // Home is the other way round: from the far end to the doorstep.
    const points: number[] = [];
    for (let n = way.points.length - 2; n >= 0; n -= 2) points.push(way.points[n]!, way.points[n + 1]!);
    return { points, length: way.length };
  }

  /** The way between a door and the stretch a villager has just been seen on, which begins or ends at home. */
  function setOut(
    villager: Villager,
    place: Settlement,
    bound: 1 | -1,
    time: number,
    done: number,
  ): Journey {
    const { fromX, fromY, toX, toY } = villager;
    const farX = (bound === 1 ? toX : fromX) / POINTS_PER_TILE + 0.5;
    const farY = (bound === 1 ? toY : fromY) / POINTS_PER_TILE + 0.5;
    const ruled = Math.hypot(toX - fromX, toY - fromY) / POINTS_PER_TILE;
    return {
      bound,
      fromX,
      fromY,
      toX,
      toY,
      ruled,
      since: time - (done * ruled) / PACE,
      // Seen for the first time when he is some way along the stretch already, he has walked that.
      far: done * ruled,
      at: time,
      haste: 1,
      way: doorWay(villager, place, bound, farX, farY),
      homeAt: -1,
      turnX: 0,
      turnY: 0,
    };
  }

  /**
   * How many times his own pace somebody walks home at who has `left` tiles of his way to his
   * door before him: so as to be in by the time the rules can send him out again, which is
   * when they have brought him to the square and he has rested there.
   */
  function hasteHome(villager: Villager, ruledX: number, ruledY: number, left: number): number {
    let spare = 0;
    if (villager.phase === Phase.Resting) spare = (villager.wait / TICKS_PER_SECOND) * PACE;
    else if (villager.phase === Phase.WalkingBack && villager.step === 0) {
      spare = Math.hypot(villager.toX - ruledX, villager.toY - ruledY) / POINTS_PER_TILE + REST;
    }
    return left <= spare ? 1 : Math.min(HURRY, left / Math.max(spare, 1e-3));
  }

  /** The way home from a turn of his walk, for someone who gets there behind the rules: he sets out on it now. */
  function homeFrom(villager: Villager, place: Settlement, x: number, y: number, time: number): Journey {
    return {
      bound: -1,
      fromX: NO_STRETCH,
      fromY: NO_STRETCH,
      toX: NO_STRETCH,
      toY: NO_STRETCH,
      ruled: 0,
      since: time,
      far: 0,
      at: time,
      haste: 1,
      way: doorWay(villager, place, -1, x, y),
      homeAt: -1,
      turnX: 0,
      turnY: 0,
    };
  }

  return {
    group,
    capture(state) {
      before.clear();
      for (const villager of state.villagers) {
        before.set(villager.id, (villager.x + PACK_SHIFT) * PACK + villager.y + PACK_SHIFT);
      }
    },
    update(state, alpha) {
      const time = (state.tick + alpha) / TICKS_PER_SECOND;
      const elapsed = lastTime === null ? 0 : Math.max(0, Math.min(MAX_ELAPSED, time - lastTime));
      lastTime = time;
      const turned = eased(elapsed, TURN_RATE);
      const stepped = eased(elapsed, STEP_RATE);
      homes.update(state);
      batch.clear();
      for (const villager of state.villagers) {
        let journey = journeys.get(villager.id) ?? null;
        const indoors = villager.phase === Phase.Resting;
        if (indoors) {
          // By the rules he is at home. Only one who is still on a way of his own is seen,
          // and not when his village is fought for: then he is out with its defenders.
          waiting.delete(villager.id);
          const late = journey !== null && journey.way !== null;
          if (!late || state.battles.some((battle) => battle.settlement === villager.home)) {
            if (journey) journeys.delete(villager.id);
            continue;
          }
        }
        const place = state.settlements[villager.home]!;
        const packed = before.get(villager.id);
        const fromX = packed === undefined ? villager.x : Math.floor(packed / PACK) - PACK_SHIFT;
        const fromY = packed === undefined ? villager.y : (packed % PACK) - PACK_SHIFT;
        // Where he is by the rules, in points, and which way he goes.
        const ruledX = fromX + (villager.x - fromX) * alpha;
        const ruledY = fromY + (villager.y - fromY) * alpha;
        let wantX = ruledX / POINTS_PER_TILE + 0.5;
        let wantY = ruledY / POINTS_PER_TILE + 0.5;
        let aheadX = villager.x - fromX;
        let aheadY = villager.y - fromY;
        let walking = aheadX !== 0 || aheadY !== 0;

        // The first stretch of his way out and the last of his way back are drawn from a door
        // and to one: the way there is found once, for the stretch.
        const bound = indoors ? 0 : homeStretch(villager, place);
        if (waiting.has(villager.id)) {
          // He stayed in for this round, and comes out when the rules send him out again.
          if (bound !== 1) continue;
          waiting.delete(villager.id);
        }
        /** Whether a way was found for the very stretch the rules have him on, and for going the way he goes on it. */
        const isCurrent = (one: Journey | null): boolean =>
          one !== null &&
          one.bound === bound &&
          one.fromX === villager.fromX &&
          one.fromY === villager.fromY &&
          one.toX === villager.toX &&
          one.toY === villager.toY;
        // Whoever is still walking a way of his own finishes it first: home to his door though
        // the rules have sent him out again, or out and behind though they have turned him
        // for home. What is due then begins where that ends.
        const busy =
          journey !== null && journey.way !== null && !(journey.bound === 1 && bound === 1 && journey.homeAt < 0);
        if (bound !== 0 && !isCurrent(journey) && !busy) {
          journey = setOut(villager, place, bound, time, doneOf(villager, ruledX, ruledY));
          if (bound === -1 && journey.way) journey.haste = hasteHome(villager, ruledX, ruledY, journey.way.length - journey.far);
          journeys.set(villager.id, journey);
        }
        if (journey && journey.way === null) {
          // No door to be had: he is drawn as the rules have him, for as long as the stretch lasts.
          if (bound === 0) journeys.delete(villager.id);
          journey = null;
        }
        if (journey && journey.way) {
          const way = journey.way;
          // How far he has walked since he was last moved along it, at his own pace.
          const walked = Math.max(0, time - journey.at) * PACE;
          journey.at = time;
          if (journey.bound === -1) {
            // Home: at his own pace, and a little faster only where even the time he rests would not do.
            journey.far += walked * journey.haste;
            const far = journey.far;
            if (far >= way.length) {
              // He has gone in. Where he is there before the rules have him home, he waits
              // behind his door for them. Where they have sent him out again meanwhile, he
              // comes straight out, late; and where they have him well on his way already,
              // he stays in for that round.
              if (isCurrent(journey)) continue;
              journeys.delete(villager.id);
              const out = bound === 1 ? setOut(villager, place, 1, time, 0) : null;
              if (!out || !out.way) {
                if (!indoors) waiting.add(villager.id);
                continue;
              }
              // He is on his doorstep still, and is drawn there: nobody sees him gone.
              journeys.set(villager.id, out);
              alongWay(out.way, 0, along);
            } else {
              alongWay(way, far / way.length, along);
            }
            walking = true;
          } else {
            // Out. How far along the way the rules have him: on the first stretch, as far short
            // of its end as he is by the rules; after it, at the end, which goes on with him.
            // He is on the first stretch until the rules set him off on another: also while he
            // stands at its end, at his work.
            const first =
              journey.homeAt < 0 &&
              villager.fromX === journey.fromX &&
              villager.fromY === journey.fromY &&
              villager.toX === journey.toX &&
              villager.toY === journey.toY;
            let should: number;
            if (first) {
              should = way.length - (1 - doneOf(villager, ruledX, ruledY)) * journey.ruled;
            } else if (journey.homeAt >= 0) {
              // He has only to get to the turn his way home begins at.
              should = journey.homeAt;
            } else {
              const { points } = way;
              const cornerX = villager.fromX / POINTS_PER_TILE + 0.5;
              const cornerY = villager.fromY / POINTS_PER_TILE + 0.5;
              const last = points.length - 2;
              if (points[last] !== cornerX || points[last + 1] !== cornerY) {
                // He has turned by the rules: the turn is on the way of whoever follows behind.
                way.length += Math.hypot(cornerX - points[last]!, cornerY - points[last + 1]!);
                points.push(cornerX, cornerY);
              }
              should = way.length + Math.hypot(wantX - cornerX, wantY - cornerY);
              if ((bound === -1 || indoors) && should - journey.far >= LAST_TURN) {
                // The rules have him on the last stretch home, or home, and he is still behind:
                // he goes as far as the turn that stretch began at, and from there to his door.
                journey.homeAt = way.length;
                journey.turnX = cornerX;
                journey.turnY = cornerY;
                should = way.length;
              }
            }
            // He steps out only where he is further behind than his work, or his rest, will
            // mend; and he never gets ahead of where the rules have him.
            const mends = villager.phase === Phase.WalkingOut || villager.phase === Phase.Working ? BEHIND : BEHIND_HOMEWARD;
            const over = Math.max(0, should - journey.far - mends);
            journey.far = Math.min(should, journey.far + walked * Math.min(HURRY, 1 + over * HURRY_BY_TILE));
            const far = journey.far;
            if (journey.homeAt >= 0) {
              alongWay(way, way.length > 0 ? far / way.length : 1, along);
              walking = true;
              // At the turn he makes for his door, and not for the square.
              if (far >= journey.homeAt - 1e-6) {
                const home = homeFrom(villager, place, journey.turnX, journey.turnY, time);
                if (home.way) home.haste = hasteHome(villager, ruledX, ruledY, home.way.length);
                journeys.set(villager.id, home);
              }
            } else if (!first && should - far < CAUGHT_UP) {
              // He is where the rules have him again, and is drawn there from now on.
              journeys.delete(villager.id);
            } else {
              // Not out of his door yet: the door is nearer than the square was.
              if (far < 0) continue;
              if (first) {
                alongWay(way, far / way.length, along);
              } else {
                // The way goes on to where he is by the rules at this moment.
                way.points.push(wantX, wantY);
                alongWay({ points: way.points, length: should }, far / should, along);
                way.points.length -= 2;
              }
              walking = walking || should - far >= CAUGHT_UP;
            }
          }
          if (journeys.has(villager.id)) {
            wantX = along.x;
            wantY = along.y;
            aheadX = along.aheadX;
            aheadY = along.aheadY;
          }
        }

        // He is drawn where he should be unless somebody is in his way.
        const at = apart.place(whoIs(WHO.villager, villager.id), wantX, wantY, stand);
        const tileX = at.x;
        const tileY = at.y;
        // Whoever is shoved along moves his legs for it.
        const shoved = Math.max(0, Math.min(1, (at.pace - SHOVED) / (SHOVED_FULLY - SHOVED)));
        const heading = walking ? facingAlong(aheadX, aheadY) : null;
        let seen = sightings.get(villager.id);
        if (!seen || state.tick - seen.tick > OUT_OF_SIGHT) {
          // He has just come out of doors: he faces the way he sets off, or any way at all.
          const facing = heading ?? villager.id * 2.4;
          if (seen) {
            seen.facing = facing;
            seen.stride = 0;
          } else {
            seen = { x: tileX, y: tileY, tick: state.tick, facing, stride: 0 };
            sightings.set(villager.id, seen);
          }
        }
        seen.x = tileX;
        seen.y = tileY;
        seen.tick = state.tick;
        if (heading !== null) seen.facing = turnToward(seen.facing, heading, turned);
        seen.stride += ((walking ? 1 : 0) - seen.stride) * stepped;

        const working = villager.phase === Phase.Working && !walking;
        const arm = working ? WORK_ARM * (0.5 + 0.5 * Math.sin(time * WORK_RATE + villager.id)) : 0;
        const shown = batch.add(
          tileX - half,
          surfaceY(world, tileX, tileY),
          tileY - half,
          seen.facing,
          Math.max(seen.stride, shoved),
          villager.id * 0.7,
          arm,
          null,
          villagerBody(villager.id),
        );
        if (!shown) break;
      }
      batch.done();
      frames += 1;
      if (frames % FORGET_EVERY === 0 && (journeys.size > 0 || waiting.size > 0)) {
        const alive = new Set(state.villagers.map((villager) => villager.id));
        for (const id of journeys.keys()) if (!alive.has(id)) journeys.delete(id);
        for (const id of waiting) if (!alive.has(id)) waiting.delete(id);
      }
    },
    lastSeen: (villagerId) => sightings.get(villagerId) ?? null,
  };
}
