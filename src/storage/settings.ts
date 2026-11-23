import { MOST_RIVALS } from '../sim/state';
import { KEY, type Store } from './store';

/** What the player has set for himself. It is kept on the device, apart from any one game. */
export interface Settings {
  /** The picture drawn as sharp as the screen allows; otherwise coarser, which is faster. */
  sharp: boolean;
  /** Rain and snow drawn as they fall. They slow a march whether they are drawn or not. */
  falling: boolean;
  /** The view slides when the mouse rests at the edge of the window. */
  edge: boolean;
  /** The number of pictures drawn each second is shown. */
  fps: boolean;
  /** What the player last chose for a new game: how many rivals, and whether it has weather. */
  rivals: number;
  weather: boolean;
}

export const USUAL_SETTINGS: Settings = {
  sharp: true,
  falling: true,
  edge: true,
  fps: false,
  rivals: 2,
  weather: true,
};

const SETTINGS = `${KEY}settings`;

/** The settings kept on the device; whatever is missing there, or makes no sense, is as usual. */
export function readSettings(store: Store | null): Settings {
  const settings = { ...USUAL_SETTINGS };
  let kept: unknown = null;
  try {
    kept = JSON.parse(store?.getItem(SETTINGS) ?? 'null');
  } catch {
    kept = null;
  }
  if (typeof kept !== 'object' || kept === null) return settings;
  const given = kept as Record<string, unknown>;
  for (const key of ['sharp', 'falling', 'edge', 'fps', 'weather'] as const) {
    if (typeof given[key] === 'boolean') settings[key] = given[key];
  }
  const rivals = given.rivals;
  if (typeof rivals === 'number' && Number.isInteger(rivals) && rivals >= 0 && rivals <= MOST_RIVALS) {
    settings.rivals = rivals;
  }
  return settings;
}

export function writeSettings(store: Store | null, settings: Settings): void {
  try {
    store?.setItem(SETTINGS, JSON.stringify(settings));
  } catch {
    // They hold for this visit at least.
  }
}
