import { describe, expect, it, vi } from 'vitest';
import { createApart } from '../src/render/apart';
import { DOORSTEP, houseTurn, wayToDoor } from '../src/render/doors';
import { createHomes } from '../src/render/homes';
import { buildPeople } from '../src/render/people';
import { TICKS_PER_SECOND } from '../src/sim/calendar';
import { WALK_SPEED, houseCount, type Settlement } from '../src/sim/settlements';
import { createGame } from '../src/sim/state';
import { step } from '../src/sim/step';
import { Phase } from '../src/sim/villagers';
import { POINTS_PER_TILE, isWalkable, type World } from '../src/sim/world/world';

// Whole mornings of several villages are drawn here, picture by picture: that takes its time on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

/** How far a villager walks in a second of game time by the rules, in tiles. */
const PACE = (WALK_SPEED / POINTS_PER_TILE) * TICKS_PER_SECOND;
/** Pictures drawn for every tick of the game. */
const FRAMES = 6;

/** The middle of every house of a settlement that is lived in, and the spot before its door. */
function housesOf(world: World, place: Settlement): { midX: number; midY: number; stepX: number; stepY: number }[] {
  return place.houseTiles.slice(0, houseCount(place)).map((tile) => {
    const x = tile % world.size;
    const y = Math.floor(tile / world.size);
    const turn = houseTurn(x, y);
    return {
      midX: x + 0.5,
      midY: y + 0.5,
      stepX: x + 0.5 + Math.sin(turn) * DOORSTEP,
      stepY: y + 0.5 + Math.cos(turn) * DOORSTEP,
    };
  });
}

describe('the way to a door', () => {
  it.each([1, 2, 3])('seed %i: leads from the doorstep of a house that is lived in to the spot, over ground that can be walked', (seed) => {
    const state = createGame(seed, { rivals: 0 });
    const { world } = state;
    let sites = 0;
    let found = 0;
    for (const place of state.settlements) {
      const houses = housesOf(world, place);
      const lived = new Set(place.houseTiles.slice(0, houseCount(place)));
      const empty = new Set(place.houseTiles.slice(houseCount(place)));
      for (const site of place.sites) {
        // Where the first stretch of a walk to this site may end: a few tiles along the way to it.
        const tile = site.path[Math.min(3, site.path.length - 1)]!;
        const farX = (tile % world.size) + 0.5;
        const farY = Math.floor(tile / world.size) + 0.5;
        sites += 1;
        const way = wayToDoor(world, place, farX, farY);
        if (!way) continue;
        found += 1;
        const { points } = way;
        // It begins before a door, and ends at the spot.
        const house = houses.find((one) => Math.hypot(one.stepX - points[0]!, one.stepY - points[1]!) < 1e-9);
        expect(house).toBeDefined();
        expect(points.at(-2)).toBe(farX);
        expect(points.at(-1)).toBe(farY);
        const own = Math.floor(house!.midY) * world.size + Math.floor(house!.midX);
        let length = 0;
        for (let n = 2; n < points.length; n += 2) {
          const piece = Math.hypot(points[n]! - points[n - 2]!, points[n + 1]! - points[n - 1]!);
          length += piece;
          for (let tried = 0; tried <= piece; tried += 0.05) {
            const x = points[n - 2]! + ((points[n]! - points[n - 2]!) * tried) / (piece || 1);
            const y = points[n - 1]! + ((points[n + 1]! - points[n - 1]!) * tried) / (piece || 1);
            const under = Math.floor(y) * world.size + Math.floor(x);
            // No other house is walked through, nor the hall; and never the walls of its own.
            if (under !== own) expect(lived.has(under) || under === place.hall).toBe(false);
            expect(Math.hypot(x - house!.midX, y - house!.midY)).toBeGreaterThan(DOORSTEP - 1e-6);
            // Its own plot and the empty ones are open ground; everything else has to be ground people walk on.
            if (under !== own && !empty.has(under)) expect(isWalkable(world.terrain[under]!)).toBe(true);
          }
        }
        expect(way.length).toBeCloseTo(length, 9);
      }
    }
    // Nearly every place people work at can be walked to from a door.
    expect(found).toBeGreaterThan(sites * 0.9);
  });

  it.each([1, 123])('seed %i: from the door of any one house it leads to the spot round whatever stands between', (seed) => {
    const state = createGame(seed, { rivals: 0 });
    const { world } = state;
    let asked = 0;
    let found = 0;
    let longest = 0;
    for (const place of state.settlements) {
      const houses = housesOf(world, place);
      const tiles = place.houseTiles.slice(0, houseCount(place));
      const lived = new Set(tiles);
      const empty = new Set(place.houseTiles.slice(houseCount(place)));
      for (const site of place.sites.slice(0, 12)) {
        const tile = site.path[Math.min(4, site.path.length - 1)]!;
        const farX = (tile % world.size) + 0.5;
        const farY = Math.floor(tile / world.size) + 0.5;
        const ruled = Math.hypot(farX - place.x - 0.5, farY - place.y - 0.5);
        tiles.forEach((own, which) => {
          asked += 1;
          const way = wayToDoor(world, place, farX, farY, own);
          if (!way) return;
          found += 1;
          const { points } = way;
          // It begins before the door of that very house, and ends at the spot.
          expect(Math.hypot(houses[which]!.stepX - points[0]!, houses[which]!.stepY - points[1]!)).toBeLessThan(1e-9);
          expect(points.at(-2)).toBe(farX);
          expect(points.at(-1)).toBe(farY);
          let length = 0;
          for (let n = 2; n < points.length; n += 2) {
            const piece = Math.hypot(points[n]! - points[n - 2]!, points[n + 1]! - points[n - 1]!);
            length += piece;
            for (let tried = 0; tried <= piece; tried += 0.05) {
              const x = points[n - 2]! + ((points[n]! - points[n - 2]!) * tried) / (piece || 1);
              const y = points[n - 1]! + ((points[n + 1]! - points[n - 1]!) * tried) / (piece || 1);
              const under = Math.floor(y) * world.size + Math.floor(x);
              // The middle of no other house is walked through, nor the hall's: he goes round them.
              if (under !== own && (lived.has(under) || under === place.hall)) {
                expect(Math.hypot(x - Math.floor(x) - 0.5, y - Math.floor(y) - 0.5), `settlement ${place.id}`).toBeGreaterThan(0.3);
              }
              // And never water or rock: only ground people walk on, plots, and his own.
              if (under !== own && !empty.has(under) && !lived.has(under) && under !== place.hall) {
                expect(isWalkable(world.terrain[under]!)).toBe(true);
              }
            }
          }
          expect(way.length).toBeCloseTo(length, 9);
          longest = Math.max(longest, way.length - ruled);
        });
      }
    }
    // There is a way from every door to every place of work, and none of them is a journey of its own.
    expect(found).toBe(asked);
    expect(longest).toBeLessThan(8);
  });

  it('goes round the house where its door faces away from the spot, and straight out where it faces it', () => {
    const state = createGame(1, { rivals: 0 });
    const { world } = state;
    const place = state.settlements.find((one) => houseCount(one) === 1) ?? state.settlements[0]!;
    // One house alone, so that it is the one the way leads to.
    const alone: Settlement = { ...place, houseTiles: place.houseTiles.slice(0, 1), population: 1 };
    const [house] = housesOf(world, alone);
    const outX = (house!.stepX - house!.midX) / DOORSTEP;
    const outY = (house!.stepY - house!.midY) / DOORSTEP;
    // A spot two tiles before the door, and one as far behind the house. Whether either can be
    // walked to is the island's affair: what is looked at here is the shape of the way.
    const before = wayToDoor(world, alone, house!.midX + outX * 2, house!.midY + outY * 2);
    const behind = wayToDoor(world, alone, house!.midX - outX * 2, house!.midY - outY * 2);
    if (before) {
      expect(before.points).toHaveLength(6);
      expect(before.length).toBeCloseTo(2 - DOORSTEP, 6);
    }
    if (behind) {
      // Out of the door, about the house, and on: longer than through it by a good deal.
      expect(behind.points.length).toBeGreaterThan(6);
      expect(behind.length).toBeGreaterThan(2 + DOORSTEP + 0.3);
      for (let n = 0; n < behind.points.length; n += 2) {
        expect(Math.hypot(behind.points[n]! - house!.midX, behind.points[n + 1]! - house!.midY)).toBeGreaterThan(DOORSTEP - 1e-6);
      }
    }
    expect(before !== null || behind !== null).toBe(true);
  });
});

describe('villagers as they are drawn', () => {
  it.each([1, 50])('seed %i: come out of their own door when they set out, and go in at it when they are back, at a walk', (seed) => {
    const state = createGame(seed, { rivals: 0 });
    const { world } = state;
    const apart = createApart(world);
    const homes = createHomes();
    const people = buildPeople(world, apart, homes);
    const houses = state.settlements.map((place) => housesOf(world, place));
    const last = new Map<number, { x: number; y: number; stamp: number }>();
    let came = 0;
    let cameAtDoor = 0;
    let went = 0;
    let wentAtDoor = 0;
    let inWalls = 0;
    let drawn = 0;
    let out = 0;
    let shown = 0;
    let leaps = 0;
    const used = new Set<number>();
    const paces: number[] = [];
    for (let tick = 0; tick < 600; tick++) {
      people.capture(state);
      step(state, []);
      for (let frame = 0; frame < FRAMES; frame++) {
        const alpha = frame / FRAMES;
        const stamp = state.tick * FRAMES + frame;
        apart.begin((state.tick + alpha) / TICKS_PER_SECOND);
        people.update(state, alpha);
        for (const villager of state.villagers) {
          const seen = people.lastSeen(villager.id);
          const was = last.get(villager.id) ?? null;
          // The spot before the door of the house that is his.
          const own = homes.of(villager.id);
          const which = state.settlements[villager.home]!.houseTiles.indexOf(own);
          const door = houses[villager.home]![which];
          const nearDoor = (x: number, y: number): boolean => door !== undefined && Math.hypot(door.stepX - x, door.stepY - y) < 0.3;
          if (villager.phase !== Phase.Resting) out += 1;
          // Whoever was drawn in this picture is out of doors: walking, or standing at his work.
          if (seen !== null && seen.tick === state.tick) {
            shown += 1;
            const moved = !was || was.x !== seen.x || was.y !== seen.y;
            if (moved) {
              drawn += 1;
              if (houses[villager.home]!.some((house) => Math.hypot(house.midX - seen.x, house.midY - seen.y) < 0.2)) inWalls += 1;
            }
            if (was && stamp - was.stamp <= 2) {
              if (moved) {
                const perSecond = (Math.hypot(seen.x - was.x, seen.y - was.y) / (stamp - was.stamp)) * FRAMES * TICKS_PER_SECOND;
                paces.push(perSecond / PACE);
                // From one picture to the next nobody is somewhere else.
                if (Math.hypot(seen.x - was.x, seen.y - was.y) > 0.5) leaps += 1;
              }
            } else if (!was || stamp - was.stamp > 3 * FRAMES) {
              // Not seen for a while, and here he is: he has come out of doors.
              came += 1;
              if (nearDoor(seen.x, seen.y)) {
                cameAtDoor += 1;
                used.add(own);
              }
            }
            last.set(villager.id, { x: seen.x, y: seen.y, stamp });
          } else if (was && stamp - was.stamp === 3 * FRAMES && (!seen || seen.tick < state.tick)) {
            // Not drawn for three ticks: he has gone in.
            went += 1;
            if (nearDoor(was.x, was.y)) wentAtDoor += 1;
          }
        }
      }
    }
    // A morning's work: plenty of people have gone out, and some are home again.
    expect(came).toBeGreaterThan(100);
    expect(went).toBeGreaterThan(50);
    // Each appears before his own door, and vanishes before it, all but a few.
    expect(cameAtDoor).toBeGreaterThan(came * 0.98);
    expect(wentAtDoor).toBeGreaterThan(went * 0.95);
    // So every house that is lived in has people going in and out of it, and not one house all of them.
    const lived = state.settlements.reduce((sum, place) => sum + houseCount(place), 0);
    expect(used.size).toBeGreaterThan(lived * 0.95);
    // Nobody stands in a house's walls, but for the odd one who was shoved there on the doorstep.
    expect(inWalls).toBeLessThan(drawn * 0.001);
    // They are out of doors as much as the rules have them out: nobody is kept in for long.
    expect(shown).toBeGreaterThan(out * 0.97);
    expect(shown).toBeLessThan(out * 1.05);
    // And they walk: at the pace the rules give them, a little more where their own door is
    // the further one, and hardly ever much more. Nobody runs for it, and nobody leaps.
    paces.sort((a, b) => a - b);
    expect(paces[Math.floor(paces.length / 2)]!).toBeGreaterThan(0.95);
    expect(paces[Math.floor(paces.length / 2)]!).toBeLessThan(1.05);
    expect(paces[Math.floor(paces.length * 0.9)]!).toBeLessThan(1.2);
    expect(paces[Math.floor(paces.length * 0.99)]!).toBeLessThan(1.45);
    expect(leaps).toBeLessThanOrEqual(2);
  });
});
