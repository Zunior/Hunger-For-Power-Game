import { PLAYER } from './sim/armies';
import { TICKS_PER_DAY } from './sim/calendar';
import { ISLANDS, createIsland, isOpen, islandPlan } from './sim/campaign';
import { leaderCommands } from './sim/rivals';
import { MOST_RIVALS, createGame, type GameOptions, type GameState } from './sim/state';
import { step } from './sim/step';
import type { Campaign } from './storage/campaign';
import { isSlot, type ReadTrouble, type SavedView, type Saves, type Slot } from './storage/saves';

/**
 * How a game is begun. A page plays one game: the first is begun on the page as it stands, and
 * every other on a fresh page, which is told what to begin by a note left for it.
 */

/**
 * Things a game can be begun with for looking at it, asked for in the address and by no menu:
 * so many days already gone, a band of raiders, captains, weapons in hand, and the computer
 * leading the player's armies too.
 */
export interface Trial {
  day: number;
  raiders: number;
  captains: number;
  kit: { bows: number; swords: number; boats: number; cannon: boolean };
  watching: boolean;
}

/** What to begin: a new game on an island, an island of the campaign, or a game that was saved. */
export type Start =
  | { kind: 'new'; seed: number; rivals: number; weather: boolean; trial?: Trial }
  | { kind: 'island'; island: number; trial?: Trial }
  | { kind: 'load'; slot: Slot };

/** A game ready to be played, and how to look at it first. */
export interface Opening {
  state: GameState;
  /** Where the view was when the game was saved; null for a game that begins. */
  view: SavedView | null;
  /** The game was saved before: it opens held, so the player can look around first. */
  loaded: boolean;
  /** The computer leads the player's armies too. */
  watching: boolean;
}

/** Why nothing could be begun: a saved game that cannot be read, or an island that is not open yet. */
export type StartTrouble = ReadTrouble | 'locked';

export type Opened = { ok: true; opening: Opening } | { ok: false; trouble: StartTrouble };

/** How many rival leaders a game has when the address asks for a game and does not say. */
const USUAL_RIVALS = 2;
/** What the address can ask of a game. Any one of them begins a game without the menu. */
const ASKED = [
  'island',
  'seed',
  'day',
  'raiders',
  'captains',
  'bows',
  'swords',
  'boats',
  'cannon',
  'rivals',
  'lead',
  'weather',
] as const;

/**
 * The game the address asks for, or null where it asks for none.
 * `?seed=123` replays one particular island; without it the island is a new one every time.
 * `?day=95` starts that many days in, to look at another season without waiting for it.
 * `?raiders=30` camps a band of that many raiders near the army: an enemy army to fight.
 * `?captains=2` gives the player that many captains with a small band each, camped further
 * and further from his own army: for trying out orders that travel by messenger.
 * `?bows=8&swords=6&boats=20&cannon=1` starts his own army with those items, which it would
 * otherwise have to make in settlements: for trying out what they do.
 * `?rivals=1` sets how many rival leaders share the island, from none to three; two without it.
 * `?lead=ai` lets the computer lead the player's armies too, to watch a game play itself.
 * `?weather=0` keeps the sky clear: no rain and no snow to slow a march.
 * `?island=6` begins that island of the campaign, whether it is open yet or not, with the
 * captains kept so far; the seed, the rivals and the weather are then the island's own.
 */
export function startFromAddress(search: string, now: number): Start | null {
  const query = new URLSearchParams(search);
  if (!ASKED.some((name) => query.has(name))) return null;
  const number = (name: string, most: number): number =>
    Math.max(0, Math.min(most, Math.trunc(Number(query.get(name)) || 0)));
  const seedText = query.get('seed');
  const trial: Trial = {
    day: number('day', 2000),
    raiders: number('raiders', 500),
    captains: number('captains', 6),
    kit: {
      bows: number('bows', 1000),
      swords: number('swords', 1000),
      boats: number('boats', 1000),
      cannon: number('cannon', 1) > 0,
    },
    watching: query.get('lead') === 'ai',
  };
  if (query.has('island')) return { kind: 'island', island: Math.max(1, number('island', ISLANDS.length)), trial };
  return {
    kind: 'new',
    seed: seedText ? Number(seedText) | 0 : now | 0,
    rivals: query.has('rivals') ? number('rivals', MOST_RIVALS) : USUAL_RIVALS,
    weather: query.get('weather') !== '0',
    trial,
  };
}

/**
 * Makes the game a start asks for: a new island, an island of the campaign for a player who
 * has got as far as `campaign` says, or a saved game read back.
 */
export function openGame(start: Start, saves: Saves, campaign: Campaign): Opened {
  if (start.kind === 'load') {
    const read = saves.read(start.slot);
    if (!read.ok) return read;
    return { ok: true, opening: { state: read.state, view: read.view, loaded: true, watching: false } };
  }
  const trial = start.trial;
  const forLooking: GameOptions = { raiders: trial?.raiders, captains: trial?.captains, kit: trial?.kit };
  let state: GameState;
  if (start.kind === 'island') {
    const progress = campaign.read();
    // By the address any island can be looked at; by the menus only one that is open.
    if (islandPlan(start.island) === null || (!trial && !isOpen(progress, start.island))) {
      return { ok: false, trouble: 'locked' };
    }
    state = createIsland(start.island, progress, forLooking);
  } else {
    state = createGame(start.seed, { ...forLooking, rivals: start.rivals, weather: start.weather });
  }
  const watching = trial?.watching === true;
  for (let tick = 0; tick < (trial?.day ?? 0) * TICKS_PER_DAY; tick++) {
    step(state, watching ? leaderCommands(state, PLAYER) : []);
  }
  return { ok: true, opening: { state, view: null, loaded: false, watching } };
}

/** The note for the next page: kept only as long as the window or the app is open. */
const NOTE = 'hfp.start';

function isStart(value: unknown): value is Start {
  if (typeof value !== 'object' || value === null) return false;
  const start = value as Record<string, unknown>;
  if (start.kind === 'load') return isSlot(start.slot);
  if (start.kind === 'island') return typeof start.island === 'number' && start.trial === undefined;
  return (
    start.kind === 'new' &&
    typeof start.seed === 'number' &&
    typeof start.rivals === 'number' &&
    typeof start.weather === 'boolean' &&
    start.trial === undefined
  );
}

/** What this page was told to begin by the one before it, if anything. The note is used up. */
export function takeStart(): Start | null {
  try {
    const text = window.sessionStorage.getItem(NOTE);
    window.sessionStorage.removeItem(NOTE);
    const start: unknown = text === null ? null : JSON.parse(text);
    return isStart(start) ? start : null;
  } catch {
    return null;
  }
}

/**
 * Leaves this page for a fresh one, which begins what `start` says, or shows the main menu for
 * null. Whatever the address asked of this page is dropped on the way.
 */
export function leaveFor(start: Start | null): void {
  try {
    if (start) window.sessionStorage.setItem(NOTE, JSON.stringify(start));
    else window.sessionStorage.removeItem(NOTE);
  } catch {
    // Without the note the next page shows the main menu, which is a way on too.
  }
  window.location.replace(window.location.pathname);
}

/** The game the page is to play, between the moment it is made and the moment play takes it up. */
let waiting: Opening | null = null;

export function handOver(opening: Opening): void {
  waiting = opening;
}

export function takeOpening(): Opening {
  const opening = waiting;
  waiting = null;
  if (!opening) throw new Error('No game has been made ready to play.');
  return opening;
}
