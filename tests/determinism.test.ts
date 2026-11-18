import { describe, expect, it } from 'vitest';
import { isMarching } from '../src/sim/armies';
import { dayOf, dayOfSeason, seasonOf, yearOf } from '../src/sim/calendar';
import type { Command } from '../src/sim/commands';
import { Posture } from '../src/sim/posture';
import { createGame, type GameState } from '../src/sim/state';
import { step } from '../src/sim/step';

/** Commands issued at fixed ticks, the way a recorded game would replay them. */
function script(state: GameState): Map<number, Command[]> {
  const army = state.armies[0]!.id;
  const first = state.settlements[0]!;
  const last = state.settlements[state.settlements.length - 1]!;
  const home = state.settlements.find((settlement) => settlement.owner === 0)!;
  return new Map<number, Command[]>([
    [5, [{ type: 'order', army, order: 'gather', settlement: home.id, posture: Posture.Aggressive }]],
    [300, [{ type: 'order', army, order: 'recruit', settlement: home.id, posture: Posture.Neutral }]],
    [340, [{ type: 'move', army, x: first.x, y: first.y }]],
    [360, [{ type: 'posture', army, posture: Posture.Passive }]],
    [3200, [{ type: 'order', army, order: 'gather', settlement: first.id, posture: Posture.Neutral }]],
    [3201, [{ type: 'order', army, order: 'garrison', settlement: 999, posture: Posture.Neutral }]],
    [3600, [{ type: 'order', army, order: 'attack', settlement: first.id, posture: Posture.Neutral }]],
    [3601, [{ type: 'attack', army, target: 55, posture: Posture.Passive }]],
    [4300, [{ type: 'order', army, order: 'attack', settlement: last.id, posture: Posture.Aggressive }]],
    [400, [{ type: 'move', army, x: last.x, y: last.y }]],
    [401, [{ type: 'move', army, x: -5, y: 999 }]],
    [2000, [{ type: 'move', army: 77, x: first.x, y: first.y }]],
    [2600, [{ type: 'move', army, x: first.x, y: first.y }]],
  ]);
}

function run(state: GameState, untilTick: number): GameState {
  const commands = script(state);
  while (state.tick < untilTick) step(state, commands.get(state.tick) ?? []);
  return state;
}

describe('simulation determinism', () => {
  it('gives identical games for the same seed and commands', () => {
    const a = run(createGame(1234), 5000);
    const b = run(createGame(1234), 5000);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('gives different games for different seeds', () => {
    const a = run(createGame(1234), 5000);
    const b = run(createGame(1235), 5000);
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it('continues identically after a save and load, even in the middle of a march', () => {
    const straight = run(createGame(77), 5000);
    const half = run(createGame(77), 2650);
    expect(isMarching(half.armies[0]!)).toBe(true);
    const resumed = run(JSON.parse(JSON.stringify(half)) as GameState, 5000);
    expect(JSON.stringify(resumed)).toBe(JSON.stringify(straight));
  });

  it('ignores an order for an army that does not exist', () => {
    const state = createGame(5);
    const before = JSON.stringify(state.armies);
    step(state, [{ type: 'move', army: 99, x: 10, y: 10 }]);
    expect(JSON.stringify(state.armies)).toBe(before);
  });
});

describe('the calendar', () => {
  it('counts days, seasons and years from ticks', () => {
    expect(dayOf(0)).toBe(0);
    expect(seasonOf(0)).toBe('spring');
    expect(dayOf(100 * 30)).toBe(30);
    expect(seasonOf(100 * 30)).toBe('summer');
    expect(dayOfSeason(100 * 31)).toBe(1);
    expect(seasonOf(100 * 30 * 3)).toBe('winter');
    expect(yearOf(100 * 30 * 4 - 1)).toBe(0);
    expect(yearOf(100 * 30 * 4)).toBe(1);
    expect(seasonOf(100 * 30 * 4)).toBe('spring');
  });
});
