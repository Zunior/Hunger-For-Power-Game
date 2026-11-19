/** One captain, as his name plate shows him. */
export interface RosterEntry {
  /** Id of his army. */
  id: number;
  name: string;
  /** The stripes he has: so many short bars beside his name. */
  stripes: number;
  /** Two short lines under the name: what he has, and what he is about. */
  has: string;
  about: string;
  /** A third, for what his army carries: bows, swords, boats, the cannon. Empty for nothing. */
  kit: string;
  /** He is the one the player is giving orders to. */
  picked: boolean;
  fighting: boolean;
}

export interface Roster {
  /**
   * Shows a name plate for each of these captains, in this order: the first belongs on the
   * left, the next on the right, and so on.
   */
  update(entries: readonly RosterEntry[]): void;
  /**
   * Puts every plate where it belongs, moving it there over `dtSeconds`. `spotOf` says where
   * on screen the top of a captain's head is, or null when he is not in the picture: his
   * plate is then kept at the upper edge of the window, on his side, where it can still be
   * pressed.
   */
  place(spotOf: (id: number) => { x: number; y: number } | null, dtSeconds: number): void;
}

interface Card {
  id: number;
  button: HTMLButtonElement;
  name: HTMLElement;
  stripes: HTMLElement;
  has: HTMLElement;
  about: HTMLElement;
  kit: HTMLElement;
  /** What the card says now, so that nothing is written again while nothing has changed. */
  written: string;
  /** Where its upper left corner is, in CSS pixels; `placed` is false until it has been put anywhere. */
  x: number;
  y: number;
  placed: boolean;
}

/** How far plates keep from the edge of the window and from each other, in CSS pixels. */
const EDGE = 8;
const BETWEEN = 6;
/** How far over a captain's head his plate floats. */
const OVERHEAD = 5;
/** How quickly a plate moves to where it belongs, as a rate per second. */
const GLIDE = 12;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}

/**
 * The name plates of the captains. A captain stands at the map, in the world; his plate
 * floats over his head while he is in the picture, and waits at the upper edge of the window
 * while he is not. Pressing a plate calls `pick` with his army. `top` says how far down the
 * window the bar along its upper edge reaches: the plates keep under it.
 */
export function createRoster(layer: HTMLElement, pick: (id: number) => void, top: () => number): Roster {
  let cards: Card[] = [];
  /** The height kept free for plates along the upper edge of the window, in CSS pixels. */
  let reserved = 0;

  function build(entries: readonly RosterEntry[]): void {
    const before = new Map(cards.map((card) => [card.id, card]));
    for (const card of cards) card.button.remove();
    cards = entries.map((entry) => {
      const button = make('button', 'captain');
      button.type = 'button';
      const head = make('span', 'captain-head');
      const name = make('span', 'captain-name');
      const stripes = make('span', 'captain-stripes');
      head.append(name, stripes);
      const has = make('span', 'captain-line');
      const about = make('span', 'captain-line');
      const kit = make('span', 'captain-line captain-kit');
      button.append(head, has, about, kit);
      button.addEventListener('click', () => pick(entry.id));
      layer.append(button);
      // A plate that was there already stays where it is.
      const was = before.get(entry.id);
      return {
        id: entry.id,
        button,
        name,
        stripes,
        has,
        about,
        kit,
        written: '',
        x: was?.x ?? 0,
        y: was?.y ?? 0,
        placed: was?.placed ?? false,
      };
    });
  }

  return {
    update(entries) {
      const same = entries.length === cards.length && entries.every((entry, index) => entry.id === cards[index]!.id);
      if (!same) build(entries);
      entries.forEach((entry, index) => {
        const card = cards[index]!;
        const next = JSON.stringify(entry);
        if (next === card.written) return;
        card.written = next;
        card.name.textContent = entry.name;
        if (card.stripes.childElementCount !== entry.stripes) {
          card.stripes.replaceChildren(...Array.from({ length: entry.stripes }, () => make('i', 'captain-stripe')));
        }
        card.stripes.hidden = entry.stripes === 0;
        card.has.textContent = entry.has;
        card.about.textContent = entry.about;
        // A long list goes over two lines; it breaks between items, never inside "8 bows".
        card.kit.textContent = entry.kit.replace(/ ·/g, ' ·').replace(/(\d) /g, '$1 ');
        card.kit.hidden = entry.kit === '';
        card.button.classList.toggle('is-picked', entry.picked);
        card.button.classList.toggle('is-fighting', entry.fighting);
        card.button.setAttribute('aria-pressed', String(entry.picked));
        card.button.setAttribute(
          'aria-label',
          `${entry.name}.${entry.stripes === 0 ? '' : ` ${entry.stripes} ${entry.stripes === 1 ? 'stripe' : 'stripes'}.`} ` +
            `${entry.has}. ${entry.about}.${entry.kit === '' ? '' : ` ${entry.kit}.`}`,
        );
      });
    },
    place(spotOf, dtSeconds) {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const glide = 1 - Math.exp(-dtSeconds * GLIDE);
      const upper = top();
      // Each side has half the upper edge. Where the plates of a side do not fit beside one
      // another, they lie over each other like cards in a hand.
      const perSide = Math.ceil(cards.length / 2);
      const room = (width - 2 * EDGE - BETWEEN) / 2;
      let tallest = 0;
      cards.forEach((card, index) => {
        const plateWidth = card.button.offsetWidth;
        const plateHeight = card.button.offsetHeight;
        tallest = Math.max(tallest, plateHeight);
        const step =
          perSide > 1 ? Math.min(plateWidth + BETWEEN, Math.max(24, (room - plateWidth) / (perSide - 1))) : 0;
        const spot = spotOf(card.id);
        let x: number;
        let y: number;
        if (spot) {
          // Over his head, as far as the window allows.
          x = Math.max(EDGE / 2, Math.min(width - plateWidth - EDGE / 2, spot.x - plateWidth / 2));
          y = Math.max(upper, Math.min(height - plateHeight - EDGE, spot.y - plateHeight - OVERHEAD));
        } else {
          // Out of the picture: at the upper edge, on his side, from the corner inward.
          const inward = Math.floor(index / 2) * step;
          x = index % 2 === 0 ? EDGE + inward : width - EDGE - plateWidth - inward;
          y = upper;
        }
        card.x = card.placed ? card.x + (x - card.x) * glide : x;
        card.y = card.placed ? card.y + (y - card.y) * glide : y;
        card.placed = true;
        card.button.style.transform = `translate(${Math.round(card.x)}px, ${Math.round(card.y)}px)`;
      });
      // The readouts under the upper edge keep clear of the tallest plate that may wait there.
      if (tallest !== reserved) {
        reserved = tallest;
        if (tallest > 0) document.documentElement.style.setProperty('--roster', `${tallest}px`);
        else document.documentElement.style.removeProperty('--roster');
      }
    },
  };
}
