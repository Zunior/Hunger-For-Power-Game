import type { World } from './world/world';

/** Costs are whole numbers: this divided by a tile's speed is the cost of crossing it straight. */
const COST_SCALE = 10_000;
const DIAGONAL = 1.4142135623730951;

const STEPS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

/** The tiles waiting to be looked at, cheapest first; equal costs come out in the order they went in. */
class Frontier {
  private readonly costs: number[] = [];
  private readonly turns: number[] = [];
  private readonly tiles: number[] = [];
  private pushed = 0;

  get size(): number {
    return this.tiles.length;
  }

  push(tile: number, cost: number): void {
    let at = this.tiles.length;
    this.costs.push(cost);
    this.turns.push(this.pushed++);
    this.tiles.push(tile);
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (!this.before(at, parent)) break;
      this.swap(at, parent);
      at = parent;
    }
  }

  pop(): number {
    const top = this.tiles[0]!;
    const last = this.tiles.length - 1;
    this.swap(0, last);
    this.costs.pop();
    this.turns.pop();
    this.tiles.pop();
    let at = 0;
    for (;;) {
      const left = at * 2 + 1;
      const right = left + 1;
      let first = at;
      if (left < last && this.before(left, first)) first = left;
      if (right < last && this.before(right, first)) first = right;
      if (first === at) break;
      this.swap(at, first);
      at = first;
    }
    return top;
  }

  private before(a: number, b: number): boolean {
    return this.costs[a]! < this.costs[b]! || (this.costs[a] === this.costs[b] && this.turns[a]! < this.turns[b]!);
  }

  private swap(a: number, b: number): void {
    const cost = this.costs[a]!;
    const turn = this.turns[a]!;
    const tile = this.tiles[a]!;
    this.costs[a] = this.costs[b]!;
    this.turns[a] = this.turns[b]!;
    this.tiles[a] = this.tiles[b]!;
    this.costs[b] = cost;
    this.turns[b] = turn;
    this.tiles[b] = tile;
  }
}

/**
 * The quickest way between two tiles, as the tiles to pass after the first one, the goal last.
 * `speedOf` gives how fast a tile is crossed, or 0 where it cannot be crossed at all, and
 * `maxSpeed` is the fastest it ever returns. Steps go to any of the eight neighbours, but never
 * diagonally past the corner of a tile that cannot be crossed. Returns an empty list when the
 * start is the goal, and null when there is no way.
 */
export function findPath(
  world: World,
  start: number,
  goal: number,
  speedOf: (x: number, y: number) => number,
  maxSpeed: number,
): number[] | null {
  if (start === goal) return [];
  const { size } = world;
  const goalX = goal % size;
  const goalY = (goal - goalX) / size;
  const cheapest = Math.round(COST_SCALE / maxSpeed);
  const cheapestDiagonalExtra = Math.round(cheapest * (DIAGONAL - 1));
  /** A cost the rest of the way can never undercut: straight there over the fastest ground. */
  const atLeast = (x: number, y: number): number => {
    const dx = Math.abs(x - goalX);
    const dy = Math.abs(y - goalY);
    return cheapest * Math.max(dx, dy) + cheapestDiagonalExtra * Math.min(dx, dy);
  };

  const costTo = new Int32Array(size * size).fill(-1);
  const cameFrom = new Int32Array(size * size).fill(-1);
  const settled = new Uint8Array(size * size);
  const frontier = new Frontier();
  costTo[start] = 0;
  frontier.push(start, atLeast(start % size, Math.floor(start / size)));

  while (frontier.size > 0) {
    const tile = frontier.pop();
    if (settled[tile]) continue;
    settled[tile] = 1;
    if (tile === goal) break;
    const x = tile % size;
    const y = (tile - x) / size;
    for (const [dx, dy] of STEPS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const next = ny * size + nx;
      if (settled[next]) continue;
      const speed = speedOf(nx, ny);
      if (speed <= 0) continue;
      const diagonal = dx !== 0 && dy !== 0;
      if (diagonal && (speedOf(nx, y) <= 0 || speedOf(x, ny) <= 0)) continue;
      const straight = Math.round(COST_SCALE / speed);
      const cost = costTo[tile]! + (diagonal ? Math.round(straight * DIAGONAL) : straight);
      if (costTo[next] !== -1 && cost >= costTo[next]!) continue;
      costTo[next] = cost;
      cameFrom[next] = tile;
      frontier.push(next, cost + atLeast(nx, ny));
    }
  }

  if (!settled[goal]) return null;
  const path: number[] = [];
  for (let at = goal; at !== start; at = cameFrom[at]!) path.push(at);
  return path.reverse();
}
