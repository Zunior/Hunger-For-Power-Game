import { CREDITS, type Credit } from '../credits';
import { ISLANDS, isOpen } from '../sim/campaign';
import { MOST_RIVALS } from '../sim/state';
import type { Start, StartTrouble } from '../start';
import type { Campaign } from '../storage/campaign';
import { AUTOSAVE, SLOTS, type SaveAbout, type Saves, type Slot } from '../storage/saves';
import type { Settings } from '../storage/settings';
import type { Menu, MenuItem, MenuScreen } from './menu';
import { capital, dateInWords, plural } from './words';

/** What every screen of the menus has to work with. */
export interface Shell {
  menu: Menu;
  saves: Saves;
  /** How far the player has got in the campaign. */
  campaign: Campaign;
  /** The settings as they stand, and the way to change some of them: they hold at once. */
  settings(): Settings;
  set(change: Partial<Settings>): void;
  /** Begins a game: a new one, or one that was saved. The game being played, if any, is left. */
  begin(start: Start): void;
}

/** Something the feed has told, kept to be read again. */
export interface News {
  text: string;
  tick: number;
  /** Where it happened, in tiles from the map's corner, if it happened anywhere. */
  at: { x: number; y: number } | null;
}

/** What a game in progress offers the menus. */
export interface Playing {
  seed: number;
  /** Which island of the campaign is being played, counted from 1; 0 for a game that is none. */
  island: number;
  tick(): number;
  resume(): void;
  /** Saves the game as it stands into a slot. False when the device would not keep it. */
  save(slot: Slot): boolean;
  /** What has been told lately, the oldest first. */
  news(): readonly News[];
  /** Goes back to the game and looks at where something happened. */
  look(at: { x: number; y: number }): void;
  /** Leaves the game for the main menu. */
  leave(): void;
}

const SLOT_NAMES: Record<Slot, string> = {
  [AUTOSAVE]: 'Autosave',
  '1': 'Slot 1',
  '2': 'Slot 2',
  '3': 'Slot 3',
  '4': 'Slot 4',
};

/** The island numbers a new game is offered: short enough to remember and to pass on. */
const MOST_ISLAND = 99999;

function randomIsland(): number {
  return 1 + Math.floor(Math.random() * MOST_ISLAND);
}

/**
 * What a game is called in a list: an island of the campaign by its place in the row, any
 * other by the number of its island.
 */
function gameName(game: { seed: number; island: number }): string {
  return game.island > 0 ? `Campaign island ${game.island}` : `Island ${game.seed}`;
}

function rivalsInWords(rivals: number): string {
  return rivals === 0 ? 'no rivals' : plural(rivals, 'rival', 'rivals');
}

/** When something was saved, as the device writes dates: "23 Nov, 14:05". */
function when(savedAt: number): string {
  return new Date(savedAt).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Why a game could not be begun, for the player. */
export function troubleInWords(trouble: StartTrouble): string {
  if (trouble === 'locked') return 'That island is not open yet.';
  if (trouble === 'missing') return 'That saved game is not there any more.';
  if (trouble === 'otherVersion') return 'That game was saved by another version of the game and cannot be played.';
  return 'That saved game cannot be read.';
}

const note = (text: string): MenuItem[] => (text === '' ? [] : [{ kind: 'note', text }]);

/** The main menu: what stands before any game. */
export function frontScreen(shell: Shell, said = ''): MenuScreen {
  const again = (): void => shell.menu.show(frontScreen(shell));
  const latest = shell.saves.list()[0];
  const won = shell.campaign.read().won;
  return {
    title: 'Hunger for Power',
    front: true,
    items: [
      ...note(said),
      ...(latest
        ? [
            {
              kind: 'button',
              label: 'Continue',
              detail: `${gameName(latest)} · ${dateInWords(latest.tick)}`,
              main: true,
              press: () => shell.begin({ kind: 'load', slot: latest.slot }),
            } satisfies MenuItem,
          ]
        : []),
      {
        kind: 'button',
        label: 'New game',
        main: !latest,
        press: () => shell.menu.show(newGameScreen(shell, again)),
      },
      {
        kind: 'button',
        label: 'Campaign',
        detail:
          won === 0
            ? `${ISLANDS.length} islands, one after another`
            : won >= ISLANDS.length
              ? `All ${ISLANDS.length} islands won`
              : `Island ${won + 1} of ${ISLANDS.length}`,
        press: () => shell.menu.show(campaignScreen(shell, again)),
      },
      { kind: 'button', label: 'Load game', off: !latest, press: () => shell.menu.show(loadScreen(shell, again)) },
      { kind: 'button', label: 'Settings', press: () => shell.menu.show(settingsScreen(shell, again)) },
      {
        kind: 'button',
        label: 'Credits',
        detail: 'models made by others',
        quiet: true,
        press: () => shell.menu.show(creditsScreen(again)),
      },
      // For as long as the game is being built: the models it is drawn with, to choose between.
      {
        kind: 'button',
        label: 'Models',
        detail: 'what the game is drawn with',
        quiet: true,
        press: () => window.location.assign(`${window.location.pathname}?models`),
      },
    ],
  };
}

/** The menu of a game in progress. The game is held while it shows. */
export function pauseScreen(shell: Shell, playing: Playing): MenuScreen {
  const again = (): void => shell.menu.show(pauseScreen(shell, playing));
  const saved = shell.saves.list().length > 0;
  return {
    title: 'Paused',
    about: `${gameName(playing)} · ${dateInWords(playing.tick())}`,
    back: playing.resume,
    items: [
      { kind: 'button', label: 'Resume', main: true, press: playing.resume },
      {
        kind: 'button',
        label: 'Save game',
        off: !shell.saves.works,
        press: () => shell.menu.show(saveScreen(shell, playing, again)),
      },
      { kind: 'button', label: 'Load game', off: !saved, press: () => shell.menu.show(loadScreen(shell, again)) },
      {
        kind: 'button',
        label: 'News',
        off: playing.news().length === 0,
        press: () => shell.menu.show(newsScreen(playing, again)),
      },
      { kind: 'button', label: 'Settings', press: () => shell.menu.show(settingsScreen(shell, again)) },
      // An island of the campaign can be begun again as it was on its first day.
      ...(playing.island > 0
        ? [
            {
              kind: 'button',
              label: 'Restart island',
              ask: 'Sure?',
              press: () => shell.begin({ kind: 'island', island: playing.island }),
            } satisfies MenuItem,
          ]
        : []),
      { kind: 'button', label: 'New game', press: () => shell.menu.show(newGameScreen(shell, again)) },
      { kind: 'button', label: 'Main menu', press: playing.leave },
    ],
  };
}

/**
 * The campaign: its islands in their row. Those that are won can be played again, the next is
 * open, and the rest wait. It says who has been kept, and can be begun all over.
 */
export function campaignScreen(shell: Shell, back: () => void): MenuScreen {
  const progress = shell.campaign.read();
  const { won, captains } = progress;
  const stripes = (count: number): string => plural(count, 'stripe', 'stripes');
  return {
    title: 'Campaign',
    about:
      won === 0
        ? 'Win an island to open the next.'
        : `${won} of ${ISLANDS.length} islands won · you have ${stripes(won)}`,
    back,
    backLabel: 'Back',
    items: [
      ...note(
        captains.length === 0
          ? ''
          : `Captains kept: ${captains.map((captain) => `${captain.name}, ${stripes(captain.stripes)}`).join(' · ')}`,
      ),
      ...ISLANDS.map((plan, index): MenuItem => {
        const island = index + 1;
        return {
          kind: 'button',
          label: island <= won ? `Island ${island} · won` : `Island ${island}`,
          detail: plan.about,
          main: island === Math.min(won + 1, ISLANDS.length),
          off: !isOpen(progress, island),
          press: () => shell.begin({ kind: 'island', island }),
        };
      }),
      ...(won > 0 || captains.length > 0
        ? [
            {
              kind: 'button',
              label: 'Start over',
              detail: 'forgets the islands won and the captains kept',
              quiet: true,
              ask: 'Forget it all?',
              press: () => {
                shell.campaign.forget();
                shell.menu.show(campaignScreen(shell, back));
              },
            } satisfies MenuItem,
          ]
        : []),
    ],
  };
}

/** A new game: which island, how many rivals, and whether it has weather. */
export function newGameScreen(shell: Shell, back: () => void): MenuScreen {
  const chosen = {
    island: String(randomIsland()),
    rivals: shell.settings().rivals,
    weather: shell.settings().weather,
  };
  const screen = (): MenuScreen => ({
    title: 'New game',
    back,
    backLabel: 'Back',
    items: [
      {
        kind: 'field',
        label: 'Island',
        value: chosen.island,
        change: (value) => {
          chosen.island = value;
        },
        beside: {
          label: 'Another',
          press: () => {
            chosen.island = String(randomIsland());
            shell.menu.show(screen());
          },
        },
      },
      {
        kind: 'choice',
        label: 'Rivals',
        options: Array.from({ length: MOST_RIVALS + 1 }, (_, count) => ({
          label: count === 0 ? 'None' : String(count),
          value: String(count),
        })),
        value: String(chosen.rivals),
        pick: (value) => {
          chosen.rivals = Number(value);
          shell.menu.show(screen());
        },
      },
      {
        kind: 'choice',
        label: 'Weather',
        options: [
          { label: 'On', value: 'on' },
          { label: 'Off', value: 'off' },
        ],
        value: chosen.weather ? 'on' : 'off',
        pick: (value) => {
          chosen.weather = value === 'on';
          shell.menu.show(screen());
        },
      },
      { kind: 'note', text: 'A number always gives the same island.' },
      {
        kind: 'button',
        label: 'Start',
        main: true,
        press: () => {
          // An empty field is a wish for any island.
          const seed = chosen.island === '' ? randomIsland() : Number(chosen.island) | 0;
          shell.set({ rivals: chosen.rivals, weather: chosen.weather });
          shell.begin({ kind: 'new', seed, rivals: chosen.rivals, weather: chosen.weather });
        },
      },
    ],
  });
  return screen();
}

function saveLine(about: SaveAbout): string {
  return `${capital(dateInWords(about.tick))} · ${rivalsInWords(about.rivals)} · saved ${when(about.savedAt)}`;
}

/** The saved games there are: one press begins a game, the button beside it deletes it. */
export function loadScreen(shell: Shell, back: () => void, said = ''): MenuScreen {
  const listed = shell.saves.list();
  return {
    title: 'Load game',
    back,
    backLabel: 'Back',
    items: [
      ...note(said),
      ...note(listed.length === 0 ? 'No saved games.' : ''),
      ...listed.map(
        (about): MenuItem => ({
          kind: 'button',
          label: `${SLOT_NAMES[about.slot]} · ${gameName(about)}`,
          detail: saveLine(about),
          press: () => shell.begin({ kind: 'load', slot: about.slot }),
          beside: {
            label: 'Delete',
            ask: 'Sure?',
            press: () => {
              shell.saves.remove(about.slot);
              shell.menu.show(loadScreen(shell, back));
            },
          },
        }),
      ),
    ],
  };
}

/** The slots the game in progress can be saved into. */
export function saveScreen(shell: Shell, playing: Playing, back: () => void, said = ''): MenuScreen {
  const listed = shell.saves.list();
  return {
    title: 'Save game',
    about: `${gameName(playing)} · ${dateInWords(playing.tick())}`,
    back,
    backLabel: 'Back',
    items: [
      ...note(said),
      ...SLOTS.map((slot): MenuItem => {
        const about = listed.find((other) => other.slot === slot);
        return {
          kind: 'button',
          label: about ? `${SLOT_NAMES[slot]} · ${gameName(about)}` : SLOT_NAMES[slot],
          detail: about ? saveLine(about) : 'empty',
          ask: about ? 'Save over it?' : undefined,
          press: () => {
            const kept = playing.save(slot);
            const told = kept ? `Saved in ${SLOT_NAMES[slot].toLowerCase()}.` : 'The device would not keep it.';
            shell.menu.show(saveScreen(shell, playing, back, told));
          },
        };
      }),
    ],
  };
}

const ON_OFF = [
  { label: 'On', value: 'on' },
  { label: 'Off', value: 'off' },
] as const;

/** What the player sets for himself. Every choice holds at once, and is kept on the device. */
export function settingsScreen(shell: Shell, back: () => void): MenuScreen {
  const settings = shell.settings();
  const again = (): void => shell.menu.show(settingsScreen(shell, back));
  const change = (next: Partial<Settings>): void => {
    shell.set(next);
    again();
  };
  return {
    title: 'Settings',
    back,
    backLabel: 'Back',
    items: [
      {
        kind: 'choice',
        label: 'Picture',
        options: [
          { label: 'Sharp', value: 'on' },
          { label: 'Fast', value: 'off' },
        ],
        value: settings.sharp ? 'on' : 'off',
        pick: (value) => change({ sharp: value === 'on' }),
      },
      {
        kind: 'choice',
        label: 'Rain and snow',
        options: [
          { label: 'Shown', value: 'on' },
          { label: 'Hidden', value: 'off' },
        ],
        value: settings.falling ? 'on' : 'off',
        pick: (value) => change({ falling: value === 'on' }),
      },
      {
        kind: 'choice',
        label: 'Edge scrolling',
        options: ON_OFF,
        value: settings.edge ? 'on' : 'off',
        pick: (value) => change({ edge: value === 'on' }),
      },
      {
        kind: 'choice',
        label: 'Frame rate',
        options: [
          { label: 'Shown', value: 'on' },
          { label: 'Hidden', value: 'off' },
        ],
        value: settings.fps ? 'on' : 'off',
        pick: (value) => change({ fps: value === 'on' }),
      },
    ],
  };
}

/** What each licence the models are under allows, in a word. */
const LICENCES: Record<Credit['licence'], string> = {
  CC0: 'CC0, free to use',
  'CC-BY': 'CC BY, used with credit',
};

/**
 * The models the game is drawn with that others made: what each is, who made it, under what
 * licence, and where it is from. A press opens the page it is from.
 */
export function creditsScreen(back: () => void): MenuScreen {
  return {
    title: 'Credits',
    about: 'Models made by others, from Poly Pizza',
    back,
    backLabel: 'Back',
    items: CREDITS.map(
      (credit): MenuItem => ({
        kind: 'button',
        plain: true,
        label: `${credit.title} by ${credit.author}`,
        detail: `${LICENCES[credit.licence]} · ${credit.source.replace(/^https?:\/\//, '')}`,
        press: () => window.open(credit.source, '_blank', 'noopener'),
      }),
    ),
  };
}

/** How many of the latest things told are listed. */
const NEWS_SHOWN = 30;

/** What the feed has told lately, the latest first. A press goes to where it happened. */
export function newsScreen(playing: Playing, back: () => void): MenuScreen {
  const told = playing.news().slice(-NEWS_SHOWN).reverse();
  return {
    title: 'News',
    back,
    backLabel: 'Back',
    items: told.map(
      (news): MenuItem => ({
        kind: 'button',
        plain: true,
        label: news.text,
        detail: capital(dateInWords(news.tick)),
        off: news.at === null,
        press: () => {
          if (news.at) playing.look(news.at);
        },
      }),
    ),
  };
}
