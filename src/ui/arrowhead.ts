/**
 * What marks the army that takes the player's orders: an arrowhead without a shaft that hangs
 * over its captain and points down at him, glowing a little, rising and falling so that the
 * eye finds it. Like the name tags it is drawn on the screen, not in the world: as large from
 * far off as from close by, and in front of whatever stands before the captain. How it looks
 * and moves is in the style sheet.
 */

/**
 * How much room it takes above the head it hangs over, in CSS pixels, risen all the way and
 * its glow with it: the name tag of that army floats clear of it.
 */
export const ARROWHEAD_ROOM = 38;

export interface Arrowhead {
  /**
   * Hangs it over a point of the screen, the top of somebody's head, in CSS pixels. With no
   * point there is nobody to mark, and it is put away.
   */
  place(over: { x: number; y: number } | null): void;
}

/** Two faces that meet down the middle, one lighter than the other, as if it were cut; the point is at the bottom. */
const SHAPE =
  '<svg viewBox="0 0 22 21" aria-hidden="true">' +
  '<path class="arrowhead-lit" d="M11 21 0 0 11 6.5Z"/>' +
  '<path class="arrowhead-shaded" d="M11 21 22 0 11 6.5Z"/>' +
  '</svg>';

export function createArrowhead(container: HTMLElement): Arrowhead {
  const holder = document.createElement('div');
  holder.className = 'arrowhead';
  holder.hidden = true;
  holder.innerHTML = SHAPE;
  container.append(holder);
  return {
    place(over) {
      holder.hidden = over === null;
      // Not to whole pixels, as the tags are: it has no writing to keep sharp, and follows a march more evenly.
      if (over) holder.style.transform = `translate(${over.x.toFixed(1)}px, ${over.y.toFixed(1)}px)`;
    },
  };
}
