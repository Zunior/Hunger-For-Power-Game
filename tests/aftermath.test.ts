import { describe, expect, it, vi } from 'vitest';
import { PLAYER, RAIDERS, removeArmy, type Army } from '../src/sim/armies';
import { engage } from '../src/sim/battles';
import { CAPTAIN_DAYS, CAPTAIN_ESCAPES, captainGetsAway } from '../src/sim/captains';
import { TICKS_PER_DAY } from '../src/sim/calendar';
import { Posture } from '../src/sim/posture';
import type { Report } from '../src/sim/reports';
import { createRng } from '../src/sim/rng';
import { NOBODY } from '../src/sim/settlements';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';
import { describeReport, noticeOf } from '../src/ui/feed';

// Whole islands are made here, and a month of three of them played: that takes its time on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

/** A game in which the player has a captain with a band of his own, and raiders are camped near. */
function withCaptain(seed = 123): { state: GameState; captain: Army; raiders: Army } {
  const state = createGame(seed, { captains: 1, raiders: 30 });
  const captain = state.armies.find((army) => army.owner === PLAYER && !army.lead)!;
  const raiders = state.armies.find((army) => army.owner === RAIDERS)!;
  return { state, captain, raiders };
}

describe('a settlement that has a lord', () => {
  it.each([1, 7, 123])('seed %i: is his until an army takes it, however little its people love him and whoever he is', (seed) => {
    const state = createGame(seed, { rivals: 2 });
    // Every place that has a lord has no loyalty left, and nobody to hold it down.
    const lords = new Map<number, number>();
    for (const place of state.settlements) {
      if (place.owner === NOBODY) continue;
      place.loyalty = 0;
      place.garrison = 0;
      lords.set(place.id, place.owner);
    }
    expect(lords.size).toBeGreaterThanOrEqual(3);
    for (let tick = 0; tick < 30 * TICKS_PER_DAY; tick++) {
      for (const place of state.settlements) if (lords.has(place.id)) place.loyalty = 0;
      const told = state.reports.length;
      step(state, []);
      for (const place of state.settlements) {
        const lord = lords.get(place.id);
        if (lord === undefined || place.owner === lord) continue;
        // It has another lord: then an army has taken it, in this very tick. It is never nobody's.
        expect(place.owner).not.toBe(NOBODY);
        expect(place.takenAt).toBe(state.tick - 1);
        expect(state.reports.slice(Math.max(0, told - 1)).some((report) => report.kind === 'captured' && report.settlement === place.id)).toBe(true);
        lords.set(place.id, place.owner);
      }
    }
    expect(state.reports.some((report) => report.kind === 'revolt')).toBe(false);
  });
});

describe('the captain of an army that is beaten for good', () => {
  it('gets away six times in ten, to a settlement of his leader, alone, the man he was', () => {
    let away = 0;
    const tries = 500;
    const { state, captain } = withCaptain();
    captain.stripes = 2;
    const home = state.settlements.find((place) => place.owner === PLAYER)!;
    const armies = state.armies.length;
    for (let n = 0; n < tries; n++) {
      // The same army is lost again and again, each time with another run of chances.
      state.rng = createRng(1000 + n);
      for (const other of state.armies.filter((army) => army.name === captain.name)) removeArmy(state, other);
      state.armies.push(captain);
      removeArmy(state, captain);
      const back = captainGetsAway(state, captain);
      const last = state.reports.at(-1)!;
      if (!back) {
        // He is lost with his men, and it is said who he was.
        expect(state.armies).toHaveLength(armies - 1);
        expect(last).toMatchObject({ kind: 'fell', owner: PLAYER, name: captain.name });
        continue;
      }
      away += 1;
      expect(state.armies).toHaveLength(armies);
      expect(state.armies).toContain(back);
      expect(back).toMatchObject({ owner: PLAYER, lead: false, name: captain.name, stripes: 2, soldiers: 0, food: CAPTAIN_DAYS, follows: -1 });
      expect(back.id).not.toBe(captain.id);
      // He stands at the biggest place his leader holds.
      expect(Math.max(Math.abs(back.x / 100 - home.x), Math.abs(back.y / 100 - home.y))).toBeLessThanOrEqual(4);
      expect(last).toMatchObject({ kind: 'escaped', army: back.id, settlement: home.id, owner: PLAYER });
    }
    expect(CAPTAIN_ESCAPES).toBe(60);
    expect(away / tries).toBeGreaterThan(0.54);
    expect(away / tries).toBeLessThan(0.66);
  });

  it('is lost where his leader holds no settlement for him to get away to', () => {
    for (let n = 0; n < 20; n++) {
      const { state, captain } = withCaptain();
      state.rng = createRng(50 + n);
      for (const place of state.settlements) if (place.owner === PLAYER) place.owner = NOBODY;
      removeArmy(state, captain);
      expect(captainGetsAway(state, captain)).toBeNull();
      expect(state.reports.at(-1)).toMatchObject({ kind: 'fell', name: captain.name });
    }
  });

  it('is not asked of a leader who leads his army himself, nor of soldiers left behind without a captain', () => {
    const { state, captain } = withCaptain();
    const own = state.armies.find((army) => army.owner === PLAYER && army.lead)!;
    const chances = JSON.stringify(state.rng);
    const told = state.reports.length;
    removeArmy(state, own);
    expect(captainGetsAway(state, own)).toBeNull();
    expect(captainGetsAway(state, { ...captain, follows: own.id })).toBeNull();
    // Nothing is drawn for them, and nothing told.
    expect(JSON.stringify(state.rng)).toBe(chances);
    expect(state.reports).toHaveLength(told);
  });

  it('gets away or not when his band is wiped out in a fight, and when it lays down its arms', () => {
    const ends = new Map<string, number>();
    for (const posture of [Posture.Aggressive, Posture.Neutral]) {
      for (let n = 0; n < 16; n++) {
        const { state, captain, raiders } = withCaptain();
        state.rng = createRng(7 + n);
        // The raiders fall on his band where it stands, thirty against a handful.
        raiders.x = raiders.fromX = raiders.toX = captain.x + 100;
        raiders.y = raiders.fromY = raiders.toY = captain.y;
        raiders.route = [];
        raiders.length = 0;
        raiders.done = 0;
        raiders.order = { kind: 'attack', settlement: -1, army: captain.id, goal: -1, posture };
        expect(engage(state, raiders, captain, posture)).toBe(true);
        for (let ticks = 0; ticks < 3000 && state.armies.includes(captain); ticks++) step(state, []);
        expect(state.armies).not.toContain(captain);
        const kinds = state.reports.map((report) => report.kind);
        const end = posture === Posture.Aggressive ? 'destroyed' : 'surrendered';
        expect(kinds).toContain(end);
        // What became of him is told straight after what became of his band.
        const fate = kinds[kinds.lastIndexOf(end) + 1];
        expect(['escaped', 'fell']).toContain(fate);
        ends.set(`${end} ${fate}`, (ends.get(`${end} ${fate}`) ?? 0) + 1);
        const again = state.armies.find((army) => army.name === captain.name);
        if (fate === 'escaped') expect(again).toMatchObject({ owner: PLAYER, soldiers: 0 });
        else expect(again).toBeUndefined();
      }
    }
    // Both happen, after either end.
    expect([...ends.keys()].sort()).toEqual(['destroyed escaped', 'destroyed fell', 'surrendered escaped', 'surrendered fell']);
  });

  it('is told to the player of his own captains, and not of another leader’s', () => {
    const { state, captain } = withCaptain();
    const home = state.settlements.find((place) => place.owner === PLAYER)!;
    const report = (kind: Report['kind'], with_: Partial<Report>): Report => ({
      id: 0,
      tick: 0,
      kind,
      army: -1,
      settlement: -1,
      owner: PLAYER,
      amount: 0,
      fields: 0,
      by: -1,
      against: -1,
      lost: 0,
      fallen: 0,
      ...with_,
    });
    expect(describeReport(state, report('escaped', { army: captain.id, settlement: home.id }))).toBe(
      `${captain.name} has got away to ${home.name}, alone, with an army still to raise.`,
    );
    expect(describeReport(state, report('fell', { name: 'Aldric' }))).toBe('Aldric did not get away.');
    // The one is worth a mark on the small map, the other is bad news.
    expect(noticeOf(state, report('escaped', { army: captain.id, settlement: home.id }))).toMatchObject({ alarm: false, marked: true });
    expect(noticeOf(state, report('fell', { name: 'Aldric' }))).toMatchObject({ alarm: true, marked: true });
    expect(describeReport(state, report('escaped', { owner: 2, army: captain.id, settlement: home.id }))).toBeNull();
    expect(describeReport(state, report('fell', { owner: 2, name: 'Aldric' }))).toBeNull();
  });
});
