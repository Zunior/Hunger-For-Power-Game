import { PLAYER, armySpeed, armyTile, createArmy, type Army } from './armies';
import { addReport } from './reports';
import { nextInt, type RngState } from './rng';
import type { Settlement } from './settlements';
import type { GameState } from './state';

/** A settlement has somebody fit to lead an army only if this many people live in it when it is taken. */
export const CAPTAIN_FROM = 40;
/** And then only this often, in hundredths. */
export const CAPTAIN_CHANCE = 50;
/** A new captain has food for himself for this many days. His soldiers he has still to find. */
export const CAPTAIN_DAYS = 20;
/** He comes forward on the square, or within this many tiles of it where the square is taken. */
const SQUARE_REACH = 4;
/** When his army is wiped out or lays down its arms, a captain gets away this often, in hundredths. */
export const CAPTAIN_ESCAPES = 60;

/** What captains are called. A leader's own army has no name: he leads it himself. */
const NAMES = [
  'Aldric',
  'Bram',
  'Cedda',
  'Dunstan',
  'Edda',
  'Faro',
  'Gerrit',
  'Hale',
  'Ilse',
  'Joris',
  'Kell',
  'Lothar',
  'Mira',
  'Nesta',
  'Osric',
  'Perrin',
  'Runa',
  'Sten',
  'Tamsin',
  'Ulf',
  'Wynn',
  'Ysolt',
] as const;

/** A captain the player has kept from an island he has won: his name, and the stripes he has. */
export interface Veteran {
  name: string;
  stripes: number;
}

/**
 * A name for a new captain that no army's captain bears yet, and none of the captains who are
 * still to come forward, as long as there are names left.
 */
export function captainName(rng: RngState, armies: readonly Army[], waiting: readonly Veteran[] = []): string {
  const taken = new Set([...armies.map((army) => army.name), ...waiting.map((veteran) => veteran.name)]);
  const first = nextInt(rng, NAMES.length);
  for (let n = 0; n < NAMES.length; n++) {
    const name = NAMES[(first + n) % NAMES.length]!;
    if (!taken.has(name)) return name;
  }
  return NAMES[first]!;
}

/** The ground nearest the middle of a settlement that an army can stand on and none does. */
export function freeGround(state: GameState, settlement: Settlement): number | null {
  const { world } = state;
  const stoodOn = new Set(state.armies.map((army) => armyTile(world, army)));
  let best: number | null = null;
  let bestDistance = Infinity;
  for (let dy = -SQUARE_REACH; dy <= SQUARE_REACH; dy++) {
    for (let dx = -SQUARE_REACH; dx <= SQUARE_REACH; dx++) {
      const x = settlement.x + dx;
      const y = settlement.y + dy;
      const tile = y * world.size + x;
      if (armySpeed(world, x, y) === 0 || stoodOn.has(tile)) continue;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = tile;
      }
    }
  }
  return best;
}

/**
 * Asks a settlement that has just been taken for a captain. A bigger place, one with at least
 * `CAPTAIN_FROM` people left alive after the fight, has somebody fit to lead about every second
 * time; a smaller one never. He comes forward on the square with no soldiers: his army is his
 * to raise. A settlement is asked once, the first time it is taken at that size. Where the
 * player has captains kept from islands before, it is one of them who comes forward for him,
 * the one with the most stripes first, before any new man: so the island is no easier at its
 * start for the captains he has. Returns the captain's army, or null.
 */
export function raiseCaptain(state: GameState, taker: Army, settlement: Settlement): Army | null {
  if (settlement.captainAsked || settlement.population < CAPTAIN_FROM) return null;
  settlement.captainAsked = true;
  if (nextInt(state.rng, 100) >= CAPTAIN_CHANCE) return null;
  const tile = freeGround(state, settlement);
  if (tile === null) return null;
  // The name of a new man is drawn whether he is wanted or not: the island's run of chances
  // is the same whoever comes forward.
  const fresh = captainName(state.rng, state.armies, state.veterans);
  const known = taker.owner === PLAYER ? state.veterans.shift() : undefined;
  const captain = createArmy(
    state.world,
    state.nextArmyId,
    taker.owner,
    tile,
    0,
    CAPTAIN_DAYS,
    known?.name ?? fresh,
    known?.stripes ?? 0,
  );
  state.nextArmyId += 1;
  state.armies.push(captain);
  addReport(state, 'captain', captain.id, settlement.id);
  return captain;
}

/**
 * What becomes of the captain of an army that is no more: it was wiped out, or laid down its
 * arms. Six times in ten he gets away, to the settlement of his leader's that has the most
 * people, and comes forward there alone, the man he was, with his name and his stripes and
 * an army still to raise. Otherwise he is lost with his men. So is one whose leader has no
 * settlement left for him to get away to. A leader who leads his army himself is not asked
 * here: he always gets away while he holds a settlement (see `updateLeadersDaily`), and
 * soldiers who were left behind at the water have no captain. Returns the army the captain
 * has still to raise, or null. Call it once the lost army is out of the game.
 */
export function captainGetsAway(state: GameState, lost: Army): Army | null {
  if (lost.lead || lost.follows >= 0) return null;
  // Drawn whether or not there is anywhere to go: the island's run of chances does not hang on that.
  const escapes = nextInt(state.rng, 100) < CAPTAIN_ESCAPES;
  const seats = state.settlements
    .filter((settlement) => settlement.owner === lost.owner && settlement.population + settlement.garrison > 0)
    .sort((a, b) => b.population - a.population || a.id - b.id);
  for (const seat of escapes ? seats : []) {
    const tile = freeGround(state, seat);
    if (tile === null) continue;
    const captain = createArmy(state.world, state.nextArmyId, lost.owner, tile, 0, CAPTAIN_DAYS, lost.name, lost.stripes);
    state.nextArmyId += 1;
    state.armies.push(captain);
    addReport(state, 'escaped', captain.id, seat.id);
    return captain;
  }
  addReport(state, 'fell', -1, -1, 0, 0, undefined, lost.owner, lost.name);
  return null;
}
