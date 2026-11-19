/**
 * How hard an army presses when it carries out an order. A posture is a measure of how much:
 * a quarter, half or all of what the order is about.
 */
export const Posture = { Passive: 0, Neutral: 1, Aggressive: 2 } as const;
export type Posture = (typeof Posture)[keyof typeof Posture];

export const POSTURE_NAMES: Record<Posture, string> = {
  [Posture.Passive]: 'passive',
  [Posture.Neutral]: 'neutral',
  [Posture.Aggressive]: 'aggressive',
};

/** The share an order takes or leaves under each posture, in hundredths. */
export const SHARE: Record<Posture, number> = {
  [Posture.Passive]: 25,
  [Posture.Neutral]: 50,
  [Posture.Aggressive]: 100,
};

/** The posture's share of a number of things, to the nearest whole one. */
export function shareOf(amount: number, posture: Posture): number {
  return Math.floor((amount * SHARE[posture] + 50) / 100);
}

export function isPosture(value: unknown): value is Posture {
  return value === Posture.Passive || value === Posture.Neutral || value === Posture.Aggressive;
}
