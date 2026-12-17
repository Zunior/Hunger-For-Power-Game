/** One choice on the wheel. */
export interface WheelItem {
  id: string;
  label: string;
  /** A few characters under the label saying how much or how far: "620", "no mercy". Empty for nothing. */
  detail: string;
  /** The key that chooses this item, by its position on the keyboard, and the letter to show for it. */
  code: string;
  keyLabel: string;
  /** What to draw inside a 24 by 24 SVG, as line art. */
  icon: string;
  /** An item that cannot be chosen stays on the wheel, greyed out, and explains itself. */
  enabled: boolean;
  /** A sentence on what choosing it does, or on why it cannot be chosen. */
  caption: string;
}

export interface WheelContent {
  title: string;
  /** A smaller line under the title: whom the orders are for, and how they get there. Empty for none. */
  note: string;
  /** Shown while no item is pointed at. */
  caption: string;
  items: WheelItem[];
  /** The switch in the middle. `level` picks its colour, from 0 for the mildest setting. */
  centre: { label: string; detail: string; level: number; caption: string };
}

export interface WheelHandlers {
  choose(id: string): void;
  /** The switch in the middle was pressed. */
  centre(): void;
}

export interface Wheel {
  readonly isOpen: boolean;
  /** Opens the wheel around a point of the window, moved inward where it would not fit. */
  open(x: number, y: number, content: WheelContent, handlers: WheelHandlers): void;
  /** Changes what an open wheel shows, for instance after the switch in the middle was pressed. */
  show(content: WheelContent): void;
  close(): void;
  /** Offers a key press to the wheel. Returns true when the wheel has used it. */
  key(code: string): boolean;
}

/** Distance from the middle of the wheel to the middle of each item, and the size of an item. */
const RADIUS = 92;
const ITEM_SIZE = 66;
/**
 * Room kept for the title above the ring and the caption below it (cloth strips, the caption two
 * lines high), and to the window's edge.
 */
const TITLE_HEIGHT = 34;
const NOTE_HEIGHT = 17;
const CAPTION_HEIGHT = 50;
const GAP = 8;
const MARGIN = 8;
/**
 * The press that opens the wheel is still in progress while it appears; anything it would
 * choose by being let go is ignored for this long.
 */
const GUARD_MS = 250;
const SVG = 'http://www.w3.org/2000/svg';

interface Shown {
  item: WheelItem;
  button: HTMLButtonElement;
  detail: HTMLElement;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}

function clamp(value: number, low: number, high: number): number {
  // Where the window is too small for the wheel, the middle is the best that can be done.
  return low > high ? (low + high) / 2 : Math.max(low, Math.min(high, value));
}

/**
 * The command wheel: choices in a ring around the point that was pressed, a switch in the
 * middle, a title above and a line of explanation below. It knows nothing about orders; what
 * it offers is handed to it.
 */
export function createWheel(root: HTMLElement): Wheel {
  const backdrop = make('div', 'wheel-backdrop');
  const hub = make('div', 'wheel-hub');
  const title = make('div', 'wheel-title');
  const titleName = make('div', 'wheel-title-name');
  const titleNote = make('div', 'wheel-note');
  title.append(titleName, titleNote);
  const caption = make('div', 'wheel-caption');
  const centre = make('button', 'wheel-centre');
  centre.type = 'button';
  const centreLabel = make('span', 'wheel-name');
  const centreDetail = make('span', 'wheel-detail');
  const centreKey = make('span', 'wheel-key');
  centreKey.textContent = 'Space';
  centre.append(centreLabel, centreDetail, centreKey);
  hub.append(title, centre, caption);
  root.append(backdrop, hub);
  root.hidden = true;

  let shown: Shown[] = [];
  let content: WheelContent | null = null;
  let handlers: WheelHandlers | null = null;
  let openedAt = 0;
  /** The id of the item whose caption is showing, 'centre' for the switch, or null for none. */
  let pointed: string | null = null;

  hub.style.setProperty('--item', `${ITEM_SIZE}px`);
  title.style.top = `${-(RADIUS + ITEM_SIZE / 2 + GAP)}px`;
  caption.style.top = `${RADIUS + ITEM_SIZE / 2 + GAP}px`;

  function showCaption(): void {
    if (!content) return;
    const item = shown.find((entry) => entry.item.id === pointed)?.item;
    caption.textContent = pointed === 'centre' ? content.centre.caption : (item?.caption ?? content.caption);
  }

  function point(id: string | null): void {
    pointed = id;
    showCaption();
  }

  /**
   * The wheel opens under the pointer, which is then resting on the switch in the middle
   * without having been moved there; that does not count as pointing at it.
   */
  function hover(id: string): void {
    if (performance.now() - openedAt >= GUARD_MS) point(id);
  }

  function close(): void {
    root.hidden = true;
    content = null;
    handlers = null;
    pointed = null;
  }

  function choose(entry: Shown): void {
    if (!entry.item.enabled) {
      // A finger cannot hover: pressing a greyed-out item is how it gets to explain itself.
      point(entry.item.id);
      return;
    }
    const chosen = handlers;
    close();
    chosen?.choose(entry.item.id);
  }

  function build(items: readonly WheelItem[]): void {
    for (const entry of shown) entry.button.remove();
    shown = items.map((item, index) => {
      const button = make('button', 'wheel-item');
      button.type = 'button';
      const angle = -Math.PI / 2 + (index * Math.PI * 2) / items.length;
      button.style.left = `${Math.cos(angle) * RADIUS}px`;
      button.style.top = `${Math.sin(angle) * RADIUS}px`;

      const icon = document.createElementNS(SVG, 'svg');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = item.icon;
      const label = make('span', 'wheel-name');
      label.textContent = item.label;
      const detail = make('span', 'wheel-detail');
      const key = make('span', 'wheel-key');
      key.textContent = item.keyLabel;
      button.append(icon, label, detail, key);

      const entry: Shown = { item, button, detail };
      button.addEventListener('click', () => {
        if (performance.now() - openedAt >= GUARD_MS) choose(entry);
      });
      button.addEventListener('pointerenter', () => hover(item.id));
      button.addEventListener('pointerleave', () => point(null));
      hub.append(button);
      return entry;
    });
  }

  function fill(next: WheelContent): void {
    const sameItems =
      next.items.length === shown.length && next.items.every((item, index) => item.id === shown[index]!.item.id);
    if (!sameItems) build(next.items);
    content = next;
    titleName.textContent = next.title;
    titleNote.textContent = next.note;
    titleNote.hidden = next.note === '';
    next.items.forEach((item, index) => {
      const entry = shown[index]!;
      entry.item = item;
      entry.detail.textContent = item.detail;
      // A detail in words is set smaller than one in figures, so that it fits on the item.
      entry.detail.classList.toggle('is-words', /[a-z]/i.test(item.detail));
      entry.button.classList.toggle('is-off', !item.enabled);
      entry.button.setAttribute('aria-disabled', String(!item.enabled));
      entry.button.setAttribute('aria-label', `${item.label}. ${item.caption}`);
    });
    centreLabel.textContent = next.centre.label;
    centreDetail.textContent = next.centre.detail;
    centre.dataset.level = String(next.centre.level);
    centre.setAttribute('aria-label', `${next.centre.label}. ${next.centre.caption}`);
    showCaption();
  }

  // A press anywhere off the wheel puts it away, and goes no further.
  backdrop.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    close();
  });
  // The right button opened the wheel; the browser's own menu must not follow it.
  root.addEventListener('contextmenu', (event) => event.preventDefault());
  centre.addEventListener('click', () => {
    if (performance.now() - openedAt < GUARD_MS) return;
    // Pressing the switch is pointing at it: a finger cannot hover, and a pointer under which
    // the wheel opened has not moved onto it either.
    point('centre');
    handlers?.centre();
  });
  centre.addEventListener('pointerenter', () => hover('centre'));
  centre.addEventListener('pointerleave', () => point(null));

  return {
    get isOpen() {
      return !root.hidden;
    },
    open(x, y, next, nextHandlers) {
      handlers = nextHandlers;
      pointed = null;
      openedAt = performance.now();
      fill(next);
      // The style sheet sets the caption's width: wider on a low screen, which has the width and
      // not the height for a third line. It is measured once the wheel is shown.
      root.hidden = false;
      const reach = RADIUS + ITEM_SIZE / 2 + GAP + MARGIN;
      const sideways = Math.max(RADIUS + ITEM_SIZE / 2, caption.offsetWidth / 2) + MARGIN;
      hub.style.left = `${clamp(x, sideways, window.innerWidth - sideways)}px`;
      const above = TITLE_HEIGHT + (next.note === '' ? 0 : NOTE_HEIGHT);
      hub.style.top = `${clamp(y, reach + above, window.innerHeight - reach - CAPTION_HEIGHT)}px`;
    },
    show(next) {
      if (!root.hidden) fill(next);
    },
    close,
    key(code) {
      if (root.hidden) return false;
      if (code === 'Escape') {
        close();
        return true;
      }
      if (code === 'Space') {
        handlers?.centre();
        return true;
      }
      const entry = shown.find((candidate) => candidate.item.code === code);
      if (!entry) return false;
      choose(entry);
      return true;
    },
  };
}
