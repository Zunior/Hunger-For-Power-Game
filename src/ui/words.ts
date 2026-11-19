import { TICKS_PER_DAY, dayOfSeason, seasonOf, yearOf } from '../sim/calendar';
import type { Kit } from '../sim/kit';

/** A moment of the game as a date: "autumn day 8, year 1". */
export function dateInWords(tick: number): string {
  return `${seasonOf(tick)} day ${dayOfSeason(tick) + 1}, year ${yearOf(tick) + 1}`;
}

/** A number with the word for what it counts: "1 soldier", "3 soldiers". */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** A few things named in a sentence: "Bram", "Bram and Edda", "Bram, Edda and Ilse". */
export function listInWords(names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function capital(text: string): string {
  return text.length === 0 ? text : text[0]!.toUpperCase() + text.slice(1);
}

/**
 * What an army carries, in a few words: "8 bows · 5 swords · 13 boats · cannon". The captain's
 * own sword and boat are counted with his soldiers'. Empty for an army that has nothing.
 */
export function kitInWords(kit: Kit): string {
  const swords = kit.swords + (kit.sword ? 1 : 0);
  const boats = kit.boats + (kit.boat ? 1 : 0);
  return [
    ...(kit.bows > 0 ? [plural(kit.bows, 'bow', 'bows')] : []),
    ...(swords > 0 ? [plural(swords, 'sword', 'swords')] : []),
    ...(boats > 0 ? [plural(boats, 'boat', 'boats')] : []),
    ...(kit.cannon ? ['cannon'] : []),
  ].join(' · ');
}

/** A stretch of game time in words, to the hour or the day: "about 5 hours". */
export function spanInWords(ticks: number): string {
  const hours = (ticks * 24) / TICKS_PER_DAY;
  if (hours < 0.75) return 'under an hour';
  if (hours < 1.5) return 'about an hour';
  if (hours < 36) return `about ${Math.round(hours)} hours`;
  return `about ${Math.round(hours / 24)} days`;
}
