import { describe, expect, it } from 'vitest';
import { ARROW_FALL, ARROW_LASTS, arrowAt } from '../src/ui/arrow';

describe('the arrow on the spot an army was sent to', () => {
  it('is there at once, all of it, with its point above the spot', () => {
    expect(arrowAt(0)).toEqual({ above: ARROW_FALL, seen: 1 });
  });

  it('is seen for half a second and no longer', () => {
    expect(ARROW_LASTS).toBe(500);
    expect(arrowAt(ARROW_LASTS - 1)).not.toBeNull();
    expect(arrowAt(ARROW_LASTS)).toBeNull();
    expect(arrowAt(60_000)).toBeNull();
  });

  it('comes down a little, never up, and ends with its point on the spot', () => {
    expect(ARROW_FALL).toBeGreaterThanOrEqual(8);
    expect(ARROW_FALL).toBeLessThanOrEqual(24);
    let before = Infinity;
    for (let age = 0; age < ARROW_LASTS; age++) {
      const { above } = arrowAt(age)!;
      expect(above).toBeLessThan(before);
      expect(above).toBeGreaterThanOrEqual(0);
      before = above;
    }
    expect(before).toBeLessThan(0.01);
    // It is still on its way down when half its time has gone: no jump at the start.
    expect(arrowAt(ARROW_LASTS / 2)!.above).toBeGreaterThan(ARROW_FALL / 5);
  });

  it('is whole for most of its time, and fades only at the end', () => {
    for (let age = 0; age <= ARROW_LASTS * 0.75; age++) expect(arrowAt(age)!.seen).toBe(1);
    let before = 1;
    for (let age = ARROW_LASTS * 0.75 + 1; age < ARROW_LASTS; age++) {
      const { seen } = arrowAt(age)!;
      expect(seen).toBeLessThan(before);
      expect(seen).toBeGreaterThan(0);
      before = seen;
    }
    expect(before).toBeLessThan(0.02);
  });

  it('takes a clock that has not started as its first moment', () => {
    expect(arrowAt(-3)).toEqual(arrowAt(0));
  });
});
