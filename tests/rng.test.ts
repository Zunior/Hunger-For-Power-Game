import { describe, expect, it } from 'vitest';
import { createRng, nextFloat, nextInt } from '../src/sim/rng';

function sequence(seed: number, length: number): number[] {
  const rng = createRng(seed);
  return Array.from({ length }, () => nextFloat(rng));
}

describe('seeded random generator', () => {
  it('repeats the same sequence for the same seed', () => {
    expect(sequence(42, 100)).toEqual(sequence(42, 100));
  });

  it('gives a different sequence for a different seed', () => {
    expect(sequence(42, 100)).not.toEqual(sequence(43, 100));
  });

  it('keeps floats in [0, 1)', () => {
    for (const value of sequence(7, 10_000)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('keeps integers in [0, bound) and reaches every value', () => {
    const rng = createRng(7);
    const seen = new Set<number>();
    for (let i = 0; i < 10_000; i++) {
      const value = nextInt(rng, 6);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(6);
      seen.add(value);
    }
    expect(seen.size).toBe(6);
  });

  it('continues the sequence from a copied state', () => {
    const rng = createRng(99);
    for (let i = 0; i < 50; i++) nextFloat(rng);
    const copy = { ...rng };
    expect(nextFloat(copy)).toBe(nextFloat(rng));
  });
});
