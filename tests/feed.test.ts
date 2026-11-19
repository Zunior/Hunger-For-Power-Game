import { describe, expect, it } from 'vitest';
import { ownerCss } from '../src/render/owners';
import { FIRST_RIVAL, PLAYER } from '../src/sim/armies';
import type { Report } from '../src/sim/reports';
import { createGame } from '../src/sim/state';
import { POINTS_PER_TILE } from '../src/sim/world/world';
import { noticeOf } from '../src/ui/feed';

/** A report with nothing in it but what a test puts there. */
function report(kind: Report['kind'], with_: Partial<Report> = {}): Report {
  return {
    id: 0,
    tick: 0,
    kind,
    army: -1,
    settlement: -1,
    owner: -1,
    amount: 0,
    fields: 0,
    by: -1,
    against: -1,
    lost: 0,
    fallen: 0,
    ...with_,
  };
}

describe('a notice in the feed', () => {
  const state = createGame(123, { rivals: 1 });
  const home = state.settlements.find((settlement) => settlement.owner === PLAYER)!;
  const own = state.armies.find((army) => army.owner === PLAYER)!;

  it("has the player's colour for his own doings, and leads to where they were done", () => {
    const notice = noticeOf(state, report('gathered', { army: own.id, settlement: home.id, owner: PLAYER, amount: 40 }));
    expect(notice).toMatchObject({
      text: `Gathered 40 food at ${home.name}.`,
      colour: ownerCss(PLAYER),
      alarm: false,
      marked: false,
      at: { x: home.x + 0.5, y: home.y + 0.5 },
    });
  });

  it('stands out, in the colour of whoever did it, when the player is attacked', () => {
    const attack = { settlement: home.id, owner: FIRST_RIVAL, by: FIRST_RIVAL, against: PLAYER };
    const notice = noticeOf(state, report('attacked', attack));
    expect(notice).toMatchObject({ colour: ownerCss(FIRST_RIVAL), alarm: true, marked: true });
    expect(notice!.text).toContain(home.name);
    // His own attack is no alarm, though it is his doing.
    const mine = noticeOf(state, report('attacked', { settlement: home.id, owner: PLAYER, by: PLAYER, against: -1 }));
    expect(mine).toMatchObject({ colour: ownerCss(PLAYER), alarm: false, marked: false });
  });

  it('marks on the small map what changes it, also between others', () => {
    const other = state.settlements.find((settlement) => settlement.owner !== PLAYER)!;
    const fallen = noticeOf(state, report('captured', { settlement: other.id, by: FIRST_RIVAL, against: -1 }));
    expect(fallen).toMatchObject({ alarm: false, marked: true, colour: ownerCss(FIRST_RIVAL) });
    const risen = noticeOf(state, report('revolt', { settlement: home.id, owner: PLAYER }));
    expect(risen).toMatchObject({ alarm: true, marked: true, colour: null });
  });

  it('tells apart those of a place taken who were killed and those who fled', () => {
    const other = state.settlements.find((settlement) => settlement.owner !== PLAYER)!;
    const taken = { settlement: other.id, army: own.id, owner: PLAYER, by: PLAYER, against: -1, amount: 30 };
    expect(noticeOf(state, report('captured', { ...taken, lost: 2, fallen: 4, fled: 18 }))!.text).toBe(
      `${other.name} is yours. 2 of yours died, 4 of theirs. 18 villagers fled.`,
    );
    // Nobody fled: nothing is said of it.
    expect(noticeOf(state, report('captured', { ...taken, lost: 0, fallen: 3 }))!.text).toBe(
      `${other.name} is yours. None of yours died, 3 of theirs.`,
    );
    const lostToRival = { settlement: home.id, owner: FIRST_RIVAL, by: FIRST_RIVAL, against: PLAYER, amount: 12 };
    expect(noticeOf(state, report('captured', { ...lostToRival, fled: 1 }))!.text).toContain('1 villager fled.');
  });

  it('is nobody\'s and happens nowhere when the sky turns', () => {
    expect(noticeOf(state, report('weather', { amount: 1 }))).toMatchObject({ colour: null, at: null, marked: false });
  });

  it('leads to the army it is about where it is about no settlement', () => {
    const notice = noticeOf(state, report('noWay', { army: own.id, owner: PLAYER }));
    expect(notice!.at).toEqual({ x: own.x / POINTS_PER_TILE + 0.5, y: own.y / POINTS_PER_TILE + 0.5 });
  });

  it('is not made of what is none of the player\'s business', () => {
    const rival = state.armies.find((army) => army.owner === FIRST_RIVAL)!;
    expect(noticeOf(state, report('gathered', { army: rival.id, settlement: 0, owner: FIRST_RIVAL }))).toBeNull();
    expect(noticeOf(state, report('attacked', { settlement: 0, by: FIRST_RIVAL, against: -1 }))).toBeNull();
  });
});
