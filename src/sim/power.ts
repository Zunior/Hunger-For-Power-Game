import { PLAYER, createArmy, removeArmy } from './armies';
import { CAPTAIN_DAYS, freeGround } from './captains';
import { addReport } from './reports';
import { NOBODY, type Settlement } from './settlements';
import type { GameState } from './state';

/**
 * The balance of power: how the people of the island are shared out among its leaders. A
 * leader's power is everyone who lives in his settlements, the soldiers who hold them for him
 * and the soldiers of his armies. Whoever has two thirds of everyone on the island has won it;
 * whoever has no settlement and no soldier is out of it.
 */

/** A leader has won the island with this share of its people: two thirds. */
export const WIN_SHARE = { of: 2, outOf: 3 } as const;

export interface Power {
  /** Everyone on the island: villagers, garrisons and the soldiers of every army. */
  total: number;
  /** How many of them are each leader's, by his owner number. */
  of: Record<number, number>;
  /** Those who are nobody's: the people of free settlements, and armies that follow no leader. */
  free: number;
}

/** How the island's people are shared out among the leaders at this moment. */
export function powerOf(state: GameState): Power {
  const of: Record<number, number> = {};
  for (const leader of state.leaders) of[leader] = 0;
  let total = 0;
  const count = (owner: number, people: number): void => {
    total += people;
    if (owner in of) of[owner]! += people;
  };
  for (const settlement of state.settlements) count(settlement.owner, settlement.population + settlement.garrison);
  for (const army of state.armies) count(army.owner, army.soldiers);
  let led = 0;
  for (const leader of state.leaders) led += of[leader]!;
  return { total, of, free: total - led };
}

/** Whether a leader's share of the island's people is enough to have won it. */
export function hasWon(power: Power, leader: number): boolean {
  const mine = power.of[leader] ?? 0;
  return power.total > 0 && mine * WIN_SHARE.outOf >= power.total * WIN_SHARE.of;
}

/** A leader's share of the island's people, in hundredths, rounded down. */
export function shareOf(power: Power, leader: number): number {
  return power.total > 0 ? Math.floor(((power.of[leader] ?? 0) * 100) / power.total) : 0;
}

/** Whether a leader has an army that takes his orders: one with a captain, however few its soldiers. */
function hasArmy(state: GameState, leader: number): boolean {
  return state.armies.some((army) => army.owner === leader && army.follows < 0);
}

/** Whether any captain of a leader's still has soldiers to lead. */
function hasSoldiers(state: GameState, leader: number): boolean {
  return state.armies.some((army) => army.owner === leader && army.follows < 0 && army.soldiers > 0);
}

/**
 * A leader's settlements that anybody lives in or holds, the one with the most people first.
 * A place everyone has left stays empty, and is nothing to lead from.
 */
function seatsOf(state: GameState, leader: number): Settlement[] {
  return state.settlements
    .filter((settlement) => settlement.owner === leader && settlement.population + settlement.garrison > 0)
    .sort((a, b) => b.population - a.population || a.id - b.id);
}

/**
 * Every tick: who is out of the game, and whether it is decided. A leader with nobody left in
 * any settlement of his and not one soldier in the field is beaten: a captain left alone has
 * nobody to lead and nowhere to raise anybody, and goes with him; the empty places he held
 * are nobody's. The game is decided for the player when he is
 * beaten, or when he or any rival holds two thirds of the island's people. It is decided once;
 * the island lives on.
 */
export function updatePower(state: GameState): void {
  for (const leader of state.leaders) {
    if (state.beaten.includes(leader)) continue;
    if (hasSoldiers(state, leader) || seatsOf(state, leader).length > 0) continue;
    state.beaten.push(leader);
    for (const settlement of state.settlements) if (settlement.owner === leader) settlement.owner = NOBODY;
    for (const army of state.armies.filter((other) => other.owner === leader)) removeArmy(state, army);
    state.messengers = state.messengers.filter((messenger) => messenger.owner !== leader);
    addReport(state, 'beaten', -1, -1, 0, 0, undefined, leader);
  }
  if (state.outcome !== null) return;
  const power = powerOf(state);
  for (const leader of state.leaders) {
    if (state.beaten.includes(leader) || !hasWon(power, leader)) continue;
    state.outcome = { result: leader === PLAYER ? 'won' : 'lost', how: 'power', leader, tick: state.tick };
    return;
  }
  if (state.beaten.includes(PLAYER)) {
    // Whoever is strongest of those who are left has the better of him.
    let strongest = -1;
    for (const leader of state.leaders) {
      if (leader === PLAYER || state.beaten.includes(leader)) continue;
      if (strongest < 0 || power.of[leader]! > power.of[strongest]!) strongest = leader;
    }
    state.outcome = { result: 'lost', how: 'fallen', leader: strongest, tick: state.tick };
  }
}

/**
 * Once a day: a leader who has lost every army, but still holds a settlement, comes forward
 * again in the biggest of them, alone, with food for himself. His army is his to raise there.
 */
export function updateLeadersDaily(state: GameState): void {
  for (const leader of state.leaders) {
    if (state.beaten.includes(leader) || hasArmy(state, leader)) continue;
    const seat = seatsOf(state, leader)[0];
    if (!seat) continue;
    const tile = freeGround(state, seat);
    if (tile === null) continue;
    // The player is the man he was, with the stripes he had.
    const stripes = leader === PLAYER ? state.stripes : 0;
    const army = createArmy(state.world, state.nextArmyId, leader, tile, 0, CAPTAIN_DAYS, null, stripes);
    state.nextArmyId += 1;
    state.armies.push(army);
    addReport(state, 'returned', army.id, seat.id);
  }
}
