import { PLAYER, armyTile, fleeFrom, hasGotAway, halt, removeArmy, type Army } from './armies';
import { captainGetsAway, raiseCaptain } from './captains';
import { lot, sinkBoats } from './kit';
import { loyaltyCost } from './loyalty';
import { Posture } from './posture';
import { addReport, type Fight } from './reports';
import { NOBODY, RESTED_MORALE, type Settlement } from './settlements';
import type { GameState } from './state';
import { AFTERMATH_TICKS, callHome, removeVillagers } from './villagers';
import { POINTS_PER_TILE, Terrain, tileLevel, type World } from './world/world';

/**
 * A fight in progress. It begins when an army ordered to attack reaches a settlement or another
 * army, and goes on, tick by tick, until one side gives way or the attacker lets go.
 */
export interface Battle {
  id: number;
  /** Id of the army that attacked. */
  attacker: number;
  /** What it attacked: the id of an army, or of a settlement. The other of the two is -1. */
  army: number;
  settlement: number;
  /**
   * How the attack is fought: how hard it is pressed, and whether those it strikes down are
   * killed. It follows the attacker's order from tick to tick, so it can be changed while the
   * fight lasts.
   */
  posture: Posture;
  /**
   * For a settlement: its villagers still in the fight, how many of them there were at the
   * start, and the morale of everyone defending the place. Unused in a fight between armies.
   * A villager leaves the fight by fleeing or by being killed: see `harry`.
   */
  militia: number;
  mustered: number;
  morale: number;
  /** How many fought on each side when it began, and how many of them are dead. */
  attackers: number;
  defenders: number;
  attackersLost: number;
  defendersLost: number;
  /**
   * How many of those attacked were struck down and left alive. They are out of the fight until
   * it is over. `sparedSoldiers` of them are soldiers, of the garrison or of the army attacked;
   * the rest are villagers, who have fled: beaten, or before anybody laid a hand on them.
   */
  spared: number;
  sparedSoldiers: number;
  /** Blows that have landed on each side without yet felling anyone. */
  attackerHurt: number;
  defenderHurt: number;
  /** Hundredths of a death the attack has run up without yet killing anyone: see `DEADLY`. */
  owed: number;
  /**
   * How many ticks it has been fought. Before the first, the archers of both sides loose a
   * volley; and a cannon fires by this clock.
   */
  ticks: number;
  /** Of the soldiers who were spared: how many carry a bow, and how many a sword. */
  sparedBows: number;
  sparedSwords: number;
}

/**
 * Under this morale a side has broken. A broken army will not attack; in a fight it runs if it
 * was the one attacking, and otherwise yields, unless the attacker shows no mercy.
 */
export const BREAK_BELOW = 30;
/** A fight goes on while the two sides stand within this many tiles of each other. */
export const BATTLE_REACH = 2;

/** One soldier at full strength fells one enemy in this many ticks. */
const HIT_TICKS = 400;
/** Strength is counted in hundredths of a soldier; this many of them landed fell one fighter. */
const TOUGHNESS = 100 * HIT_TICKS;
/** A side that has lost a hundredth of those it began with has lost this much morale. */
const LOSS_MORALE = 2;
/** What winning a fight does for an army's morale. */
const VICTORY_MORALE = 20;
/**
 * Everyone in a village fights for it, the old and the young with the rest. So a villager
 * under arms is worth only this many hundredths of a soldier, and falls to half the blows.
 */
const MILITIA_WORTH = 25;
const VILLAGER_TOUGHNESS = TOUGHNESS / 2;
/** The morale the people of a place get back every day after a fight, up to `RESTED_MORALE`. */
const MORALE_BACK = 10;
/** People of a settlement that has a lord fight for him only from this loyalty up. */
const MUSTER_FROM = 40;
/**
 * The three ways of fighting an attack, one for each posture: without killing, until they
 * yield, and without mercy. The first number is how hard the attack is pressed, in hundredths
 * of the army's strength: soldiers who must not kill fight with one hand tied, and those who
 * go for the kill fight hardest.
 */
const PRESS: Record<Posture, number> = {
  [Posture.Passive]: 60,
  [Posture.Neutral]: 90,
  [Posture.Aggressive]: 120,
};
/**
 * The second is how many in a hundred of those the attack strikes down are killed. The others
 * are beaten and left alive. Those who are attacked always strike to kill.
 */
const DEADLY: Record<Posture, number> = {
  [Posture.Passive]: 0,
  [Posture.Neutral]: 50,
  [Posture.Aggressive]: 100,
};
/** What fighting on an empty stomach leaves of a side's strength, in hundredths. */
const HUNGRY = 70;
/** What is left of the strength of a side that has broken: it hardly fights back. */
const BROKEN = 25;
/** Strength of a side standing in a river, of one attacked in a wood, and of one defending its own houses. */
const WADING = 70;
const COVER = 120;
const HOME_GROUND = 150;
/** The side standing higher gains this many hundredths for every step of height, up to a limit. */
const HEIGHT_EDGE = 5;
const MAX_HEIGHT_EDGE = 50;
/** The loyalty a settlement taken by force is left with, before its dead are counted. */
const CONQUERED_LOYALTY = 40;
/** No fight is followed further than this when it is worked out in advance. */
const FORESIGHT_TICKS = 100_000;
/** What a sword adds to the soldier who carries it, in hundredths of a soldier: half as much again. */
const SWORD_EDGE = 50;
/**
 * Archers shoot before the two sides meet: at the start of a fight each side's archers land
 * what they would land in this many ticks, and nobody can answer it.
 */
const VOLLEY_TICKS = 30;
/** A cannon fires once in this many ticks, and every shot strikes down this many at once. */
const CANNON_TICKS = 50;
const CANNON_FELLS = 3;
/**
 * Every villager under arms is reckoned with for himself, tick by tick: he stands, he flees, or
 * he is struck down; see `harry`. Fear makes him flee before anybody has laid a hand on him,
 * the more of it the more soldiers are on him, with so many chances in ten thousand a tick for
 * each of them, by the way the attack is fought: the harder and the deadlier it is, the sooner
 * people run from it.
 */
const FEAR: Record<Posture, number> = {
  [Posture.Passive]: 20,
  [Posture.Neutral]: 25,
  [Posture.Aggressive]: 30,
};
/** Fear grows as people see their own go: by this many times the share of them already gone. */
const DREAD = 6;
/**
 * Once this share of the villagers who took up arms has fled or been killed, two in three,
 * everyone left of them flees, and their part in the fight is over.
 */
const ROUT_OF = 3;
const ROUT_GONE = 2;

/** One side of a fight, as the numbers the fighting needs. */
interface Force {
  /** Soldiers, and villagers under arms, who are still in the fight. */
  soldiers: number;
  militia: number;
  /** Of those soldiers: how many carry a bow, and how many a sword. */
  bows: number;
  swords: number;
  /** What the captain's own sword adds, in hundredths of a soldier. */
  edge: number;
  /** Whether it has a cannon and is firing it. */
  cannon: boolean;
  morale: number;
  /** What food, the ground and the pressing of the attack do to its strength, each in hundredths. */
  fed: number;
  ground: number;
  press: number;
  /** How many it began with, and blows landed on it that have not yet told. */
  start: number;
  hurt: number;
  /** Of those struck down since the fight began: the dead, and those left alive, soldiers among them. */
  dead: number;
  spared: number;
  sparedSoldiers: number;
  /** How many in a hundred of those struck down die, and what is carried over toward the next death. */
  deadly: number;
  owed: number;
  /**
   * For the people of a settlement: how many took up arms, how much the attack frightens them
   * (see `FEAR`), and the number every one of them has his own chances drawn by, which is
   * the fight's. Neither an army nor a garrison has any of that: 0, 0 and -1.
   */
  mustered: number;
  fear: number;
  key: number;
  /** Soldiers and villagers killed since these numbers were drawn up. */
  killedSoldiers: number;
  killedMilitia: number;
  /** The bows and swords of the soldiers who were killed, and of those who were spared. */
  killedBows: number;
  killedSwords: number;
  sparedBows: number;
  sparedSwords: number;
}

/** How a fight ends, seen from the side of the one who attacked. */
type Ending = 'repulsed' | 'yielded' | 'wipedOut';

/** An army attacks only while it has soldiers and they have the heart for it. */
export function canAttack(army: Army): boolean {
  return army.soldiers > 0 && army.morale >= BREAK_BELOW;
}

/**
 * How many villagers take up arms when their settlement is attacked: everyone who lives in a
 * free settlement, and in an owned one whose people are at least wary of their lord, not
 * resentful.
 */
export function militiaOf(settlement: Settlement): number {
  if (settlement.owner !== NOBODY && settlement.loyalty < MUSTER_FROM) return 0;
  return settlement.population;
}

/** Everyone who would stand against an attack on a settlement: its garrison and its militia. */
export function defendersOf(settlement: Settlement): number {
  return settlement.garrison + militiaOf(settlement);
}

/** The fight an army is in as the attacker, if any. */
export function attackOf(state: GameState, armyId: number): Battle | null {
  return state.battles.find((battle) => battle.attacker === armyId) ?? null;
}

/** The fight over a settlement, if there is one. */
export function siegeOf(state: GameState, settlementId: number): Battle | null {
  return state.battles.find((battle) => battle.settlement === settlementId) ?? null;
}

/**
 * How many of the side that was attacked are still in the fight. Those who were struck down
 * and spared are alive, and are counted with their settlement or their army, but no longer stand.
 */
export function standingAgainst(state: GameState, battle: Battle): number {
  const settlement = state.settlements[battle.settlement];
  if (settlement) return Math.max(0, settlement.garrison - battle.sparedSoldiers) + battle.militia;
  const target = findArmy(state, battle.army);
  return Math.max(0, (target?.soldiers ?? 0) - battle.sparedSoldiers);
}

/** Whether an army is fighting, as attacker or attacked. */
export function isFighting(state: GameState, armyId: number): boolean {
  return state.battles.some((battle) => battle.attacker === armyId || battle.army === armyId);
}

function findArmy(state: GameState, id: number): Army | null {
  return state.armies.find((army) => army.id === id) ?? null;
}

function fightBetween(state: GameState, a: number, b: number): Battle | null {
  return (
    state.battles.find(
      (battle) => (battle.attacker === a && battle.army === b) || (battle.attacker === b && battle.army === a),
    ) ?? null
  );
}

function tilesApart(world: World, a: number, b: number): number {
  const dx = Math.abs((a % world.size) - (b % world.size));
  const dy = Math.abs(Math.floor(a / world.size) - Math.floor(b / world.size));
  return Math.max(dx, dy);
}

/** What standing higher than the enemy adds to a side's strength, in hundredths. */
function heightEdge(world: World, tile: number, foeTile: number): number {
  const { size } = world;
  // Tile levels are four times the height, so the difference is too.
  const higher =
    tileLevel(world, tile % size, Math.floor(tile / size)) -
    tileLevel(world, foeTile % size, Math.floor(foeTile / size));
  return higher > 0 ? Math.min(MAX_HEIGHT_EDGE, Math.floor((higher * HEIGHT_EDGE) / 4)) : 0;
}

/** What the ground does for an army on `tile` fighting an enemy on `foeTile`, in hundredths. */
function groundFor(world: World, tile: number, foeTile: number, attacked: boolean): number {
  const terrain = world.terrain[tile]!;
  const footing = terrain === Terrain.River ? WADING : attacked && terrain === Terrain.Forest ? COVER : 100;
  return Math.floor((footing * (100 + heightEdge(world, tile, foeTile))) / 100);
}

function strengthOf(force: Force): number {
  const worth =
    force.soldiers * 100 +
    force.swords * SWORD_EDGE +
    force.militia * MILITIA_WORTH +
    (force.soldiers > 0 ? force.edge : 0);
  // Morale takes away up to half of a side's strength, and breaking most of what is left.
  const heart = (100 + force.morale) * (force.morale < BREAK_BELOW ? BROKEN : 100);
  return Math.floor((worth * heart * force.fed * force.ground * force.press) / 20_000_000_000);
}

/** Where villagers and soldiers stand together, a cannon ball falls where there are more. */
function villagerIsNext(force: Force): boolean {
  return force.militia > 0 && force.militia >= force.soldiers;
}

/**
 * A chance from 0 to 1 for one villager in one tick of one fight: drawn from the numbers alone,
 * so that a fight worked out in advance comes out as it will be fought. `salt` tells apart the
 * chances drawn for one man in one tick.
 */
function chance(key: number, tick: number, nth: number, salt: number): number {
  let h = Math.imul(key + 0x632be5ab, 0x9e3779b1) ^ Math.imul(tick + 0x7f4a7c15, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) ^ Math.imul(nth * 8 + salt + 0x165667b1, 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/**
 * Strikes down one fighter of a force: a villager or a soldier. `kill` says whether he dies of
 * it; null leaves that to how the other side is fighting. Archers stand behind the others, so
 * a soldier who is struck is one of those in front, with a sword or without, for as long as
 * there are any.
 */
function fell(force: Force, kill: boolean | null, villager: boolean): void {
  let bow = false;
  let sword = false;
  if (villager) {
    force.militia -= 1;
  } else {
    const front = force.soldiers - force.bows;
    if (front <= 0) bow = true;
    else sword = lot(front, 3) < force.swords;
    force.soldiers -= 1;
    if (bow) force.bows -= 1;
    if (sword) force.swords -= 1;
  }
  let dies = kill;
  if (dies === null) {
    force.owed += force.deadly;
    dies = force.owed >= 100;
    if (dies) force.owed -= 100;
  }
  if (dies) {
    force.dead += 1;
    if (villager) force.killedMilitia += 1;
    else force.killedSoldiers += 1;
    if (bow) force.killedBows += 1;
    if (sword) force.killedSwords += 1;
  } else {
    force.spared += 1;
    if (!villager) force.sparedSoldiers += 1;
    if (bow) force.sparedBows += 1;
    if (sword) force.sparedSwords += 1;
  }
}

/** Takes from a force the heart it loses when those struck down have gone from `before` to what they are now. */
function shake(force: Force, before: number): void {
  const after = force.dead + force.spared;
  if (after === before) return;
  const was = Math.floor((LOSS_MORALE * 100 * before) / force.start);
  const is = Math.floor((LOSS_MORALE * 100 * after) / force.start);
  force.morale = Math.max(0, force.morale - (is - was));
}

/**
 * Lands blows on the soldiers of a force: strikes down whoever they are enough for, and takes
 * the morale that costs. Whether a man struck down is dead or only beaten is for the other side
 * to say; either way he is out of the fight, and his side loses heart alike. Soldiers stand or
 * fall together: none of them runs by himself. It is the whole army that breaks.
 */
function strike(force: Force, blows: number): void {
  force.hurt += blows;
  const before = force.dead + force.spared;
  while (force.soldiers > 0 && force.hurt >= TOUGHNESS) {
    force.hurt -= TOUGHNESS;
    fell(force, null, false);
  }
  shake(force, before);
}

/**
 * How many of the attackers are on one of those who stand against them. They spread over all of
 * them as evenly as they can, the soldiers of a garrison first: where there are more attackers,
 * one has as many as the next or one more; where there are fewer, an attacker is on more than
 * one, and each has that share of him.
 */
function attackersOn(attackers: number, standing: number, nth: number): number {
  if (attackers < standing) return attackers / standing;
  return Math.floor(attackers / standing) + (nth < attackers % standing ? 1 : 0);
}

/**
 * Lands blows on the villagers under arms of a force, `attackers` strong, and lets each of them
 * decide for himself, as fighters do: he is struck down, and killed or left to run, by what is
 * landed on him and how the attack is fought; or he loses his nerve and runs; or he stands. The
 * more attackers are on him, the likelier both are, and the more of his own have gone, the
 * sooner he runs. `frightens` is false for the archers' volley, which is over before anybody
 * has seen it coming. `tick` and `salt` draw his chances.
 */
function harry(force: Force, blows: number, attackers: number, tick: number, frightens: boolean, salt: number): void {
  const villagers = force.militia;
  if (villagers === 0 || attackers === 0) return;
  const standing = force.soldiers + villagers;
  // What one attacker lands: the blows are the villagers' share of all, as they are of those who stand.
  const each = (blows * standing) / (attackers * villagers);
  const gone = Math.max(0, force.mustered - villagers);
  const dread = 1 + (DREAD * gone) / Math.max(1, force.mustered);
  let killed = 0;
  let fled = 0;
  for (let nth = 0; nth < villagers; nth++) {
    const on = attackersOn(attackers, standing, force.soldiers + nth);
    if (chance(force.key, tick, nth, salt) * VILLAGER_TOUGHNESS < each * on) {
      // Struck down: killed, or beaten and sent running, as the attack is fought.
      if (chance(force.key, tick, nth, salt + 1) * 100 < force.deadly) killed += 1;
      else fled += 1;
    } else if (frightens && chance(force.key, tick, nth, salt + 2) * 10_000 < force.fear * on * dread) {
      fled += 1;
    }
  }
  const before = force.dead + force.spared;
  force.militia -= killed + fled;
  force.dead += killed;
  force.killedMilitia += killed;
  force.spared += fled;
  shake(force, before);
}

/**
 * Lands blows on a force that `attackers` strike: on the soldiers among them by their share of
 * those who stand, and on every villager under arms for himself.
 */
function land(force: Force, blows: number, attackers: number, tick: number, frightens: boolean, salt: number): void {
  const standing = force.soldiers + force.militia;
  if (standing === 0) return;
  const onVillagers = force.militia === 0 ? 0 : Math.floor((blows * force.militia) / standing);
  if (force.soldiers > 0) strike(force, blows - onVillagers);
  harry(force, onVillagers, attackers, tick, frightens, salt);
}

/**
 * Once two in three of the villagers who took up arms have fled or been killed, the rest of
 * them flee as well.
 */
function rout(force: Force): void {
  if (force.militia === 0 || force.mustered === 0) return;
  if ((force.mustered - force.militia) * ROUT_OF < force.mustered * ROUT_GONE) return;
  const before = force.dead + force.spared;
  force.spared += force.militia;
  force.militia = 0;
  shake(force, before);
}

/** A cannon shot lands on a force: it strikes down several at once, and none of them lives. */
function blast(force: Force): void {
  const before = force.dead + force.spared;
  for (let n = 0; n < CANNON_FELLS && force.soldiers + force.militia > 0; n++) fell(force, true, villagerIsNext(force));
  shake(force, before);
}

/** What a force's archers alone land in a tick. */
function arrowsOf(force: Force): number {
  return strengthOf({ ...force, soldiers: force.bows, swords: 0, militia: 0, edge: 0 });
}

/** The salts of the chances drawn for the villagers in the archers' volley, and in every tick of the fight after it. */
const VOLLEY_SALT = 0;
const MELEE_SALT = 4;

/** The opening of a fight: the archers of both sides shoot before anyone can come to blows. */
function volley(attack: Force, defence: Force, aims: Aims): void {
  const onDefence = aimed(arrowsOf(attack) * VOLLEY_TICKS, aims.attack);
  const onAttack = aimed(arrowsOf(defence) * VOLLEY_TICKS, aims.defence);
  land(defence, onDefence, aimedMen(attack.soldiers, aims.attack), 0, false, VOLLEY_SALT);
  strike(attack, onAttack);
}

/**
 * How much of what each side has it turns on the other, in hundredths: all of it, unless it has
 * a second enemy on it in the same fight; see `aimAt`.
 */
interface Aims {
  attack: number;
  defence: number;
}
const WHOLLY: Aims = { attack: 100, defence: 100 };

/** So many hundredths of a side's blows. */
function aimed(blows: number, aim: number): number {
  return aim >= 100 ? blows : Math.floor((blows * aim) / 100);
}

/** How many of a side's men are on one of its enemies, where it turns so many hundredths of itself on him. */
function aimedMen(men: number, aim: number): number {
  return aim >= 100 || men === 0 ? men : Math.max(1, Math.round((men * aim) / 100));
}

/**
 * The share of its blows a side turns on one of two enemies it has at once, in hundredths: as
 * that one's share of all who stand against it, as its attackers spread over the defenders.
 */
function aimAt(these: number, others: number): number {
  const all = these + others;
  return all > 0 ? Math.round((these * 100) / all) : 100;
}

/**
 * One tick of fighting, the `tick`th of the fight: each side lands blows in proportion to its
 * strength, both at once, after the archers' volley if it is the first; and whoever has a
 * cannon fires it when its turn comes round. Then, where two in three of the people of a
 * settlement are gone, the rest of them run. `aims` is how much of each side's strength is
 * turned on the other, where it has another enemy on it as well.
 */
function exchange(attack: Force, defence: Force, tick: number, aims: Aims = WHOLLY): void {
  if (tick === 0) volley(attack, defence, aims);
  const onDefence = aimed(strengthOf(attack), aims.attack);
  const onAttack = aimed(strengthOf(defence), aims.defence);
  land(defence, onDefence, aimedMen(attack.soldiers, aims.attack), tick, true, MELEE_SALT);
  strike(attack, onAttack);
  if (tick % CANNON_TICKS === CANNON_TICKS - 1) {
    const attackFires = attack.cannon && attack.soldiers > 0;
    const defenceFires = defence.cannon && defence.soldiers > 0;
    if (attackFires) blast(defence);
    if (defenceFires) blast(attack);
  }
  rout(defence);
}

/**
 * Whether the fight is over, and how. Where both sides break in the same moment the attack has
 * failed: to win, the attacker has to be the stronger.
 */
function endingOf(attack: Force, defence: Force, posture: Posture): Ending | null {
  if (attack.soldiers === 0 || attack.morale < BREAK_BELOW) return 'repulsed';
  // Nobody stands against the attack any longer: whoever was spared, or fled, is all there is left.
  if (defence.soldiers + defence.militia === 0) return defence.spared > 0 ? 'yielded' : 'wipedOut';
  // Soldiers who have broken yield, all together, and that is the end of it, unless the attack
  // is one without mercy: that takes no surrender and goes on until nobody stands. The people
  // of a place do not yield: they run, each when he will, and all once most of them have.
  if (defence.militia === 0 && defence.morale < BREAK_BELOW && posture !== Posture.Aggressive) return 'yielded';
  return null;
}

/** The side that attacks. Whoever of it is struck down is dead: the attacked strike to kill. */
function attackSide(battle: Battle, army: Army, ground: number): Force {
  return {
    soldiers: army.soldiers,
    militia: 0,
    bows: army.kit.bows,
    swords: army.kit.swords,
    edge: army.kit.sword ? SWORD_EDGE : 0,
    // A cannon cannot spare anyone, so it stays silent in an attack fought without killing.
    cannon: army.kit.cannon && battle.posture !== Posture.Passive,
    morale: army.morale,
    fed: army.food > 0 ? 100 : HUNGRY,
    ground,
    press: PRESS[battle.posture],
    start: battle.attackers,
    hurt: battle.attackerHurt,
    dead: battle.attackersLost,
    spared: 0,
    sparedSoldiers: 0,
    deadly: 100,
    owed: 0,
    mustered: 0,
    fear: 0,
    key: -1,
    killedSoldiers: 0,
    killedMilitia: 0,
    killedBows: 0,
    killedSwords: 0,
    sparedBows: 0,
    sparedSwords: 0,
  };
}

/** What the fight so far has done to the side attacked, and how deadly the attack is now. */
function tollOn(
  battle: Battle,
): Omit<Force, 'soldiers' | 'militia' | 'bows' | 'swords' | 'edge' | 'cannon' | 'morale' | 'fed' | 'ground' | 'press'> {
  return {
    start: battle.defenders,
    hurt: battle.defenderHurt,
    dead: battle.defendersLost,
    spared: battle.spared,
    sparedSoldiers: battle.sparedSoldiers,
    deadly: DEADLY[battle.posture],
    owed: battle.owed,
    // An army that is attacked has nobody under arms but its soldiers: nobody has mustered.
    mustered: battle.mustered,
    fear: FEAR[battle.posture],
    key: battle.id,
    killedSoldiers: 0,
    killedMilitia: 0,
    killedBows: 0,
    killedSwords: 0,
    sparedBows: battle.sparedBows,
    sparedSwords: battle.sparedSwords,
  };
}

function attackForce(world: World, battle: Battle, army: Army, tile: number, foeTile: number): Force {
  return attackSide(battle, army, groundFor(world, tile, foeTile, false));
}

function armyDefence(world: World, battle: Battle, army: Army, tile: number, foeTile: number): Force {
  return {
    // Soldiers who were struck down and spared are with the army still, but not in the fight,
    // and neither is what they carry.
    soldiers: Math.max(0, army.soldiers - battle.sparedSoldiers),
    militia: 0,
    bows: Math.max(0, army.kit.bows - battle.sparedBows),
    swords: Math.max(0, army.kit.swords - battle.sparedSwords),
    edge: army.kit.sword ? SWORD_EDGE : 0,
    cannon: army.kit.cannon,
    morale: army.morale,
    fed: army.food > 0 ? 100 : HUNGRY,
    ground: groundFor(world, tile, foeTile, true),
    press: 100,
    ...tollOn(battle),
  };
}

/**
 * Those who attack a settlement. Its people come out and meet them where they are, in the
 * fields or at the edge of the village, on the same ground, so neither height nor footing
 * counts for the attackers: what counts is that the defenders fight for their own houses.
 */
function assaultForce(battle: Battle, army: Army): Force {
  return attackSide(battle, army, 100);
}

function settlementDefence(battle: Battle, settlement: Settlement): Force {
  const sparedVillagers = battle.spared - battle.sparedSoldiers;
  return {
    soldiers: Math.max(0, settlement.garrison - battle.sparedSoldiers),
    militia: Math.max(0, Math.min(battle.militia, settlement.population - sparedVillagers)),
    // Neither a garrison nor the people of a place have weapons made for them.
    bows: 0,
    swords: 0,
    edge: 0,
    cannon: false,
    morale: battle.morale,
    fed: settlement.food > 0 ? 100 : HUNGRY,
    ground: HOME_GROUND,
    press: 100,
    ...tollOn(battle),
  };
}

/** Writes back to a fight what a tick of it has done to the side attacked. */
function record(battle: Battle, defence: Force): void {
  recordToll(battle, defence);
  battle.ticks += 1;
}

/** What a fight has done to the side attacked, written back to it, without counting a tick of it. */
function recordToll(battle: Battle, defence: Force): void {
  battle.defendersLost = defence.dead;
  battle.spared = defence.spared;
  battle.sparedSoldiers = defence.sparedSoldiers;
  battle.sparedBows = defence.sparedBows;
  battle.sparedSwords = defence.sparedSwords;
  battle.defenderHurt = defence.hurt;
  battle.owed = defence.owed;
}

/**
 * Writes back to a fight for a settlement, and to the settlement, what has been done to its
 * defenders: a villager killed under arms is a villager the settlement has lost, and a soldier
 * killed one its garrison has lost. Those who fled, or were beaten and spared, live there still.
 */
function holdToll(state: GameState, battle: Battle, settlement: Settlement, defence: Force): void {
  if (defence.killedMilitia > 0) removeVillagers(state, settlement, defence.killedMilitia);
  settlement.garrison = Math.max(0, settlement.garrison - defence.killedSoldiers);
  battle.militia = defence.militia;
  battle.morale = defence.morale;
  recordToll(battle, defence);
}

function newBattle(attacker: Army, posture: Posture): Battle {
  return {
    id: -1,
    attacker: attacker.id,
    army: -1,
    settlement: -1,
    posture,
    militia: 0,
    mustered: 0,
    morale: 0,
    attackers: attacker.soldiers,
    defenders: 0,
    attackersLost: 0,
    defendersLost: 0,
    spared: 0,
    sparedSoldiers: 0,
    attackerHurt: 0,
    defenderHurt: 0,
    owed: 0,
    ticks: 0,
    sparedBows: 0,
    sparedSwords: 0,
  };
}

/** Writes back to an army what a tick of fighting has left of the side that attacked. */
function muster(army: Army, attack: Force): void {
  const before = army.soldiers;
  army.soldiers = attack.soldiers;
  army.morale = attack.morale;
  army.kit.bows = attack.bows;
  army.kit.swords = attack.swords;
  // A dead man's boat is nobody's.
  sinkBoats(army.kit, before, army.soldiers);
}

function siegeFor(attacker: Army, settlement: Settlement, posture: Posture): Battle {
  const battle = newBattle(attacker, posture);
  battle.settlement = settlement.id;
  battle.militia = battle.mustered = militiaOf(settlement);
  // Its people take up arms with the heart they have: less where they have fought lately.
  battle.morale = settlement.morale;
  battle.defenders = settlement.garrison + battle.militia;
  return battle;
}

function clashFor(attacker: Army, target: Army, posture: Posture): Battle {
  const battle = newBattle(attacker, posture);
  battle.army = target.id;
  battle.defenders = target.soldiers;
  return battle;
}

function begin(state: GameState, battle: Battle): void {
  battle.id = state.nextBattleId;
  state.nextBattleId += 1;
  state.battles.push(battle);
}

function drop(state: GameState, battle: Battle): void {
  const index = state.battles.indexOf(battle);
  if (index >= 0) state.battles.splice(index, 1);
}

function cheer(army: Army): void {
  army.morale = Math.min(100, army.morale + VICTORY_MORALE);
}

/**
 * The loyalty a settlement taken by force is left with: the more of its people were killed, the
 * less. Those who were beaten and spared are not held against the victor.
 */
function loyaltyTaken(settlement: Settlement, mustered: number, killed: number): number {
  const cost = loyaltyCost(killed, mustered);
  return Math.max(0, Math.min(settlement.loyalty, CONQUERED_LOYALTY) - cost);
}

/** How many of the villagers who took up arms are dead, given how many of them still fight. */
function villagersKilled(battle: Battle, militia: number, spared: number, sparedSoldiers: number): number {
  return Math.max(0, battle.mustered - militia - (spared - sparedSoldiers));
}

/** Of the soldiers who lay down their arms, one in two goes over to the victor. */
function joining(soldiers: number): number {
  return Math.floor(soldiers / 2);
}

/**
 * An army that has come up to the first people of a settlement, or to its first houses, falls
 * on it: it stops where it is, and the people come out against it. Returns 'ok' when the fight
 * has begun or the place has given in without one, and otherwise why there is no attack.
 */
export function assault(
  state: GameState,
  attacker: Army,
  settlement: Settlement,
  posture: Posture,
): 'ok' | 'ownAlready' | 'unwilling' {
  if (settlement.owner === attacker.owner) return 'ownAlready';
  if (!canAttack(attacker)) return 'unwilling';
  halt(attacker);
  // Whoever goes to fight again is running from nobody any longer.
  attacker.safeUntil = 0;
  const battle = siegeFor(attacker, settlement, posture);
  const fight: Fight = { by: attacker.owner, against: settlement.owner, lost: 0, fallen: 0 };
  if (battle.defenders === 0) {
    // Nobody is here to defend it: the place is taken by walking in.
    attacker.order = null;
    take(state, battle, attacker, settlement);
    return 'ok';
  }
  begin(state, battle);
  // Everyone drops what they are doing and comes running.
  callHome(state, settlement, 1);
  addReport(state, 'attacked', attacker.id, settlement.id, battle.defenders, 0, fight);
  return 'ok';
}

/**
 * An army that has caught up with an enemy army falls on it. Both stop where they are. Returns
 * false when the attacker has no soldiers or no heart for it. An enemy that has just been
 * beaten back and is running has got away for now: nothing begins, and the attacker keeps
 * after it until it can be caught.
 */
export function engage(state: GameState, attacker: Army, target: Army, posture: Posture): boolean {
  // Two armies have one fight between them, whoever began it; it is not begun twice.
  if (fightBetween(state, attacker.id, target.id)) {
    halt(attacker);
    return true;
  }
  if (!canAttack(attacker)) return false;
  if (hasGotAway(state, target)) return true;
  halt(attacker);
  halt(target);
  // Whoever goes to fight again is running from nobody any longer.
  attacker.safeUntil = 0;
  // An army that is set upon lets its errand go; one that is out to fight keeps its mind on that.
  if (target.order && target.order.kind !== 'attack') target.order = null;
  const battle = clashFor(attacker, target, posture);
  begin(state, battle);
  const fight: Fight = { by: attacker.owner, against: target.owner, lost: 0, fallen: 0 };
  addReport(state, 'attacked', attacker.id, -1, battle.defenders, 0, fight);
  return true;
}

function take(state: GameState, battle: Battle, attacker: Army, settlement: Settlement): void {
  const fight: Fight = {
    by: attacker.owner,
    against: settlement.owner,
    lost: battle.attackersLost,
    fallen: battle.defendersLost,
    // Its people who were not killed: each of them ran, beaten or in fear, or once most had.
    fled: battle.spared - battle.sparedSoldiers,
  };
  const killed = villagersKilled(battle, battle.militia, battle.spared, battle.sparedSoldiers);
  settlement.loyalty = loyaltyTaken(settlement, battle.mustered, killed);
  settlement.owner = attacker.owner;
  settlement.takenAt = state.tick;
  // Whoever was left of the old lord's soldiers is gone with him.
  settlement.garrison = 0;
  // Anybody else who was fighting for the place has lost the people he was fighting: it has
  // a new lord, and whoever wants it now has to begin again.
  for (const other of [...state.battles]) {
    if (other.settlement !== settlement.id) continue;
    drop(state, other);
    const late = findArmy(state, other.attacker);
    if (late?.order?.kind === 'attack' && late.order.settlement === settlement.id) late.order = null;
  }
  cheer(attacker);
  addReport(state, 'captured', attacker.id, settlement.id, battle.defenders, 0, fight);
  // A bigger place may have somebody in it who is fit to lead an army for its new lord.
  raiseCaptain(state, attacker, settlement);
}

/** A tick of every fight, and the end of those that are decided or have been let go. */
export function updateBattles(state: GameState): void {
  // Fights end while this runs, so it goes through a copy of the list.
  for (const battle of [...state.battles]) {
    const attacker = findArmy(state, battle.attacker);
    if (!attacker) {
      // The army that attacked is no more. The people of a place it fought for go home.
      const settlement = state.settlements[battle.settlement];
      if (settlement) standDown(state, battle, settlement);
      else drop(state, battle);
      continue;
    }
    if (battle.settlement >= 0) fightForSettlement(state, battle, attacker, state.settlements[battle.settlement]!);
    else fightArmies(state, battle, attacker, findArmy(state, battle.army));
  }
}

/**
 * The fight for a settlement is over: whoever is left of its people goes home, and stays in a
 * while. They keep the heart the fight has left them, or `heart` where they have won it.
 */
function standDown(state: GameState, battle: Battle, settlement: Settlement, heart = battle.morale): void {
  drop(state, battle);
  callHome(state, settlement, AFTERMATH_TICKS);
  settlement.morale = Math.max(0, Math.min(RESTED_MORALE, heart));
}

/** Once a day the people of a place that nobody is fighting for get back some of their heart. */
export function restSettlementsDaily(state: GameState): void {
  for (const settlement of state.settlements) {
    if (settlement.morale >= RESTED_MORALE || siegeOf(state, settlement.id)) continue;
    settlement.morale = Math.min(RESTED_MORALE, settlement.morale + MORALE_BACK);
  }
}

/** The fight in which an army is the one attacked, if any. */
function assailedIn(state: GameState, armyId: number): Battle | null {
  return state.battles.find((battle) => battle.army === armyId) ?? null;
}

/** The fight for a settlement an army is attacking, if any. */
function siegeBy(state: GameState, armyId: number): Battle | null {
  return state.battles.find((battle) => battle.attacker === armyId && battle.settlement >= 0) ?? null;
}

function fightForSettlement(state: GameState, battle: Battle, attacker: Army, settlement: Settlement): void {
  const order = attacker.order;
  const pressing = order !== null && order.kind === 'attack' && order.settlement === settlement.id;
  const fight = (): Fight => ({
    by: attacker.owner,
    against: settlement.owner,
    lost: battle.attackersLost,
    fallen: battle.defendersLost,
  });
  if (settlement.owner === attacker.owner) {
    // Somebody else has taken the place for the same leader in the meantime.
    standDown(state, battle, settlement);
    if (pressing) attacker.order = null;
    return;
  }
  if (!pressing) {
    // The attacker was called away. People do not forget who came at them in arms. How far
    // from the houses he stands is not asked: the fight is wherever the people met him, and
    // he does not leave it without another order.
    standDown(state, battle, settlement);
    embitter(settlement, attacker);
    addReport(state, 'brokeOff', attacker.id, settlement.id, 0, 0, fight());
    return;
  }

  battle.posture = order.posture;
  const attack = assaultForce(battle, attacker);
  const defence = settlementDefence(battle, settlement);
  // Another army may have fallen on the attacker while it fights for the place: then the
  // attacker fights both. That army's men go for the attacker's first, a man for a man, and
  // whoever of them is left over falls on the people of the place, who fight him too, unless
  // the place is his own lord's. See `fightArmies`. Those of the attacker whom the other army
  // has struck down and spared are out of this fight as well.
  const assailed = assailedIn(state, attacker.id);
  const intruder = assailed ? findArmy(state, assailed.attacker) : null;
  const held = assailed && intruder ? assailed : null;
  if (held) {
    attack.soldiers = Math.max(0, attack.soldiers - held.sparedSoldiers);
    attack.bows = Math.max(0, attack.bows - held.sparedBows);
    attack.swords = Math.max(0, attack.swords - held.sparedSwords);
  }
  let ending = endingOf(attack, defence, battle.posture);
  // An attacker that has broken while another army is on it does not run from the place:
  // that army takes its surrender, or goes on until it is no more. See `fightArmies`.
  if (ending === 'repulsed' && held) return;
  if (ending === null) {
    let aims = WHOLLY;
    if (held && intruder) {
      const friends = intruder.owner === settlement.owner;
      const onUs = friends ? intruder.soldiers : Math.min(intruder.soldiers, attack.soldiers);
      const onPeople = intruder.soldiers - onUs;
      const stand = defence.soldiers + defence.militia;
      aims = { attack: aimAt(stand, onUs), defence: friends ? 100 : aimAt(attack.soldiers, onPeople) };
    }
    exchange(attack, defence, battle.ticks, aims);
    if (held) {
      attack.soldiers += held.sparedSoldiers;
      attack.bows += held.sparedBows;
      attack.swords += held.sparedSwords;
    }
    muster(attacker, attack);
    battle.attackersLost = attack.dead;
    battle.attackerHurt = attack.hurt;
    holdToll(state, battle, settlement, defence);
    battle.ticks += 1;
    ending = endingOf(attack, defence, battle.posture);
    if (ending === 'repulsed' && held) return;
  }
  if (ending === null) return;

  attacker.order = null;
  if (ending === 'repulsed') {
    // The people of the place have won: their heart is up.
    standDown(state, battle, settlement, battle.morale + VICTORY_MORALE);
    embitter(settlement, attacker);
    addReport(state, 'repulsed', attacker.id, settlement.id, 0, 0, fight());
    fleeFrom(state, attacker, settlement.x * POINTS_PER_TILE, settlement.y * POINTS_PER_TILE);
    return;
  }
  standDown(state, battle, settlement);
  take(state, battle, attacker, settlement);
}

/**
 * A free settlement that has been attacked and not taken is hostile to the attacker from then
 * on. Loyalty is kept toward the player only, so only the player's attacks are remembered.
 */
function embitter(settlement: Settlement, attacker: Army): void {
  if (settlement.owner === NOBODY && attacker.owner === PLAYER) settlement.loyalty = 0;
}

function fightArmies(state: GameState, battle: Battle, attacker: Army, target: Army | null): void {
  const { world } = state;
  const order = attacker.order;
  const pressing = order !== null && order.kind === 'attack' && order.army === battle.army;
  if (!target || target.owner === attacker.owner) {
    drop(state, battle);
    if (pressing) attacker.order = null;
    return;
  }
  const fight = (): Fight => ({
    by: attacker.owner,
    against: target.owner,
    lost: battle.attackersLost,
    fallen: battle.defendersLost,
  });
  if (!pressing) {
    drop(state, battle);
    addReport(state, 'brokeOff', attacker.id, -1, 0, 0, fight());
    return;
  }
  const tile = armyTile(world, attacker);
  const targetTile = armyTile(world, target);
  if (tilesApart(world, tile, targetTile) > BATTLE_REACH || hasGotAway(state, target)) {
    // The enemy has got away for now: out of reach, or beaten back by another just now and
    // running. The attacker's order stands, and so the chase goes on.
    drop(state, battle);
    return;
  }

  battle.posture = order.posture;
  const attack = attackForce(world, battle, attacker, tile, targetTile);
  const defence = armyDefence(world, battle, target, targetTile, tile);
  // The enemy may be fighting for a settlement: then this army's men go for the enemy's, a man
  // for a man, and whoever of them is left over falls on the people of the place, unless the
  // place is its own leader's; those people fight him as they fight the enemy. The enemy turns
  // on this army as much of himself as its share of all who are on him; see
  // `fightForSettlement` for the enemy and the place.
  const siege = siegeBy(state, target.id);
  const place = siege ? (state.settlements[siege.settlement] ?? null) : null;
  let ending = endingOf(attack, defence, battle.posture);
  if (ending === null) {
    let aims = WHOLLY;
    let people: Force | null = null;
    let onPeople = 0;
    let onUs = 0;
    let menOnPeople = 0;
    if (siege && place) {
      const them = settlementDefence(siege, place);
      const stand = them.soldiers + them.militia;
      // Its own people are on its side: then every man of it is on the enemy.
      const friends = place.owner === attacker.owner;
      const onEnemy = friends ? attack.soldiers : Math.min(attack.soldiers, defence.soldiers);
      const spare = attack.soldiers - onEnemy;
      const aim = attack.soldiers > 0 ? Math.round((onEnemy * 100) / attack.soldiers) : 100;
      aims = { attack: aim, defence: aimAt(onEnemy, stand) };
      if (spare > 0 && !friends) {
        // All blows are worked out before any of them lands.
        onPeople = aimed(strengthOf(attack), 100 - aim);
        menOnPeople = spare;
        onUs = aimed(strengthOf(them), aimAt(spare, defence.soldiers));
        people = them;
      }
    }
    exchange(attack, defence, battle.ticks, aims);
    if (people && siege && place) {
      // What becomes of the people this army strikes is for its own way of fighting to say.
      people.deadly = DEADLY[battle.posture];
      people.fear = FEAR[battle.posture];
      people.key = battle.id;
      land(people, onPeople, menOnPeople, battle.ticks, true, MELEE_SALT);
      rout(people);
      holdToll(state, siege, place, people);
      strike(attack, onUs);
    }
    muster(attacker, attack);
    battle.attackersLost = attack.dead;
    battle.attackerHurt = attack.hurt;
    // A soldier who was beaten and spared is still one of the army's, though out of the fight.
    const stood = target.soldiers;
    target.soldiers = Math.max(0, stood - defence.killedSoldiers);
    target.kit.bows = Math.max(0, target.kit.bows - defence.killedBows);
    target.kit.swords = Math.max(0, target.kit.swords - defence.killedSwords);
    sinkBoats(target.kit, stood, target.soldiers);
    target.morale = defence.morale;
    record(battle, defence);
    ending = endingOf(attack, defence, battle.posture);
  }
  if (ending === null) return;

  drop(state, battle);
  attacker.order = null;
  halt(attacker);
  // The fight the enemy had for a settlement, if it has not ended this tick.
  const besieged = siegeBy(state, target.id);
  const prize = besieged ? (state.settlements[besieged.settlement] ?? null) : null;
  switch (ending) {
    case 'repulsed':
      cheer(target);
      addReport(state, 'repulsed', attacker.id, -1, 0, 0, fight());
      fleeFrom(state, attacker, target.x, target.y);
      // The enemy has beaten off the army that fell on it while it fought for a place, and the
      // place is his: that was what he was about. Unless it was the beaten army's own
      // leader's place, whose people were on its side: they fight on for it.
      if (besieged && prize && prize.owner !== attacker.owner) {
        target.order = null;
        standDown(state, besieged, prize);
        take(state, besieged, target, prize);
      }
      break;
    case 'yielded': {
      // Everyone who is still alive lays down his arms, those who were spared with the rest.
      // One in two goes over to the victor, bringing his rations; the others go home.
      const joined = joining(target.soldiers);
      attacker.food += Math.floor((target.food * joined) / (target.soldiers + 1));
      attacker.soldiers += joined;
      cheer(attacker);
      addReport(state, 'surrendered', attacker.id, -1, joined, 0, fight());
      removeArmy(state, target);
      // Its captain may get away all the same.
      captainGetsAway(state, target);
      // The place it fought for is nobody's prize: its people go home as shaken as they are,
      // and whoever wants it has to attack it.
      if (besieged && prize) standDown(state, besieged, prize);
      break;
    }
    case 'wipedOut':
      cheer(attacker);
      addReport(state, 'destroyed', attacker.id, -1, 0, 0, fight());
      removeArmy(state, target);
      captainGetsAway(state, target);
      if (besieged && prize) standDown(state, besieged, prize);
      break;
  }
}

/** How an attack would end if it were fought out as things stand now. */
export interface Forecast {
  /** What the attack would come to: the report it would end with. */
  end: 'captured' | 'repulsed' | 'surrendered' | 'destroyed';
  /** How many stand against the attack at this moment. */
  defenders: number;
  /** How many of the attackers would be killed from now on, and how many of those attacked. */
  lost: number;
  fallen: number;
  /** How many of those attacked would be struck down and left alive from now on. */
  spared: number;
  /** How many of those attacked would be alive when it is over, on their feet or not. */
  alive: number;
  /** For a settlement that would be taken: the loyalty it would be left with. Otherwise 0. */
  loyalty: number;
  /** For an army that would lay down its arms: how many of its soldiers would join the victor. */
  joined: number;
}

/**
 * Fights it out on paper, from the `from`th tick of the fight on. Returns how it ends; the
 * forces are left as they would stand then.
 */
function playOut(attack: Force, defence: Force, posture: Posture, from: number): Ending {
  for (let tick = from; tick < from + FORESIGHT_TICKS; tick++) {
    const ending = endingOf(attack, defence, posture);
    if (ending !== null) return ending;
    exchange(attack, defence, tick);
  }
  // Two sides too weak to hurt each other: the attack comes to nothing.
  return 'repulsed';
}

/**
 * What an attack on a settlement would come to at this posture, as things stand: the people,
 * the food and the morale of this moment. A fight already going on is followed from where it
 * stands.
 */
export function foreseeAssault(state: GameState, army: Army, settlement: Settlement, posture: Posture): Forecast {
  const running = state.battles.find(
    (battle) => battle.attacker === army.id && battle.settlement === settlement.id,
  );
  // A fight not begun yet is foretold as the next to begin: every villager's chances are drawn
  // by the number of his fight.
  const battle = running ? { ...running, posture } : { ...siegeFor(army, settlement, posture), id: state.nextBattleId };
  const attack = assaultForce(battle, army);
  const defence = settlementDefence(battle, settlement);
  const defenders = defence.soldiers + defence.militia;
  const lostBefore = attack.dead;
  const fallenBefore = defence.dead;
  const sparedBefore = defence.spared;
  const ending = playOut(attack, defence, posture, battle.ticks);
  const taken = ending !== 'repulsed';
  const killed = villagersKilled(battle, defence.militia, defence.spared, defence.sparedSoldiers);
  return {
    end: taken ? 'captured' : 'repulsed',
    defenders,
    lost: attack.dead - lostBefore,
    fallen: defence.dead - fallenBefore,
    spared: defence.spared - sparedBefore,
    alive: defence.soldiers + defence.militia + defence.spared,
    loyalty: taken ? loyaltyTaken(settlement, battle.mustered, killed) : 0,
    joined: 0,
  };
}

/**
 * What an attack on another army would come to at this posture, as things stand. While the two
 * are still apart the ground is taken as level, with the enemy where he stands now.
 */
export function foreseeClash(state: GameState, army: Army, target: Army, posture: Posture): Forecast {
  const { world } = state;
  const running = state.battles.find((battle) => battle.attacker === army.id && battle.army === target.id);
  const battle = running ? { ...running, posture } : clashFor(army, target, posture);
  const targetTile = armyTile(world, target);
  const near = tilesApart(world, armyTile(world, army), targetTile) <= BATTLE_REACH;
  const tile = near ? armyTile(world, army) : targetTile;
  const attack = attackForce(world, battle, army, tile, targetTile);
  // Nobody can say yet what ground the attacker will come over: it counts as plain and level.
  if (!near) attack.ground = 100;
  const defence = armyDefence(world, battle, target, targetTile, tile);
  const defenders = defence.soldiers;
  const lostBefore = attack.dead;
  const fallenBefore = defence.dead;
  const sparedBefore = defence.spared;
  const ending = playOut(attack, defence, posture, battle.ticks);
  const ends = { repulsed: 'repulsed', yielded: 'surrendered', wipedOut: 'destroyed' } as const;
  const alive = defence.soldiers + defence.spared;
  return {
    end: ends[ending],
    defenders,
    lost: attack.dead - lostBefore,
    fallen: defence.dead - fallenBefore,
    spared: defence.spared - sparedBefore,
    alive,
    loyalty: 0,
    joined: ending === 'yielded' ? joining(alive) : 0,
  };
}
