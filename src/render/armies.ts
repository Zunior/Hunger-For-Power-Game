import * as THREE from 'three';
import { armySpeed, speedFor, type Army } from '../sim/armies';
import { TICKS_PER_SECOND } from '../sim/calendar';
import { Posture } from '../sim/posture';
import type { GameState } from '../sim/state';
import { POINTS_PER_TILE, Terrain, type World } from '../sim/world/world';
import { BODY, WHO, whoIs, type Apart, type Stand } from './apart';
import { foesOf } from './battles';
import { PLAIN, hipsAbove, soldierBody, type Body } from './bodies';
import { MUZZLE, createGun, createGunner, moveGun, showGun, type Gun, type Gunner } from './cannon';
import {
  createCrowd,
  crowdRadius,
  cull,
  moveCrowd,
  sideOfArmy,
  sideOfPlace,
  type Crowd,
  type Side,
  type Sides,
  type Spot,
} from './crowd';
import { createBatch, eased, facingAlong, rowing, turnToward } from './figures';
import { housePainting } from './housepaint';
import { ownerColour, spiritColour } from './owners';
import { CAPTAIN_SIZE, CARRIED, FIGURES, SEAT, STEEL_LOOK } from './models';
import { scramble, surfaceY } from './space';
import { createWake, roundedSpot, wayAhead, wayMark, type Wake } from './ways';

/** The most soldiers drawn for one army, and for all armies together. */
const SHOWN_PER_ARMY = 60;
const MAX_SHOWN = 2048;
/** The most captains drawn at once. */
const MAX_CAPTAINS = 96;
/** How quickly a captain turns to face the way he goes, and falls into step or out of it, as rates per second. */
const TURN_RATE = 7;
const STEP_RATE = 8;
/** The most game time one frame may account for, so a long stall does not fling soldiers about. */
const MAX_ELAPSED = 0.5;
/** How tall a soldier is to the point of his helmet, in tiles; his captain is `CAPTAIN_SIZE` times that. */
const TALL = 0.43;
/**
 * Soldiers who were struck down and spared sit out the fight behind their own line: this far
 * behind its last man, this loosely, down on one knee, and they get there at this pace, in
 * tiles a second of game time.
 */
const REAR_GAP = 0.55;
const REAR_SPACING = 0.17;
const KNEEL = 0.13;
const BEATEN_SPEED = 1.2;
const GOLDEN_ANGLE = 2.399963229728653;
/** How many arrows one archer looses in a second of game time, while there is a fight. */
const ARROW_RATE = 0.55;
/**
 * Every arrow is aimed at one of the other side, now this one and now that, and comes down
 * within this many tiles of where he stood when it was loosed (since 2026-11-30, at the
 * player's word; before, all of them fell around the middle of the enemy). Where nobody of
 * the other side is drawn, they fall within the second of its middle.
 */
const ARROW_MISS = 0.08;
const ARROW_ROUND = 0.45;
/** What the choice of whom an arrow is aimed at, and how far it misses him, is stirred with. */
const ARROW_MARK = 0x6172;
const ARROW_WIDE = 0x7769;
/** A cannon fires once in this many ticks of a fight: the rules' own number. */
const CANNON_TICKS = 50;
/** How many of an army's soldiers serve its cannon, while it is on land. */
const GUN_CREW = 2;
/** Nobody of the army stands this near the middle of its cannon: on land, and on the water, where it is on its raft. */
const GUN_ROOM = 0.4;
const RAFT_ROOM = 0.62;
/**
 * The captain gives the word to fire: his arm goes up over this many seconds before the shot,
 * this high, in radians, and comes down in this many after it.
 */
const WORD_BEFORE = 0.8;
const WORD_AFTER = 0.35;
const WORD_ARM = 2.5;
/** Where the rope of the cannon's raft is made fast on the captain's boat: this far aft of its middle, and this high. */
const TOWED_FROM = { aft: 0.25 * CAPTAIN_SIZE, up: 0.12 * CAPTAIN_SIZE } as const;
/** How high above the water whatever is carried over it is put: at its surface. */
const FREEBOARD = 0;
/** How many stretches of its march ahead an army's way is looked at to draw it on a rounder one. */
const NEAR_STRETCHES = 3;
/** How much room a captain takes among his men, and his cannon at its axle and along its trail. */
const CAPTAIN_ROOM = 0.16;
const GUN_BLOCKS = [
  [0.04, 0.22],
  [0.34, 0.12],
] as const;
/**
 * Someone who is shoved along faster than the first of these, in tiles a second, moves his
 * legs for it; at the second and over, at a full stride.
 */
const SHOVED = 0.1;
const SHOVED_FULLY = 0.9;
/**
 * Which of an army's men somebody is, for what he is like: those in its crowd are counted from
 * nought, those sitting out a fight from the first of these, and the men at its cannon from
 * the second.
 */
const RESTERS = 300;
const GUNNERS = 600;

/** What the arrows and the cannon shots of a fight are shown with. */
export interface Shooting {
  arrow(fromX: number, fromY: number, toX: number, toY: number): void;
  blast(fromX: number, fromY: number, toX: number, toY: number): void;
}

export interface ArmiesView {
  group: THREE.Group;
  /** Remembers where every army stands. Call just before the simulation moves them. */
  capture(state: GameState): void;
  /**
   * Places every army `alpha` of the way from the captured position to now. `fallen` says how
   * many soldiers of each army have been killed in a fight since the last frame; `raise` is called
   * with the spot of each of them and the colour of their side. `spared` says how many were
   * struck down and left alive: they leave the line and sit the fight out behind it.
   * Soldiers carry what they have, a bow, a sword of steel, or the wooden sword every
   * soldier begins with, and so does the captain; archers stand and shoot through
   * `shooting`, a cannon is served by two of the soldiers and fires through it, and an army
   * on the water is in its boats, its cannon on a raft behind the captain's.
   */
  update(
    state: GameState,
    alpha: number,
    fallen: ReadonlyMap<number, number>,
    spared: ReadonlyMap<number, number>,
    raise: (x: number, y: number, colour: number) => void,
    shooting: Shooting,
  ): void;
  /** Where an army was drawn in the last frame, in tiles from the corner of the map. */
  spot(id: number): { x: number; y: number } | null;
  /**
   * Puts the top of the head of an army's captain into `into`, as a point of the scene and as
   * of the last frame; where its captain is not with it, that of a soldier in its middle.
   * False when the army was not drawn.
   */
  crown(id: number, into: THREE.Vector3): boolean;
}

/** The soldiers of one army as they are drawn, the colour they wear, and where they last had an enemy. */
interface Band {
  crowd: Crowd;
  /** What whoever fights it is told of it, so that every man of the two sides has his own man. */
  side: Side;
  colour: number;
  /** The colour the spirits of its dead rise in. */
  spirit: number;
  foe: Spot | null;
  /** Where each soldier who was struck down and spared is at this moment. */
  resting: Spot[];
  /** Arrows its archers have still to loose, and how many they have loosed. */
  arrowsDue: number;
  loosed: number;
  /** The tick of the fight at which its cannon was last seen to fire. */
  firedAt: number;
  /** Which way its captain faces, and how fully he strides. */
  facing: number;
  stride: number;
  /** What is remembered of its march, to draw it on a rounder way than it goes by the rules. */
  wake: Wake;
}

export function buildArmies(world: World, apart: Apart, sides: Sides): ArmiesView {
  const half = world.size / 2;
  const group = new THREE.Group();

  const figure = FIGURES.soldier();
  const soldiers = createBatch([figure.clothes, figure.rest], MAX_SHOWN, { tinted: true });
  // The captains: taller than their men, and in a darker shade of their colour.
  const leader = FIGURES.captain();
  const leaders = createBatch([leader.clothes, leader.rest], MAX_CAPTAINS, { tinted: true });
  // What soldiers carry. Each is shown at the spot of the figure it belongs to and is told
  // all that he is: so the sword and the bow move with his arm. Whoever has neither a bow
  // nor a sword of steel has the wooden sword he began with; the captain has one his size.
  const swords = createBatch([CARRIED.sword()], MAX_SHOWN, { material: STEEL_LOOK });
  const wooden = createBatch([CARRIED.woodenSword()], MAX_SHOWN);
  const bows = createBatch([CARRIED.bow()], MAX_SHOWN);
  const leaderSwords = createBatch([CARRIED.sword(CAPTAIN_SIZE)], MAX_CAPTAINS, { material: STEEL_LOOK });
  const leaderWooden = createBatch([CARRIED.woodenSword(CAPTAIN_SIZE)], MAX_CAPTAINS);
  // On the water every man rows a boat of his own, and the captain one a size larger. A boat
  // points the way it goes; whoever is in it sits with his back to the bow.
  const planked = { material: { map: housePainting(), side: THREE.DoubleSide } };
  const hulls = createBatch([CARRIED.boat()], MAX_SHOWN, planked);
  const leaderHulls = createBatch([CARRIED.boat(CAPTAIN_SIZE)], MAX_CAPTAINS, planked);
  const batches = [soldiers, leaders, swords, wooden, bows, leaderSwords, leaderWooden, hulls, leaderHulls];
  for (const batch of batches) group.add(...batch.meshes);

  /** The banner of the captain of each army, made when the army is first seen. */
  const captains = new Map<number, THREE.Group>();
  /** The cannon of each army that has one, made when the army is first seen with it. */
  const guns = new Map<number, Gun>();
  const bands = new Map<number, Band>();
  const before = new Map<number, { x: number; y: number }>();
  const spots = new Map<number, { x: number; y: number }>();
  /** The top of the head of whoever each army is led by, as a point of the scene. */
  const crowns = new Map<number, THREE.Vector3>();
  const colour = new THREE.Color();
  const body: Body = { ...PLAIN };
  /** Game time, in seconds, of the last frame drawn; soldiers move by how much of it has passed. */
  let lastTime: number | null = null;

  function captainFor(army: Army): THREE.Group {
    let captain = captains.get(army.id);
    if (!captain) {
      captain = createCaptain(ownerColour(army.owner));
      captains.set(army.id, captain);
      group.add(captain);
    }
    return captain;
  }

  function bandFor(army: Army): Band {
    let band = bands.get(army.id);
    if (!band) {
      const crowd = createCrowd(army.id, SHOWN_PER_ARMY);
      const id = army.id;
      band = {
        crowd,
        side: { crowd, archersFrom: Infinity, afloat: false, fights: null, who: (tag) => whoIs(WHO.soldier, id, tag) },
        colour: ownerColour(army.owner),
        spirit: spiritColour(army.owner),
        foe: null,
        resting: [],
        arrowsDue: 0,
        loosed: 0,
        firedAt: -1,
        facing: army.id * 2.4,
        stride: 0,
        wake: createWake(),
      };
      bands.set(army.id, band);
      sides.set(sideOfArmy(army.id), band.side);
    }
    return band;
  }

  /** Where someone is drawn once he has been kept apart from the others, and where an army is on its rounder way. */
  const stand: Stand = { x: 0, y: 0, pace: 0 };
  const rounded: Spot = { x: 0, y: 0 };

  return {
    group,
    capture(state) {
      for (const army of state.armies) {
        const spot = before.get(army.id);
        if (spot) {
          spot.x = army.x;
          spot.y = army.y;
        } else {
          before.set(army.id, { x: army.x, y: army.y });
        }
      }
    },
    update(state, alpha, fallen, spared, raise, shooting) {
      for (const batch of batches) batch.clear();
      const isWater = (px: number, py: number): boolean =>
        world.terrain[Math.floor(py) * world.size + Math.floor(px)] === Terrain.Sea;
      /** Whether an army on foot can stand at a spot. */
      const canStand = (px: number, py: number): boolean => armySpeed(world, Math.floor(px), Math.floor(py)) > 0;
      /** Where a figure stands: on the ground, or in his boat on the water. */
      const footing = (px: number, py: number): number =>
        isWater(px, py) ? FREEBOARD : Math.max(0, surfaceY(world, px, py));
      // Soldiers move by game time, so they hurry when the game is sped up and freeze when it
      // is paused.
      const time = (state.tick + alpha) / TICKS_PER_SECOND;
      const elapsed = lastTime === null ? 0 : Math.max(0, Math.min(MAX_ELAPSED, time - lastTime));
      lastTime = time;
      const alive = new Set<number>();
      const foes = foesOf(state);
      // Whom each army fights is said before any of them is moved, so that two that have
      // just met find one another in the very frame the fight begins.
      for (const army of state.armies) {
        const battle = state.battles.find((fight) => fight.attacker === army.id || fight.army === army.id);
        bandFor(army).side.fights = !battle
          ? null
          : battle.attacker !== army.id
            ? sideOfArmy(battle.attacker)
            : battle.settlement >= 0
              ? sideOfPlace(battle.settlement)
              : sideOfArmy(battle.army);
      }
      /** How many soldiers of each army that is being attacked are out of the fight, spared. */
      const sittingOut = new Map<number, number>();
      for (const battle of state.battles) {
        if (battle.army >= 0) sittingOut.set(battle.army, battle.sparedSoldiers);
      }

      /**
       * Takes `count` men out of a band and tells `gone` where each of them stood: out of the
       * crowd first, and when nobody is left there, from its cannon.
       */
      const take = (band: Band, count: number, crew: Gunner[] | null, gone: (fx: number, fy: number) => void): void => {
        const before = band.crowd.shown;
        cull(band.crowd, count, band.foe, 0, gone);
        for (let left = count - (before - band.crowd.shown); left > 0 && crew && crew.length > 0; left--) {
          const man = crew.pop()!;
          gone(man.x, man.y);
        }
      };
      /** Takes the dead out of a band; the spirit of each rises from where he stood. */
      const mourn = (band: Band, count: number, crew: Gunner[] | null): void => {
        take(band, count, crew, (fx, fy) => raise(fx, fy, band.spirit));
      };
      /** Takes those who were struck down and spared out of the line: they go to the rear. */
      const retire = (band: Band, count: number, crew: Gunner[] | null): void => {
        take(band, count, crew, (fx, fy) => band.resting.push({ x: fx, y: fy }));
      };
      /** How high the ground is that a cannon stands on, at a spot of the map. */
      const firm = (px: number, py: number): number => Math.max(0, surfaceY(world, px, py));
      /** How good a spot is for a cannon to stand on in a fight: not at all, among trees, or in the open. */
      const gunGround = (px: number, py: number): number => {
        const tileX = Math.floor(px);
        const tileY = Math.floor(py);
        if (armySpeed(world, tileX, tileY) <= 0) return 0;
        return world.terrain[tileY * world.size + tileX] === Terrain.Forest ? 1 : 2;
      };
      /**
       * Shows one soldier in the colour that is set, as big and as long in the limb as `body`
       * has him, with what he carries: who he is, where he should be, how far off the ground,
       * which way he faces, how fully he strides, a number of his own, and the arm he lifts.
       * On land he is drawn clear of everyone else; with nobody named for `who`, exactly
       * where he should be. `meets` is the man he fights, whom he goes up to and not round.
       */
      const put = (
        who: number | null,
        sx: number,
        sy: number,
        lift: number,
        facing: number,
        stride: number,
        own: number,
        arm: number,
        carries: 'sword' | 'wooden' | 'bow' | null,
        meets = -1,
      ): void => {
        if (isWater(sx, sy)) {
          // On the water he sits in a boat of his own, his back to the way it goes, and rows
          // as hard as he would be striding; what he carries is stowed.
          const effort = Math.min(1, stride);
          const seatX = sx + Math.sin(facing) * SEAT.forward;
          const seatY = sy + Math.cos(facing) * SEAT.forward;
          const rows = rowing(time, own, effort);
          // His hips are on the thwart, however long his legs are.
          const seat = -SEAT.down - hipsAbove(body);
          if (!soldiers.add(seatX - half, seat, seatY - half, facing + Math.PI, 0, own, rows, colour, body)) return;
          hulls.add(sx - half, 0, sy - half, facing, 0, own, effort);
          return;
        }
        let atX = sx;
        let atY = sy;
        let strides = stride;
        if (who !== null) {
          const at = apart.place(who, sx, sy, stand, BODY, meets);
          atX = at.x;
          atY = at.y;
          // Whoever is shoved along moves his legs for it.
          strides = Math.max(stride, Math.min(1, (at.pace - SHOVED) / (SHOVED_FULLY - SHOVED)));
        }
        const height = footing(atX, atY) + lift;
        if (!soldiers.add(atX - half, height, atY - half, facing, strides, own, arm, colour, body)) return;
        if (carries === null) return;
        const held = carries === 'sword' ? swords : carries === 'bow' ? bows : wooden;
        held.add(atX - half, height, atY - half, facing, strides, own, arm, null, body);
      };

      for (const army of state.armies) {
        alive.add(army.id);
        const was = before.get(army.id) ?? army;
        const band = bandFor(army);
        // Where it is by the rules, and where it is drawn: on a rounder way than it goes by
        // them, round its corners in a curve and straight through a zigzag.
        const ruledX = (was.x + (army.x - was.x) * alpha) / POINTS_PER_TILE + 0.5;
        const ruledY = (was.y + (army.y - was.y) * alpha) / POINTS_PER_TILE + 0.5;
        const { wake } = band;
        const mark = wayMark(army);
        if (wake.mark !== mark) {
          wake.mark = mark;
          wake.way = wayAhead(world, army, speedFor(world, army), NEAR_STRETCHES);
        }
        roundedSpot(wake, ruledX, ruledY, wake.way.ends, elapsed, rounded);
        // Never onto ground of another kind than it stands on by the rules.
        const wet = isWater(ruledX, ruledY);
        const fits =
          isWater(rounded.x, rounded.y) === wet && (wet || !canStand(ruledX, ruledY) || canStand(rounded.x, rounded.y));
        const x = fits ? rounded.x : ruledX;
        const y = fits ? rounded.y : ruledY;
        const afloat = isWater(x, y);
        const ground = footing(x, y);
        spots.set(army.id, { x, y });

        const captain = captainFor(army);
        captain.position.set(x - half, ground, y - half);
        // Soldiers who were left behind at the water have no captain with them.
        captain.visible = army.follows < 0;

        const foe = foes.get(army.id) ?? null;
        if (foe) band.foe = foe;
        // The captain himself: he faces the enemy in a fight, and otherwise the way he goes.
        const marching = army.x !== was.x || army.y !== was.y;
        const turned = eased(elapsed, TURN_RATE);
        if (foe) band.facing = turnToward(band.facing, facingAlong(foe.x - x, foe.y - y), turned);
        else if (marching) band.facing = turnToward(band.facing, facingAlong(army.x - was.x, army.y - was.y), turned);
        // On land this is how fully he strides, on the water how hard he rows.
        band.stride += ((marching ? 1 : 0) - band.stride) * eased(elapsed, STEP_RATE);

        // The cannon goes with the captain. It is fired by the rules' clock: a round is
        // loaded from the moment the last was fired, or the fight began.
        const battle = state.battles.find((fight) => fight.attacker === army.id || fight.army === army.id);
        const silent = battle !== undefined && battle.attacker === army.id && battle.posture === Posture.Passive;
        let gun = guns.get(army.id) ?? null;
        if (gun && !(army.kit.cannon && captain.visible)) {
          group.remove(gun.cannon.group);
          guns.delete(army.id);
          gun = null;
        } else if (!gun && army.kit.cannon && captain.visible) {
          gun = createGun(x, y, band.facing, crowdRadius(band.crowd.shown));
          guns.set(army.id, gun);
          group.add(gun.cannon.group);
        }
        const loading =
          gun && battle && foe && !silent ? ((battle.ticks % CANNON_TICKS) + alpha) / TICKS_PER_SECOND : null;
        if (gun) {
          moveGun(gun, {
            time,
            elapsed,
            leadX: x,
            leadY: y,
            room: crowdRadius(band.crowd.shown),
            foe,
            ground: gunGround,
            afloat: isWater(gun.x, gun.y),
            loading,
            round: CANNON_TICKS / TICKS_PER_SECOND,
          });
          showGun(gun, time, half, half, firm);
          if (!gun.afloat) {
            // On land everyone gives way to it, and to the two who serve it.
            for (const [back, room] of GUN_BLOCKS) {
              apart.block(gun.x - Math.sin(gun.facing) * back, gun.y - Math.cos(gun.facing) * back, room);
            }
            for (const man of gun.crew) apart.block(man.x, man.y, BODY);
          }
          if (gun.afloat && afloat) {
            // The rope from its raft to the stern of the captain's boat, in the gun's own measure.
            const sternX = x - Math.sin(band.facing) * TOWED_FROM.aft - gun.x;
            const sternY = y - Math.cos(band.facing) * TOWED_FROM.aft - gun.y;
            const aheadX = Math.sin(gun.facing);
            const aheadY = Math.cos(gun.facing);
            gun.cannon.tow(
              sternX * aheadY - sternY * aheadX,
              TOWED_FROM.up - gun.cannon.group.position.y,
              sternX * aheadX + sternY * aheadY,
            );
          } else {
            gun.cannon.tow();
          }
        }

        // The top of the head of whoever leads it: of a soldier in its middle, until its captain is found.
        let crown = crowns.get(army.id);
        if (!crown) {
          crown = new THREE.Vector3();
          crowns.set(army.id, crown);
        }
        crown.set(x - half, ground + TALL, y - half);
        if (captain.visible) {
          colour.setHex(band.colour).multiplyScalar(0.82);
          const own = army.id * 1.7;
          if (afloat) {
            const seatX = x + Math.sin(band.facing) * SEAT.forward * CAPTAIN_SIZE;
            const seatY = y + Math.cos(band.facing) * SEAT.forward * CAPTAIN_SIZE;
            const rows = rowing(time, own, band.stride);
            crown.set(seatX - half, (TALL - SEAT.down) * CAPTAIN_SIZE, seatY - half);
            leaders.add(seatX - half, -SEAT.down * CAPTAIN_SIZE, seatY - half, band.facing + Math.PI, 0, own, rows, colour);
            leaderHulls.add(x - half, 0, y - half, band.facing, 0, own, band.stride);
          } else {
            // He gives the word to fire: his arm goes up as the round is ready, and comes down with the shot.
            let word = 0;
            if (loading !== null && battle) {
              const until = CANNON_TICKS / TICKS_PER_SECOND - loading;
              if (until < WORD_BEFORE) word = 1 - until / WORD_BEFORE;
              else if (loading < WORD_AFTER && battle.ticks >= CANNON_TICKS) word = 1 - loading / WORD_AFTER;
            }
            // He is among his men, and they keep clear of him as of each other.
            const at = apart.place(whoIs(WHO.captain, army.id), x, y, stand, CAPTAIN_ROOM);
            const under = footing(at.x, at.y);
            captain.position.set(at.x - half, under, at.y - half);
            crown.set(at.x - half, under + TALL * CAPTAIN_SIZE, at.y - half);
            leaders.add(at.x - half, under, at.y - half, band.facing, band.stride, own, word * WORD_ARM, colour);
            // His sword goes up with the word: of steel once he has been given one.
            const sword = army.kit.sword ? leaderSwords : leaderWooden;
            sword.add(at.x - half, under, at.y - half, band.facing, band.stride, own, word * WORD_ARM);
          }
        }
        const crew = gun ? gun.crew : null;
        mourn(band, fallen.get(army.id) ?? 0, crew);
        retire(band, spared.get(army.id) ?? 0, crew);
        // Whoever sat out a fight that is over, or broken off, stands up and falls in again.
        const out = Math.min(sittingOut.get(army.id) ?? 0, army.soldiers);
        const back = band.resting.splice(out);
        const shownBefore = band.crowd.shown;
        const fighting = army.soldiers - out;
        if (gun && crew) {
          // Two of the soldiers serve the cannon while it is on land. Whoever leaves it runs
          // back to the others from where he stood at it; whoever goes to it leaves the
          // crowd from where he stood there, the last of it first.
          const wanted = gun.afloat ? 0 : Math.min(GUN_CREW, fighting);
          while (crew.length > wanted) {
            const man = crew.pop()!;
            back.push({ x: man.x, y: man.y });
          }
          while (crew.length < wanted) {
            const from = shownBefore - 1 - crew.length;
            if (from >= 0) crew.push(createGunner(band.crowd.drawn[from * 3]!, band.crowd.drawn[from * 3 + 1]!, band.crowd.poses[from * 3]!));
            else crew.push(createGunner(x, y, band.facing));
          }
        }
        const rejoin = back.length > 0 ? (n: number): Spot | null => back[n - shownBefore] ?? null : null;
        // Of the figures shown, as many carry a bow or a sword as of the soldiers themselves.
        const inCrowd = fighting - (crew ? crew.length : 0);
        const toShow = Math.min(inCrowd, SHOWN_PER_ARMY);
        const share = (count: number): number => (fighting > 0 ? Math.round((count * toShow) / fighting) : 0);
        const archers = Math.min(toShow, share(army.kit.bows));
        const swordsmen = Math.min(toShow - archers, share(army.kit.swords));
        // Whom it fights, and whether the two can come to grips: both on land, and each the
        // other's enemy. Then every man has his own man of the other side.
        const { side } = band;
        side.archersFrom = toShow - archers;
        side.afloat = afloat;
        const enemy = side.fights ? sides.get(side.fights) : undefined;
        const against =
          foe && enemy && !afloat && !enemy.afloat && enemy.fights === sideOfArmy(army.id) ? enemy : undefined;
        const inLine = moveCrowd(world, band.crowd, inCrowd, x, y, time, elapsed, foe, rejoin, {
          afloat,
          against,
          archersFrom: toShow - archers,
          // Nobody stands where the cannon is.
          clear: gun
            ? {
                x: gun.x - Math.sin(gun.facing) * 0.06,
                y: gun.y - Math.cos(gun.facing) * 0.06,
                radius: gun.afloat ? RAFT_ROOM : GUN_ROOM,
              }
            : undefined,
        });
        const { drawn, poses, tags, foes: men } = band.crowd;
        colour.setHex(band.colour);
        // The men at the cannon are soldiers like the rest, with their hands free for it.
        crew?.forEach((man, n) => {
          soldierBody(army.id, GUNNERS + n, body);
          put(null, man.x, man.y, 0, man.facing, man.stride, army.id * 3.1 + n * 2.3, man.arm, null);
        });
        for (let n = 0; n < inLine; n++) {
          // Swordsmen are the first in the crowd, archers the last: those stand behind. Whoever
          // is between them has the wooden sword he began with.
          const carries = n < swordsmen ? 'sword' : n >= inLine - archers ? 'bow' : 'wooden';
          soldierBody(army.id, tags[n]!, body);
          put(
            whoIs(WHO.soldier, army.id, tags[n]!),
            drawn[n * 3]!,
            drawn[n * 3 + 1]!,
            drawn[n * 3 + 2]!,
            poses[n * 3]!,
            poses[n * 3 + 1]!,
            tags[n]! * 0.71,
            poses[n * 3 + 2]!,
            carries,
            against && men[n]! >= 0 ? against.who(men[n]!) : -1,
          );
        }

        // While there is a fight the archers keep shooting, each in his own time, and each
        // arrow at one of the other side.
        if (foe && archers > 0 && inLine >= archers) {
          band.arrowsDue += elapsed * archers * ARROW_RATE * band.crowd.heat;
          const marks = enemy && enemy.crowd.shown > 0 ? enemy.crowd : null;
          while (band.arrowsDue >= 1) {
            band.arrowsDue -= 1;
            band.loosed += 1;
            const who = inLine - archers + ((band.loosed * 7) % archers);
            let toX = foe.x + Math.sin(band.loosed * 2.3) * ARROW_ROUND;
            let toY = foe.y + Math.cos(band.loosed * 1.7) * ARROW_ROUND;
            if (marks) {
              const mark = scramble(army.id, band.loosed, ARROW_MARK) % marks.shown;
              const wide = scramble(army.id, band.loosed, ARROW_WIDE);
              const off = ((wide & 0xffff) / 0xffff) * ARROW_MISS;
              const way = ((wide >>> 16) / 0xffff) * Math.PI * 2;
              toX = marks.drawn[mark * 3]! + Math.sin(way) * off;
              toY = marks.drawn[mark * 3 + 1]! + Math.cos(way) * off;
            }
            shooting.arrow(drawn[who * 3]!, drawn[who * 3 + 1]!, toX, toY);
          }
        } else {
          band.arrowsDue = 0;
        }

        // The cannon fires when the rules say it has: once in so many ticks of the fight.
        if (battle && foe && army.kit.cannon && band.firedAt !== battle.ticks) {
          if (!silent && battle.ticks > 0 && battle.ticks % CANNON_TICKS === 0) {
            band.firedAt = battle.ticks;
            if (gun) {
              gun.firedAt = time;
              shooting.blast(
                gun.x + Math.sin(gun.facing) * MUZZLE.forward,
                gun.y + Math.cos(gun.facing) * MUZZLE.forward,
                foe.x,
                foe.y,
              );
            } else {
              const reach = Math.hypot(foe.x - x, foe.y - y) || 1;
              shooting.blast(x + ((foe.x - x) / reach) * 0.45, y + ((foe.y - y) / reach) * 0.45, foe.x, foe.y);
            }
          }
        }
        if (!battle) band.firedAt = -1;

        // Those sitting out gather behind the line, on the side away from the enemy.
        const reach = crowdRadius(inLine) + REAR_GAP;
        const rearX = x - band.crowd.towardX * reach;
        const rearY = y - band.crowd.towardY * reach;
        // A fight that is looked at for the first time when it is well under way: those who
        // were spared before are found where they would be sitting by now.
        while (band.resting.length < out) band.resting.push({ x: rearX, y: rearY });
        colour.multiplyScalar(0.82);
        band.resting.forEach((rester, n) => {
          const spread = REAR_SPACING * Math.sqrt(n + 0.5);
          let wantX = rearX + Math.cos(n * GOLDEN_ANGLE) * spread;
          let wantY = rearY + Math.sin(n * GOLDEN_ANGLE) * spread;
          if (armySpeed(world, Math.floor(wantX), Math.floor(wantY)) <= 0) {
            // No ground to sit on behind the line: they stay among their own.
            wantX = x;
            wantY = y;
          }
          const gap = Math.hypot(wantX - rester.x, wantY - rester.y);
          // He walks to the rear, and there goes down on one knee, his face to the fight.
          const onHisWay = gap > 0.02;
          const facing = onHisWay
            ? facingAlong(wantX - rester.x, wantY - rester.y)
            : facingAlong(band.crowd.towardX, band.crowd.towardY);
          if (gap > 0.001) {
            const step = Math.min(gap, BEATEN_SPEED * elapsed);
            rester.x += ((wantX - rester.x) / gap) * step;
            rester.y += ((wantY - rester.y) / gap) * step;
          }
          soldierBody(army.id, RESTERS + n, body);
          put(whoIs(WHO.beaten, army.id, n), rester.x, rester.y, onHisWay ? 0 : -KNEEL, facing, onHisWay ? 1 : 0, n * 1.3, 0, null);
        });
      }

      for (const [id, captain] of captains) {
        if (alive.has(id)) continue;
        // An army that is gone was wiped out or laid down its arms. Whoever fell in its last
        // moment is still to be mourned.
        const band = bands.get(id);
        const gun = guns.get(id);
        if (band) mourn(band, fallen.get(id) ?? 0, gun ? gun.crew : null);
        if (gun) {
          group.remove(gun.cannon.group);
          guns.delete(id);
        }
        group.remove(captain);
        captains.delete(id);
        bands.delete(id);
        sides.delete(sideOfArmy(id));
        before.delete(id);
        spots.delete(id);
        crowns.delete(id);
      }
      for (const batch of batches) batch.done();
    },
    spot(id) {
      return spots.get(id) ?? null;
    },
    crown(id, into) {
      const crown = crowns.get(id);
      if (!crown) return false;
      into.copy(crown);
      return true;
    },
  };
}

/**
 * What marks a captain out: the banner that is carried beside him, in his leader's colour. He
 * himself is drawn with the other captains, a taller figure in a darker shade of it.
 */
function createCaptain(ownerColour: number): THREE.Group {
  const captain = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x5c4630, roughness: 1, flatShading: true });
  const flag = new THREE.MeshStandardMaterial({ color: ownerColour, roughness: 1, flatShading: true });

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.1, 5), wood);
  pole.position.set(0.2, 0.55, 0);
  const banner = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.02), flag);
  banner.position.set(0.2 + 0.17, 0.98, 0);
  captain.add(pole, banner);
  return captain;
}
