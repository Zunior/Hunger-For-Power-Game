import { describe, expect, it } from 'vitest';
import { BODY, HURRY, STROLL, WHO, createApart, whoIs, type Apart, type Stand } from '../src/render/apart';
import { createCrowd, moveCrowd } from '../src/render/crowd';
import { alongWay, createWake, roundedSpot, tautWay, wayAhead, type Along } from '../src/render/ways';
import { armySpeed, createPlayerArmy, isMarching, marchTo, stride } from '../src/sim/armies';
import { POINTS_PER_TILE, SEA_LEVEL, Terrain, type World } from '../src/sim/world/world';

/** A flat world of grass, but for what `other` says. */
function meadow(size: number, other: (x: number, y: number) => Terrain | null = () => null): World {
  const terrain: Terrain[] = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) terrain.push(other(x, y) ?? Terrain.Grass);
  return { size, heights: new Array<number>((size + 1) * (size + 1)).fill(SEA_LEVEL + 10), terrain };
}

const FRAME = 1 / 60;

/**
 * Lets some people be for a while: each frame `where` says where everyone should be, and the
 * keeper where each is drawn. Returns the nearest any two of them ever came to each other,
 * and where each was drawn in the end.
 */
function watch(
  apart: Apart,
  people: number,
  seconds: number,
  where: (who: number, time: number) => readonly [number, number],
  from = 0,
): { nearest: number; ends: Stand[]; trail: Stand[][] } {
  const stands: Stand[] = Array.from({ length: people }, () => ({ x: 0, y: 0, pace: 0 }));
  const trail: Stand[][] = [];
  let nearest = Infinity;
  for (let time = from; time <= from + seconds; time += FRAME) {
    apart.begin(time);
    for (let who = 0; who < people; who++) {
      const [x, y] = where(who, time);
      apart.place(whoIs(WHO.villager, who), x, y, stands[who]!);
    }
    for (let a = 0; a < people; a++) {
      for (let b = a + 1; b < people; b++) {
        nearest = Math.min(nearest, Math.hypot(stands[a]!.x - stands[b]!.x, stands[a]!.y - stands[b]!.y));
      }
    }
    trail.push(stands.map((stand) => ({ ...stand })));
  }
  return { nearest, ends: stands, trail };
}

describe('keeping people apart', () => {
  it('draws someone who is alone exactly where he should be', () => {
    const apart = createApart(meadow(12));
    const { ends, trail } = watch(apart, 1, 3, (_, time) => [2 + time, 5]);
    // He walks a tile a second, and goes as his place goes: he is drawn on it.
    expect(Math.abs(ends[0]!.x - 5)).toBeLessThan(0.02);
    expect(ends[0]!.y).toBeCloseTo(5, 5);
    for (const stands of trail.slice(1)) expect(stands[0]!.pace).toBeCloseTo(1, 5);
  });

  it('takes two who walk straight at each other round one another', () => {
    const apart = createApart(meadow(12));
    // One walks east and one west along the same line, a tile a second each.
    const { nearest, ends, trail } = watch(apart, 2, 4, (who, time) => (who === 0 ? [2 + time, 5] : [6 - time, 5]));
    // By the rules they are on the same spot after two seconds. Drawn, they never touch.
    expect(nearest).toBeGreaterThan(BODY * 2 * 0.9);
    // Each got where he was going.
    expect(Math.hypot(ends[0]!.x - 6, ends[0]!.y - 5)).toBeLessThan(0.1);
    expect(Math.hypot(ends[1]!.x - 2, ends[1]!.y - 5)).toBeLessThan(0.1);
    // And each went round the other on his own side: at their nearest one was north of the line, one south.
    const passing = trail.reduce((best, stands) =>
      Math.abs(stands[0]!.x - stands[1]!.x) < Math.abs(best[0]!.x - best[1]!.x) ? stands : best,
    );
    expect((passing[0]!.y - 5) * (passing[1]!.y - 5)).toBeLessThan(0);
  });

  it('stands people apart who should all be on one spot', () => {
    const apart = createApart(meadow(12));
    const { ends } = watch(apart, 5, 3, () => [5, 5]);
    for (let a = 0; a < ends.length; a++) {
      for (let b = a + 1; b < ends.length; b++) {
        expect(Math.hypot(ends[a]!.x - ends[b]!.x, ends[a]!.y - ends[b]!.y)).toBeGreaterThan(BODY * 2 * 0.85);
      }
      // Nobody is far from where he should be for it.
      expect(Math.hypot(ends[a]!.x - 5, ends[a]!.y - 5)).toBeLessThan(0.45);
    }
  });

  it('comes to rest: people who stand do not keep shifting', () => {
    const apart = createApart(meadow(12));
    watch(apart, 5, 4, () => [5, 5]);
    const { ends } = watch(apart, 5, 1, () => [5, 5], 4 + FRAME);
    // Slower than anyone is taken to be shoved along: their legs are still.
    for (const stand of ends) expect(stand.pace).toBeLessThan(0.08);
  });

  it('takes someone round what stands fast', () => {
    const apart = createApart(meadow(12));
    const stand: Stand = { x: 0, y: 0, pace: 0 };
    let nearest = Infinity;
    for (let time = 0; time <= 4; time += FRAME) {
      apart.begin(time);
      // Something a third of a tile across stands in the middle of his way.
      apart.block(4, 5, 0.3);
      apart.place(whoIs(WHO.villager, 1), 2 + time, 5, stand);
      nearest = Math.min(nearest, Math.hypot(stand.x - 4, stand.y - 5));
    }
    expect(nearest).toBeGreaterThan((0.3 + BODY) * 0.9);
    expect(Math.hypot(stand.x - 6, stand.y - 5)).toBeLessThan(0.1);
  });

  it('pushes nobody onto ground he could not stand on', () => {
    // A strip of land one tile wide between two seas, and two who meet on it.
    const world = meadow(12, (_, y) => (y === 5 ? null : Terrain.Sea));
    const apart = createApart(world);
    const { trail } = watch(apart, 2, 4, (who, time) => (who === 0 ? [2 + time, 5.5] : [6 - time, 5.5]));
    for (const stands of trail) {
      for (const stand of stands) expect(armySpeed(world, Math.floor(stand.x), Math.floor(stand.y))).toBeGreaterThan(0);
    }
  });

  it('lets nobody go faster for anyone: at the pace of his place, and a little over to make up ground', () => {
    const most = 1 + HURRY + 1e-6;
    // Two who meet head on, a tile a second each.
    const meeting = watch(createApart(meadow(12)), 2, 4, (who, time) => (who === 0 ? [2 + time, 5] : [6 - time, 5]));
    for (const stands of meeting.trail) for (const stand of stands) expect(stand.pace).toBeLessThan(most);
    // One who goes round something that stands fast.
    const apart = createApart(meadow(12));
    const stand: Stand = { x: 0, y: 0, pace: 0 };
    let furthest = 0;
    for (let time = 0; time <= 4; time += FRAME) {
      apart.begin(time);
      apart.block(4, 5, 0.3);
      apart.place(whoIs(WHO.villager, 1), 2 + time, 5, stand);
      expect(stand.pace).toBeLessThan(most);
      furthest = Math.max(furthest, Math.abs(stand.y - 5));
    }
    // He did go round it, and not through.
    expect(furthest).toBeGreaterThan(0.3);
    // And one whose place does not move at all goes at a stroll at most: five on one spot.
    const crowded = watch(createApart(meadow(12)), 5, 3, () => [5, 5]);
    for (const stands of crowded.trail) for (const each of stands) expect(each.pace).toBeLessThan(STROLL + 1e-6);
  });

  it.each([
    ['abreast', 0, 0.1],
    ['in file', 0.1, 0],
    ['askew', 0.06, 0.05],
    ['on one spot', 0, 0],
  ] as const)('keeps two who go the same way side by side, and does not take them round one another: %s', (_, aheadBy, asideBy) => {
    // Both walk east at the pace of a march, their places nearer than two people can be.
    const pace = 0.8;
    const { trail } = watch(createApart(meadow(16)), 2, 10, (who, time) => [2 + time * pace + who * aheadBy, 8 + who * asideBy]);
    // Once they have found their footing, which takes them no two seconds:
    const settled = trail.slice(120);
    let turned = 0;
    let before: number | null = null;
    for (const stands of settled) {
      const [one, other] = stands as [Stand, Stand];
      // They do not touch, and they walk on at the pace they had.
      expect(Math.hypot(one.x - other.x, one.y - other.y)).toBeGreaterThan(BODY * 2 * 0.9);
      expect(Math.abs(one.pace - pace)).toBeLessThan(pace * 0.02);
      expect(Math.abs(other.pace - pace)).toBeLessThan(pace * 0.02);
      const bearing = Math.atan2(other.y - one.y, other.x - one.x);
      if (before !== null) {
        let by = bearing - before;
        by -= Math.round(by / (Math.PI * 2)) * Math.PI * 2;
        turned += by;
      }
      before = bearing;
    }
    // Where one is from the other stays as it is: a twentieth of a turn in eight seconds at most.
    expect(Math.abs(turned)).toBeLessThan((Math.PI * 2) / 20);
  });

  it('takes someone quicker round a slower one before him, at the pace he had', () => {
    // Both walk east along one line: the one behind at a tile a second, the one before him at 0.6.
    const { trail, ends } = watch(createApart(meadow(20)), 2, 10, (who, time) => (who === 0 ? [3 + time, 8] : [5 + time * 0.6, 8]));
    let nearest = Infinity;
    let quickAside = 0;
    let slowAside = 0;
    for (const stands of trail) {
      const [quick, slow] = stands as [Stand, Stand];
      nearest = Math.min(nearest, Math.hypot(quick.x - slow.x, quick.y - slow.y));
      quickAside = Math.max(quickAside, Math.abs(quick.y - 8));
      slowAside = Math.max(slowAside, Math.abs(slow.y - 8));
      expect(quick.pace).toBeLessThan(1 + HURRY + 1e-6);
      expect(slow.pace).toBeLessThan(0.6 * (1 + HURRY) + 1e-6);
    }
    expect(nearest).toBeGreaterThan(BODY * 2 * 0.9);
    // It is the one who comes up behind who goes round; the one before him hardly leaves his line.
    expect(quickAside).toBeGreaterThan(BODY * 2 * 0.9);
    expect(slowAside).toBeLessThan(BODY);
    // He is past him, and both are where they should be.
    expect(ends[0]!.x).toBeGreaterThan(ends[1]!.x + 1);
    expect(Math.hypot(ends[0]!.x - 13, ends[0]!.y - 8)).toBeLessThan(0.05);
    expect(Math.hypot(ends[1]!.x - 11, ends[1]!.y - 8)).toBeLessThan(0.05);
  });

  it('walks nobody along who stands: whoever passes through a crowd goes round each of them', () => {
    // Fourteen who stand loosely about a spot, and one who walks through the middle of them.
    const spots: [number, number][] = [];
    for (let n = 0; n < 14; n++) spots.push([6 + Math.cos(n * 2.4) * 0.3 * Math.sqrt(n + 0.5), 8 + Math.sin(n * 2.4) * 0.3 * Math.sqrt(n + 0.5)]);
    const pace = 0.8;
    const { trail, ends } = watch(createApart(meadow(16)), 15, 8, (who, time) => (who === 0 ? [3 + time * pace, 8] : spots[who - 1]!));
    for (const stands of trail) {
      expect(stands[0]!.pace).toBeLessThan(pace * (1 + HURRY) + 1e-6);
      for (let who = 1; who < stands.length; who++) {
        // Nobody is touched, and nobody who stands is moved from his spot.
        expect(Math.hypot(stands[0]!.x - stands[who]!.x, stands[0]!.y - stands[who]!.y)).toBeGreaterThan(BODY * 2 * 0.9);
        expect(Math.hypot(stands[who]!.x - spots[who - 1]![0], stands[who]!.y - spots[who - 1]![1])).toBeLessThan(0.01);
      }
    }
    expect(Math.hypot(ends[0]!.x - (3 + 8 * pace), ends[0]!.y - 8)).toBeLessThan(0.05);
  });

  it.each([
    [20, 0.8, 1],
    [40, 0.8, 2],
    [60, 0.5, 3],
  ])('lets an army of %i march at %f tiles a second: nobody runs, and nobody circles his neighbour', (men, pace, seed) => {
    // The soldiers as the game has them: each on a spot of his own about the middle of the
    // army, many of those spots nearer to each other than two men can stand.
    const world = meadow(32);
    const apart = createApart(world);
    const crowd = createCrowd(seed, 60);
    const stands: Stand[] = Array.from({ length: men }, () => ({ x: 0, y: 0, pace: 0 }));
    const bearings = new Map<number, number>();
    const turns = new Map<number, number>();
    const added: number[] = [];
    // It stands for two seconds, marches east for ten, and stands again.
    for (let frame = 0; frame <= 14 * 60; frame++) {
      const time = frame * FRAME;
      const x = 6 + Math.max(0, Math.min(10, time - 2)) * pace;
      const own: [number, number][] = [];
      for (let n = 0; n < men; n++) own.push([crowd.drawn[n * 3]!, crowd.drawn[n * 3 + 1]!]);
      moveCrowd(world, crowd, men, x, 16, time, frame === 0 ? 0 : FRAME, null);
      apart.begin(time);
      const was = stands.map((stand) => [stand.x, stand.y] as const);
      for (let n = 0; n < men; n++) {
        apart.place(whoIs(WHO.soldier, 1, crowd.tags[n]!), crowd.drawn[n * 3]!, crowd.drawn[n * 3 + 1]!, stands[n]!);
      }
      // Well under way, and until it halts.
      if (time < 5 || time >= 12) continue;
      for (let n = 0; n < men; n++) {
        // How he would go with nobody about, and how he goes.
        const ownX = (crowd.drawn[n * 3]! - own[n]![0]) / FRAME;
        const ownY = (crowd.drawn[n * 3 + 1]! - own[n]![1]) / FRAME;
        const goesX = (stands[n]!.x - was[n]![0]) / FRAME;
        const goesY = (stands[n]!.y - was[n]![1]) / FRAME;
        // By himself he goes no faster than the army does: nobody shifts his footing on the march.
        expect(Math.hypot(ownX, ownY)).toBeLessThan(pace * 1.01);
        // And never faster for his neighbours than that pace and a quarter, or a stroll.
        expect(Math.hypot(goesX, goesY)).toBeLessThan(Math.max(pace * (1 + HURRY), STROLL) + 0.01);
        added.push(Math.hypot(goesX - ownX, goesY - ownY));
        for (let other = n + 1; other < men; other++) {
          const key = n * 100 + other;
          const gapX = stands[other]!.x - stands[n]!.x;
          const gapY = stands[other]!.y - stands[n]!.y;
          if (Math.hypot(gapX, gapY) > 0.34) {
            bearings.delete(key);
            continue;
          }
          // Two who are close: how far the one goes about the other while they are.
          const bearing = Math.atan2(gapY, gapX);
          const before = bearings.get(key);
          if (before !== undefined) {
            let by = bearing - before;
            by -= Math.round(by / (Math.PI * 2)) * Math.PI * 2;
            turns.set(key, (turns.get(key) ?? 0) + by);
          }
          bearings.set(key, bearing);
        }
      }
    }
    // Plenty of them were close to one another, and none went half round his neighbour.
    expect(turns.size).toBeGreaterThan(men / 2);
    for (const turned of turns.values()) expect(Math.abs(turned)).toBeLessThan(Math.PI);
    // And all but one time in a hundred, what keeping apart adds to how someone goes is a slow step.
    added.sort((a, b) => a - b);
    expect(added[Math.floor(added.length * 0.99)]!).toBeLessThan(0.4);
  });

  it('walks after a place that leaps, and does not leap with it', () => {
    // He stands for a second, and then his place is half a tile off from one frame to the next.
    const { trail, ends } = watch(createApart(meadow(12)), 1, 3, (_, time) => (time < 1 ? [5, 5] : [5.5, 5]));
    const leapt = trail.findIndex((_, frame) => frame * FRAME >= 1);
    expect(trail[leapt]![0]!.x).toBeLessThan(5.02);
    for (const stands of trail) expect(stands[0]!.pace).toBeLessThan(STROLL + 1e-6);
    expect(Math.abs(ends[0]!.x - 5.5)).toBeLessThan(0.05);
  });

  it('holds still while the game stands', () => {
    const apart = createApart(meadow(12));
    const stand: Stand = { x: 0, y: 0, pace: 0 };
    const other: Stand = { x: 0, y: 0, pace: 0 };
    apart.begin(1);
    apart.place(whoIs(WHO.villager, 1), 5, 5, stand);
    apart.place(whoIs(WHO.villager, 2), 5.05, 5, other);
    // The same moment again and again: the game is paused. Nobody moves, however close they are.
    for (let n = 0; n < 30; n++) {
      apart.begin(1);
      apart.place(whoIs(WHO.villager, 1), 5, 5, stand);
      apart.place(whoIs(WHO.villager, 2), 5.05, 5, other);
    }
    expect(stand.x).toBe(5);
    expect(other.x).toBeCloseTo(5.05, 5);
  });
});

describe('the ways people are drawn on', () => {
  it('leaves someone on a straight way where he is', () => {
    const wake = createWake();
    const spot = { x: 0, y: 0 };
    for (let time = 0; time <= 3; time += FRAME) roundedSpot(wake, 2 + time, 5, [9, 5], FRAME, spot);
    expect(spot.x).toBeCloseTo(5, 3);
    expect(spot.y).toBeCloseTo(5, 5);
  });

  it('takes a corner in a curve, inside it, and never far from the way', () => {
    const wake = createWake();
    const spot = { x: 0, y: 0 };
    let furthest = 0;
    let inside = 0;
    // East along y = 5 to the corner at (6, 5), then south along x = 6: a tile a second.
    for (let time = 0; time <= 8; time += FRAME) {
      const x = Math.min(6, 2 + time);
      const y = 5 + Math.max(0, time - 4);
      roundedSpot(wake, x, y, time < 4 ? [6, 5, 6, 11] : [6, 11], FRAME, spot);
      // How far he is drawn from the way itself: from the nearer of its two legs.
      const fromEast = spot.x <= 6 ? Math.abs(spot.y - 5) : Math.hypot(spot.x - 6, spot.y - 5);
      const fromSouth = spot.y >= 5 ? Math.abs(spot.x - 6) : Math.hypot(spot.x - 6, spot.y - 5);
      const off = Math.min(fromEast, fromSouth);
      furthest = Math.max(furthest, off);
      if (off > 0.05) inside += spot.x < 6 && spot.y > 5 ? 1 : -1000;
    }
    expect(furthest).toBeGreaterThan(0.15);
    expect(furthest).toBeLessThan(0.5);
    expect(inside).toBeGreaterThan(0);
  });

  it('draws someone where he is once he stands, and when his way ends', () => {
    const wake = createWake();
    const spot = { x: 0, y: 0 };
    for (let time = 0; time <= 2; time += FRAME) roundedSpot(wake, 2 + time, 5 + time * 0.5, [9, 9], FRAME, spot);
    // He stops short, with his way still before him.
    for (let time = 0; time <= 2; time += FRAME) roundedSpot(wake, 4, 6, [9, 9], FRAME, spot);
    expect(spot.x).toBeCloseTo(4, 2);
    expect(spot.y).toBeCloseTo(6, 2);
  });

  it('goes straight through a zigzag', () => {
    const wake = createWake();
    const spot = { x: 0, y: 0 };
    // A tile east, a tile south-east, and so on: the way of the rules through the middles of tiles.
    const turns: number[] = [];
    for (let n = 0; n < 8; n++) turns.push(2 + n, 2 + Math.floor(n / 2));
    const at = (walked: number): [number, number, number] => {
      let left = walked;
      for (let n = 2; n < turns.length; n += 2) {
        const piece = Math.hypot(turns[n]! - turns[n - 2]!, turns[n + 1]! - turns[n - 1]!);
        if (left <= piece) {
          return [turns[n - 2]! + ((turns[n]! - turns[n - 2]!) * left) / piece, turns[n - 1]! + ((turns[n + 1]! - turns[n - 1]!) * left) / piece, n];
        }
        left -= piece;
      }
      return [turns[turns.length - 2]!, turns[turns.length - 1]!, turns.length];
    };
    // How far to one side of the line the whole zigzag runs along each is: two tiles east for one south.
    const side = (x: number, y: number): number => ((x - 2) * 1 - (y - 2) * 2) / Math.hypot(2, 1);
    const ruled = [Infinity, -Infinity];
    const drawn = [Infinity, -Infinity];
    for (let walked = 0; walked <= 6; walked += FRAME) {
      const [x, y, next] = at(walked);
      roundedSpot(wake, x, y, turns.slice(next), FRAME, spot);
      if (walked > 2 && walked < 5) {
        ruled[0] = Math.min(ruled[0]!, side(x, y));
        ruled[1] = Math.max(ruled[1]!, side(x, y));
        drawn[0] = Math.min(drawn[0]!, side(spot.x, spot.y));
        drawn[1] = Math.max(drawn[1]!, side(spot.x, spot.y));
      }
    }
    // By the rules he swings from side to side by nearly half a tile; drawn, by a small part of that.
    expect(ruled[1]! - ruled[0]!).toBeGreaterThan(0.4);
    expect(drawn[1]! - drawn[0]!).toBeLessThan((ruled[1]! - ruled[0]!) * 0.25);
  });

  it('finds the way a marcher will really go, by the rules', () => {
    const world = meadow(16);
    const army = createPlayerArmy(world, null, { x: 2, y: 2 });
    expect(marchTo(world, army, 12 * 16 + 9)).toBe(true);
    const way = wayAhead(world, army, undefined, 24);
    // Marched by the rules, he ends each stretch where the way found for him says.
    const ends: number[] = [];
    let target = `${army.toX},${army.toY}`;
    for (let n = 0; n < 5000 && isMarching(army); n++) {
      const x = army.toX;
      const y = army.toY;
      stride(world, army, 1);
      if (`${army.toX},${army.toY}` !== target || !isMarching(army)) {
        ends.push(x / POINTS_PER_TILE + 0.5, y / POINTS_PER_TILE + 0.5);
        target = `${army.toX},${army.toY}`;
      }
    }
    expect(way.rest).toHaveLength(0);
    expect(way.ends).toEqual(ends);
    // Over open ground that is far fewer stretches than tiles: he does not turn at every one.
    expect(way.ends.length / 2).toBeLessThan(6);
  });

  it('draws a way tight across open ground, and round what cannot be walked', () => {
    // Open ground: a way that goes east and then south is one straight line.
    const open = meadow(12);
    const corner = [2, 3, 4, 5, 6].map((x) => 2 * 12 + x).concat([3, 4, 5, 6].map((y) => y * 12 + 6));
    const straight = tautWay(open, corner);
    expect(straight.points).toEqual([2.5, 2.5, 6.5, 6.5]);
    expect(straight.length).toBeCloseTo(Math.hypot(4, 4), 5);

    // A rock inside the corner: the way goes round it, and its corner is taken wide but not over the rock.
    const blocked = meadow(12, (x, y) => (x >= 3 && x <= 5 && y >= 3 && y <= 5 ? Terrain.Rock : null));
    const round = tautWay(blocked, corner);
    expect(round.length).toBeGreaterThan(straight.length + 1);
    const along: Along = { x: 0, y: 0, aheadX: 0, aheadY: 0 };
    for (let share = 0; share <= 1; share += 0.01) {
      alongWay(round, share, along);
      expect(armySpeed(blocked, Math.floor(along.x), Math.floor(along.y))).toBeGreaterThan(0);
    }
    // It begins and ends where the way does.
    alongWay(round, 0, along);
    expect([along.x, along.y]).toEqual([2.5, 2.5]);
    alongWay(round, 1, along);
    expect(along.x).toBeCloseTo(6.5, 5);
    expect(along.y).toBeCloseTo(6.5, 5);
  });
});
