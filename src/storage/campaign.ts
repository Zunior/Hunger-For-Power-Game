import { ISLANDS, NO_PROGRESS, progressAfter, type Progress } from '../sim/campaign';
import type { Veteran } from '../sim/captains';
import type { GameState } from '../sim/state';
import { KEY, type Store } from './store';

/**
 * How far the player has got in the campaign: how many islands he has won, and the captains he
 * has kept, with their stripes. It is kept on the device, apart from any saved game.
 */
export interface Campaign {
  /** How far the player has got. Nothing won, and nobody kept, where the device keeps nothing. */
  read(): Progress;
  /**
   * Counts a game: where it is the island that was open, and is won, the next island opens and
   * the captains alive on it are kept. Returns how far the player has got after it, and whether
   * this game took him further.
   */
  record(state: GameState): { progress: Progress; further: boolean };
  /** Forgets everything: the campaign begins again at its first island, with no captain kept. */
  forget(): void;
}

const PROGRESS = `${KEY}campaign`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function asVeteran(value: unknown): Veteran | null {
  if (!isRecord(value) || typeof value.name !== 'string' || value.name === '' || !isCount(value.stripes)) return null;
  return { name: value.name, stripes: value.stripes };
}

/** What was kept, as far as it makes sense; whatever does not is as if it had never been kept. */
function asProgress(kept: unknown): Progress {
  if (!isRecord(kept) || !isCount(kept.won)) return { ...NO_PROGRESS, captains: [] };
  const captains = Array.isArray(kept.captains) ? kept.captains.map(asVeteran) : [];
  return {
    won: Math.min(kept.won, ISLANDS.length),
    captains: captains.filter((veteran): veteran is Veteran => veteran !== null),
  };
}

export function createCampaign(store: Store | null): Campaign {
  function read(): Progress {
    try {
      return asProgress(JSON.parse(store?.getItem(PROGRESS) ?? 'null'));
    } catch {
      return { ...NO_PROGRESS, captains: [] };
    }
  }

  return {
    read,
    record(state) {
      const before = read();
      const progress = progressAfter(before, state);
      if (progress === before) return { progress, further: false };
      try {
        store?.setItem(PROGRESS, JSON.stringify(progress));
      } catch {
        // The device will not keep it: the island is won for this visit only.
      }
      return { progress, further: true };
    },
    forget() {
      try {
        store?.removeItem(PROGRESS);
      } catch {
        // Nothing to be done about a store that will not be written to.
      }
    },
  };
}
