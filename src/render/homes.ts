import { houseCount } from '../sim/settlements';
import type { GameState } from '../sim/state';

/**
 * Whose house is whose. By the rules everyone of a settlement lives on its square, and a
 * house is nobody's. In the picture every villager has one house that is his: he comes out of
 * its door when he sets out and goes in at it when he is back, and it is where he comes
 * running from when the place is attacked, and where he goes when that is over.
 *
 * The people of a settlement are shared out over its houses as evenly as they go: no house
 * has more than one more than the next, so there is never a house of ten beside a house of
 * one. Somebody keeps his house for as long as that can be. When a child is born it goes to
 * the house with the fewest; when a house is built, or one stands empty because the place
 * has shrunk, or people have died, only as many move as it takes to make it even again, the
 * last to have come first.
 *
 * It is settled anew for a game that is loaded: the rules know nothing of it, and so nothing
 * of it is saved.
 */
export interface Homes {
  /** Looks at who lives where now. Call once a frame, before anyone is drawn; it does its work once a tick. */
  update(state: GameState): void;
  /** The tile of the house a villager lives in, or -1 where he has none: nobody of that number, or a place without houses. */
  of(villagerId: number): number;
}

export function createHomes(): Homes {
  /** The tile of everyone's house, by the number he is known by. */
  const houses = new Map<number, number>();
  let looked = -1;
  let people = -1;

  return {
    update(state) {
      // Nothing changes but at a tick; and where a game is begun anew, everything has.
      if (state.tick === looked && state.villagers.length === people) return;
      if (state.tick < looked) houses.clear();
      looked = state.tick;
      people = state.villagers.length;

      // Who lives in each settlement, in the order they came.
      const of: number[][] = state.settlements.map(() => []);
      for (const villager of state.villagers) of[villager.home]?.push(villager.id);
      const alive = new Set<number>();
      for (const settlement of state.settlements) {
        const ids = of[settlement.id] ?? [];
        for (const id of ids) alive.add(id);
        const lived = settlement.houseTiles.slice(0, houseCount(settlement));
        if (lived.length === 0) {
          for (const id of ids) houses.delete(id);
          continue;
        }
        // Who is in each house that is lived in, and who has none, or one that stands empty now.
        const within = new Map<number, number[]>();
        for (const tile of lived) within.set(tile, []);
        const homeless: number[] = [];
        for (const id of ids) {
          const those = within.get(houses.get(id) ?? -1);
          if (those) those.push(id);
          else homeless.push(id);
        }
        /** The house with the fewest in it, or the most: of several, the one nearest the middle of the place. */
        const pick = (most: boolean): number => {
          let best = lived[0]!;
          for (const tile of lived) {
            const size = within.get(tile)!.length;
            const bestSize = within.get(best)!.length;
            if (most ? size > bestSize : size < bestSize) best = tile;
          }
          return best;
        };
        for (const id of homeless) {
          const tile = pick(false);
          within.get(tile)!.push(id);
          houses.set(id, tile);
        }
        // Then it is made even: while one house has two more than another, its last comer moves.
        for (let moved = 0; moved < ids.length; moved++) {
          const full = pick(true);
          const empty = pick(false);
          if (within.get(full)!.length - within.get(empty)!.length <= 1) break;
          const id = within.get(full)!.pop()!;
          within.get(empty)!.push(id);
          houses.set(id, empty);
        }
      }
      // Whoever is no more has no house.
      if (houses.size > alive.size) {
        for (const id of houses.keys()) if (!alive.has(id)) houses.delete(id);
      }
    },
    of: (villagerId) => houses.get(villagerId) ?? -1,
  };
}
