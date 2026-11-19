import { FIRST_RIVAL, PLAYER, RAIDERS, type Army } from '../sim/armies';

/**
 * Each leader's colour, used for banners, soldiers and the accents of the interface. Everything
 * of one leader's wears the same colour, however many armies he has: the player's is red, and
 * every rival has a colour of his own. Raiders, who follow no leader, are blue.
 */
const PLAYER_COLOUR = 0xb7352d;
const RAIDER_COLOUR = 0x2f5d9b;
const RIVAL_COLOURS = [0x8e44c9, 0xe3b81c, 0x1aa6a0] as const;
const UNKNOWN_OWNER = 0x777777;

/** What the rival leaders are called, the first rival first. */
const RIVAL_NAMES = ['Tolgar', 'Maelis', 'Harrow'] as const;

function rivalName(owner: number): string | null {
  return RIVAL_NAMES[owner - FIRST_RIVAL] ?? null;
}

function leaderColour(owner: number): number | null {
  if (owner === PLAYER) return PLAYER_COLOUR;
  if (owner === RAIDERS) return RAIDER_COLOUR;
  return RIVAL_COLOURS[owner - FIRST_RIVAL] ?? null;
}

export function ownerColour(owner: number): number {
  return leaderColour(owner) ?? UNKNOWN_OWNER;
}

/** The colour of the spirits of those who belong to no leader: the people of a free settlement. */
const FREE_SPIRIT = 0x3f6fc0;

/**
 * The colour the spirit of a dead fighter rises in, so that it can be told at a glance whose
 * man he was: his leader's colour, red for the player's own, and blue for those of no leader.
 */
export function spiritColour(owner: number): number {
  return leaderColour(owner) ?? FREE_SPIRIT;
}

/** The same colour written the way a style sheet wants it. */
export function ownerCss(owner: number): string {
  return `#${ownerColour(owner).toString(16).padStart(6, '0')}`;
}

/** A leader by name, as a label: "You", "Tolgar". */
export function leaderName(owner: number): string {
  if (owner === PLAYER) return 'You';
  if (owner === RAIDERS) return 'Raiders';
  return rivalName(owner) ?? 'Nobody';
}

/** A leader in the middle of a sentence: "has fallen to Tolgar", "held by you". */
export function leaderInWords(owner: number): string {
  if (owner === PLAYER) return 'you';
  if (owner === RAIDERS) return 'the raiders';
  return rivalName(owner) ?? 'nobody';
}

/**
 * Whether a leader's army is spoken of as many: "the raiders attack", but "Tolgar's army
 * attacks" and "your army attacks".
 */
export function isMany(owner: number): boolean {
  return owner !== PLAYER && rivalName(owner) === null;
}

/** What an army is called in the readout and on the wheel. */
export function armyName(owner: number): string {
  if (owner === PLAYER) return 'Your army';
  if (owner === RAIDERS) return 'Raiders';
  const rival = rivalName(owner);
  return rival ? `${rival}'s army` : 'Enemy army';
}

/** The same army in the middle of a sentence: "the raiders broke and ran". */
export function armyInWords(owner: number): string {
  if (owner === PLAYER) return 'your army';
  if (owner === RAIDERS) return 'the raiders';
  const rival = rivalName(owner);
  return rival ? `${rival}'s army` : 'the enemy';
}

/**
 * What one particular army is called on its name tag. An army of the player's that a captain
 * leads for him goes by the captain's name; a rival's goes by the rival's.
 */
export function armyTitle(army: Pick<Army, 'owner' | 'name'>): string {
  if (army.owner === PLAYER && army.name !== '') return army.name;
  return rivalName(army.owner) ?? armyName(army.owner);
}

/** One particular army in the middle of a sentence: "your army", "Aldric's army", "the raiders". */
export function armyCalled(army: Pick<Army, 'owner' | 'name'>): string {
  return army.owner === PLAYER && army.name !== '' ? `${army.name}'s army` : armyInWords(army.owner);
}
