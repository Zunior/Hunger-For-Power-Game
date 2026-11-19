import { addReport } from './reports';
import { INDEPENDENT_LOYALTY, NOBODY, type Settlement } from './settlements';
import type { GameState } from './state';

/**
 * Loyalty runs from 0 to 100. In a settlement that has a lord it says how its people stand
 * toward him, whoever he is; in an independent one, how they stand toward the player's armies
 * as they pass.
 */
export const MAX_LOYALTY = 100;
/**
 * Below this a settlement is hostile: an independent one hands over nothing, and soldiers left
 * to hold an owned one start slipping away. It keeps its lord all the same.
 */
export const HOSTILE_BELOW = 20;

/** Loyalty regained on a day with enough to eat, and lost on a day people went hungry. */
const DAILY_RECOVERY = 1;
const HUNGER_COST = 5;
/** In a hostile settlement one soldier of the garrison in this many deserts each day. */
const DESERTION_SHARE = 5;

/** What taking a quarter, a half and all of something costs in loyalty. */
const QUARTER_COST = 3;
const HALF_COST = 10;
const ALL_COST = 30;

const MOODS: readonly (readonly [number, string])[] = [
  [HOSTILE_BELOW, 'hostile'],
  [40, 'resentful'],
  [60, 'wary'],
  [80, 'content'],
];

/** A word for a loyalty: hostile, resentful, wary, content or loyal. */
export function moodOf(loyalty: number): string {
  for (const [below, name] of MOODS) if (loyalty < below) return name;
  return 'loyal';
}

/**
 * The loyalty it costs to take `taken` out of `outOf`, whether food from a store or adults from
 * a village. The cost rises faster than the share: a quarter is forgiven in days, everything is
 * remembered for a month.
 */
export function loyaltyCost(taken: number, outOf: number): number {
  if (taken <= 0 || outOf <= 0) return 0;
  const hundredths = Math.min(100, Math.floor((taken * 100) / outOf));
  if (hundredths <= 25) return Math.ceil((hundredths * QUARTER_COST) / 25);
  if (hundredths <= 50) return QUARTER_COST + Math.ceil(((hundredths - 25) * (HALF_COST - QUARTER_COST)) / 25);
  return HALF_COST + Math.ceil(((hundredths - 50) * (ALL_COST - HALF_COST)) / 50);
}

export function strain(settlement: Settlement, cost: number): void {
  settlement.loyalty = Math.max(0, settlement.loyalty - cost);
}

/**
 * The daily turn of a settlement's loyalty. A hostile settlement wears down the soldiers holding
 * it. Otherwise a day with enough to eat mends a little and a hungry day costs a lot.
 *
 * However little its people love him, a place does not throw off its lord: it is his until an
 * army takes it from him, and for no other reason. What having no loyalty left costs him is
 * the soldiers he leaves there, and the people's arms when it is attacked.
 */
export function updateLoyaltyDaily(state: GameState, settlement: Settlement, hungry: boolean): void {
  if (settlement.owner !== NOBODY && settlement.loyalty < HOSTILE_BELOW && settlement.garrison > 0) {
    const gone = Math.max(1, Math.ceil(settlement.garrison / DESERTION_SHARE));
    settlement.garrison -= gone;
    addReport(state, 'deserted', -1, settlement.id, gone);
  }
  if (hungry) {
    strain(settlement, HUNGER_COST);
    return;
  }
  // People forgive an army that has gone; they only come to love a lord of their own.
  const settlesAt = settlement.owner === NOBODY ? INDEPENDENT_LOYALTY : MAX_LOYALTY;
  if (settlement.loyalty < settlesAt) settlement.loyalty += DAILY_RECOVERY;
}
