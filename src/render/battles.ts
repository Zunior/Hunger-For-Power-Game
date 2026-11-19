import * as THREE from 'three';
import { armySpeed, type Army } from '../sim/armies';
import { standingAgainst } from '../sim/battles';
import { TICKS_PER_SECOND } from '../sim/calendar';
import type { ReportKind } from '../sim/reports';
import type { Settlement } from '../sim/settlements';
import type { GameState } from '../sim/state';
import { POINTS_PER_TILE, type World } from '../sim/world/world';
import type { Spot } from './crowd';
import { surfaceY } from './space';

/** The most fights marked at once. */
const MAX_MARKS = 8;
const MARK_COLOUR = 0xe2452f;
const MARK_LIFT = 0.12;
/** The people of a village meet an attacker this many tiles in front of him, where there is room. */
const FRONT_GAPS = [1.7, 1.3, 0.9, 0.5] as const;

function spotOfArmy(army: Army): Spot {
  return { x: army.x / POINTS_PER_TILE + 0.5, y: army.y / POINTS_PER_TILE + 0.5 };
}

/**
 * Where the defenders of a settlement stand to meet an army that has come against it: a little
 * in front of the army, on the side of the village. The rules know only that the two sides are
 * fighting; this is where the fight is drawn.
 */
export function frontOf(world: World, settlement: Settlement, army: Army): Spot {
  const from = spotOfArmy(army);
  const toX = settlement.x + 0.5;
  const toY = settlement.y + 0.5;
  const gap = Math.hypot(toX - from.x, toY - from.y);
  // An army already on the square has the defenders all around it.
  if (gap < 0.3) return from;
  for (const reach of FRONT_GAPS) {
    const step = Math.min(reach, gap);
    const x = from.x + ((toX - from.x) / gap) * step;
    const y = from.y + ((toY - from.y) / gap) * step;
    if (armySpeed(world, Math.floor(x), Math.floor(y)) > 0) return { x, y };
  }
  return from;
}

/** Where each army in a fight has its enemy, in tiles from the corner of the map. */
export function foesOf(state: GameState): Map<number, Spot> {
  const foes = new Map<number, Spot>();
  const find = (id: number): Army | undefined => state.armies.find((candidate) => candidate.id === id);
  for (const battle of state.battles) {
    const attacker = find(battle.attacker);
    if (!attacker) continue;
    if (battle.settlement >= 0) {
      foes.set(battle.attacker, frontOf(state.world, state.settlements[battle.settlement]!, attacker));
      continue;
    }
    const target = find(battle.army);
    if (!target) continue;
    foes.set(battle.attacker, spotOfArmy(target));
    foes.set(battle.army, spotOfArmy(attacker));
  }
  return foes;
}

export interface BattlesView {
  group: THREE.Group;
  /** Marks every fight with a ring on the ground around the two sides, beating while the game runs. */
  update(state: GameState, alpha: number): void;
}

export function buildBattles(world: World): BattlesView {
  const half = world.size / 2;
  const group = new THREE.Group();
  const shape = new THREE.RingGeometry(0.88, 1, 48).rotateX(-Math.PI / 2);
  const marks: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[] = [];
  for (let n = 0; n < MAX_MARKS; n++) {
    const mark = new THREE.Mesh(
      shape,
      new THREE.MeshBasicMaterial({ color: MARK_COLOUR, transparent: true, depthTest: false }),
    );
    mark.renderOrder = 3;
    mark.visible = false;
    marks.push(mark);
    group.add(mark);
  }

  return {
    group,
    update(state, alpha) {
      // Game time, so the beat quickens with the game's speed and stops when it is paused.
      const time = (state.tick + alpha) / TICKS_PER_SECOND;
      const foes = foesOf(state);
      marks.forEach((mark, index) => {
        const battle = state.battles[index];
        const attacker = battle ? state.armies.find((army) => army.id === battle.attacker) : undefined;
        const to = battle ? foes.get(battle.attacker) : undefined;
        if (!battle || !attacker || !to) {
          mark.visible = false;
          return;
        }
        const from = spotOfArmy(attacker);
        const defenders = standingAgainst(state, battle);
        const x = (from.x + to.x) / 2;
        const y = (from.y + to.y) / 2;
        const beat = Math.sin(time * 5 + battle.id);
        mark.visible = true;
        mark.position.set(x - half, Math.max(0, surfaceY(world, x, y)) + MARK_LIFT, y - half);
        // Wide enough to take in both crowds, however far apart they stand.
        const spread = Math.hypot(to.x - from.x, to.y - from.y) / 2;
        mark.scale.setScalar((0.7 + spread + 0.1 * Math.sqrt(attacker.soldiers + defenders)) * (1 + 0.05 * beat));
        mark.material.opacity = 0.5 + 0.2 * beat;
      });
    },
  };
}

/**
 * Who has been struck down since the last look. The dead: how many of each army, and of the
 * defenders of each settlement. And those who only leave the fight: how many of each army that
 * was attacked were struck down and left alive, and how many of the people of each settlement
 * fled, beaten or in fear.
 */
export interface Fallen {
  armies: ReadonlyMap<number, number>;
  settlements: ReadonlyMap<number, number>;
  sparedArmies: ReadonlyMap<number, number>;
  sparedSettlements: ReadonlyMap<number, number>;
}

export interface FightWatch {
  /** Call once a frame, before anything is drawn. */
  update(state: GameState): Fallen;
}

/** The reports a fight can end with; each tells how many had been killed on both sides by then. */
const ENDINGS: ReadonlySet<ReportKind> = new Set<ReportKind>([
  'captured',
  'repulsed',
  'surrendered',
  'destroyed',
  'brokeOff',
]);

interface Seen {
  attacker: number;
  army: number;
  settlement: number;
  lost: number;
  fallen: number;
  spared: number;
}

/**
 * Keeps count of the dead of every fight from frame to frame, so that each of them can be shown
 * falling, and of those who were spared, so that each can be shown leaving the fight. A fight
 * is gone from the game in the very tick it is decided; those who were killed in that last tick
 * are found in the report it ended with.
 */
export function createFightWatch(): FightWatch {
  const seen = new Map<number, Seen>();
  const armies = new Map<number, number>();
  const settlements = new Map<number, number>();
  const sparedArmies = new Map<number, number>();
  const sparedSettlements = new Map<number, number>();
  let heard = -1;

  function count(into: Map<number, number>, id: number, howMany: number): void {
    if (id >= 0 && howMany > 0) into.set(id, (into.get(id) ?? 0) + howMany);
  }

  return {
    update(state) {
      armies.clear();
      settlements.clear();
      sparedArmies.clear();
      sparedSettlements.clear();
      // A game that is joined in the middle of a fight does not show its earlier dead again.
      const first = heard < 0;
      for (const battle of state.battles) {
        let known = seen.get(battle.id);
        if (!known) {
          known = {
            attacker: battle.attacker,
            army: battle.army,
            settlement: battle.settlement,
            lost: first ? battle.attackersLost : 0,
            fallen: first ? battle.defendersLost : 0,
            spared: first ? battle.spared : 0,
          };
          seen.set(battle.id, known);
        }
        const atSettlement = known.settlement >= 0;
        const attacked = atSettlement ? known.settlement : known.army;
        count(armies, known.attacker, battle.attackersLost - known.lost);
        count(atSettlement ? settlements : armies, attacked, battle.defendersLost - known.fallen);
        count(atSettlement ? sparedSettlements : sparedArmies, attacked, battle.spared - known.spared);
        known.lost = battle.attackersLost;
        known.fallen = battle.defendersLost;
        known.spared = battle.spared;
      }
      for (const [id, known] of seen) {
        if (state.battles.some((battle) => battle.id === id)) continue;
        seen.delete(id);
        for (let index = state.reports.length - 1; index >= 0; index--) {
          const report = state.reports[index]!;
          if (report.id < heard) break;
          if (!ENDINGS.has(report.kind) || report.army !== known.attacker || report.settlement !== known.settlement) continue;
          count(armies, known.attacker, report.lost - known.lost);
          count(known.settlement >= 0 ? settlements : armies, known.settlement >= 0 ? known.settlement : known.army, report.fallen - known.fallen);
          break;
        }
      }
      heard = state.nextReportId;
      return { armies, settlements, sparedArmies, sparedSettlements };
    },
  };
}
