import { createCampaign } from './storage/campaign';
import { createSaves } from './storage/saves';
import { readSettings, writeSettings, type Settings } from './storage/settings';
import { deviceStore } from './storage/store';
import { createMenu } from './ui/menu';

/**
 * What stands around a game and outlasts none: the saved games, how far the campaign has got,
 * the settings, the menus and the veil. There is one of each to a page, shared by the main
 * menu and by the game it begins.
 */

const store = deviceStore();

export const saves = createSaves(store);
export const campaign = createCampaign(store);
export const menu = createMenu(document.querySelector<HTMLElement>('#menu')!);

let current = readSettings(store);
const watchers: ((settings: Settings) => void)[] = [];

export const settings = {
  now: (): Settings => current,
  /** Changes some of the settings. They hold at once, and are kept on the device. */
  change(change: Partial<Settings>): void {
    current = { ...current, ...change };
    writeSettings(store, current);
    for (const watcher of watchers) watcher(current);
  },
  /** Asks to be told whenever a setting changes. */
  watch(watcher: (settings: Settings) => void): void {
    watchers.push(watcher);
  },
};

const veil = document.querySelector<HTMLElement>('#veil')!;

/** The veil covers the window while an island is made ready, which takes a moment. */
export function showVeil(): void {
  veil.hidden = false;
}

export function liftVeil(): void {
  veil.hidden = true;
}

/** The first picture of a game is drawn: the veil can go, and the menus have an island behind them. */
export function showGame(): void {
  document.body.classList.remove('is-bare');
  liftVeil();
}
