import { armyCalled, armyInWords, armyName, leaderInWords, leaderName } from '../render/owners';
import { PLAYER, hasGotAway, type Army } from '../sim/armies';
import { BREAK_BELOW, attackOf, canAttack, isFighting, siegeOf, type Battle } from '../sim/battles';
import { TICKS_PER_DAY } from '../sim/calendar';
import { craftTicks, isMined, isSpent } from '../sim/crafts';
import type { Item } from '../sim/kit';
import { moodOf } from '../sim/loyalty';
import { leadArmy, messengerTicks } from '../sim/messengers';
import { foresee, type OrderKind, type Outcome } from '../sim/orders';
import { POSTURE_NAMES, Posture, shareOf } from '../sim/posture';
import { NOBODY, RESTED_MORALE, ableAdults, type Settlement } from '../sim/settlements';
import type { GameState } from '../sim/state';
import type { BattleContent } from './battlePanel';
import type { WheelContent, WheelItem } from './wheel';
import { capital, plural, spanInWords } from './words';

const POSTURES = [Posture.Passive, Posture.Neutral, Posture.Aggressive] as const;

/** The ids of the wheel's items for a plain march and for an attack on an army. */
export const MOVE = 'move';
export const ATTACK = 'attack';

/** How much a posture takes or leaves, in words. */
const SHARE_WORDS: Record<Posture, string> = {
  [Posture.Passive]: 'a quarter',
  [Posture.Neutral]: 'half',
  [Posture.Aggressive]: 'all',
};

/**
 * The three ways of fighting an attack, one for each posture: what each is called, and what it
 * means, as the end of a sentence.
 */
export const ATTACK_MODES: Record<Posture, string> = {
  [Posture.Passive]: 'no killing',
  [Posture.Neutral]: 'they yield',
  [Posture.Aggressive]: 'no mercy',
};
const ATTACK_WAYS: Record<Posture, string> = {
  [Posture.Passive]: 'is held back and kills nobody',
  [Posture.Neutral]: 'is fought until they yield, and kills some',
  [Posture.Aggressive]: 'goes for the kill and shows no mercy',
};
/** The same in a few words, for the buttons of the battle panel: how hard, and whom it spares. */
const ATTACK_MEANS: Record<Posture, string> = {
  [Posture.Passive]: 'weakest, spares everyone',
  [Posture.Neutral]: 'stronger, kills some',
  [Posture.Aggressive]: 'strongest, kills all it strikes',
};

/**
 * What the wheel says of an attack before it is ordered: the way it would be fought. Nothing
 * foretells a fight to the player, before it or during it: how it goes is to be seen on the
 * field, in who falls.
 */
function attackCaption(posture: Posture): string {
  return `${capital(ATTACK_MODES[posture])}: the attack ${ATTACK_WAYS[posture]}.`;
}

/** What the wheel says of an attack that is being fought already. */
function fightingCaption(posture: Posture): string {
  return `The fight is on. ${attackCaption(posture)} Watch who falls.`;
}

/** Line drawings for a 24 by 24 box; the style sheet gives them their stroke. */
const ICONS: Record<string, string> = {
  // An arrow to a spot.
  move: '<path d="M5 19 18 6"/><path d="M10 6h8v8"/>',
  // Two crossed swords.
  attack:
    '<path d="M4 4l11 11"/><path d="M20 4 9 15"/><path d="M12.5 17.5l5-5"/><path d="M11.5 17.5l-5-5"/>' +
    '<path d="M15 15l4.5 4.5"/><path d="M9 15l-4.5 4.5"/>',
  // An ear of grain.
  gather:
    '<path d="M12 21V7"/><path d="M12 7c-2-.8-2.6-2.6-2.4-4.5 1.8.4 2.6 2 2.4 4.5z"/>' +
    '<path d="M12 7c2-.8 2.6-2.6 2.4-4.5-1.8.4-2.6 2-2.4 4.5z"/>' +
    '<path d="M12 12c-2.2-.4-3.6-1.8-4-4"/><path d="M12 12c2.2-.4 3.6-1.8 4-4"/>' +
    '<path d="M12 17c-2.2-.4-3.6-1.8-4-4"/><path d="M12 17c2.2-.4 3.6-1.8 4-4"/>',
  // A basket being filled.
  supply: '<path d="M4 12h16l-2 8H6z"/><path d="M12 3v6"/><path d="M9 6.5 12 9.5l3-3"/>',
  // A figure and a plus.
  recruit: '<circle cx="9.5" cy="8" r="3"/><path d="M3.5 20c0-3.6 2.6-6 6-6s6 2.4 6 6"/><path d="M19 5v6M16 8h6"/>',
  // A shield.
  garrison: '<path d="M12 3 19 6v5c0 4.6-2.8 8-7 10-4.2-2-7-5.4-7-10V6z"/>',
  // An arrow turning back.
  recall: '<path d="M9 6 4 11l5 5"/><path d="M4 11h10a5 5 0 0 1 0 10h-3"/>',
  // A hammer.
  produce: '<path d="M13.5 4.5l6 6-2.6 2.6-6-6z"/><path d="M12.2 8.8 4.5 16.5l3 3 7.7-7.7"/>',
};

interface OrderEntry {
  kind: OrderKind;
  label: string;
  code: string;
  keyLabel: string;
}

const ORDERS: readonly OrderEntry[] = [
  { kind: 'attack', label: 'Attack', code: 'KeyA', keyLabel: 'A' },
  { kind: 'gather', label: 'Gather', code: 'KeyG', keyLabel: 'G' },
  { kind: 'supply', label: 'Leave food', code: 'KeyL', keyLabel: 'L' },
  { kind: 'recruit', label: 'Recruit', code: 'KeyR', keyLabel: 'R' },
  { kind: 'garrison', label: 'Garrison', code: 'KeyN', keyLabel: 'N' },
  { kind: 'recall', label: 'Recall', code: 'KeyC', keyLabel: 'C' },
  { kind: 'produce', label: 'Make', code: 'KeyB', keyLabel: 'B' },
];

const MOVE_ITEM: WheelItem = {
  id: MOVE,
  label: 'Move',
  detail: '',
  code: 'KeyM',
  keyLabel: 'M',
  icon: ICONS.move!,
  enabled: true,
  caption: 'March to this spot.',
};

/**
 * How an order gets to an army: at once to the one the player leads himself, by messenger to
 * a captain, with how long that takes as things stand. Empty while the player has one army
 * only, and nothing needs saying.
 */
export function wayOfOrders(state: GameState, army: Army): string {
  if (state.armies.filter((other) => other.owner === army.owner).length < 2) return '';
  if (army.lead) return 'For your own army';
  const from = leadArmy(state, army.owner);
  if (!from) return `For ${army.name}`;
  const ticks = messengerTicks(state, from, army);
  if (ticks === null) return `For ${army.name} · no way there for a messenger`;
  if (ticks === 0) return `For ${army.name}, who is beside you`;
  return `For ${army.name} · by messenger, ${spanInWords(ticks)}`;
}

function loyaltyNote(outcome: Outcome): string {
  return outcome.loyalty > 0 ? ` Loyalty −${outcome.loyalty}.` : '';
}

/** Why an army will not attack at all. */
function unwilling(army: Army): string {
  return army.soldiers === 0
    ? 'You have no soldiers to attack with.'
    : `Your soldiers have no heart for an attack until their morale is back to ${BREAK_BELOW}.`;
}

/** Why there is nothing more to make of each item. */
const FULL: Record<Item, string> = {
  bows: 'Every soldier without a weapon has a bow already.',
  swords: 'The captain and every soldier without a weapon have swords already.',
  boats: 'Everyone has a boat already.',
  cannon: 'The army has its cannon already: there is only the one.',
};

/** A sentence on what an order will do, or on why it will do nothing. */
function captionFor(
  state: GameState,
  kind: OrderKind,
  outcome: Outcome,
  army: Army,
  settlement: Settlement,
  posture: Posture,
): string {
  if (outcome.verdict === 'refused') return `${settlement.name} is hostile and hands over nothing.`;
  if (outcome.verdict === 'held') return `${leaderName(settlement.owner)} holds ${settlement.name}: it hands over nothing.`;
  if (outcome.verdict === 'notYours') return 'Only in a settlement of your own.';
  if (outcome.verdict === 'ownAlready') return `${settlement.name} is yours already.`;
  if (outcome.verdict === 'unwilling') return unwilling(army);
  if (outcome.verdict === 'nothingMade') return `Nothing is made in ${settlement.name}.`;
  if (outcome.verdict === 'spent') {
    return isMined(settlement)
      ? `The mine of ${settlement.name} is worked out.`
      : `No wood is left within reach of ${settlement.name}.`;
  }
  const share = SHARE_WORDS[posture];
  const { amount } = outcome;
  switch (kind) {
    case 'attack':
      if (attackOf(state, army.id)?.settlement === settlement.id) return fightingCaption(posture);
      // Who stands against the attack is no secret; how it would go is not told.
      if (amount === 0) return `Nobody in ${settlement.name} can bear arms: it gives in without a fight.`;
      return `${plural(amount, 'defender', 'defenders')} would take up arms. ${attackCaption(posture)}`;
    case 'gather': {
      if (settlement.food === 0) return 'The store is empty.';
      if (amount === 0) return 'Your packs are full.';
      const stripped = outcome.fields > 0 ? ` Strips ${plural(outcome.fields, 'field', 'fields')}.` : '';
      const mouths = settlement.population + settlement.garrison;
      const left = mouths > 0 ? Math.floor((settlement.food - amount) / mouths) : 0;
      // Packs with little room left take less than the posture asks for.
      const taking =
        amount < shareOf(settlement.food, posture)
          ? `Take ${amount} food, all your packs can hold`
          : `Take ${share} of the store: ${amount} food`;
      const leaving = left === 0 ? 'leaving nothing to eat' : `leaving ${plural(left, 'day', 'days')}`;
      return `${taking}, ${leaving}.${stripped}${loyaltyNote(outcome)}`;
    }
    case 'supply':
      if (army.food === 0) return 'Your packs are empty.';
      if (amount === 0) return 'The store is full.';
      return `Leave up to ${share} of your food in the store: ${amount}.`;
    case 'recruit':
      if (amount === 0) return 'Nobody here is fit to join at this posture.';
      return `Take ${share} of the ${ableAdults(settlement)} able adults: ${amount} join you.${loyaltyNote(outcome)}`;
    case 'garrison':
      if (amount === 0) return 'You have no soldiers to leave at this posture.';
      return `Leave ${share} of your soldiers to hold ${settlement.name}: ${amount}.`;
    case 'produce': {
      const item = settlement.makes ?? 'bows';
      if (amount === 0) return FULL[item];
      const each = spanInWords(craftTicks(settlement));
      // A mine does not last for ever: how much it can still give is worth knowing beforehand.
      // Kept short: on a phone on its side there is room for three lines under the wheel.
      const ore = settlement.ore + settlement.stock;
      if (item === 'cannon') {
        return `Cast the cannon here: ${each}. It is the captain's, and there is only the one. The mine has ore for ${ore}.`;
      }
      return (
        `Make ${item} here, one after another: ${amount} to make, ${each} each${isMined(settlement) ? `, ore for ${ore}` : ''}. ` +
        'The army works until it is sent elsewhere.'
      );
    }
    case 'recall':
      if (amount === 0) return 'Nobody to call back at this posture.';
      return `Call ${share} of the garrison back to the army: ${amount} of ${settlement.garrison}.`;
  }
}

/**
 * What is made in a settlement: in a word or two for its name tag, and as the readouts say
 * it. Null where nothing is made.
 */
export function craftOf(settlement: Settlement): { tag: string; line: string } | null {
  const item = settlement.makes;
  if (item === null) return null;
  const mined = isMined(settlement);
  if (isSpent(settlement)) {
    return mined
      ? { tag: 'no ore left', line: 'mine worked out' }
      : { tag: 'no wood left', line: `no wood left for ${item}` };
  }
  return {
    tag: item,
    line: mined ? `makes ${item} · ore for ${settlement.ore + settlement.stock}` : `makes ${item}`,
  };
}

/** The heart of the people of a place, where a fight lately has left them with less than they have rested. */
function shaken(settlement: Settlement): string {
  return settlement.morale < RESTED_MORALE ? ` · morale ${settlement.morale}` : '';
}

/** Whose a settlement is, as the wheel and the readout say it. */
export function standingOf(settlement: Settlement): string {
  if (settlement.owner === PLAYER) return 'yours';
  return settlement.owner === NOBODY ? 'independent' : `held by ${leaderInWords(settlement.owner)}`;
}

/**
 * What the command wheel offers when the player points at a settlement: a plain march, and the
 * orders the army can carry out there, each with what it would do at the posture chosen.
 */
export function orderMenu(state: GameState, army: Army, settlement: Settlement, posture: Posture): WheelContent {
  const own = settlement.owner === army.owner;
  const items: WheelItem[] = [MOVE_ITEM];
  for (const entry of ORDERS) {
    // Nobody attacks his own settlement, and there is nobody to call back from one without a garrison.
    if (entry.kind === 'attack' && own) continue;
    if (entry.kind === 'recall' && !(own && settlement.garrison > 0)) continue;
    const outcome = foresee(state, army, settlement, entry.kind, posture);
    // A place with nobody to defend it can still be attacked: that is how it is taken.
    const possible = outcome.verdict === 'ok' && (outcome.amount > 0 || entry.kind === 'attack');
    // Most orders show how much they would move; an attack shows how it would be fought.
    const detail = entry.kind === 'attack' ? ATTACK_MODES[posture] : String(outcome.amount);
    items.push({
      id: entry.kind,
      // The item for making things is named after what is made here.
      label: entry.kind === 'produce' && settlement.makes ? capital(settlement.makes) : entry.label,
      detail: outcome.verdict === 'ok' ? detail : '',
      code: entry.code,
      keyLabel: entry.keyLabel,
      icon: ICONS[entry.kind]!,
      enabled: possible,
      caption: captionFor(state, entry.kind, outcome, army, settlement, posture),
    });
  }

  const craft = craftOf(settlement);
  const guard =
    (settlement.garrison > 0 ? ` · garrison ${settlement.garrison}` : '') + (craft ? ` · ${craft.line}` : '');
  const attacking = own ? '' : ` An attack ${ATTACK_WAYS[posture]}.`;
  return {
    title: `${settlement.name} · ${standingOf(settlement)} · ${moodOf(settlement.loyalty)}`,
    note: wayOfOrders(state, army),
    // A place somebody is fighting for is not counted while the fight lasts, unless it is the army's own.
    caption:
      siegeOf(state, settlement.id) && !own
        ? 'under attack'
        : `${plural(settlement.population, 'person', 'people')} · store ${settlement.food} · loyalty ${settlement.loyalty}${shaken(settlement)}${guard}`,
    items,
    centre: {
      label: capital(POSTURE_NAMES[posture]),
      detail: SHARE_WORDS[posture],
      level: posture,
      caption: `${capital(POSTURE_NAMES[posture])}: orders take or leave ${SHARE_WORDS[posture]}.${attacking} Press to change.`,
    },
  };
}

/**
 * What the command wheel offers when the player points at an enemy army: a plain march to the
 * spot, or an attack, with the way it would be fought at the posture chosen.
 */
export function attackMenu(state: GameState, army: Army, target: Army, posture: Posture): WheelContent {
  const willing = canAttack(army);
  const fighting = attackOf(state, army.id)?.army === target.id;
  const way = fighting ? fightingCaption(posture) : attackCaption(posture);
  const fed = target.food > 0 ? 'fed' : 'hungry';
  // An army in a fight cannot be counted, nor its heart read.
  const busy = isFighting(state, target.id);
  // One that has just been beaten back is running, and cannot be caught yet.
  const away = hasGotAway(state, target);
  const days = Math.max(1, Math.ceil((target.safeUntil - state.tick) / TICKS_PER_DAY));
  return {
    title: busy
      ? armyName(target.owner)
      : `${armyName(target.owner)} · ${plural(target.soldiers, 'soldier', 'soldiers')}`,
    note: wayOfOrders(state, army),
    caption: busy
      ? 'in a fight'
      : `morale ${target.morale} · ${fed} · against your ${plural(army.soldiers, 'soldier', 'soldiers')}`,
    items: [
      MOVE_ITEM,
      {
        id: ATTACK,
        label: 'Attack',
        detail: willing ? ATTACK_MODES[posture] : '',
        code: 'KeyA',
        keyLabel: 'A',
        icon: ICONS.attack!,
        enabled: willing,
        caption: !willing
          ? unwilling(army)
          : away
            ? `It has just been beaten back and is running: nobody can fall on it for ${plural(days, 'more day', 'more days')}. Your army will keep after it.`
            : way,
      },
    ],
    centre: {
      label: capital(POSTURE_NAMES[posture]),
      detail: ATTACK_MODES[posture],
      level: posture,
      caption: `${capital(POSTURE_NAMES[posture])}: the attack ${ATTACK_WAYS[posture]}. Press to change.`,
    },
  };
}

/**
 * What the battle panel shows while an army of the player's is attacking: the three ways of
 * fighting on, and what each means. It does not say how the fight stands or how it would end:
 * the player sees that on the field, in who falls on which side. `posture` is the way it is
 * fought now, and `pending` another way that a messenger is bringing a captain, or null.
 */
export function battleMenu(
  state: GameState,
  army: Army,
  battle: Battle,
  posture: Posture,
  pending: Posture | null,
): BattleContent {
  const settlement = state.settlements[battle.settlement];
  const target = state.armies.find((candidate) => candidate.id === battle.army);
  return {
    title: settlement
      ? `${capital(armyCalled(army))} attacks ${settlement.name}`
      : `${capital(armyCalled(army))} fights ${armyInWords(target?.owner ?? -1)}`,
    note:
      pending !== null
        ? `A messenger is on the way to ${army.name}: ${ATTACK_MODES[pending]}.`
        : army.lead
          ? ''
          : `${army.name} is told by messenger: a change takes a while to arrive.`,
    choices: POSTURES.map((way) => ({
      label: capital(ATTACK_MODES[way]),
      level: way,
      means: ATTACK_MEANS[way],
    })),
    chosen: posture,
    pending,
  };
}
