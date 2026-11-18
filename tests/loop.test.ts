import { describe, expect, it } from 'vitest';
import { createLoop } from '../src/loop';

function counting(tickMs: number) {
  let ticks = 0;
  const loop = createLoop(tickMs, () => {
    ticks += 1;
  });
  return { loop, ticks: () => ticks };
}

describe('fixed-timestep loop', () => {
  it('runs ten ticks per second whatever the frame rate', () => {
    const fast = counting(100);
    for (let i = 0; i < 100; i++) fast.loop.advance(10);
    const slow = counting(100);
    for (let i = 0; i < 5; i++) slow.loop.advance(200);
    expect(fast.ticks()).toBe(10);
    expect(slow.ticks()).toBe(10);
  });

  it('reports how far it is between two ticks', () => {
    const { loop, ticks } = counting(100);
    expect(loop.advance(150)).toBeCloseTo(0.5);
    expect(ticks()).toBe(1);
  });

  it('scales with the game speed and stops when paused', () => {
    const { loop, ticks } = counting(100);
    loop.speed = 4;
    loop.advance(100);
    expect(ticks()).toBe(4);
    loop.speed = 0;
    loop.advance(200);
    expect(ticks()).toBe(4);
  });

  it('does not race through ticks after a long stall', () => {
    const { loop, ticks } = counting(100);
    loop.advance(60_000);
    expect(ticks()).toBe(2);
  });
});
