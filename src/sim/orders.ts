import { armyTile, carryLimit, halt, isMarching, isSea, orderMove, type Army } from './armies';
import { assault, attackOf, canAttack, defendersOf, engage, militiaOf } from './battles';
import {
  GATHER_TICKS,
  MAKE_TICKS,
  canFetch,
  fetchTicks,
  isMined,
  reachTicks,
  takeLoad,
  updateSources,
} from './crafts';
import { dismiss, issue, wanted } from './kit';
import { HOSTILE_BELOW, loyaltyCost, strain } from './loyalty';
import { shareOf, type Posture } from './posture';
import { addReport } from './reports';
import {
  MUSTER_REACH,
  NOBODY,
  ableAdults,
  countFields,
  storeLimit,
  stripFields,
  tilesFromHouses,
  type Settlement,
} from './settlements';
import type { GameState } from './state';
import { removeVillagers, tilesFromPeople } from './villagers';

/**
 * What an army can be sent to a settlement to do.
 * - gather: take food from the store into the army's packs.
 * - supply: leave food from the packs in the store.
 * - recruit: take able adults into the army as soldiers.
 * - garrison: leave soldiers behind to hold the settlement.
 * - recall: take soldiers of the garrison back into the army.
 * - attack: fight those who defend the settlement, and take it. An attack can also be ordered
 *   on another army; see `giveAttack`.
 * - produce: make the one kind of item the settlement knows how to make, one after another,
 *   for as long as the army stays there: bows, swords, boats or the cannon.
 * Gathering works in the army's own settlements and in free ones that are not hostile, an
 * attack on any that is not the army's own, and the rest only in the army's own.
 */
export const ORDER_KINDS = ['gather', 'supply', 'recruit', 'garrison', 'recall', 'attack', 'produce'] as const;
export type OrderKind = (typeof ORDER_KINDS)[number];

export function isOrderKind(value: unknown): value is OrderKind {
  return (ORDER_KINDS as readonly unknown[]).includes(value);
}

/** An order an army is on its way to carry out, or, for an attack, is carrying out. */
export interface ArmyOrder {
  kind: OrderKind;
  /** Id of the settlement the order is about, or -1 for an attack on an army. */
  settlement: number;
  /** Id of the army to attack, or -1 for an order about a settlement. */
  army: number;
  /** For an attack on an army: the tile the march is heading for, where the enemy last stood. */
  goal: number;
  posture: Posture;
}

/** An army carries out its order once it stands within this many tiles of the settlement's centre. */
const ARRIVAL_REACH = 1;
/** An army falls on another once it stands within this many tiles of it. */
const CONTACT_REACH = 1;
/** An army chasing another looks this often, in ticks, where its enemy has got to. */
const CHASE_TICKS = 5;
/**
 * What a gathering costs a settlement is measured against its store, but never against less
 * than this many days of food for its people: the last scraps of an empty store are a small
 * loss, not the loss of everything.
 */
const LEAN_STORE_DAYS = 10;

/** What carrying out an order would do, worked out without doing it. */
export interface Outcome {
  /**
   * 'ok' when the order can be carried out, 'notYours' when it needs a settlement of the army's
   * owner, 'refused' when a hostile settlement hands over nothing, 'ownAlready' for an attack on
   * the army's own settlement, 'unwilling' when the army has no soldiers or no heart to attack,
   * 'nothingMade' for producing in a settlement that makes nothing, 'spent' for producing
   * where the mine is worked out or the wood is gone, 'held' when a settlement of another
   * leader's is asked for food.
   */
  verdict: 'ok' | 'notYours' | 'refused' | 'held' | 'ownAlready' | 'unwilling' | 'nothingMade' | 'spent';
  /**
   * Food or people that change hands; for an attack, how many stand against it; for
   * producing, how many items the army could still take and the place can still give.
   */
  amount: number;
  /** Loyalty the settlement loses. */
  loyalty: number;
  /** Fields stripped bare. */
  fields: number;
}

/**
 * What an order would do if the army carried it out at this moment. The interface shows this
 * before the player chooses; the order itself does exactly what is foreseen here.
 */
export function foresee(
  state: GameState,
  army: Army,
  settlement: Settlement,
  kind: OrderKind,
  posture: Posture,
): Outcome {
  const outcome: Outcome = { verdict: 'ok', amount: 0, loyalty: 0, fields: 0 };
  const own = settlement.owner === army.owner;
  if (kind === 'attack') {
    // How the fight would go is another question: see `foreseeAssault`.
    if (own) outcome.verdict = 'ownAlready';
    else if (!canAttack(army)) outcome.verdict = 'unwilling';
    else outcome.amount = defendersOf(settlement);
    return outcome;
  }
  if (kind === 'gather') {
    if (!own && settlement.owner !== NOBODY) {
      // The people of another leader keep their store for him.
      outcome.verdict = 'held';
      return outcome;
    }
    if (!own && settlement.loyalty < HOSTILE_BELOW) {
      outcome.verdict = 'refused';
      return outcome;
    }
    // The posture sets the most the army asks for; its packs set the most it can carry away.
    const room = Math.max(0, carryLimit(army) - army.food);
    outcome.amount = Math.min(shareOf(settlement.food, posture), room);
    if (outcome.amount > 0) {
      const outOf = Math.max(settlement.food, (settlement.population + settlement.garrison) * LEAN_STORE_DAYS);
      // The share of the food taken is the share of the fields stripped.
      const fields = countFields(settlement, state.tick);
      outcome.fields = Math.min(fields.standing, Math.ceil((fields.all * outcome.amount) / outOf));
      outcome.loyalty = loyaltyCost(outcome.amount, outOf);
    }
    return outcome;
  }
  if (!own) {
    outcome.verdict = 'notYours';
    return outcome;
  }
  switch (kind) {
    case 'supply':
      outcome.amount = Math.min(shareOf(army.food, posture), Math.max(0, storeLimit(settlement) - settlement.food));
      break;
    case 'recruit': {
      const able = ableAdults(settlement);
      outcome.amount = shareOf(able, posture);
      outcome.loyalty = loyaltyCost(outcome.amount, able);
      break;
    }
    case 'garrison':
      outcome.amount = shareOf(army.soldiers, posture);
      break;
    case 'recall':
      outcome.amount = shareOf(settlement.garrison, posture);
      break;
    case 'produce': {
      // The posture has no say here: the work goes on until everyone has one.
      if (settlement.makes === null) {
        outcome.verdict = 'nothingMade';
        break;
      }
      const want = wanted(army, settlement.makes);
      // The item the army has in hand here is as good as made: its makings are taken up already.
      const order = army.order;
      const inHand = order?.kind === 'produce' && order.settlement === settlement.id && army.making > 0 ? 1 : 0;
      // A mine gives what it holds and no more; a wood gives for as long as it stands.
      const left = isMined(settlement)
        ? inHand + settlement.stock + settlement.ore
        : canFetch(settlement)
          ? want
          : inHand + settlement.stock;
      if (want > 0 && left === 0) outcome.verdict = 'spent';
      else outcome.amount = Math.min(want, left);
      break;
    }
  }
  return outcome;
}

/**
 * Sends an army to a settlement with an order. Returns false, and leaves the army as it was,
 * when the settlement does not exist or cannot be reached on foot.
 */
export function giveOrder(
  state: GameState,
  army: Army,
  kind: OrderKind,
  settlementId: number,
  posture: Posture,
): boolean {
  const settlement = state.settlements[settlementId];
  if (!settlement) return false;
  army.posture = posture;
  if (kind === 'attack' && !canAttack(army)) {
    addReport(state, 'unwilling', army.id, settlement.id);
    return false;
  }
  if (!orderMove(state, army, settlement.x, settlement.y)) {
    addReport(state, 'noWay', army.id, settlement.id);
    return false;
  }
  army.order = { kind, settlement: settlement.id, army: -1, goal: -1, posture };
  // Whatever it was making is left off: a new order begins from nothing.
  army.making = 0;
  army.made = 0;
  army.fetching = 0;
  return true;
}

/**
 * Sends an army after an enemy army, to attack it where it catches it. Returns false, and
 * leaves the army as it was, when there is no such enemy or no way to it on foot.
 */
export function giveAttack(state: GameState, army: Army, targetId: number, posture: Posture): boolean {
  const target = state.armies.find((candidate) => candidate.id === targetId);
  if (!target || target.owner === army.owner) return false;
  army.posture = posture;
  if (!canAttack(army)) {
    addReport(state, 'unwilling', army.id, -1);
    return false;
  }
  const goal = armyTile(state.world, target);
  if (!orderMove(state, army, goal % state.world.size, Math.floor(goal / state.world.size))) {
    addReport(state, 'noWay', army.id, -1);
    return false;
  }
  army.order = { kind: 'attack', settlement: -1, army: target.id, goal, posture };
  return true;
}

function tilesBetween(state: GameState, a: Army, b: Army): number {
  const { world } = state;
  const from = armyTile(world, a);
  const to = armyTile(world, b);
  return Math.max(
    Math.abs((from % world.size) - (to % world.size)),
    Math.abs(Math.floor(from / world.size) - Math.floor(to / world.size)),
  );
}

/**
 * An army ordered to attack another keeps after it: it marches for where the enemy stands,
 * turns when the enemy moves, and falls on him once it is close enough.
 */
function chase(state: GameState, army: Army, order: ArmyOrder): void {
  const target = state.armies.find((candidate) => candidate.id === order.army);
  if (!target || target.owner === army.owner) {
    // The enemy is no more, or is no enemy any longer.
    army.order = null;
    halt(army);
    return;
  }
  if (tilesBetween(state, army, target) <= CONTACT_REACH) {
    if (!engage(state, army, target, order.posture)) {
      army.order = null;
      halt(army);
      addReport(state, 'unwilling', army.id, -1);
    }
    return;
  }
  const goal = armyTile(state.world, target);
  if (order.goal === goal && isMarching(army)) return;
  if (state.tick % CHASE_TICKS !== 0) return;
  // The enemy has moved, or the march was stopped short of him: head for where he stands now.
  if (!orderMove(state, army, goal % state.world.size, Math.floor(goal / state.world.size))) {
    army.order = null;
    halt(army);
    addReport(state, 'noWay', army.id, -1);
    return;
  }
  order.goal = goal;
}

/** Whether an army stands within `reach` tiles of the middle of a settlement. */
function isWithin(state: GameState, army: Army, settlement: Settlement, reach: number): boolean {
  const tile = armyTile(state.world, army);
  const x = tile % state.world.size;
  const y = Math.floor(tile / state.world.size);
  return Math.max(Math.abs(x - settlement.x), Math.abs(y - settlement.y)) <= reach;
}

/**
 * An army sent to attack a settlement does not get as far as the square. Where its people
 * will fight for the place, the fight is where the army, once it is on land, comes up to the
 * first of them who is out at work: everyone comes running, and it is fought there, in their
 * fields. Where nobody is out, or they will not fight, it begins once the army comes up to
 * the first houses, at the edge of the village. The attack stays the army's order for as
 * long as the fight lasts.
 */
function advance(state: GameState, army: Army, order: ArmyOrder): void {
  const settlement = state.settlements[order.settlement];
  if (!settlement) {
    army.order = null;
    return;
  }
  if (attackOf(state, army.id)?.settlement === settlement.id) {
    // Already fighting there. An order given again, to press harder or less hard, does not
    // set the army marching into the village.
    if (isMarching(army)) halt(army);
    return;
  }
  const tile = armyTile(state.world, army);
  // Nobody wades out against boats: whoever is out fishing waits for the army to land.
  const met =
    tilesFromHouses(state.world, settlement, tile) <= MUSTER_REACH ||
    (!isSea(state.world, tile) &&
      militiaOf(settlement) > 0 &&
      tilesFromPeople(state, settlement, tile) <= MUSTER_REACH);
  if (met) {
    const verdict = assault(state, army, settlement, order.posture);
    if (verdict !== 'ok') {
      army.order = null;
      halt(army);
      addReport(state, verdict, army.id, settlement.id);
    }
    return;
  }
  // A march that has ended short of the place has come to nothing.
  if (!isMarching(army)) army.order = null;
}

/**
 * An army ordered to produce stands in the settlement and makes one item after another. Where
 * nothing lies ready to make it from, a party of its soldiers goes for wood or ore first: out
 * to the tree or the mine, a stop there, and home with enough for a few items. Each item is
 * handed to whoever is next as soon as it is done. The work stops when everyone who can carry
 * one has one, when the mine is worked out or the wood is gone, and at once when the army is
 * sent anywhere else.
 */
function work(state: GameState, army: Army, order: ArmyOrder): void {
  const settlement = state.settlements[order.settlement];
  if (!settlement) {
    army.order = null;
    return;
  }
  if (isMarching(army)) return;
  if (!isWithin(state, army, settlement, ARRIVAL_REACH)) {
    // A march that has ended short of the place has come to nothing.
    army.order = null;
    return;
  }
  const outcome = foresee(state, army, settlement, 'produce', order.posture);
  if (outcome.verdict !== 'ok') {
    army.order = null;
    // Where the ore or the wood has run out, the report says how many were made before it did.
    addReport(state, outcome.verdict, army.id, settlement.id, outcome.verdict === 'spent' ? army.made : 0);
    return;
  }
  const item = settlement.makes;
  if (outcome.amount === 0 || item === null) {
    army.order = null;
    addReport(state, 'produced', army.id, settlement.id, army.made);
    return;
  }
  if (army.making === 0) {
    if (army.fetching > 0 || settlement.stock === 0) {
      // A party is out, or has to go: nothing is made until it is back.
      army.fetching += 1;
      // Its stop at the tree or in the mine is over: the tree is down, the ore is out.
      if (army.fetching === reachTicks(settlement) + GATHER_TICKS) takeLoad(state, settlement);
      if (army.fetching >= fetchTicks(settlement)) army.fetching = 0;
      return;
    }
    // The makings of the next item are taken up. Nobody else can use them, and they are lost
    // with the item if the work is left off.
    settlement.stock -= 1;
  }
  army.making += 1;
  if (army.making < MAKE_TICKS[item]) return;
  army.making = 0;
  issue(army, item);
  army.made += 1;
}

/**
 * Carries out the order of every army that has arrived where it was sent, and keeps armies
 * that are out to attack, or at work, at it. Every other order is done with once it has
 * been carried out.
 */
export function updateOrders(state: GameState): void {
  for (const army of state.armies) {
    const order = army.order;
    if (!order || order.kind !== 'produce') {
      // Work that is not being done is not half done: an item left off is begun again, and
      // a party that was out comes back with the army.
      army.making = 0;
      army.made = 0;
      army.fetching = 0;
    }
    if (!order) continue;
    if (order.army >= 0) {
      chase(state, army, order);
      continue;
    }
    if (order.kind === 'attack') {
      advance(state, army, order);
      continue;
    }
    if (order.kind === 'produce') {
      work(state, army, order);
      continue;
    }
    if (isMarching(army)) continue;
    army.order = null;
    const settlement = state.settlements[order.settlement];
    if (settlement && isWithin(state, army, settlement, ARRIVAL_REACH)) carryOut(state, army, settlement, order);
  }
  updateSources(state);
}

function carryOut(state: GameState, army: Army, settlement: Settlement, order: ArmyOrder): void {
  const outcome = foresee(state, army, settlement, order.kind, order.posture);
  if (outcome.verdict !== 'ok') {
    addReport(state, outcome.verdict, army.id, settlement.id);
    return;
  }
  const { amount } = outcome;
  switch (order.kind) {
    case 'gather':
      settlement.food -= amount;
      army.food += amount;
      stripFields(settlement, state.tick, outcome.fields);
      strain(settlement, outcome.loyalty);
      addReport(state, 'gathered', army.id, settlement.id, amount, outcome.fields);
      break;
    case 'supply':
      army.food -= amount;
      settlement.food += amount;
      addReport(state, 'supplied', army.id, settlement.id, amount);
      break;
    case 'recruit':
      removeVillagers(state, settlement, amount);
      army.soldiers += amount;
      strain(settlement, outcome.loyalty);
      addReport(state, 'recruited', army.id, settlement.id, amount);
      break;
    case 'garrison': {
      // Soldiers who stay behind put their own rations into the store they will eat from.
      const rations = Math.floor((army.food * amount) / (army.soldiers + 1));
      army.food -= rations;
      settlement.food += rations;
      // Whoever stays behind keeps what he carries: the army has it no longer.
      dismiss(army, amount);
      settlement.garrison += amount;
      addReport(state, 'garrisoned', army.id, settlement.id, amount);
      break;
    }
    case 'recall':
      settlement.garrison -= amount;
      army.soldiers += amount;
      addReport(state, 'recalled', army.id, settlement.id, amount);
      break;
    case 'attack':
      // An attack is not done in a moment: `advance` hands it to the fighting.
      break;
    case 'produce':
      // Nor is the making of things: see `work`.
      break;
  }
}
