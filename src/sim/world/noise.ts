/**
 * Smooth noise built from integer hashing and plain arithmetic only. It avoids sine, cosine and
 * powers on purpose: those may round differently between devices, and the same seed must give
 * the same island everywhere.
 */

/** A repeatable 32-bit scramble of two whole numbers and a seed. */
export function hash(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 0x165667b1) ^ Math.imul(iy, 0x27d4eb2f) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

const DIAGONAL = 0.7071067811865476;
const GRADIENTS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [DIAGONAL, DIAGONAL],
  [-DIAGONAL, DIAGONAL],
  [DIAGONAL, -DIAGONAL],
  [-DIAGONAL, -DIAGONAL],
];

function corner(ix: number, iy: number, dx: number, dy: number, seed: number): number {
  const gradient = GRADIENTS[hash(ix, iy, seed) & 7]!;
  return gradient[0] * dx + gradient[1] * dy;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth noise in roughly [-1, 1]; one unit of x or y is one bump. */
export function noise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const dx = x - x0;
  const dy = y - y0;
  const u = fade(dx);
  const near = mix(corner(x0, y0, dx, dy, seed), corner(x0 + 1, y0, dx - 1, dy, seed), u);
  const far = mix(
    corner(x0, y0 + 1, dx, dy - 1, seed),
    corner(x0 + 1, y0 + 1, dx - 1, dy - 1, seed),
    u,
  );
  return mix(near, far, fade(dy)) * 1.4142135623730951;
}

/** Several layers of noise, each twice as fine and half as strong. Roughly [-1, 1]. */
export function layeredNoise(x: number, y: number, seed: number, layers: number): number {
  let total = 0;
  let range = 0;
  let strength = 1;
  let frequency = 1;
  for (let layer = 0; layer < layers; layer++) {
    total += noise(x * frequency, y * frequency, seed + layer * 1013) * strength;
    range += strength;
    strength *= 0.5;
    frequency *= 2;
  }
  return total / range;
}
