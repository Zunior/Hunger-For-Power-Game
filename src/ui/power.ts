/** One leader's part of the island's people, or the part that is nobody's. */
export interface PowerPart {
  /** Who: "You", a rival's name, or "Free". */
  label: string;
  /** His colour as a style sheet wants it, or null for the part that is nobody's. */
  colour: string | null;
  people: number;
}

export interface PowerMeter {
  /**
   * Shows how the island's people are shared out: the player's part from the left, then those
   * who are nobody's, then every rival's. `goal` is the share that wins, from 0 to 1; a mark
   * shows how far the player's part has to reach.
   */
  update(parts: readonly PowerPart[], goal: number): void;
}

/** What a letter of a part's writing takes up, and the room it wants around it, in CSS pixels. */
const LETTER = 6.2;
const AROUND = 10;

/** The dark writing and the light, as the style sheet has them (--ink and --on-dye). */
const INK = '#2a231e';
const ON_DYE = '#f3e8cf';

/** How bright a colour written "#rrggbb" looks, as WCAG measures it, from 0 to 1. */
function luminance(colour: string): number {
  const value = Number.parseInt(colour.slice(1), 16);
  const [red, green, blue] = [16, 8, 0].map((shift) => {
    const channel = ((value >> shift) & 0xff) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

/** Whether dark writing stands out better on a colour, written "#rrggbb", than light writing. */
function isLight(colour: string): boolean {
  const on = luminance(colour) + 0.05;
  return on / (luminance(INK) + 0.05) > (luminance(ON_DYE) + 0.05) / on;
}

/**
 * The balance of power: a strip in the bar along the upper edge of the window, one part for
 * every leader. A part says whose it is and how much of the island that makes, as far as it
 * has the room: "You 18%", or "18%", or nothing.
 */
export function createMeter(container: HTMLElement): PowerMeter {
  let shown = '';
  return {
    update(parts, goal) {
      const width = container.clientWidth;
      const key = JSON.stringify([parts, goal, width]);
      if (key === shown) return;
      shown = key;
      const total = parts.reduce((sum, part) => sum + part.people, 0);
      container.replaceChildren();
      for (const part of parts) {
        if (part.people <= 0) continue;
        const piece = document.createElement('span');
        piece.className = part.colour === null ? 'power-part power-free' : 'power-part';
        piece.style.flexGrow = String(part.people);
        const percent = Math.floor((part.people * 100) / total);
        const room = (part.people / total) * width;
        const fits = (text: string): boolean => text.length * LETTER + AROUND <= room;
        const full = `${part.label} ${percent}%`;
        piece.textContent = fits(full) ? full : fits(`${percent}%`) ? `${percent}%` : '';
        if (part.colour !== null) {
          // The colour only: the brush strokes over it come from the style sheet.
          piece.style.backgroundColor = part.colour;
          piece.classList.toggle('is-light', isLight(part.colour));
        }
        piece.title = `${part.label}: ${part.people} of ${total} people (${percent}%)`;
        container.append(piece);
      }
      const mark = document.createElement('i');
      mark.className = 'power-goal';
      mark.style.left = `${goal * 100}%`;
      mark.title = 'Whoever holds this much of the island has won it';
      container.append(mark);
      container.setAttribute('role', 'img');
      container.setAttribute(
        'aria-label',
        'Balance of power: ' +
          parts
            .filter((part) => part.people > 0)
            .map((part) => `${part.label} ${Math.floor((part.people * 100) / Math.max(1, total))}%`)
            .join(', '),
      );
    },
  };
}
