import { describe, expect, it } from 'vitest';
import { PLAYER } from '../src/sim/armies';
import { TICKS_PER_DAY } from '../src/sim/calendar';
import type { Command } from '../src/sim/commands';
import { leaderCommands } from '../src/sim/rivals';
import { SAVE_FORMAT, fromSave, toSave } from '../src/sim/save';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { openGame, startFromAddress } from '../src/start';
import { createCampaign } from '../src/storage/campaign';
import { AUTOSAVE, SLOTS, createSaves, type SavedView } from '../src/storage/saves';
import { USUAL_SETTINGS, readSettings, writeSettings } from '../src/storage/settings';
import type { Store } from '../src/storage/store';

/** A game written out as text and read back, as a saved game is. */
function throughText(state: GameState): GameState {
  const read = fromSave(JSON.parse(JSON.stringify(toSave(state))));
  if (!read.ok) throw new Error(read.trouble);
  return read.state;
}

/** A store that keeps things for as long as the test runs; `full` makes it refuse everything. */
function memory(): Store & { full: boolean; kept: Map<string, string> } {
  const kept = new Map<string, string>();
  return {
    full: false,
    kept,
    getItem: (key) => kept.get(key) ?? null,
    setItem(key, value) {
      if (this.full) throw new Error('no room');
      kept.set(key, value);
    },
    removeItem: (key) => void kept.delete(key),
  };
}

const VIEW: SavedView = { x: 40.5, y: 71.25, yaw: 1.2, distance: 60, commanded: 0 };

describe('a saved game', () => {
  it('reads back to the very state it was saved from', () => {
    const state = createGame(123, { rivals: 2, weather: true });
    for (let n = 0; n < 12 * TICKS_PER_DAY; n++) step(state, leaderCommands(state, PLAYER));
    expect(throughText(state)).toStrictEqual(state);
  });

  it('goes on as if it had never been saved, whenever it is saved', { timeout: 120_000 }, () => {
    // The computer leads every side, the player's too, so that all of the game happens: armies
    // that march, fetch, make things and fight, messengers on the road, weather. One game is
    // played straight through; the other is saved and read back twice a day and played on
    // from what was read. They have to be the same game at the end.
    const DAYS = 150;
    const EVERY = TICKS_PER_DAY / 2;
    for (const seed of [19, 123]) {
      const straight = createGame(seed, { rivals: 2, weather: true });
      let relayed = createGame(seed, { rivals: 2, weather: true });
      const seen = { fight: 0, messenger: 0, fetching: 0, rain: 0 };
      while (straight.tick < DAYS * TICKS_PER_DAY) {
        step(straight, leaderCommands(straight, PLAYER));
        step(relayed, leaderCommands(relayed, PLAYER));
        if (relayed.tick % EVERY !== 0) continue;
        if (relayed.battles.length > 0) seen.fight += 1;
        if (relayed.messengers.length > 0) seen.messenger += 1;
        if (relayed.armies.some((army) => army.fetching > 0)) seen.fetching += 1;
        if (relayed.weather.sky !== 0) seen.rain += 1;
        relayed = throughText(relayed);
      }
      expect(JSON.stringify(relayed), `seed ${seed}`).toBe(JSON.stringify(straight));
      // The game was saved in the middle of each of these at least once.
      expect(seen.fight, `seed ${seed}: saved during a fight`).toBeGreaterThan(0);
      expect(seen.rain, `seed ${seed}: saved under rain or snow`).toBeGreaterThan(0);
      expect(seen.fetching, `seed ${seed}: saved while a party was out fetching`).toBeGreaterThan(0);
    }
  });

  it('goes on the same when it is saved while a messenger is on his way', () => {
    const make = (): GameState => createGame(77, { captains: 2 });
    const order = (state: GameState): Command[] => {
      const captain = state.armies.find((army) => army.owner === PLAYER && !army.lead)!;
      const home = state.settlements.find((settlement) => settlement.owner === PLAYER)!;
      return [{ type: 'move', army: captain.id, x: home.x, y: home.y }];
    };
    const straight = make();
    step(straight, order(straight));
    let relayed = make();
    step(relayed, order(relayed));
    expect(relayed.messengers.length).toBe(1);
    relayed = throughText(relayed);
    for (let n = 0; n < 6 * TICKS_PER_DAY; n++) {
      step(straight, []);
      step(relayed, []);
    }
    expect(relayed.messengers.length).toBe(0);
    expect(JSON.stringify(relayed)).toBe(JSON.stringify(straight));
  });

  it('is refused when it is not a saved game, or not all of one', () => {
    const state = createGame(5);
    const damaged = { ok: false, trouble: 'damaged' };
    expect(fromSave(null)).toEqual(damaged);
    expect(fromSave('a game')).toEqual(damaged);
    expect(fromSave({})).toEqual(damaged);
    expect(fromSave({ format: SAVE_FORMAT, state: {} })).toEqual(damaged);
    expect(fromSave({ format: SAVE_FORMAT, state: { ...state, armies: undefined } })).toEqual(damaged);
    const cut = { ...state, world: { ...state.world, terrain: state.world.terrain.slice(1) } };
    expect(fromSave({ format: SAVE_FORMAT, state: cut })).toEqual(damaged);
  });

  it('is refused when it was saved in another shape of state', () => {
    const saved = { ...toSave(createGame(5)), format: SAVE_FORMAT + 1 };
    expect(fromSave(saved)).toEqual({ ok: false, trouble: 'otherVersion' });
    expect(fromSave({ ...saved, format: 0 })).toEqual({ ok: false, trouble: 'otherVersion' });
  });

  it('is still read when it was saved before there was a campaign', () => {
    const state = createGame(5, { rivals: 1, captains: 1 });
    for (let n = 0; n < 3 * TICKS_PER_DAY; n++) step(state, []);
    // As such a game was written: no island, no rest of its own, no stripes, nobody kept.
    const { island, rest, stripes, veterans, flock, ...old } = JSON.parse(JSON.stringify(state)) as GameState;
    expect(flock.most).toBeGreaterThan(0);
    expect([island, rest, stripes, veterans]).toEqual([0, 10, 0, []]);
    const armies = old.armies.map(({ stripes: none, ...army }) => {
      expect(none).toBe(0);
      return army;
    });
    const read = fromSave({ format: 1, state: { ...old, armies } });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    // There were no sheep then: its island is given the sheep a new game on it has.
    expect(read.state).toStrictEqual({ ...state, flock: createGame(5, { rivals: 1, captains: 1 }).flock });
    // And it plays on as the game it was, those sheep and all.
    state.flock = structuredClone(read.state.flock);
    for (let n = 0; n < 2 * TICKS_PER_DAY; n++) {
      step(state, []);
      step(read.state, []);
    }
    expect(read.state).toStrictEqual(state);
    // What is not all of such a game is no game either.
    expect(fromSave({ format: 1, state: { ...old, armies: undefined } })).toEqual({ ok: false, trouble: 'damaged' });
  });
});

describe('the saved games on a device', () => {
  it('keeps a game in a slot and gives it back as it was, with how it was looked at', () => {
    const saves = createSaves(memory());
    const state = createGame(9, { rivals: 1 });
    for (let n = 0; n < 250; n++) step(state, []);
    expect(saves.write('2', state, VIEW, 1000)).toBe(true);
    const read = saves.read('2');
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.state).toStrictEqual(state);
    expect(read.view).toEqual(VIEW);
    expect(saves.list()).toEqual([{ slot: '2', savedAt: 1000, seed: 9, island: 0, tick: 250, rivals: 1 }]);
  });

  it('turns a view saved while the map was seen corner on so that it is seen square on', () => {
    // Before 2026-11-30 the board was seen as a diamond, and the game began an eighth of a turn
    // round from where it begins now: such a view comes back turned by as much.
    const store = memory();
    const saves = createSaves(store);
    saves.write('1', createGame(9), VIEW, 100);
    const key = [...store.kept.keys()].find((name) => name.endsWith('save.1'))!;
    const kept = JSON.parse(store.kept.get(key)!) as { view: Record<string, unknown> };
    expect(kept.view.squareOn).toBe(true);
    delete kept.view.squareOn;
    kept.view.yaw = Math.PI / 4;
    store.kept.set(key, JSON.stringify(kept));
    const read = saves.read('1');
    expect(read.ok && read.view?.yaw).toBeCloseTo(0, 12);
    expect(read.ok && read.view).toMatchObject({ x: VIEW.x, y: VIEW.y, distance: VIEW.distance });
  });

  it('lists the latest first, and a slot once however often it is saved into', () => {
    const saves = createSaves(memory());
    const state = createGame(9);
    saves.write('1', state, null, 100);
    saves.write(AUTOSAVE, state, null, 300);
    saves.write('3', state, null, 200);
    saves.write('1', state, null, 400);
    expect(saves.list().map((about) => about.slot)).toEqual(['1', AUTOSAVE, '3']);
    expect(saves.list()[0]!.savedAt).toBe(400);
  });

  it('forgets a game that is deleted', () => {
    const saves = createSaves(memory());
    saves.write('1', createGame(9), null, 100);
    saves.write('2', createGame(10), null, 200);
    saves.remove('1');
    expect(saves.list().map((about) => about.slot)).toEqual(['2']);
    expect(saves.read('1')).toEqual({ ok: false, trouble: 'missing' });
    expect(saves.read('2').ok).toBe(true);
  });

  it('says so when the device will not keep a game, and loses nothing that was there', () => {
    const store = memory();
    const saves = createSaves(store);
    const first = createGame(9);
    saves.write('1', first, VIEW, 100);
    store.full = true;
    expect(saves.write('1', createGame(10), null, 200)).toBe(false);
    expect(saves.write('2', createGame(10), null, 200)).toBe(false);
    expect(saves.list()).toEqual([{ slot: '1', savedAt: 100, seed: 9, island: 0, tick: 0, rivals: 0 }]);
    const read = saves.read('1');
    expect(read.ok && read.state.seed).toBe(9);
  });

  it('keeps nothing where the device has no store, and says that too', () => {
    const saves = createSaves(null);
    expect(saves.works).toBe(false);
    expect(saves.write('1', createGame(9), null, 100)).toBe(false);
    expect(saves.list()).toEqual([]);
    expect(saves.read('1')).toEqual({ ok: false, trouble: 'missing' });
    expect(createSaves(memory()).works).toBe(true);
  });

  it('tells a game that cannot be read from one that is not there', () => {
    const store = memory();
    const saves = createSaves(store);
    saves.write('1', createGame(9), null, 100);
    const key = [...store.kept.keys()].find((name) => name.endsWith('save.1'))!;
    store.kept.set(key, store.kept.get(key)!.slice(0, 500));
    expect(saves.read('1')).toEqual({ ok: false, trouble: 'damaged' });
    store.kept.set(key, JSON.stringify({ view: null, game: { format: SAVE_FORMAT + 1, state: {} } }));
    expect(saves.read('1')).toEqual({ ok: false, trouble: 'otherVersion' });
    expect(saves.read('4')).toEqual({ ok: false, trouble: 'missing' });
    expect(SLOTS).toContain('4');
  });
});

describe('the settings on a device', () => {
  it('are as usual until something is set, and are then kept', () => {
    const store = memory();
    expect(readSettings(store)).toEqual(USUAL_SETTINGS);
    expect(readSettings(null)).toEqual(USUAL_SETTINGS);
    writeSettings(store, { ...USUAL_SETTINGS, sharp: false, fps: true, rivals: 3, weather: false });
    expect(readSettings(store)).toEqual({ ...USUAL_SETTINGS, sharp: false, fps: true, rivals: 3, weather: false });
  });

  it('take nothing that makes no sense', () => {
    const store = memory();
    // Edge scrolling was a setting until 2026-12-14: one kept from then is passed over.
    store.setItem('hfp.settings', JSON.stringify({ sharp: 'yes', rivals: 9, fps: true, edge: false, more: 1 }));
    expect(readSettings(store)).toEqual({ ...USUAL_SETTINGS, fps: true });
    store.setItem('hfp.settings', 'not settings at all');
    expect(readSettings(store)).toEqual(USUAL_SETTINGS);
  });
});

describe('how a game is begun', () => {
  it('is not begun by an address that asks for nothing', () => {
    expect(startFromAddress('', 1)).toBeNull();
    expect(startFromAddress('?fbclid=abc', 1)).toBeNull();
  });

  it('is begun as the address asks', () => {
    const plain = startFromAddress('?seed=50', 1);
    expect(plain).toMatchObject({ kind: 'new', seed: 50, rivals: 2, weather: true });
    const asked = startFromAddress('?rivals=0&weather=0&lead=ai&day=3&bows=8&cannon=1', 4242);
    expect(asked).toMatchObject({
      kind: 'new',
      seed: 4242,
      rivals: 0,
      weather: false,
      trial: { day: 3, watching: true, kit: { bows: 8, swords: 0, boats: 0, cannon: true } },
    });
    expect(startFromAddress('?rivals=7', 1)).toMatchObject({ rivals: 3 });
  });

  it('makes a new game, days in if asked, or reads a saved one back', () => {
    const saves = createSaves(memory());
    const campaign = createCampaign(memory());
    const made = openGame(startFromAddress('?seed=50&rivals=1&day=2', 1)!, saves, campaign);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.opening.state.tick).toBe(2 * TICKS_PER_DAY);
    expect(made.opening.state.leaders.length).toBe(2);
    expect(made.opening.loaded).toBe(false);

    expect(openGame({ kind: 'load', slot: '1' }, saves, campaign)).toEqual({ ok: false, trouble: 'missing' });
    saves.write('1', made.opening.state, VIEW, 100);
    const read = openGame({ kind: 'load', slot: '1' }, saves, campaign);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.opening.loaded).toBe(true);
    expect(read.opening.view).toEqual(VIEW);
    expect(read.opening.state).toStrictEqual(made.opening.state);
  });

  it('makes the same island for the same number, as the menu promises', () => {
    const a = openGame({ kind: 'new', seed: 31337, rivals: 2, weather: true }, createSaves(null), createCampaign(null));
    const b = openGame({ kind: 'new', seed: 31337, rivals: 2, weather: true }, createSaves(null), createCampaign(null));
    expect(a.ok && b.ok && JSON.stringify(a.opening.state) === JSON.stringify(b.opening.state)).toBe(true);
  });
});
