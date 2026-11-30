import { armySpeed } from '../sim/armies';
import type { World } from '../sim/world/world';
import { eased } from './figures';

/**
 * Keeping people apart. The rules say where everyone is, and by the rules two people can be
 * in the same spot: a villager walks through a soldier, a soldier through his neighbour. In
 * the picture nobody does. Whoever draws someone on land says here where he should be, and
 * is told where to draw him: there, unless somebody is in his way, and then beside him.
 *
 * Everyone has a spot of his own. It goes as his place goes, and closes on his place where it
 * is off it. He goes no faster for anybody: at the pace of his place and a little over when he
 * has ground to make up, and at a stroll when his place stands, or has leapt from under him.
 *
 * Whoever is on his way looks ahead. Someone is in his path when he is before him and his
 * place is closing on him: then he turns aside in good time and walks round him at the pace
 * he had, keeping him on the hand he already is on, and when he is dead ahead always on the
 * same one, so that two who meet head on pass each other. Two who go the same way at the same
 * pace are in nobody's path: they keep their distance and walk on side by side, and do not
 * go round one another. Nor does anyone go round the man he is walking up to, the one he
 * fights: he goes straight to him, and stops short of him.
 *
 * Nobody steps into someone he is against, and two who come too close each give way by half
 * of what they are too close by; people who stand in a crowd come to rest. Whoever is kept
 * from his place for long stops giving way and pushes through, and nobody is ever further
 * from his place than `LEASH`: a crowd in a narrow place is still a crowd. Nobody is pushed
 * or turned onto ground he could not stand on.
 *
 * It all goes by the game's clock, like everything people do: not at all while the game stands.
 */

/** How much room a person takes: the radius of the round of ground he stands on, in tiles. */
export const BODY = 0.12;
/** How quickly someone closes on where he should be, and how quickly two who overlap part, as rates per second. */
const CLOSE = 4;
const PART = 30;
/** To make up ground someone goes faster than his place does by this share of its pace at most. */
export const HURRY = 0.25;
/** Where his place stands, or hardly goes, he goes no faster than this, in tiles a second. */
export const STROLL = 0.5;
/** Back to his place he goes sideways at no more than this share of its pace, or at a stroll. */
const ACROSS = 0.5;
/**
 * Someone whose place is coming toward him waits for it and does not step back to meet it,
 * from this far off it, in tiles; nearer, by so much less.
 */
const WAITS_FROM = 0.1;
/**
 * Someone counts as against another from this much further off than they touch, in tiles: the
 * nearer he is, the less of his step toward the other he takes, and touching, none of it.
 */
const SKIN = 0.03;
/** Whoever walks round someone leaves this much room between them, in tiles. */
const CLEAR = 0.05;
/** Someone whose place goes slower than this, in tiles a second, is not on his way: he looks out for nobody. */
const ON_HIS_WAY = 0.1;
/** How far ahead someone on his way looks, in tiles, and for whom he turns: whoever he would reach within this many seconds. */
const LOOKS = 0.7;
const HORIZON = 0.7;
/** Closing on someone at this many tiles a second and faster he turns for him fully; slower, by so much less. */
const CLOSING = 0.3;
/** Someone this little to one side of his path, in tiles, is dead ahead, and is passed on the same hand always. */
const DEAD_AHEAD = 0.03;
/**
 * A place that goes faster than this, in tiles a second, has not gone but leapt: nobody runs
 * like that. Whoever it belongs to does not leap with it, he walks after it.
 */
const LEAPS = 4;
/** This far from his place someone begins to push through; at `LEASH` he gives way to nobody, and is never further. */
const PUSHES_FROM = 0.45;
const LEASH = 0.7;
/** Further than this from where he should be, someone is simply put there: he has not been seen for a while. */
const ANEW = 1.5;
/** The most game time one frame may account for, in seconds. */
const MAX_ELAPSED = 0.25;
/** The ground is looked through in squares this big, in tiles: no two who touch are further apart. */
const CELL = 0.5;
/** Room for this many people and things at once, and how many drawers the squares are sorted into. */
const MOST = 8192;
const DRAWERS = 16384;
/** Whoever has not been asked about for this many frames is forgotten. */
const FORGOTTEN = 900;
/** No more than this many can be against one person at once. */
const AGAINST = 16;
const FULL_TURN = Math.PI * 2;

/** The kinds of people there are to tell apart: see `whoIs`. */
export const WHO = {
  villager: 1,
  soldier: 2,
  beaten: 3,
  captain: 4,
  defender: 5,
  homeward: 6,
  fetcher: 7,
  runner: 8,
} as const;

/**
 * A number for one person, the same in every frame and nobody else's: his kind, whom or what
 * he belongs to (an army, a settlement), and which of them he is.
 */
export function whoIs(kind: number, of: number, nth = 0): number {
  return kind * 1e12 + of * 1e4 + nth;
}

/** Where someone is drawn, in tiles from the corner of the map, and how fast he is moving there, in tiles a second. */
export interface Stand {
  x: number;
  y: number;
  pace: number;
}

export interface Apart {
  /** Begins a frame, at a moment given in seconds of game time. Call it before anyone is placed. */
  begin(seconds: number): void;
  /** Something that stands fast and is given way to: a round of ground with its middle at a spot. */
  block(x: number, y: number, room: number): void;
  /**
   * Where to draw someone who should be at a spot. `who` is his own number, from `whoIs`;
   * `room` is how much ground he takes, when it is not the usual. `meets` is the number of
   * someone he is going up to, the man he fights: he does not walk round that one, though
   * he does not step into him either. The answer is written into `into`, which is handed back.
   */
  place(who: number, x: number, y: number, into: Stand, room?: number, meets?: number): Stand;
}

/**
 * Everyone and everything that was put on the ground in one frame, sorted by where: how each
 * was moving, and how his place was, which is where he is bound, both in tiles a second.
 */
interface Ground {
  heads: Int32Array;
  next: Int32Array;
  cellX: Int32Array;
  cellY: Int32Array;
  x: Float32Array;
  y: Float32Array;
  room: Float32Array;
  goesX: Float32Array;
  goesY: Float32Array;
  boundX: Float32Array;
  boundY: Float32Array;
  who: Float64Array;
  count: number;
}

function createGround(): Ground {
  return {
    heads: new Int32Array(DRAWERS).fill(-1),
    next: new Int32Array(MOST),
    cellX: new Int32Array(MOST),
    cellY: new Int32Array(MOST),
    x: new Float32Array(MOST),
    y: new Float32Array(MOST),
    room: new Float32Array(MOST),
    goesX: new Float32Array(MOST),
    goesY: new Float32Array(MOST),
    boundX: new Float32Array(MOST),
    boundY: new Float32Array(MOST),
    who: new Float64Array(MOST),
    count: 0,
  };
}

function drawerOf(cellX: number, cellY: number): number {
  return (Math.imul(cellX, 73856093) ^ Math.imul(cellY, 19349663)) & (DRAWERS - 1);
}

function put(
  ground: Ground,
  who: number,
  x: number,
  y: number,
  room: number,
  goesX: number,
  goesY: number,
  boundX: number,
  boundY: number,
): void {
  if (ground.count === MOST) return;
  const n = ground.count;
  ground.count += 1;
  const cellX = Math.floor(x / CELL);
  const cellY = Math.floor(y / CELL);
  const drawer = drawerOf(cellX, cellY);
  ground.cellX[n] = cellX;
  ground.cellY[n] = cellY;
  ground.x[n] = x;
  ground.y[n] = y;
  ground.room[n] = room;
  ground.goesX[n] = goesX;
  ground.goesY[n] = goesY;
  ground.boundX[n] = boundX;
  ground.boundY[n] = boundY;
  ground.who[n] = who;
  ground.next[n] = ground.heads[drawer]!;
  ground.heads[drawer] = n;
}

/**
 * Someone's own spot, where he should have been when he was last asked about, how he and
 * his place were moving then, in tiles a second, and in which frame that was.
 */
interface Body {
  x: number;
  y: number;
  wantX: number;
  wantY: number;
  goesX: number;
  goesY: number;
  boundX: number;
  boundY: number;
  seen: number;
}

export function createApart(world: World): Apart {
  /** Where everyone stood a frame ago, which is what people keep clear of, and where they stand now. */
  let before = createGround();
  let now = createGround();
  const bodies = new Map<number, Body>();
  let frame = 0;
  let lastTime: number | null = null;
  let elapsed = 0;
  let closed = 0;
  let parted = 0;
  /** Whom the one being placed is against, and the step he takes, which they hinder. */
  const against = new Int32Array(AGAINST);
  let touching = 0;
  let stepX = 0;
  let stepY = 0;

  const firm = (x: number, y: number): boolean => armySpeed(world, Math.floor(x), Math.floor(y)) > 0;

  /**
   * Takes out of the step whatever of it goes into someone he is against: all of it where
   * they touch, less the further off he is, and none of what the other makes room for
   * because he is bound the same way himself. Someone who only gives way makes no room:
   * nobody is walked along before another.
   */
  function hinder(body: Body, room: number, yields: number): void {
    for (let k = 0; k < touching; k++) {
      const n = against[k]!;
      const gapX = body.x - before.x[n]!;
      const gapY = body.y - before.y[n]!;
      const gap = Math.hypot(gapX, gapY);
      if (gap < 1e-4) continue;
      const awayX = gapX / gap;
      const awayY = gapY / gap;
      const least = room + before.room[n]!;
      const recedes = Math.max(0, -(before.boundX[n]! * awayX + before.boundY[n]! * awayY)) * elapsed;
      const toward = stepX * awayX + stepY * awayY + recedes;
      if (toward >= 0) continue;
      const lost = -toward * Math.min(1, (least + SKIN - gap) / SKIN) * yields;
      stepX += awayX * lost;
      stepY += awayY * lost;
    }
  }

  return {
    begin(seconds) {
      elapsed = lastTime === null ? 0 : Math.max(0, Math.min(MAX_ELAPSED, seconds - lastTime));
      lastTime = seconds;
      closed = eased(elapsed, CLOSE);
      parted = eased(elapsed, PART);
      const spare = before;
      before = now;
      now = spare;
      now.heads.fill(-1);
      now.count = 0;
      frame += 1;
      if (frame % FORGOTTEN === 0) {
        for (const [who, body] of bodies) {
          if (frame - body.seen > FORGOTTEN) bodies.delete(who);
        }
      }
    },
    block(x, y, room) {
      put(now, -1, x, y, room, 0, 0, 0, 0);
    },
    place(who, wantX, wantY, into, room = BODY, meets = -1) {
      let body = bodies.get(who);
      if (!body) {
        body = { x: wantX, y: wantY, wantX, wantY, goesX: 0, goesY: 0, boundX: 0, boundY: 0, seen: frame };
        bodies.set(who, body);
      }
      // How far his place has gone since the last frame, and how far he is off it.
      let movedX = wantX - body.wantX;
      let movedY = wantY - body.wantY;
      if (movedX * movedX + movedY * movedY > LEAPS * LEAPS * elapsed * elapsed) {
        movedX = 0;
        movedY = 0;
      }
      const offX = wantX - body.x;
      const offY = wantY - body.y;
      const off = Math.hypot(offX, offY);
      body.wantX = wantX;
      body.wantY = wantY;
      if (frame - body.seen > 1 || off > ANEW) {
        // Not seen for a while, or far from where he was: he is where he should be.
        body.x = wantX;
        body.y = wantY;
        body.goesX = 0;
        body.goesY = 0;
        body.boundX = 0;
        body.boundY = 0;
        into.pace = 0;
      } else if (elapsed > 0) {
        const moved = Math.hypot(movedX, movedY);
        const pace = moved / elapsed;
        // The furthest he goes in this frame, whatever is asked of him.
        const most = Math.max(pace * (1 + HURRY), STROLL) * elapsed;
        // The longer he has been kept from his place, the less he gives way.
        const yields = Math.max(0, Math.min(1, (LEASH - off) / (LEASH - PUSHES_FROM)));

        // The step he would take with nobody about: as his place went, and closer to it.
        stepX = movedX + (offX - movedX) * closed;
        stepY = movedY + (offY - movedY) * closed;
        if (off > 1e-6) {
          // A place that comes toward him he waits for.
          const toward = (stepX * offX + stepY * offY) / off;
          if (toward < 0) {
            const held = toward * Math.min(1, off / WAITS_FROM);
            stepX -= (offX / off) * held;
            stepY -= (offY / off) * held;
          }
        }
        if (moved > 0) {
          // Back into line he goes at a slant, not straight across.
          const across = (stepY * movedX - stepX * movedY) / moved;
          const widest = Math.max(pace * ACROSS, STROLL) * elapsed;
          if (Math.abs(across) > widest) {
            const cut = across - Math.sign(across) * widest;
            stepX += (movedY / moved) * cut;
            stepY -= (movedX / moved) * cut;
          }
        }
        let size = Math.hypot(stepX, stepY);
        if (size > most) {
          stepX *= most / size;
          stepY *= most / size;
          size = most;
        }
        const plainX = stepX;
        const plainY = stepY;

        // Who is about, as they stood a frame ago: whom he is against or too close to, and
        // who of those in his path he will soonest walk into.
        const looks = pace > ON_HIS_WAY && yields > 0;
        let fromX = body.x - CELL;
        let toX = body.x + CELL;
        let fromY = body.y - CELL;
        let toY = body.y + CELL;
        if (looks) {
          const aheadX = (movedX / moved) * LOOKS;
          const aheadY = (movedY / moved) * LOOKS;
          if (aheadX < 0) fromX += aheadX;
          else toX += aheadX;
          if (aheadY < 0) fromY += aheadY;
          else toY += aheadY;
        }
        const firstX = Math.floor(fromX / CELL);
        const lastX = Math.floor(toX / CELL);
        const firstY = Math.floor(fromY / CELL);
        const lastY = Math.floor(toY / CELL);
        touching = 0;
        let pushX = 0;
        let pushY = 0;
        let inPath = -1;
        let urgent = 0;
        let onSide = 0;
        for (let lookY = firstY; lookY <= lastY; lookY++) {
          for (let lookX = firstX; lookX <= lastX; lookX++) {
            for (let n = before.heads[drawerOf(lookX, lookY)]!; n >= 0; n = before.next[n]!) {
              if (before.cellX[n] !== lookX || before.cellY[n] !== lookY || before.who[n] === who) continue;
              const gapX = body.x - before.x[n]!;
              const gapY = body.y - before.y[n]!;
              const least = room + before.room[n]!;
              const square = gapX * gapX + gapY * gapY;
              if (square < (least + SKIN) * (least + SKIN)) {
                if (touching < AGAINST) against[touching++] = n;
                const gap = Math.sqrt(square);
                if (gap < least) {
                  let awayX: number;
                  let awayY: number;
                  if (gap < 1e-4) {
                    // On the very same spot: each goes his own way, by his number.
                    const turn = (who % 628) / 100;
                    awayX = Math.cos(turn);
                    awayY = Math.sin(turn);
                  } else {
                    awayX = gapX / gap;
                    awayY = gapY / gap;
                  }
                  // What stands fast is given way to altogether; someone else, by half.
                  const gives = (least - gap) * (before.who[n]! < 0 ? 1 : 0.5);
                  pushX += awayX * gives;
                  pushY += awayY * gives;
                }
              }
              // Whom he is going up to he does not go round.
              if (!looks || (meets >= 0 && before.who[n] === meets)) continue;
              // He is in the path when the place is closing on him, he is before it, and it
              // would not pass him clear.
              const closesX = movedX / elapsed - before.goesX[n]!;
              const closesY = movedY / elapsed - before.goesY[n]!;
              const closes = Math.hypot(closesX, closesY);
              if (closes < 1e-3) continue;
              const ahead = -(gapX * closesX + gapY * closesY) / closes;
              // Nobody turns aside for one who comes up behind him.
              if (ahead <= 0 || gapX * movedX + gapY * movedY >= 0) continue;
              const side = (gapX * closesY - gapY * closesX) / closes;
              const clear = least + CLEAR;
              if (Math.abs(side) >= clear) continue;
              const until = Math.max(0, ahead - Math.sqrt(clear * clear - side * side)) / closes;
              if (until >= HORIZON) continue;
              const urgency = (1 - until / HORIZON) * Math.min(1, closes / CLOSING);
              if (urgency > urgent) {
                urgent = urgency;
                inPath = n;
                onSide = side;
              }
            }
          }
        }

        let turned = false;
        if (inPath >= 0 && size > 0) {
          // He turns the step he takes toward the other, as the other sees it coming, to
          // where it passes him clear: at the pace he had.
          const hisX = before.goesX[inPath]! * elapsed;
          const hisY = before.goesY[inPath]! * elapsed;
          const nearsX = stepX - hisX;
          const nearsY = stepY - hisY;
          const thereX = before.x[inPath]! - body.x;
          const thereY = before.y[inPath]! - body.y;
          const far = Math.hypot(thereX, thereY);
          if (far > 1e-4 && nearsX * thereX + nearsY * thereY > 0) {
            const clear = room + before.room[inPath]! + CLEAR;
            // He keeps the other on the hand he is on, and one who is dead ahead on the same
            // hand always: two who meet both do, and so each goes to his own side.
            const hand = onSide > -DEAD_AHEAD ? 1 : -1;
            const open = far > clear ? Math.asin(clear / far) : Math.PI / 2;
            let by = Math.atan2(nearsY, nearsX) - (Math.atan2(thereY, thereX) - hand * open);
            by -= Math.round(by / FULL_TURN) * FULL_TURN;
            if (hand * by > 0) {
              // Someone who is coming to meet him does his half of it.
              const meets =
                before.who[inPath]! >= 0 &&
                -(before.goesX[inPath]! * thereX + before.goesY[inPath]! * thereY) / far > ON_HIS_WAY;
              const turn = -by * urgent * yields * (meets ? 0.5 : 1);
              const cos = Math.cos(turn);
              const sin = Math.sin(turn);
              const nextX = hisX + nearsX * cos - nearsY * sin;
              const nextY = hisY + nearsX * sin + nearsY * cos;
              const length = Math.hypot(nextX, nextY);
              if (length > 1e-9) {
                stepX = (nextX * size) / length;
                stepY = (nextY * size) / length;
                turned = true;
              }
            }
          }
        }
        hinder(body, room, yields);
        let x = body.x + stepX;
        let y = body.y + stepY;
        if (turned && !firm(x, y) && firm(body.x, body.y)) {
          // Nobody turns aside onto ground he could not stand on: he goes as he would have.
          stepX = plainX;
          stepY = plainY;
          hinder(body, room, yields);
          x = body.x + stepX;
          y = body.y + stepY;
        }
        if (pushX !== 0 || pushY !== 0) {
          const nextX = x + pushX * parted * yields;
          const nextY = y + pushY * parted * yields;
          // Nobody is pushed onto ground he could not stand on.
          if (firm(nextX, nextY) || !firm(x, y)) {
            x = nextX;
            y = nextY;
          }
        }
        // Nor does being pushed make anyone faster than he may go.
        const gone = Math.hypot(x - body.x, y - body.y);
        if (gone > most) {
          x = body.x + ((x - body.x) * most) / gone;
          y = body.y + ((y - body.y) * most) / gone;
        }
        // And nobody is kept further from his place than the leash is long.
        const far = Math.hypot(x - wantX, y - wantY);
        if (far > LEASH) {
          x = wantX + ((x - wantX) * LEASH) / far;
          y = wantY + ((y - wantY) * LEASH) / far;
        }
        body.goesX = (x - body.x) / elapsed;
        body.goesY = (y - body.y) / elapsed;
        body.boundX = movedX / elapsed;
        body.boundY = movedY / elapsed;
        body.x = x;
        body.y = y;
        into.pace = Math.hypot(body.goesX, body.goesY);
      } else {
        into.pace = 0;
      }
      body.seen = frame;
      put(now, who, body.x, body.y, room, body.goesX, body.goesY, body.boundX, body.boundY);
      into.x = body.x;
      into.y = body.y;
      return into;
    },
  };
}
