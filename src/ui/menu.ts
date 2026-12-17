/**
 * The menus: a card in the middle of the window with a title and a list of things to press.
 * The same card serves the main menu, the menu of a game in progress and every screen under
 * them; what is on it is described by whoever shows it.
 */

export interface MenuOption {
  label: string;
  value: string;
}

/** A small button beside a larger one, such as the one that deletes a saved game. */
export interface MenuBeside {
  label: string;
  /** What it asks before it acts: it then wants a second press. */
  ask?: string;
  press(): void;
}

export type MenuItem =
  | {
      kind: 'button';
      label: string;
      /** A second, smaller line. */
      detail?: string;
      /** The one most likely wanted: it is marked, and has the focus when the screen opens. */
      main?: boolean;
      /** Shown, but not to be pressed. */
      off?: boolean;
      /** Written as a line of text, not as a heading: for a list of things that happened. */
      plain?: boolean;
      /** Set apart from the rest and written lighter: something the screen is not there for. */
      quiet?: boolean;
      /** What the button asks before it acts: it then wants a second press. */
      ask?: string;
      press(): void;
      beside?: MenuBeside;
    }
  | {
      kind: 'choice';
      label: string;
      options: readonly MenuOption[];
      value: string;
      pick(value: string): void;
    }
  | {
      /** A field for a whole number. */
      kind: 'field';
      label: string;
      value: string;
      change(value: string): void;
      beside?: MenuBeside;
    }
  | { kind: 'note'; text: string };

export interface MenuScreen {
  title: string;
  /** A line under the title. */
  about?: string;
  items: readonly MenuItem[];
  /** The way out of this screen, by the Escape key and by a button if `backLabel` names one. */
  back?: () => void;
  backLabel?: string;
  /** The screen that stands before any game: there is no island behind it. */
  front?: boolean;
  /** The dye of the banner the screen hangs on, where it is not the azure of most screens. */
  dye?: 'gules' | 'vert';
}

export interface Menu {
  /** Shows a screen, in place of whichever was shown. */
  show(screen: MenuScreen): void;
  hide(): void;
  readonly isOpen: boolean;
}

/** How long a button that asked "Sure?" waits for its second press. */
const ASK_MS = 4000;
/** A list with this many buttons or more is set in two columns where the window is low. */
const MANY = 5;
/**
 * And one with this many or more is set in two columns wherever the window has the width for
 * them and not the height for one.
 */
const LONG = 9;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/**
 * Makes a button act on its second press where it has something to ask first, and on its
 * first where it has not. The question goes away again if it is left unanswered.
 */
function wire(button: HTMLButtonElement, label: HTMLElement, ask: string | undefined, act: () => void): void {
  if (ask === undefined) {
    button.addEventListener('click', act);
    return;
  }
  const plain = label.textContent ?? '';
  let asked = false;
  let timer = 0;
  const forget = (): void => {
    window.clearTimeout(timer);
    asked = false;
    label.textContent = plain;
    button.classList.remove('is-asking');
  };
  button.addEventListener('click', () => {
    if (asked) {
      forget();
      act();
      return;
    }
    asked = true;
    label.textContent = ask;
    button.classList.add('is-asking');
    timer = window.setTimeout(forget, ASK_MS);
  });
  button.addEventListener('blur', forget);
}

export function createMenu(root: HTMLElement): Menu {
  let shown: MenuScreen | null = null;
  let card: HTMLElement | null = null;

  const reachable = (): HTMLElement[] =>
    card ? [...card.querySelectorAll<HTMLElement>('button:not(:disabled), input')] : [];

  function build(screen: MenuScreen): HTMLElement {
    const next = make('div', 'menu-card');
    if (screen.dye) next.classList.add(`is-${screen.dye}`);
    next.setAttribute('role', 'dialog');
    next.setAttribute('aria-label', screen.title);
    next.append(make('h1', 'menu-title', screen.title));
    if (screen.about) next.append(make('p', 'menu-about', screen.about));
    const list = make('div', 'menu-list');
    const buttons = screen.items.filter((item) => item.kind === 'button').length;
    // A note among them takes the whole width; anything to be set keeps the list in one column.
    const notes = screen.items.filter((item) => item.kind === 'note').length;
    const onlyButtons = buttons + notes === screen.items.length;
    list.classList.toggle('is-many', buttons >= MANY && onlyButtons);
    // A list of lines to read, such as the news, stays one under another however long it is.
    const lines = screen.items.some((item) => item.kind === 'button' && item.plain === true);
    list.classList.toggle('is-long', buttons >= LONG && onlyButtons && !lines);
    screen.items.forEach((item, index) => {
      const key = String(index);
      if (item.kind === 'note') {
        list.append(make('p', 'menu-note', item.text));
        return;
      }
      if (item.kind === 'button') {
        const button = make('button', 'menu-button');
        button.type = 'button';
        button.dataset.key = key;
        button.disabled = item.off === true;
        button.classList.toggle('is-main', item.main === true);
        button.classList.toggle('is-plain', item.plain === true);
        button.classList.toggle('is-quiet', item.quiet === true);
        const label = make('span', 'menu-name', item.label);
        button.append(label);
        if (item.detail) button.append(make('span', 'menu-detail', item.detail));
        wire(button, label, item.ask, item.press);
        if (!item.beside) {
          list.append(button);
          return;
        }
        const row = make('div', 'menu-row');
        row.append(button, besideButton(item.beside, `${key}b`));
        list.append(row);
        return;
      }
      const row = make('div', 'menu-row menu-set');
      row.append(make('span', 'menu-label', item.label));
      if (item.kind === 'choice') {
        const options = make('div', 'menu-options');
        options.setAttribute('role', 'radiogroup');
        options.setAttribute('aria-label', item.label);
        item.options.forEach((option, at) => {
          const button = make('button', 'menu-option', option.label);
          button.type = 'button';
          button.dataset.key = `${key}:${at}`;
          button.setAttribute('role', 'radio');
          button.setAttribute('aria-checked', String(option.value === item.value));
          button.classList.toggle('is-on', option.value === item.value);
          button.addEventListener('click', () => item.pick(option.value));
          options.append(button);
        });
        row.append(options);
      } else {
        const field = make('input', 'menu-field');
        field.type = 'text';
        field.inputMode = 'numeric';
        field.maxLength = 9;
        field.autocomplete = 'off';
        field.spellcheck = false;
        field.value = item.value;
        field.dataset.key = key;
        field.setAttribute('aria-label', item.label);
        field.addEventListener('input', () => {
          // Digits only, whatever was typed or pasted.
          const digits = field.value.replace(/\D/g, '');
          if (digits !== field.value) field.value = digits;
          item.change(digits);
        });
        row.append(field);
        if (item.beside) row.append(besideButton(item.beside, `${key}b`));
      }
      list.append(row);
    });
    next.append(list);
    if (screen.back && screen.backLabel) {
      const back = make('button', 'menu-button menu-back', screen.backLabel);
      back.type = 'button';
      back.dataset.key = 'back';
      back.addEventListener('click', screen.back);
      next.append(back);
    }
    return next;
  }

  function besideButton(beside: MenuBeside, key: string): HTMLButtonElement {
    const button = make('button', 'menu-button menu-beside');
    button.type = 'button';
    button.dataset.key = key;
    const label = make('span', 'menu-name', beside.label);
    button.append(label);
    wire(button, label, beside.ask, beside.press);
    return button;
  }

  window.addEventListener('keydown', (event) => {
    if (!shown || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const stops = reachable();
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const typing = document.activeElement instanceof HTMLInputElement;
    const to = (index: number): void => {
      event.preventDefault();
      stops[(index + stops.length) % stops.length]?.focus();
    };
    if (event.key === 'Escape') {
      event.preventDefault();
      shown.back?.();
    } else if (event.key === 'Enter' && typing) {
      // Enter in a field is a press of the button the screen is there for.
      event.preventDefault();
      card?.querySelector<HTMLElement>('.is-main:not(:disabled)')?.click();
    } else if (event.key === 'Tab') {
      // The focus goes round the card and does not wander off under it.
      to(at < 0 ? 0 : at + (event.shiftKey ? -1 : 1));
    } else if (event.key === 'ArrowDown' || (event.key === 'ArrowRight' && !typing)) {
      to(at + 1);
    } else if (event.key === 'ArrowUp' || (event.key === 'ArrowLeft' && !typing)) {
      to(at < 0 ? -1 : at - 1);
    }
  });

  return {
    show(screen) {
      // A screen shown again after a choice keeps the focus where it was, and its banner hangs
      // still: only a screen that comes in swings.
      const again = shown?.title === screen.title;
      const held = again ? (document.activeElement as HTMLElement | null)?.dataset?.key : null;
      shown = screen;
      card = build(screen);
      card.classList.toggle('is-again', again);
      root.classList.toggle('is-front', screen.front === true);
      root.replaceChildren(card);
      root.hidden = false;
      const stops = reachable();
      const first =
        stops.find((stop) => held != null && stop.dataset.key === held) ??
        card.querySelector<HTMLElement>('.is-main:not(:disabled)') ??
        stops[0];
      first?.focus({ preventScroll: held != null });
    },
    hide() {
      shown = null;
      card = null;
      root.hidden = true;
      root.replaceChildren();
    },
    get isOpen() {
      return shown !== null;
    },
  };
}
