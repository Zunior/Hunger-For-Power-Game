/**
 * Where the game keeps things on the device between one visit and the next: saved games and
 * settings. It is the browser's own store, which the Android app has too.
 */
export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Every key the game writes begins with this, so nothing else on the same address is touched. */
export const KEY = 'hfp.';

/**
 * The device's store, or null where there is none to be had: a browser can be set to keep
 * nothing. The game is played all the same; it just cannot be saved.
 */
export function deviceStore(): Store | null {
  try {
    const store = window.localStorage;
    const probe = `${KEY}probe`;
    store.setItem(probe, '1');
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}
