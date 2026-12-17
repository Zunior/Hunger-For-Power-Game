/**
 * What shows where an army was just sent: an arrow that is there over the spot at once, its
 * point a little above it, comes down on it and is gone, all within half a second. It is gold
 * and glows a little. Like the arrowhead over the army itself it is drawn on the screen, not
 * in the world: as large from far off as from close by, and in front of whatever stands on
 * the spot. It keeps the real clock, not the game's, so an order given under a pause shows
 * too. Its shape and its glow are in the style sheet; how it comes down is here, since it
 * does so once, from the moment it is sent for, and not for ever.
 */

/** How long it is seen, in milliseconds. */
export const ARROW_LASTS = 500;
/** How far above the spot its point appears, in CSS pixels: that far it comes down. */
export const ARROW_FALL = 14;
/** The last part of its time, over which it fades instead of going out at a stroke. */
const FADING = 0.25;
/** With reduced motion it does not come down: it stands with its point on the spot and fades. */
const STILL = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

/**
 * How it stands when it has been there for `age` milliseconds: its point `above` the spot, in
 * CSS pixels, and how much of it is `seen`, from 1 for all of it down to nothing. Null once
 * it is gone.
 */
export function arrowAt(age: number): { above: number; seen: number } | null {
  if (age >= ARROW_LASTS) return null;
  const left = 1 - Math.max(0, age) / ARROW_LASTS;
  // Fast at first and slower as it nears the spot, as a thing that lands does.
  return { above: ARROW_FALL * left * left, seen: Math.min(1, left / FADING) };
}

export interface Arrow {
  /**
   * Drops it on a spot of the map, given in tiles from the map's corner, fractions allowed.
   * One that is still coming down leaves its spot for this one and starts over.
   */
  drop(x: number, y: number): void;
  /**
   * Keeps it over its spot while the view moves, lowers it, and puts it away when its time is
   * up: to be called for every picture that is drawn.
   */
  follow(): void;
}

/**
 * A shaft, and a head like the arrowhead's: a point, two barbs and a notch between them. Two
 * faces meet down the middle, one lighter than the other, as if it were cut.
 */
const SHAPE =
  '<svg viewBox="0 0 20 30" aria-hidden="true">' +
  '<path class="arrow-lit" d="M10 30 0 12 7 15.9 7 0 10 0Z"/>' +
  '<path class="arrow-shaded" d="M10 30 20 12 13 15.9 13 0 10 0Z"/>' +
  '</svg>';

/**
 * `where` says where a spot of the map is on the screen, in CSS pixels, and whether it is in
 * the picture at all; `now` is the clock it keeps, in milliseconds.
 */
export function createArrow(
  container: HTMLElement,
  where: (x: number, y: number) => { x: number; y: number; visible: boolean },
  now: () => number = () => performance.now(),
): Arrow {
  const holder = document.createElement('div');
  holder.className = 'arrow';
  holder.hidden = true;
  holder.innerHTML = SHAPE;
  container.append(holder);
  /** The spot it is over, while it is there. */
  let spot: { x: number; y: number } | null = null;
  let since = 0;

  function follow(): void {
    if (!spot) return;
    const stands = arrowAt(now() - since);
    if (!stands) {
      spot = null;
      holder.hidden = true;
      return;
    }
    const at = where(spot.x, spot.y);
    // A spot that has slid out of the picture may slide back in before the time is up.
    holder.hidden = !at.visible;
    if (!at.visible) return;
    const above = STILL?.matches ? 0 : stands.above;
    holder.style.transform = `translate(${at.x.toFixed(1)}px, ${(at.y - above).toFixed(1)}px)`;
    holder.style.opacity = stands.seen.toFixed(2);
  }

  return {
    drop(x, y) {
      spot = { x, y };
      since = now();
      // There at once, not at the next picture.
      follow();
    },
    follow,
  };
}
