import './ui/style.css';
import { campaign, liftVeil, menu, saves, settings, showVeil } from './shell';
import { handOver, openGame, startFromAddress, takeStart, type Start } from './start';
import { frontScreen, troubleInWords, type Shell } from './ui/screens';

/**
 * Where the page begins. It shows the main menu, or goes straight to a game where the page
 * before it left word of one, or the address asks for one. The game itself, and all that
 * draws it, is fetched only when a game begins.
 */

/** Set once a game has been made to be played: a page plays one game. */
let begun = false;

const shell: Shell = {
  menu,
  saves,
  campaign,
  settings: () => settings.now(),
  set: (change) => settings.change(change),
  begin: (start) => void begin(start),
};

/** How long the veil is given to be drawn before the island is made, which holds everything. */
const VEIL_MS = 30;

async function begin(start: Start): Promise<void> {
  if (begun) return;
  begun = true;
  menu.hide();
  showVeil();
  await new Promise((resolve) => window.setTimeout(resolve, VEIL_MS));
  let said = 'The game could not be started.';
  try {
    const opened = openGame(start, saves, campaign);
    if (opened.ok) {
      handOver(opened.opening);
      await import('./game');
      return;
    }
    said = troubleInWords(opened.trouble);
  } catch (error) {
    console.error(error);
  }
  // No game came of it: back to the main menu, which says why.
  begun = false;
  liftVeil();
  menu.show(frontScreen(shell, said));
}

// `?models` shows the models the game is drawn with, in place of the game: for choosing
// between them while the game is being built.
if (new URLSearchParams(window.location.search).has('models')) {
  void import('./viewer');
} else {
  const start = takeStart() ?? startFromAddress(window.location.search, Date.now());
  if (start) void begin(start);
  else menu.show(frontScreen(shell));
}
