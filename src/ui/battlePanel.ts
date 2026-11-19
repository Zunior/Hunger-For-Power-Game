/** One way of fighting on, as the panel offers it. */
export interface BattleChoice {
  label: string;
  /** Picks the colour, from 0 for the mildest way. */
  level: number;
  /** What fighting this way means, in a few words: how hard it presses, and whom it spares. */
  means: string;
}

export interface BattleContent {
  title: string;
  /** A line on how a choice gets to the army, where that is not at once. Empty for nothing. */
  note: string;
  choices: BattleChoice[];
  /** Which of the choices the army is fighting by now. */
  chosen: number;
  /** A choice that has been made but has not reached the army yet, or null. */
  pending: number | null;
}

export interface BattlePanel {
  /** Shows the panel with this content, or puts it away when there is no fight to steer. */
  show(content: BattleContent | null): void;
  /** Offers a key press to the panel. Returns true when the panel has used it. */
  key(code: string): boolean;
}

/** The keys that pick the choices, left to right, and the letters shown for them. */
const KEYS = ['KeyZ', 'KeyX', 'KeyC'] as const;
const KEY_LABELS = ['Z', 'X', 'C'] as const;

interface Shown {
  button: HTMLButtonElement;
  name: HTMLElement;
  means: HTMLElement;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}

/**
 * The battle panel: while an army is attacking, a row of buttons for the ways it can fight on.
 * It says what each way means and nothing of how the fight stands or will end: that is to be
 * seen on the field, in who falls. It knows nothing about fighting; what it shows is handed to
 * it, and `choose` is told which button was pressed.
 */
export function createBattlePanel(root: HTMLElement, choose: (index: number) => void): BattlePanel {
  const title = make('div', 'battle-title');
  const note = make('div', 'battle-note');
  const row = make('div', 'battle-modes');
  const shown: Shown[] = KEYS.map((_, index) => {
    const button = make('button', 'battle-mode');
    button.type = 'button';
    const name = make('span', 'battle-name');
    const means = make('span', 'battle-means');
    const key = make('span', 'battle-key');
    key.textContent = KEY_LABELS[index]!;
    button.append(name, means, key);
    button.addEventListener('click', () => choose(index));
    row.append(button);
    return { button, name, means };
  });
  root.append(title, note, row);
  root.hidden = true;
  /** What is on show, so that nothing is written again while nothing has changed. */
  let written = '';

  return {
    show(content) {
      if (!content) {
        root.hidden = true;
        written = '';
        return;
      }
      const next = JSON.stringify(content);
      if (next === written) return;
      written = next;
      root.hidden = false;
      title.textContent = content.title;
      note.textContent = content.note;
      note.hidden = content.note === '';
      shown.forEach((entry, index) => {
        const choice = content.choices[index];
        entry.button.hidden = !choice;
        if (!choice) return;
        entry.name.textContent = choice.label;
        entry.means.textContent = choice.means;
        entry.button.dataset.level = String(choice.level);
        entry.button.classList.toggle('is-chosen', index === content.chosen);
        entry.button.classList.toggle('is-pending', index === content.pending);
        entry.button.setAttribute('aria-pressed', String(index === content.chosen));
        entry.button.setAttribute('aria-label', `${choice.label}: ${choice.means}.`);
      });
    },
    key(code) {
      if (root.hidden) return false;
      const index = (KEYS as readonly string[]).indexOf(code);
      if (index < 0) return false;
      choose(index);
      return true;
    },
  };
}
