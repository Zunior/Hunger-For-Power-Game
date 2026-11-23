import { fromSave, toSave, type SaveTrouble } from '../sim/save';
import type { GameState } from '../sim/state';
import { KEY, type Store } from './store';

/**
 * Saved games. There is one the game writes by itself as it goes, and a few slots the player
 * saves into. Each is kept whole, the island with it, so it can be played on whatever the
 * game has since learned to do differently with a seed.
 */

/** The slot the game saves into by itself. */
export const AUTOSAVE = 'auto';
/** The slots the player saves into. */
export const SLOTS = ['1', '2', '3', '4'] as const;
export type Slot = typeof AUTOSAVE | (typeof SLOTS)[number];

export function isSlot(value: unknown): value is Slot {
  return value === AUTOSAVE || SLOTS.some((slot) => slot === value);
}

/** How the map was being looked at when the game was saved, and which army took the orders. */
export interface SavedView {
  /** The spot looked at, in tiles from the map's corner. */
  x: number;
  y: number;
  yaw: number;
  distance: number;
  commanded: number | null;
}

/** What the list of saved games says of one, without reading the game itself. */
export interface SaveAbout {
  slot: Slot;
  /** When it was saved, in milliseconds as the device's clock counts them. */
  savedAt: number;
  seed: number;
  /** Which island of the campaign it is, counted from 1; 0 for a game that is none of them. */
  island: number;
  tick: number;
  rivals: number;
}

/** Why a saved game could not be read: there is none in the slot, or it cannot be played. */
export type ReadTrouble = SaveTrouble | 'missing';

export type ReadSave = { ok: true; state: GameState; view: SavedView | null } | { ok: false; trouble: ReadTrouble };

export interface Saves {
  /** False where the device keeps nothing: no game can be saved, and none is there to load. */
  readonly works: boolean;
  /** The saved games there are, the latest first. */
  list(): SaveAbout[];
  /** Saves a game into a slot, over whatever was there. False when the device would not take it. */
  write(slot: Slot, state: GameState, view: SavedView | null, savedAt: number): boolean;
  read(slot: Slot): ReadSave;
  remove(slot: Slot): void;
}

const INDEX = `${KEY}saves`;
const bodyKey = (slot: Slot): string => `${KEY}save.${slot}`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One line of the list as it was kept, or null where it makes no sense. */
function asAbout(value: unknown): SaveAbout | null {
  if (!isRecord(value) || !isSlot(value.slot)) return null;
  const { slot, savedAt, seed, tick, rivals, island } = value;
  if (![savedAt, seed, tick, rivals].every((number) => typeof number === 'number')) return null;
  return {
    slot,
    savedAt: savedAt as number,
    seed: seed as number,
    // A list written before there was a campaign does not say: the game is none of its islands.
    island: typeof island === 'number' ? island : 0,
    tick: tick as number,
    rivals: rivals as number,
  };
}

/**
 * A view saved since 2026-11-30 says that it sees the board square on. One saved before saw the
 * map corner on, as a diamond: it is turned back an eighth of a turn, so that a view turned as
 * the game began then is turned as the game begins now, north up.
 */
const SQUARE_ON = 'squareOn';

function asView(value: unknown): SavedView | null {
  if (!isRecord(value)) return null;
  const { x, y, yaw, distance, commanded } = value;
  if (![x, y, yaw, distance].every((number) => typeof number === 'number' && Number.isFinite(number))) return null;
  return {
    x: x as number,
    y: y as number,
    yaw: (yaw as number) - (value[SQUARE_ON] === true ? 0 : Math.PI / 4),
    distance: distance as number,
    commanded: typeof commanded === 'number' ? commanded : null,
  };
}

export function createSaves(store: Store | null): Saves {
  function index(): SaveAbout[] {
    try {
      const listed: unknown = JSON.parse(store?.getItem(INDEX) ?? '[]');
      if (!Array.isArray(listed)) return [];
      return listed.map(asAbout).filter((about): about is SaveAbout => about !== null);
    } catch {
      return [];
    }
  }

  return {
    works: store !== null,
    list: () => index().sort((a, b) => b.savedAt - a.savedAt),
    write(slot, state, view, savedAt) {
      if (!store) return false;
      const about: SaveAbout = {
        slot,
        savedAt,
        seed: state.seed,
        island: state.island,
        tick: state.tick,
        rivals: state.leaders.length - 1,
      };
      try {
        // The game first: a list that names a game which is not there would be worse than a
        // game the list does not name.
        const kept = view && { ...view, [SQUARE_ON]: true };
        store.setItem(bodyKey(slot), JSON.stringify({ view: kept, game: toSave(state) }));
        store.setItem(INDEX, JSON.stringify([...index().filter((other) => other.slot !== slot), about]));
        return true;
      } catch {
        // The device has no room, or will not keep anything. What was there before still is.
        return false;
      }
    },
    read(slot) {
      let text: string | null = null;
      try {
        text = store?.getItem(bodyKey(slot)) ?? null;
      } catch {
        text = null;
      }
      if (text === null) return { ok: false, trouble: 'missing' };
      let kept: unknown;
      try {
        kept = JSON.parse(text);
      } catch {
        return { ok: false, trouble: 'damaged' };
      }
      if (!isRecord(kept)) return { ok: false, trouble: 'damaged' };
      const game = fromSave(kept.game);
      return game.ok ? { ok: true, state: game.state, view: asView(kept.view) } : game;
    },
    remove(slot) {
      if (!store) return;
      try {
        store.removeItem(bodyKey(slot));
        store.setItem(INDEX, JSON.stringify(index().filter((other) => other.slot !== slot)));
      } catch {
        // Nothing to be done about a store that will not be written to.
      }
    },
  };
}
