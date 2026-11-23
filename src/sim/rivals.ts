import { PLAYER, armyTile, hasGotAway, isMarching, landOf, marchTicks, speedFor, type Army } from './armies';
import { attackOf, canAttack, foreseeAssault, foreseeClash, type Battle, type Forecast } from './battles';
import { TICKS_PER_DAY } from './calendar';
import type { Command } from './commands';
import { messengerFor } from './messengers';
import { foresee, type OrderKind } from './orders';
import { Posture } from './posture';
import { NOBODY, capacity, type Settlement } from './settlements';
import type { GameState } from './state';

/**
 * The rival leaders. Each is led by the computer, and gives his armies the very commands the
 * player gives his: they go through `step` like the player's, and reach a captain by messenger
 * like his. What a rival wants is a short list, in this order: not to be beaten, to stay fed,
 * to have soldiers, and to take the nearest place he can take. He takes his time over it:
 * after every place he takes he spends some days making it his own before he goes for the
 * next.
 *
 * Water does not stop him for good. Where there is a place that is not his on land he cannot
 * march to, an army of his with nothing better to do makes boats in a settlement of his that
 * builds them, one for its captain and one for every soldier, and then goes wherever the
 * nearest place worth taking is, by land or by sea.
 */

/** Each army of a rival is thought about once in this many ticks. */
export const THINK_TICKS = 20;
/** How far an army sees other armies, in tiles. */
const SIGHT = 7;
/** It lets an army it was after go once that is this many tiles away. */
const LOST_SIGHT = 11;
/**
 * With food for fewer days than this, and the days it takes to get to where food is, it goes
 * for food before anything else.
 */
const LOW_DAYS = 8;
/** No settlement is further off than this many days of marching: beyond it nobody asks where food is. */
const FAR_DAYS = 14;
/** About how many ticks an army takes over a tile, rough ground and smooth together. */
const TILE_TICKS = 15;
/** With nothing better to do it fills its packs up to this many days. */
const FULL_DAYS = 30;
/** A captain with fewer soldiers than this raises more before he does anything else. */
const BAND = 8;
/** No army of a rival grows beyond this. */
const MOST_SOLDIERS = 60;
/**
 * A leader raises no more soldiers once he has this many and one more for every so many
 * villagers of his: an army has to be fed by somebody.
 */
const SOLDIERS_FREE = 20;
const VILLAGERS_PER_SOLDIER = 3;
/**
 * After a leader has taken a place, none of his armies sets out for another for this many
 * days, unless the game was asked for with another number: see `GameState.rest`.
 */
export const REST_DAYS = 10;
/** The most of its soldiers, in hundredths, that an army will give for a settlement or to beat an army. */
const MAX_LOSS = 30;
/** How many of the nearest settlements an army weighs when it looks for one to take. */
const NEAREST = 5;
/** A soldier it would lose counts like this many ticks of marching when it chooses between places. */
const LOSS_TICKS = 150;
/** A place that could only be taken by killing everyone in it counts as this many ticks further off. */
const SLAUGHTER_TICKS = 1500;
/**
 * And so does a place that has a lord: a rival takes the free settlements around him before he
 * goes to war with another leader over one.
 */
const WAR_TICKS = 3000;
/**
 * It takes food or people only where that leaves the settlement at least this loyal: from
 * here up its people still take up arms for their lord.
 */
const KEEP_LOYAL = 40;
/**
 * Food is taken only where that leaves the settlement this many days of it. People are taken
 * only where at least this many stay, and the place stays three quarters full: what a rival
 * recruits is what his villages grow, so he does not bleed them.
 */
const KEEP_DAYS = 20;
const KEEP_PEOPLE = 10;
const KEEP_FULL = { of: 3, outOf: 4 } as const;
/**
 * An army starving this badly takes food from its leader's people even where they can ill
 * spare it, as long as that leaves them a week's food and does not turn them hostile. An
 * army too big for the land loses soldiers before its villages lose their people.
 */
const STARVING_DAYS = 2;
const STARVING_LOYAL = 25;
const STARVING_KEEP_DAYS = 8;
/** It sets to making weapons only with food for this many days. */
const WORK_DAYS = 12;
/** An army counts as standing in a settlement within this many tiles of its square. */
const AT_HOME = 2;

const MILDEST_FIRST = [Posture.Passive, Posture.Neutral, Posture.Aggressive] as const;

/** A settlement to give an order at, and the posture to give it with. */
interface Choice {
  place: Settlement;
  posture: Posture;
}

/** Where to fetch food, and about how many days the march there takes. */
interface Larder extends Choice {
  days: number;
}

/** The commands the rival leaders give in this tick. */
export function rivalCommands(state: GameState): Command[] {
  const commands: Command[] = [];
  for (const leader of state.leaders) {
    if (leader === PLAYER || state.beaten.includes(leader)) continue;
    commands.push(...leaderCommands(state, leader));
  }
  return commands;
}

/**
 * The commands one leader would give in this tick if the computer led him. Each of his armies
 * is thought about in its own tick, and not at all while an order is on its way to it.
 */
export function leaderCommands(state: GameState, leader: number): Command[] {
  const commands: Command[] = [];
  for (const army of state.armies) {
    if (army.owner !== leader || army.follows >= 0) continue;
    if ((state.tick + army.id * 7) % THINK_TICKS !== 0) continue;
    if (messengerFor(state, army.id)) continue;
    const command = decide(state, army);
    if (command) commands.push(command);
  }
  return commands;
}

/**
 * Whether an army can take to the water whole: its captain has a boat and so has every soldier.
 * With boats for some only, it would leave the others on the shore.
 */
function canCross(army: Army): boolean {
  return army.kit.boat && army.kit.boats >= army.soldiers;
}

/**
 * Whether boats would get an army anywhere it cannot march to: a settlement that is not its
 * leader's, with somebody in it, on another piece of land than the one the army stands on.
 */
function hasShoreToWin(state: GameState, army: Army): boolean {
  const land = landOf(state.world);
  const here = land[armyTile(state.world, army)]!;
  return state.settlements.some(
    (place) =>
      place.owner !== army.owner && place.population + place.garrison > 0 && land[squareOf(state, place)] !== here,
  );
}

/** Whether an army can get to a settlement's square: over land, or anywhere if all of it has boats. */
function canReach(state: GameState, army: Army, settlement: Settlement): boolean {
  if (canCross(army)) return true;
  const land = landOf(state.world);
  const here = land[armyTile(state.world, army)]!;
  return here !== 0 && here === land[squareOf(state, settlement)];
}

function tilesApart(state: GameState, a: number, b: number): number {
  const { size } = state.world;
  return Math.max(Math.abs((a % size) - (b % size)), Math.abs(Math.floor(a / size) - Math.floor(b / size)));
}

function squareOf(state: GameState, settlement: Settlement): number {
  return settlement.y * state.world.size + settlement.x;
}

function daysOf(army: Army): number {
  return Math.floor(army.food / (army.soldiers + 1));
}

/** The settlements of an army's leader that it can get to, the nearest to the army first. */
function ownPlaces(state: GameState, army: Army): Settlement[] {
  const here = armyTile(state.world, army);
  return state.settlements
    .filter((settlement) => settlement.owner === army.owner && canReach(state, army, settlement))
    .sort(
      (a, b) => tilesApart(state, here, squareOf(state, a)) - tilesApart(state, here, squareOf(state, b)) || a.id - b.id,
    );
}

/** Where an army's march ends, or where it stands. */
function boundFor(state: GameState, army: Army): number {
  if (army.route.length > 0) return army.route[army.route.length - 1]!;
  if (!isMarching(army)) return armyTile(state.world, army);
  return armyTile(state.world, { x: army.toX, y: army.toY });
}

/** A plain march to a tile, unless the army is on its way there, or stands there, with nothing else to do. */
function walkTo(state: GameState, army: Army, tile: number): Command | null {
  if (army.order === null && tilesApart(state, boundFor(state, army), tile) <= 1) return null;
  const { size } = state.world;
  return { type: 'move', army: army.id, x: tile % size, y: Math.floor(tile / size) };
}

/** An order at a settlement, unless the army has that very order already. */
function orderAt(army: Army, kind: OrderKind, choice: Choice): Command | null {
  const order = army.order;
  if (order && order.kind === kind && order.settlement === choice.place.id && order.posture === choice.posture) {
    return null;
  }
  return { type: 'order', army: army.id, order: kind, settlement: choice.place.id, posture: choice.posture };
}

/** Whether an attack is worth making as it is foretold: it is won, and at a price the army will pay. */
function isWorthIt(forecast: Forecast, army: Army): boolean {
  return forecast.end !== 'repulsed' && forecast.lost * 100 <= army.soldiers * MAX_LOSS;
}

/** Back to the nearest settlement of its leader, letting go of whatever it was about. */
function goHome(state: GameState, army: Army): Command | null {
  const home = ownPlaces(state, army)[0];
  const here = armyTile(state.world, army);
  if (!home) return army.order === null ? null : walkTo(state, army, here);
  if (army.order === null && !isMarching(army) && tilesApart(state, here, squareOf(state, home)) <= AT_HOME) return null;
  return walkTo(state, army, squareOf(state, home));
}

/** The nearest settlement of the army's leader that is out of an enemy's sight, if there is one. */
function refugeFrom(state: GameState, army: Army, foe: Army): Settlement | null {
  const foeTile = armyTile(state.world, foe);
  return ownPlaces(state, army).find((place) => tilesApart(state, foeTile, squareOf(state, place)) > SIGHT) ?? null;
}

/** Straight away from an army, as far as it can see. */
function runFrom(state: GameState, army: Army, foe: Army): Command | null {
  const { world } = state;
  const { size } = world;
  const here = armyTile(world, army);
  const foeTile = armyTile(world, foe);
  const dx = Math.sign((here % size) - (foeTile % size));
  const dy = Math.sign(Math.floor(here / size) - Math.floor(foeTile / size));
  const x = Math.max(0, Math.min(size - 1, (here % size) + (dx === 0 && dy === 0 ? 1 : dx) * SIGHT));
  const y = Math.max(0, Math.min(size - 1, Math.floor(here / size) + dy * SIGHT));
  return walkTo(state, army, y * size + x);
}

/** The mildest way of fighting an attack that still wins it, or null when none does. */
function mildestWinning(state: GameState, army: Army, battle: Battle): Posture | null {
  const settlement = state.settlements[battle.settlement];
  const target = state.armies.find((other) => other.id === battle.army);
  for (const posture of MILDEST_FIRST) {
    const forecast = settlement
      ? foreseeAssault(state, army, settlement, posture)
      : target
        ? foreseeClash(state, army, target, posture)
        : null;
    if (forecast && forecast.end !== 'repulsed') return posture;
  }
  return null;
}

/**
 * Where to fetch food: the settlement of the army's leader that gives the most, over what the
 * army eats on its way there, without leaving its people short or turning them against him.
 * An army that is starving is less careful.
 */
function foodAt(state: GameState, army: Army): Larder | null {
  const starving = daysOf(army) < STARVING_DAYS;
  const here = armyTile(state.world, army);
  let best: (Larder & { gain: number }) | null = null;
  for (const place of ownPlaces(state, army)) {
    const days = Math.ceil((tilesApart(state, here, squareOf(state, place)) * TILE_TICKS) / TICKS_PER_DAY);
    for (const posture of [Posture.Neutral, Posture.Passive] as const) {
      const outcome = foresee(state, army, place, 'gather', posture);
      const gain = outcome.amount - (army.soldiers + 1) * days;
      if (outcome.verdict !== 'ok' || gain <= 0) continue;
      const mouths = place.population + place.garrison;
      const loyal = place.loyalty - outcome.loyalty;
      const left = place.food - outcome.amount;
      const spares = loyal >= KEEP_LOYAL && left >= mouths * KEEP_DAYS;
      const mustDo = starving && loyal >= STARVING_LOYAL && left >= mouths * STARVING_KEEP_DAYS;
      if (!spares && !mustDo) continue;
      if (!best || gain > best.gain) best = { place, posture, days, gain };
    }
  }
  return best;
}

/** Where to raise soldiers: a settlement of the army's leader that can spare them and will not resent it. */
function soldiersAt(state: GameState, army: Army): Choice | null {
  if (army.soldiers >= MOST_SOLDIERS) return null;
  // Not more than his people can feed.
  let soldiers = 0;
  let villagers = 0;
  for (const other of state.armies) if (other.owner === army.owner) soldiers += other.soldiers;
  for (const place of state.settlements) if (place.owner === army.owner) villagers += place.population;
  if (soldiers >= SOLDIERS_FREE + Math.floor(villagers / VILLAGERS_PER_SOLDIER)) return null;
  let best: (Choice & { amount: number }) | null = null;
  for (const place of ownPlaces(state, army)) {
    for (const posture of [Posture.Neutral, Posture.Passive] as const) {
      const outcome = foresee(state, army, place, 'recruit', posture);
      if (outcome.verdict !== 'ok' || outcome.amount < 2) continue;
      if (place.loyalty - outcome.loyalty < KEEP_LOYAL) continue;
      // A captain with hardly anybody has to begin somewhere; otherwise only a full village gives.
      const full = army.soldiers < BAND ? 0 : Math.ceil((capacity(place) * KEEP_FULL.of) / KEEP_FULL.outOf);
      if (place.population - outcome.amount < Math.max(KEEP_PEOPLE, full)) continue;
      if (!best || outcome.amount > best.amount) best = { place, posture, amount: outcome.amount };
    }
  }
  return best;
}

/**
 * Whether an army of another leader's has come where this army's leader will not have it:
 * within sight of a settlement of his, or fighting his people or his soldiers.
 */
function isIntruder(state: GameState, army: Army, foe: Army): boolean {
  const foeTile = armyTile(state.world, foe);
  const near = state.settlements.some(
    (place) => place.owner === army.owner && tilesApart(state, foeTile, squareOf(state, place)) <= SIGHT,
  );
  if (near) return true;
  return state.battles.some(
    (battle) =>
      battle.attacker === foe.id &&
      (state.settlements[battle.settlement]?.owner === army.owner ||
        state.armies.find((other) => other.id === battle.army)?.owner === army.owner),
  );
}

/**
 * Where to make things: the nearest settlement of the army's leader that makes a weapon the
 * army lacks. Failing that, where there is a shore to win, the nearest that builds boats, for
 * as long as not everyone in the army has one.
 */
function weaponsAt(state: GameState, army: Army): Choice | null {
  if (daysOf(army) < WORK_DAYS) return null;
  const places = ownPlaces(state, army);
  const lacks = (place: Settlement): boolean => {
    const outcome = foresee(state, army, place, 'produce', Posture.Neutral);
    return outcome.verdict === 'ok' && outcome.amount > 0;
  };
  const armoury = places.find((place) => place.makes !== null && place.makes !== 'boats' && lacks(place));
  if (armoury) return { place: armoury, posture: Posture.Neutral };
  // Boats are for whoever has somewhere to go in them.
  if (!hasShoreToWin(state, army)) return null;
  const yard = places.find((place) => place.makes === 'boats' && lacks(place));
  return yard ? { place: yard, posture: Posture.Neutral } : null;
}

/**
 * The settlement to take next: of the nearest few that are not the leader's own, the one that
 * can be taken at the least cost in marching and in soldiers, with the mildest way of fighting
 * that wins it. Places under the eyes of an army that would beat this one are left alone.
 * Null when the army can take none of them.
 */
function pickTarget(state: GameState, army: Army, threats: readonly Army[]): (Choice & { ticks: number }) | null {
  if (!canAttack(army)) return null;
  const { world } = state;
  const here = armyTile(world, army);
  const speedOf = speedFor(world, army);
  // What another army of the same leader is already out to take is left to it.
  const spoken = new Set<number>();
  for (const other of state.armies) {
    if (other.owner !== army.owner || other.id === army.id) continue;
    if (other.order?.kind === 'attack' && other.order.settlement >= 0) spoken.add(other.order.settlement);
  }
  const watched = (place: Settlement): boolean =>
    threats.some((foe) => tilesApart(state, armyTile(world, foe), squareOf(state, place)) <= SIGHT);
  const places = state.settlements
    .filter((place) => place.owner !== army.owner && place.population + place.garrison > 0)
    .filter((place) => !spoken.has(place.id) && !watched(place) && canReach(state, army, place))
    .sort(
      (a, b) => tilesApart(state, here, squareOf(state, a)) - tilesApart(state, here, squareOf(state, b)) || a.id - b.id,
    )
    .slice(0, NEAREST);
  let best: (Choice & { ticks: number; cost: number }) | null = null;
  for (const place of places) {
    const ticks = marchTicks(world, here, squareOf(state, place), 0, speedOf);
    if (ticks === null) continue;
    for (const posture of MILDEST_FIRST) {
      const forecast = foreseeAssault(state, army, place, posture);
      if (!isWorthIt(forecast, army)) continue;
      const cost =
        ticks +
        forecast.lost * LOSS_TICKS +
        (forecast.alive === 0 ? SLAUGHTER_TICKS : 0) +
        (place.owner === NOBODY ? 0 : WAR_TICKS);
      if (!best || cost < best.cost) best = { place, posture, ticks, cost };
      break;
    }
  }
  return best;
}

/** What an army of a rival does next, as a command, or null when it should go on as it is. */
function decide(state: GameState, army: Army): Command | null {
  const { world } = state;
  const here = armyTile(world, army);

  // Set upon by an army it cannot beat off: it gets away, home if it can.
  for (const battle of state.battles) {
    if (battle.army !== army.id) continue;
    const foe = state.armies.find((other) => other.id === battle.attacker);
    if (!foe || foreseeClash(state, foe, army, battle.posture).end === 'repulsed') continue;
    const refuge = refugeFrom(state, army, foe);
    return refuge ? walkTo(state, army, squareOf(state, refuge)) : runFrom(state, army, foe);
  }

  // In an attack of its own: the mildest way that still wins it. If none does, it lets go.
  const fight = attackOf(state, army.id);
  if (fight) {
    const way = mildestWinning(state, army, fight);
    if (way === null) return goHome(state, army) ?? walkTo(state, army, here);
    return way === army.order?.posture ? null : { type: 'posture', army: army.id, posture: way };
  }

  // Hunger comes before caution: an army that does not eat is no army for long. It sets out
  // for food while what it carries still lasts the way there.
  const days = daysOf(army);
  const fetching = army.order?.kind === 'gather' && isMarching(army);
  // Once it is on its way to food it does not think again about where to fetch it.
  if (days < LOW_DAYS + FAR_DAYS && !fetching) {
    const food = foodAt(state, army);
    if (food && days < LOW_DAYS + food.days) return orderAt(army, 'gather', food);
  }

  // Armies that would beat this one if they fell on it. From one close by it withdraws to a
  // settlement of its leader's, where there is one out of that army's sight.
  const threats = state.armies.filter(
    (other) =>
      other.owner !== army.owner &&
      canAttack(other) &&
      foreseeClash(state, other, army, Posture.Neutral).end !== 'repulsed',
  );
  const byDistance = (a: Army, b: Army): number =>
    tilesApart(state, here, armyTile(world, a)) - tilesApart(state, here, armyTile(world, b)) || a.id - b.id;
  for (const foe of [...threats].sort(byDistance)) {
    if (tilesApart(state, here, armyTile(world, foe)) > SIGHT) break;
    const refuge = refugeFrom(state, army, foe);
    const away = refuge && walkTo(state, army, squareOf(state, refuge));
    if (away) return away;
  }

  const order = army.order;
  if (order && order.army >= 0) {
    // Already after an army: on with it while that army is in reach and can still be beaten.
    const quarry = state.armies.find((other) => other.id === order.army);
    // One that has just been beaten back and has got away is let go.
    const close =
      quarry !== undefined && !hasGotAway(state, quarry) && tilesApart(state, here, armyTile(world, quarry)) <= LOST_SIGHT;
    if (close && isWorthIt(foreseeClash(state, army, quarry, order.posture), army)) return null;
    return goHome(state, army) ?? walkTo(state, army, here);
  }
  if (canAttack(army)) {
    // An army close by that has come onto its leader's ground, and that it can beat, is
    // fallen on, in the mildest way that wins. A captain who stands alone is not worth it.
    const near = state.armies
      .filter((other) => other.owner !== army.owner && other.soldiers > 0 && !hasGotAway(state, other))
      .filter((other) => tilesApart(state, here, armyTile(world, other)) <= SIGHT)
      .filter((other) => isIntruder(state, army, other))
      .sort(byDistance);
    for (const foe of near) {
      const way = MILDEST_FIRST.find((posture) => isWorthIt(foreseeClash(state, army, foe, posture), army));
      if (way !== undefined) return { type: 'attack', army: army.id, target: foe.id, posture: way };
    }
  }

  // An errand it is on its way to is seen through.
  if (order && order.kind !== 'attack' && order.kind !== 'produce' && isMarching(army)) return null;

  // Boats that are begun are made for everyone before the army marches again: with boats
  // for some of it, an army parts at the first water it comes to.
  if (order && order.kind === 'produce' && !isMarching(army) && !canCross(army)) {
    if (state.settlements[order.settlement]?.makes === 'boats' && hasShoreToWin(state, army)) return null;
  }

  if (army.soldiers < BAND) {
    const band = soldiersAt(state, army);
    if (band) return orderAt(army, 'recruit', band);
  }

  // An attack on a free place that is on its way stands for as long as it can still be won.
  // One on a place that has a lord is weighed again every time: it may have been free when
  // the army set out, and a free place is still to be had.
  if (order && order.kind === 'attack') {
    const place = state.settlements[order.settlement];
    if (place && place.owner === NOBODY && isWorthIt(foreseeAssault(state, army, place, order.posture), army)) {
      return null;
    }
  }
  // A place his leader has just taken wants settling before any army of his goes for the next.
  const settling = state.settlements.some(
    (place) =>
      place.owner === army.owner && place.takenAt >= 0 && state.tick - place.takenAt < state.rest * TICKS_PER_DAY,
  );
  const target = settling ? null : pickTarget(state, army, threats);
  if (target) {
    // Not on an empty stomach, where there is food to be had first.
    if (days * TICKS_PER_DAY < target.ticks + LOW_DAYS * TICKS_PER_DAY) {
      const food = foodAt(state, army);
      if (food) return orderAt(army, 'gather', food);
    }
    return orderAt(army, 'attack', target);
  }

  // Too weak for anything in reach: more soldiers, then weapons, then full packs, then home.
  const more = soldiersAt(state, army);
  if (more) return orderAt(army, 'recruit', more);
  const weapons = weaponsAt(state, army);
  if (weapons) return orderAt(army, 'produce', weapons);
  if (days < FULL_DAYS) {
    const food = foodAt(state, army);
    if (food) return orderAt(army, 'gather', food);
  }
  return goHome(state, army);
}
