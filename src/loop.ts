/**
 * Longest stretch of real time one frame may account for. After a stall (a background tab,
 * a paused app) the game resumes where it was instead of racing through missed ticks.
 */
const MAX_FRAME_MS = 250;

export interface Loop {
  /** 0 pauses the game; 1, 2 and 4 are the playing speeds. */
  speed: number;
  /**
   * Accounts for real time that has passed and runs the ticks that are due.
   * Returns how far the game is between the last tick and the next, from 0 to 1,
   * for the renderer to interpolate with.
   */
  advance(elapsedMs: number): number;
}

/** Runs the simulation at a fixed rate, whatever the frame rate of the display. */
export function createLoop(tickMs: number, onTick: () => void): Loop {
  let accumulated = 0;
  const loop: Loop = {
    speed: 1,
    advance(elapsedMs) {
      accumulated += Math.min(elapsedMs, MAX_FRAME_MS) * loop.speed;
      while (accumulated >= tickMs) {
        onTick();
        accumulated -= tickMs;
      }
      return accumulated / tickMs;
    },
  };
  return loop;
}
