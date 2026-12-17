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
  /** Shows a name plate for each of these captains, one under another in this order. */
  update(entries: readonly RosterEntry[]): void;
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
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}

/** How much room a part of the page keeps between the things in it, in CSS pixels. */
function gapOf(element: HTMLElement): number {
  return parseFloat(getComputedStyle(element).rowGap) || 0;
}

/**
 * The name plates of the captains, one under another in `layer`, at the top of a column along
 * the left edge of the window under the bar, above the small map, with `below`, the readout, at
 * its bottom (since 2026-12-12, at the player's word; before, a plate floated over its captain's
 * head while he was in the picture, and waited at the upper edge of the window while he was
 * not). The captains themselves stand at the map, in the world. As many plates stand in a column
 * as fit over the readout, and the rest in a further column beside it; `widened` is called when
 * the plates come to take another width, for the captains keep right of them. Pressing a plate
 * calls `pick` with his army.
 */
export function createRoster(
  layer: HTMLElement,
  pick: (id: number) => void,
  below: HTMLElement,
  widened: () => void,
): Roster {
  const column = layer.parentElement!;
  let cards: Card[] = [];
  /** How wide the plates were, all their columns together, when they were last stood up. */
  let wide = -1;

  /**
   * Counts how many plates stand in a column: as many as fit over the readout, at least one.
   * Read only when something has changed, for it asks the page to be laid out.
   */
  function arrange(): void {
    const readout = below.offsetHeight;
    const room = column.clientHeight - (readout > 0 ? readout + gapOf(column) : 0);
    const between = gapOf(layer);
    let rows = 0;
    let used = 0;
    for (const card of cards) {
      used += (rows > 0 ? between : 0) + card.button.offsetHeight;
      if (rows > 0 && used > room) break;
      rows++;
    }
    layer.style.gridTemplateRows = `repeat(${Math.max(1, rows)}, auto)`;
    const width = layer.offsetWidth;
    if (width !== wide) {
      wide = width;
      widened();
    }
  }
  // The readout grows and shrinks as what it tells changes, and the column with the window.
  new ResizeObserver(() => arrange()).observe(below);
  window.addEventListener('resize', () => arrange());

  function build(entries: readonly RosterEntry[]): void {
    // A captain who had a banner already keeps it still and askew as it was; only one who comes
    // has his swing in, askew the other way from the banner above his.
    const before = new Map(cards.map((card) => [card.id, card.button.classList.contains('is-other')]));
    for (const card of cards) card.button.remove();
    let other = true;
    cards = entries.map((entry) => {
      const kept = before.get(entry.id);
      other = kept ?? !other;
      const button = make('button', kept === undefined ? 'captain' : 'captain is-kept');
      button.classList.toggle('is-other', other);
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
      return { id: entry.id, button, name, stripes, has, about, kit, written: '' };
    });
  }

  return {
    update(entries) {
      const same = entries.length === cards.length && entries.every((entry, index) => entry.id === cards[index]!.id);
      if (!same) build(entries);
      let changed = !same;
      entries.forEach((entry, index) => {
        const card = cards[index]!;
        const next = JSON.stringify(entry);
        if (next === card.written) return;
        card.written = next;
        changed = true;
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
      // A plate may have grown or shrunk, or come or gone.
      if (changed) arrange();
    },
  };
}
