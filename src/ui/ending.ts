/** What the screen at the end of a game says. */
export interface EndingContent {
  title: string;
  text: string;
  /** The colour of the leader who has won, as a style sheet wants it. */
  colour: string;
  /** What the two buttons say: the one that starts a new game, and the one that goes on with this one. */
  again: string;
  on: string;
}

export interface Ending {
  /** Shows the screen over the game. One of the handlers is called when a button is pressed. */
  show(content: EndingContent, handlers: { again(): void; on(): void }): void;
  hide(): void;
  readonly isOpen: boolean;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/**
 * The screen that says how the game came out: won, or lost. It lies over the whole window, so
 * nothing under it can be pressed until the player has chosen to begin again or to go on.
 */
export function createEnding(container: HTMLElement): Ending {
  return {
    show(content, handlers) {
      const card = make('div', 'ending-card');
      card.style.setProperty('--leader', content.colour);
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-label', content.title);
      // The menus' cloth buttons: the way on that is most likely wanted is gilt.
      const again = make('button', 'menu-button ending-button is-main', content.again);
      const on = make('button', 'menu-button ending-button', content.on);
      again.type = 'button';
      on.type = 'button';
      again.addEventListener('click', () => handlers.again());
      on.addEventListener('click', () => handlers.on());
      const buttons = make('div', 'ending-buttons');
      buttons.append(again, on);
      card.append(make('h1', 'ending-title', content.title), make('p', 'ending-text', content.text), buttons);
      container.replaceChildren(card);
      container.hidden = false;
      again.focus();
    },
    hide() {
      container.hidden = true;
      container.replaceChildren();
    },
    get isOpen() {
      return !container.hidden;
    },
  };
}
