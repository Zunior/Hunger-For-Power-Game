/** What the bar along the upper edge says at this moment. */
export interface BarContent {
  /** The date of the game: "Autumn day 8, year 1". */
  date: string;
  /** A second, smaller line: that the game is held, what falls from the sky. Empty for nothing. */
  note: string;
  paused: boolean;
  /** How fast the game runs when it is not held: 1, 2 or 4. */
  speed: number;
}

export interface BarHandlers {
  menu(): void;
  pause(): void;
  /** The next speed is wanted: 1, then 2, then 4, then 1 again. */
  faster(): void;
}

export interface Bar {
  /** The part of the bar that holds the balance of power; the meter is drawn into it. */
  readonly strip: HTMLElement;
  update(content: BarContent): void;
  /** How far down the window the bar reaches, in CSS pixels: what waits under it keeps below that. */
  bottom(): number;
}

const svg = (paths: string): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`;
const ICONS = {
  menu: svg('<path d="M5 7h14M5 12h14M5 17h14"/>'),
  pause: svg('<path d="M9 6v12M15 6v12"/>'),
  play: svg('<path d="M8 6l10 6-10 6z" fill="currentColor"/>'),
};

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}

/**
 * The bar along the upper edge of the window: the menu, the date, the balance of power, and
 * the buttons that hold the game and set how fast it runs. Only its buttons take a press; the
 * rest lets it through to the world.
 */
export function createBar(container: HTMLElement, handlers: BarHandlers): Bar {
  const button = (className: string, label: string, press: () => void): HTMLButtonElement => {
    const made = make('button', `bar-button ${className}`);
    made.type = 'button';
    made.setAttribute('aria-label', label);
    made.title = label;
    made.addEventListener('click', () => {
      press();
      // The keys of the game go on working: the button does not keep them for itself.
      made.blur();
    });
    return made;
  };
  const menu = button('bar-menu', 'Menu', handlers.menu);
  menu.innerHTML = ICONS.menu;
  const when = make('div', 'bar-date');
  const date = make('span', 'bar-day');
  const note = make('span', 'bar-note');
  when.append(date, note);
  const strip = make('div', 'bar-strip');
  strip.id = 'power';
  const pause = button('bar-pause', 'Pause', handlers.pause);
  const speed = button('bar-speed', 'Speed', handlers.faster);
  container.replaceChildren(menu, when, strip, pause, speed);

  let shown = '';
  let reach = 0;
  const measure = (): void => {
    reach = container.getBoundingClientRect().bottom;
  };
  window.addEventListener('resize', measure);
  measure();

  return {
    strip,
    update(content) {
      const key = JSON.stringify(content);
      if (key === shown) return;
      shown = key;
      date.textContent = content.date;
      note.textContent = content.note;
      note.hidden = content.note === '';
      pause.innerHTML = content.paused ? ICONS.play : ICONS.pause;
      pause.classList.toggle('is-on', content.paused);
      pause.setAttribute('aria-label', content.paused ? 'Go on' : 'Pause');
      pause.title = content.paused ? 'Go on (P)' : 'Pause (P)';
      speed.textContent = `${content.speed}×`;
      speed.title = `Speed ${content.speed}× (1, 2, 3)`;
      speed.setAttribute('aria-label', `Speed ${content.speed} times`);
      measure();
    },
    bottom: () => reach,
  };
}
