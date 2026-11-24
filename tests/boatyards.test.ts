import { describe, expect, it, vi } from 'vitest';
import { landOf } from '../src/sim/armies';
import { fromSave, toSave } from '../src/sim/save';
import type { Settlement } from '../src/sim/settlements';
import { createGame, type GameState } from '../src/sim/state';

vi.setConfig({ testTimeout: 120_000 });

/** Which piece of land a settlement stands on, and the pieces that have people on them. */
function pieces(state: GameState): { pieceOf: (place: Settlement) => number; settled: Set<number> } {
  const land = landOf(state.world);
  const pieceOf = (place: Settlement): number => land[place.y * state.world.size + place.x]!;
  return { pieceOf, settled: new Set(state.settlements.map(pieceOf)) };
}

const hasYard = (state: GameState, pieceOf: (place: Settlement) => number, piece: number): boolean =>
  state.settlements.some((place) => pieceOf(place) === piece && place.makes === 'boats');

describe('an island whose land is in more than one piece', () => {
  it('lets no leader start on a piece of land he cannot leave for want of boats', () => {
    let inPieces = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const state = createGame(seed, { rivals: 2 });
      const { pieceOf, settled } = pieces(state);
      if (settled.size < 2) continue;
      inPieces += 1;
      for (const leader of state.leaders) {
        const seat = state.settlements.find((place) => place.owner === leader)!;
        expect(hasYard(state, pieceOf, pieceOf(seat))).toBe(true);
      }
    }
    // Most islands are in more than one piece.
    expect(inPieces).toBeGreaterThan(150);
  });

  it('has a place that makes boats on nearly every piece of land with people on it', () => {
    let settledPieces = 0;
    let without = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const state = createGame(seed);
      const { pieceOf, settled } = pieces(state);
      if (settled.size < 2) continue;
      for (const piece of settled) {
        settledPieces += 1;
        if (!hasYard(state, pieceOf, piece)) without += 1;
      }
    }
    // Before, one in five had none; now only those with no wood on them, or whose places all
    // make what nobody else on the island makes.
    expect(without * 10).toBeLessThan(settledPieces);
  });

  it('moves the player off a piece of land he could not leave, as on the islands of 138 and 255', () => {
    for (const seed of [138, 255]) {
      const state = createGame(seed, { rivals: 2 });
      const { pieceOf } = pieces(state);
      const home = state.settlements.find((place) => place.owner === 0)!;
      expect(hasYard(state, pieceOf, pieceOf(home))).toBe(true);
    }
  });
});

describe('a game saved before every piece of land had boats', () => {
  /** A new game on an island in pieces, with one piece's boats taken away again, as it was then. */
  function stranded(): { state: GameState; piece: number; pieceOf: (place: Settlement) => number } {
    for (let seed = 1; seed <= 100; seed++) {
      const state = createGame(seed);
      const { pieceOf, settled } = pieces(state);
      if (settled.size < 2) continue;
      for (const piece of settled) {
        const yards = state.settlements.filter((place) => pieceOf(place) === piece && place.makes === 'boats');
        if (yards.length !== 1) continue;
        const yard = yards[0]!;
        yard.makes = null;
        yard.fetch = [];
        yard.mine = -1;
        return { state, piece, pieceOf };
      }
    }
    throw new Error('no island to try it on');
  }

  it('is read with a place on that land set to make boats', () => {
    const { state, piece, pieceOf } = stranded();
    expect(hasYard(state, pieceOf, piece)).toBe(false);
    const old = { ...JSON.parse(JSON.stringify(toSave(state))), format: 5 };
    const read = fromSave(old);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(hasYard(read.state, pieceOf, piece)).toBe(true);
    // A game written today is read as it is.
    const today = fromSave(JSON.parse(JSON.stringify(toSave(state))));
    expect(today.ok && hasYard(today.state, pieceOf, piece)).toBe(false);
  });
});
