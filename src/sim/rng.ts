/**
 * Seeded random generator (mulberry32). Its whole state is one 32-bit integer that lives inside
 * the game state, so a saved game continues the same sequence after loading.
 */
export interface RngState {
  s: number;
}

export function createRng(seed: number): RngState {
  return { s: seed | 0 };
}

/** Next float in [0, 1). */
export function nextFloat(rng: RngState): number {
  rng.s = (rng.s + 0x6d2b79f5) | 0;
  let t = rng.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Next integer in [0, bound). */
export function nextInt(rng: RngState, bound: number): number {
  return Math.floor(nextFloat(rng) * bound);
}
