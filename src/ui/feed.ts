import { armyCalled, armyInWords, isMany, leaderInWords, leaderName, ownerCss } from '../render/owners';
import { PLAYER } from '../sim/armies';
import { isMined } from '../sim/crafts';
import type { Report } from '../sim/reports';
import { NOBODY } from '../sim/settlements';
import type { GameState } from '../sim/state';
import { Sky } from '../sim/weather';
import { POINTS_PER_TILE } from '../sim/world/world';
import { capital, plural, spanInWords } from './words';

/** Something to tell the player: the words, and how the notice looks and what it leads to. */
export interface Notice {
  text: string;
  /** The colour of the leader whose doing it was, as a style sheet wants it; null for nobody's. */
  colour: string | null;
  /** Bad news for the player: it stands out. */
  alarm: boolean;
  /** Worth a mark on the small map. */
  marked: boolean;
  /** Where it happened, in tiles from the map's corner, if it happened anywhere. */
  at: { x: number; y: number } | null;
}

export interface Feed {
  /** Adds a notice; it fades and goes after a few seconds. */
  push(notice: Notice): void;
}

/** How many notices show at once, and how long each stays. */
const MOST = 5;
const STAY_MS = 9000;
const FADE_MS = 600;

/**
 * Short notices of what has just happened, newest at the bottom. Each has an edge in the
 * colour of the leader whose doing it was. One that happened somewhere can be pressed:
 * `look` is then called with the spot.
 */
export function createFeed(container: HTMLElement, look: (at: { x: number; y: number }) => void): Feed {
  // Each notice hangs askew the other way from the one before it, and keeps that while it stays.
  let other = false;
  return {
    push(notice) {
      const at = notice.at;
      const item = document.createElement(at ? 'button' : 'div');
      item.className = 'feed-item';
      item.classList.toggle('is-other', other);
      other = !other;
      item.textContent = notice.text;
      item.classList.toggle('is-alarm', notice.alarm);
      if (notice.colour !== null) item.style.setProperty('--edge', notice.colour);
      if (at) {
        (item as HTMLButtonElement).type = 'button';
        item.title = 'Look there';
        item.addEventListener('click', () => {
          look(at);
          // The keys of the game go on working: the notice does not keep them for itself.
          item.blur();
        });
      }
      container.append(item);
      while (container.childElementCount > MOST) container.firstElementChild?.remove();
      window.setTimeout(() => item.classList.add('is-leaving'), STAY_MS);
      window.setTimeout(() => item.remove(), STAY_MS + FADE_MS);
    },
  };
}

/**
 * A report of a fight, put into words. The player's own attacks are told from the player's
 * side, by whichever of his armies made them; an attack on him or on a place of his is told
 * as it strikes him; and of a fight between others only what changes the map is told at all.
 */
function describeFight(state: GameState, report: Report, place: string | null): string | null {
  const { lost, fallen, amount } = report;
  const mine = report.by === PLAYER;
  const onMe = !mine && report.against === PLAYER;
  const band = state.armies.find((army) => army.id === report.army);
  // Which army attacked: the player's own, one of his captains', or somebody else's.
  const attacker = band && mine ? armyCalled(band) : armyInWords(report.by);
  const captain = band && mine && band.name !== '' ? band.name : null;
  // "The raiders attack", but "Tolgar's army attacks".
  const they = (one: string, many: string): string => (isMany(report.by) ? many : one);
  // An army of the player's that was attacked is gone, or may be, by the time this is told.
  const enemy = onMe ? 'an army of yours' : armyInWords(report.against);
  const their = isMany(report.against) ? 'their' : 'its';
  // Who was attacked: a settlement by its name, an army by whose it is.
  const target = place ?? enemy;
  const winner = leaderInWords(report.by);
  // Only the dead are counted here. Whoever was struck down and spared is alive.
  const dead = (count: number): string => (count === 0 ? 'none' : String(count));
  const toll = capital(
    mine
      ? `${dead(lost)} of yours died, ${dead(fallen)} of theirs.`
      : onMe
        ? `${dead(lost)} of theirs died, ${dead(fallen)} of yours.`
        : `${dead(lost)} of the attackers died, ${dead(fallen)} of the others.`,
  );
  switch (report.kind) {
    case 'attacked':
      if (!mine && !onMe) return null;
      if (place) {
        return mine
          ? `${capital(attacker)} attacks ${place}: ${plural(amount, 'defender takes', 'defenders take')} up arms.`
          : `${capital(attacker)} ${they('attacks', 'attack')} ${place}, which is yours.`;
      }
      return mine
        ? `${capital(attacker)} falls on ${enemy}: ${plural(amount, 'soldier', 'soldiers')}.`
        : `${capital(attacker)} ${they('falls', 'fall')} on ${enemy}.`;
    case 'captured': {
      // Where nobody died there is no toll to tell: the place was walked into, or yielded.
      // Those of its people who ran are alive, and are told apart from the dead.
      const ran = report.fled ? ` ${plural(report.fled, 'villager', 'villagers')} fled.` : '';
      if (onMe) return `You have lost ${place} to ${winner}.${lost + fallen > 0 ? ` ${toll}` : ''}${ran}`;
      if (!mine) return `${place} has fallen to ${winner}.`;
      // Nobody stood up to defend it: there was no fight at all.
      return amount === 0 ? `${place} gave in without a fight and is yours.` : `${place} is yours. ${toll}${ran}`;
    }
    case 'repulsed':
      if (!mine && !onMe) return null;
      return mine
        ? `${capital(attacker)} was beaten back from ${target}: ${plural(lost, 'soldier', 'soldiers')} died and the rest ran.`
        : `${capital(target)} beat off ${attacker}. ${toll}`;
    case 'surrendered':
      if (mine) {
        return `${capital(enemy)} laid down ${their} arms; ${plural(amount, 'soldier', 'soldiers')} joined ${captain ?? 'you'}. ${toll}`;
      }
      return onMe
        ? `${capital(enemy)} laid down its arms to ${attacker}; ${plural(amount, 'soldier', 'soldiers')} went over. ${toll}`
        : `${capital(enemy)} laid down ${their} arms to ${attacker}.`;
    case 'destroyed':
      if (mine) return `${capital(enemy)} ${isMany(report.against) ? 'are' : 'is'} wiped out. ${toll}`;
      return onMe
        ? `${capital(enemy)} is wiped out by ${attacker}. ${toll}`
        : `${capital(enemy)} ${isMany(report.against) ? 'are' : 'is'} wiped out by ${attacker}.`;
    case 'brokeOff':
      if (!mine && !onMe) return null;
      return `${capital(attacker)} broke off the attack on ${target}.`;
    default:
      return null;
  }
}

/** The kinds of report that tell of a fight; `describeFight` words them, or keeps them back. */
const FIGHTS: readonly Report['kind'][] = ['attacked', 'captured', 'repulsed', 'surrendered', 'destroyed', 'brokeOff'];

/**
 * A report from the rules, put into words for the player. Returns null for what is none of his
 * business, such as the orders and the messengers of another leader.
 */
export function describeReport(state: GameState, report: Report): string | null {
  const settlement = state.settlements[report.settlement];
  const name = settlement?.name ?? 'the settlement';
  if (FIGHTS.includes(report.kind)) return describeFight(state, report, settlement?.name ?? null);
  const { amount } = report;
  const band = state.armies.find((army) => army.id === report.army);
  // Which of the player's armies it is about: his own, or a captain's by the captain's name.
  const army = band ? armyCalled(band) : 'your army';
  const captain = band && band.name !== '' ? band.name : 'the captain';
  const theirs = report.owner !== PLAYER;
  const leader = leaderName(report.owner);
  // What happens to another leader is his own affair, but for what changes the island.
  switch (report.kind) {
    case 'revolt':
      return theirs
        ? `${name} has risen against ${leader} and is independent again.`
        : `${name} has risen against you and is independent again.`;
    case 'beaten':
      // The player's own end is told by more than a line in the feed.
      return theirs ? `${leader} is beaten: not a soldier is left to him, and no settlement.` : null;
    case 'returned':
      return theirs
        ? `${leader} has got away to ${name}, alone.`
        : `You have got away to ${name}, alone. Raise a new army there.`;
    case 'escaped':
      // What becomes of another leader's captains is his own affair.
      return theirs ? null : `${captain} has got away to ${name}, alone, with an army still to raise.`;
    case 'fell':
      return theirs ? null : `${report.name || 'The captain'} did not get away.`;
    case 'weather':
      // The weather is everybody's.
      if (amount === Sky.Rain) return 'Rain: marches and messengers are slower.';
      if (amount === Sky.Snow) return 'Snow: marches and messengers are much slower.';
      return 'The sky has cleared.';
    default:
      break;
  }
  if (theirs) return null;
  switch (report.kind) {
    case 'gathered':
      if (amount === 0) return `Nothing gathered at ${name}.`;
      return report.fields > 0
        ? `Gathered ${amount} food at ${name}; ${plural(report.fields, 'field', 'fields')} stripped.`
        : `Gathered ${amount} food at ${name}.`;
    case 'supplied':
      return amount === 0 ? `No food left at ${name}.` : `Left ${amount} food at ${name}.`;
    case 'recruited':
      return amount === 0
        ? `Nobody joined at ${name}.`
        : `${plural(amount, 'villager', 'villagers')} of ${name} joined ${army}.`;
    case 'garrisoned':
      return amount === 0
        ? `No soldiers left at ${name}.`
        : `${plural(amount, 'soldier now holds', 'soldiers now hold')} ${name}.`;
    case 'recalled':
      return amount === 0
        ? `Nobody called back from ${name}.`
        : `${plural(amount, 'soldier', 'soldiers')} from ${name} rejoined ${army}.`;
    case 'refused':
      return `${name} is hostile and hands over nothing.`;
    case 'held':
      return `${name} is ${settlement ? leaderInWords(settlement.owner) : 'another leader'}'s and hands over nothing.`;
    case 'notYours':
      return `${name} is not yours: the order was not carried out.`;
    case 'noWay':
      return 'There is no way there on foot.';
    case 'deserted':
      return `${plural(amount, 'soldier has', 'soldiers have')} deserted the garrison of ${name}.`;
    case 'unwilling':
      return `${capital(army)} is in no state to attack.`;
    case 'ownAlready':
      return `${name} is yours already.`;
    case 'captain':
      // One the player has kept from an island before is known by his stripes.
      return band && band.stripes > 0
        ? `${captain}, with ${plural(band.stripes, 'stripe', 'stripes')} from the islands before, comes forward at ${name} to lead an army for you again. It has no soldiers yet.`
        : `${captain} of ${name} comes forward to lead an army for you. It has no soldiers yet.`;
    case 'dispatched':
      return amount === 0
        ? `${captain} is beside you and has the order.`
        : `A messenger sets out for ${captain}: ${spanInWords(amount)}.`;
    case 'delivered':
      // Told already where the two stand side by side.
      return amount === 0 ? null : `${captain} has the order.`;
    case 'undelivered':
      return `No messenger can reach ${captain}: the order is lost.`;
    case 'produced': {
      const item = settlement?.makes ?? 'items';
      if (amount === 0) return `Nothing more to make at ${name}: everyone who can carry one has one.`;
      return item === 'cannon'
        ? `${capital(army)} has its cannon, cast at ${name}.`
        : `${capital(army)} has made ${amount} ${item} at ${name}: everyone who can carry one has one.`;
    }
    case 'nothingMade':
      return `Nothing is made in ${name}.`;
    case 'spent': {
      const item = settlement?.makes ?? 'items';
      const why = settlement && isMined(settlement) ? 'the mine is worked out' : 'no wood is left within reach';
      return amount === 0
        ? `Nothing can be made at ${name}: ${why}.`
        : `${capital(army)} has made ${amount} ${item} at ${name}, and no more: ${why}.`;
    }
    case 'leftBehind':
      return `${capital(army)} takes to the water: ${plural(amount, 'soldier has', 'soldiers have')} no boat and ${amount === 1 ? 'stays' : 'stay'} on the shore.`;
    case 'rejoined':
      return `${plural(amount, 'soldier is', 'soldiers are')} back with ${army}.`;
    case 'sheep':
      return `${capital(army)} has killed a sheep: ${amount} food.`;
    default:
      return 'Something has happened.';
  }
}

/** The kinds of report that are worth a mark on the small map though they are no bad news. */
const MARKED: readonly Report['kind'][] = ['captured', 'revolt', 'captain', 'returned', 'escaped'];

/**
 * A report as a notice for the feed: its words, whose doing it was, whether it is bad news for
 * the player, and where it happened. Null for what is none of the player's business.
 */
export function noticeOf(state: GameState, report: Report): Notice | null {
  const text = describeReport(state, report);
  if (text === null) return null;
  const fight = FIGHTS.includes(report.kind);
  // The attacker's doing in a fight; nobody's where a place has risen or the sky has turned.
  const whose = fight ? report.by : report.kind === 'revolt' || report.kind === 'weather' ? NOBODY : report.owner;
  const alarm =
    (fight && report.against === PLAYER && report.by !== PLAYER) ||
    (report.owner === PLAYER && (report.kind === 'revolt' || report.kind === 'deserted' || report.kind === 'fell'));
  const settlement = state.settlements[report.settlement];
  const band = state.armies.find((army) => army.id === report.army);
  return {
    text,
    colour: whose < 0 ? null : ownerCss(whose),
    alarm,
    marked: alarm || MARKED.includes(report.kind),
    // At the settlement it is about; failing that, where the army it is about stands now.
    at: settlement
      ? { x: settlement.x + 0.5, y: settlement.y + 0.5 }
      : band
        ? { x: band.x / POINTS_PER_TILE + 0.5, y: band.y / POINTS_PER_TILE + 0.5 }
        : null,
  };
}
