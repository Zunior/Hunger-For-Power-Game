import { describe, expect, it } from 'vitest';
import { createHomes, type Homes } from '../src/render/homes';
import { PEOPLE_PER_HOUSE, houseCount, type Settlement } from '../src/sim/settlements';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { createVillager, removeVillagers } from '../src/sim/villagers';

/** How many live in each house of a settlement that is lived in, by the tile the house stands on. */
function inHouses(state: GameState, homes: Homes, place: Settlement): Map<number, number> {
  const counts = new Map<number, number>();
  for (const tile of place.houseTiles.slice(0, houseCount(place))) counts.set(tile, 0);
  for (const villager of state.villagers) {
    if (villager.home !== place.id) continue;
    const tile = homes.of(villager.id);
    // His house is one of his own settlement's, and one that is lived in.
    expect(counts.has(tile), `villager ${villager.id} of settlement ${place.id}`).toBe(true);
    counts.set(tile, counts.get(tile)! + 1);
  }
  return counts;
}

/** That nobody's house has more than one more in it than the next, in any settlement. */
function expectEven(state: GameState, homes: Homes): void {
  for (const place of state.settlements) {
    const counts = [...inHouses(state, homes, place).values()];
    if (counts.length === 0) continue;
    expect(Math.max(...counts) - Math.min(...counts), `settlement ${place.id}: ${counts.join(',')}`).toBeLessThanOrEqual(1);
  }
}

/** Whose house is whose just now. */
function whoLivesWhere(state: GameState, homes: Homes): Map<number, number> {
  return new Map(state.villagers.map((villager) => [villager.id, homes.of(villager.id)]));
}

describe('whose house is whose', () => {
  it.each([1, 50, 123])('seed %i: everyone has a house of his own settlement, and no house has more than one more than the next', (seed) => {
    const state = createGame(seed, { rivals: 0 });
    const homes = createHomes();
    homes.update(state);
    expectEven(state, homes);
    let people = 0;
    for (const place of state.settlements) {
      const counts = [...inHouses(state, homes, place).values()];
      people += counts.reduce((sum, count) => sum + count, 0);
      // As the rules count beds: never more to a house than it holds, and no house empty beside a full one.
      expect(Math.max(...counts)).toBeLessThanOrEqual(PEOPLE_PER_HOUSE);
      expect(Math.min(...counts)).toBeGreaterThan(0);
    }
    expect(people).toBe(state.villagers.length);
  });

  it('everyone keeps his house for as long as nothing changes', () => {
    const state = createGame(1, { rivals: 0 });
    const homes = createHomes();
    homes.update(state);
    const was = whoLivesWhere(state, homes);
    const people = state.settlements.map((place) => place.population);
    for (let tick = 0; tick < 300; tick++) {
      step(state, []);
      homes.update(state);
    }
    for (const villager of state.villagers) {
      // Where nobody was born and nobody died, nobody has moved.
      if (state.settlements[villager.home]!.population !== people[villager.home]) continue;
      expect(homes.of(villager.id)).toBe(was.get(villager.id));
    }
    expectEven(state, homes);
  });

  it('when people die only as many move as it takes to make it even again', () => {
    const state = createGame(1, { rivals: 0 });
    const homes = createHomes();
    homes.update(state);
    // A village of several houses loses five of its people at once.
    const place = [...state.settlements].sort((a, b) => b.population - a.population)[0]!;
    const was = whoLivesWhere(state, homes);
    const housesBefore = houseCount(place);
    removeVillagers(state, place, 5);
    step(state, []);
    homes.update(state);
    expectEven(state, homes);
    let moved = 0;
    for (const villager of state.villagers) {
      if (homes.of(villager.id) === was.get(villager.id)) continue;
      // Nobody of another place is touched by it.
      expect(villager.home).toBe(place.id);
      moved += 1;
    }
    // Those of the house that now stands empty, if one does, and no more than a few to even out the rest.
    const emptied = housesBefore - houseCount(place);
    expect(moved).toBeLessThanOrEqual(emptied * PEOPLE_PER_HOUSE + 5);
    // The dead have no house.
    for (const id of was.keys()) {
      if (!state.villagers.some((villager) => villager.id === id)) expect(homes.of(id)).toBe(-1);
    }
  });

  it('when a child is born it goes to the house with the fewest, and a new house is filled from the fullest', () => {
    const state = createGame(1, { rivals: 0 });
    const homes = createHomes();
    homes.update(state);
    // A place that has room to grow by a house.
    const place = state.settlements.find((one) => one.houseTiles.length > houseCount(one) && one.population % PEOPLE_PER_HOUSE !== 0)!;
    expect(place).toBeDefined();
    const born = (): number => {
      const id = state.nextVillagerId;
      state.villagers.push(createVillager(id, place, 10));
      state.nextVillagerId += 1;
      place.population += 1;
      return id;
    };
    // One more, with a bed still free: nobody else moves.
    let was = whoLivesWhere(state, homes);
    let fewest = Math.min(...inHouses(state, homes, place).values());
    const first = born();
    homes.update(state);
    expectEven(state, homes);
    for (const [id, tile] of was) expect(homes.of(id)).toBe(tile);
    expect([...was.values()].filter((tile) => tile === homes.of(first)).length).toBe(fewest);
    // More, until a house has to be built: then it is filled from the others, and it is even again.
    const houses = houseCount(place);
    while (houseCount(place) === houses) born();
    was = whoLivesWhere(state, homes);
    homes.update(state);
    expectEven(state, homes);
    const added = place.houseTiles[houses]!;
    const inNew = state.villagers.filter((villager) => homes.of(villager.id) === added).length;
    fewest = Math.min(...inHouses(state, homes, place).values());
    expect(inNew).toBeGreaterThanOrEqual(fewest);
    // Nobody moved but into the new house.
    for (const villager of state.villagers) {
      const before = was.get(villager.id);
      if (before !== undefined && before >= 0 && before !== homes.of(villager.id)) expect(homes.of(villager.id)).toBe(added);
    }
  });

  it('nobody has a house in a place that has none, and nobody unknown has one', () => {
    const state = createGame(1, { rivals: 0 });
    const homes = createHomes();
    const place = state.settlements[0]!;
    place.houseTiles = [];
    homes.update(state);
    for (const villager of state.villagers) {
      if (villager.home === place.id) expect(homes.of(villager.id)).toBe(-1);
      else expect(homes.of(villager.id)).toBeGreaterThanOrEqual(0);
    }
    expect(homes.of(987654)).toBe(-1);
  });
});
