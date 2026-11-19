import {
  armyTile,
  boatSpeed,
  isMarching,
  marchTicks,
  marchTo,
  stride,
  type Army,
  type Marcher,
  type SpeedOf,
} from './armies';
import type { Command } from './commands';
import { addReport } from './reports';
import type { GameState } from './state';
import { paceOf } from './weather';
import type { World } from './world/world';

/**
 * Somebody running across the map with an order. A leader's own army has his orders at once;
 * every other captain of his gets them from a messenger, who sets out from the leader's army
 * and hands the order over when he gets there. So an order to a captain far away takes effect
 * later than the same order to one close by, and the ground between them counts. A messenger
 * has a boat of his own: water does not stop him, it only slows him. Rain and snow slow him
 * as they slow an army.
 */
export interface Messenger extends Marcher {
  id: number;
  owner: number;
  /** Id of the army the order is for. */
  to: number;
  /** The order he carries, as it was given. */
  command: Command;
  /** The tick he set out in. */
  sent: number;
  /** The tile he is making for: where the army stood when he last looked. */
  goal: number;
}

/** A messenger covers ground this many times as fast as an army does. */
export const MESSENGER_HASTE = 3;
/** He hands the order over once he stands within this many tiles of the army. */
const HAIL_REACH = 1;
/** He looks this often, in ticks, where the army has got to. */
const LOOK_TICKS = 5;

/** How fast a messenger's ground is crossed before his haste: on foot, or by boat over water. */
function wayOf(world: World): SpeedOf {
  return (x, y) => boatSpeed(world, x, y);
}

/** The army a leader is with in person, if he has one. */
export function leadArmy(state: GameState, owner: number): Army | null {
  return state.armies.find((army) => army.owner === owner && army.lead) ?? null;
}

/** The order on its way to an army that will arrive last, if any is on its way. */
export function messengerFor(state: GameState, armyId: number): Messenger | null {
  for (let index = state.messengers.length - 1; index >= 0; index--) {
    const messenger = state.messengers[index]!;
    if (messenger.to === armyId) return messenger;
  }
  return null;
}

function tilesApart(world: World, a: Pick<Marcher, 'x' | 'y'>, b: Pick<Marcher, 'x' | 'y'>): number {
  const from = armyTile(world, a);
  const to = armyTile(world, b);
  return Math.max(
    Math.abs((from % world.size) - (to % world.size)),
    Math.abs(Math.floor(from / world.size) - Math.floor(to / world.size)),
  );
}

/**
 * About how long a messenger would take from one army to another as they stand now, and as
 * the weather is now, in ticks. Null when there is no way between them on foot.
 */
export function messengerTicks(state: GameState, from: Army, to: Army): number | null {
  const { world } = state;
  if (tilesApart(world, from, to) <= HAIL_REACH) return 0;
  // He does not go the last step: the order is handed over as soon as he is within hail.
  const ticks = marchTicks(world, armyTile(world, from), armyTile(world, to), HAIL_REACH, wayOf(world));
  return ticks === null ? null : Math.ceil((ticks * 100) / (MESSENGER_HASTE * paceOf(state)));
}

/**
 * Sends a messenger from one army to another with an order. Returns false, and reports the
 * order as undelivered, when there is no way between them on foot.
 */
export function sendMessenger(state: GameState, from: Army, to: Army, command: Command): boolean {
  const { world } = state;
  const goal = armyTile(world, to);
  const messenger: Messenger = {
    id: state.nextMessengerId,
    owner: from.owner,
    to: to.id,
    command: { ...command },
    sent: state.tick,
    goal,
    x: from.x,
    y: from.y,
    route: [],
    fromX: from.x,
    fromY: from.y,
    toX: from.x,
    toY: from.y,
    length: 0,
    done: 0,
  };
  if (!marchTo(world, messenger, goal, wayOf(world))) {
    addReport(state, 'undelivered', to.id, -1);
    return false;
  }
  state.nextMessengerId += 1;
  state.messengers.push(messenger);
  addReport(state, 'dispatched', to.id, -1, messengerTicks(state, from, to) ?? 0);
  return true;
}

function drop(state: GameState, messenger: Messenger): void {
  const index = state.messengers.indexOf(messenger);
  if (index >= 0) state.messengers.splice(index, 1);
}

/**
 * A tick of every messenger: each runs on toward the army his order is for, turns when it has
 * moved, and hands the order over when he reaches it; `deliver` is then called with the army
 * and the order. A messenger whose army is gone, or has gone over to another leader, gives up.
 */
export function updateMessengers(state: GameState, deliver: (army: Army, command: Command) => void): void {
  const { world } = state;
  // Messengers arrive and are gone while this runs, so it goes through a copy of the list.
  for (const messenger of [...state.messengers]) {
    const army = state.armies.find((candidate) => candidate.id === messenger.to);
    if (!army || army.owner !== messenger.owner) {
      drop(state, messenger);
      continue;
    }
    if (tilesApart(world, messenger, army) > HAIL_REACH) {
      const stands = armyTile(world, army);
      const looks = (state.tick + messenger.id) % LOOK_TICKS === 0;
      if (!isMarching(messenger) || (stands !== messenger.goal && looks)) {
        // The army is not where he was told it stood: he makes for where it stands now.
        if (!marchTo(world, messenger, stands, wayOf(world))) {
          drop(state, messenger);
          addReport(state, 'undelivered', army.id, -1);
          continue;
        }
        messenger.goal = stands;
      }
      stride(world, messenger, MESSENGER_HASTE, wayOf(world), paceOf(state), state.tick);
      if (tilesApart(world, messenger, army) > HAIL_REACH) continue;
    }
    drop(state, messenger);
    addReport(state, 'delivered', army.id, -1, state.tick - messenger.sent);
    deliver(army, messenger.command);
  }
}
