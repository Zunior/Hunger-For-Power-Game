/** A window this low shows the readout as one line, as `#status` in style.css has it. */
const LOW = '(max-height: 420px)';

/**
 * The readout under the captains' plates. On a low screen it is one line until it is pressed,
 * and one line again at the next press; there it is a button, which the keyboard reaches and
 * opens with Enter or Space as well. On a taller screen it shows every line and is only text.
 */
export function makeReadoutPressable(readout: HTMLElement): void {
  const low = typeof matchMedia === 'function' ? matchMedia(LOW) : null;

  /** Says to the button, as it stands, whether it is open; or makes it plain text again. */
  function fit(): void {
    if (low?.matches) {
      readout.setAttribute('role', 'button');
      readout.tabIndex = 0;
      readout.setAttribute('aria-expanded', String(readout.classList.contains('is-open')));
    } else {
      readout.removeAttribute('role');
      readout.removeAttribute('tabindex');
      readout.removeAttribute('aria-expanded');
    }
  }

  function toggle(): void {
    readout.classList.toggle('is-open');
    fit();
  }

  readout.addEventListener('click', toggle);
  // A press does not give the readout the keyboard: the keys go on being the game's.
  readout.addEventListener('mousedown', (event) => event.preventDefault());
  readout.addEventListener('keydown', (event) => {
    if (!low?.matches || (event.key !== 'Enter' && event.key !== ' ')) return;
    // The key is the readout's: the game does not take it as well.
    event.preventDefault();
    if (!event.repeat) toggle();
  });
  low?.addEventListener('change', fit);
  fit();
}
