/**
 * What can be made in a settlement, one kind to a settlement. Bows and swords are a soldier's
 * weapon, and he has one or the other; a boat is apart from that; the cannon is the captain's.
 */
export const ITEMS = ['bows', 'swords', 'boats', 'cannon'] as const;
export type Item = (typeof ITEMS)[number];

export function isItem(value: unknown): value is Item {
  return (ITEMS as readonly unknown[]).includes(value);
}

/** What an army carries besides its food. */
export interface Kit {
  /** Soldiers who carry a bow, and soldiers who carry a sword. Nobody carries both. */
  bows: number;
  swords: number;
  /** Soldiers who have a boat, whatever else they carry. */
  boats: number;
  /** What the captain has. He is served before his soldiers, and never carries a bow. */
  sword: boolean;
  boat: boolean;
  cannon: boolean;
}

export function emptyKit(): Kit {
  return { bows: 0, swords: 0, boats: 0, sword: false, boat: false, cannon: false };
}

/** Whoever carries a kit: an army, as far as its items go. */
export interface Carrier {
  soldiers: number;
  kit: Kit;
}

/**
 * How many more of an item a captain and his soldiers could take. A soldier takes a bow or a
 * sword only while he has neither; everyone takes a boat; the cannon is one of a kind.
 */
export function wanted(carrier: Carrier, item: Item): number {
  const { kit, soldiers } = carrier;
  const unarmed = Math.max(0, soldiers - kit.bows - kit.swords);
  switch (item) {
    case 'bows':
      return unarmed;
    case 'swords':
      return (kit.sword ? 0 : 1) + unarmed;
    case 'boats':
      return (kit.boat ? 0 : 1) + Math.max(0, soldiers - kit.boats);
    case 'cannon':
      return kit.cannon ? 0 : 1;
  }
}

/**
 * Hands out one item that has just been made: to the captain if he can have it and has none,
 * and otherwise to a soldier. Returns false when there is nobody to take it.
 */
export function issue(carrier: Carrier, item: Item): boolean {
  if (wanted(carrier, item) === 0) return false;
  const { kit } = carrier;
  switch (item) {
    case 'bows':
      kit.bows += 1;
      break;
    case 'swords':
      if (kit.sword) kit.swords += 1;
      else kit.sword = true;
      break;
    case 'boats':
      if (kit.boat) kit.boats += 1;
      else kit.boat = true;
      break;
    case 'cannon':
      kit.cannon = true;
      break;
  }
  return true;
}

/**
 * A repeatable draw of one out of `among`: which soldier of so many something happens to. It
 * depends on nothing but the numbers given, so that a fight foretold and the fight itself lose
 * the same men.
 */
export function lot(among: number, salt: number): number {
  let h = Math.imul(among + 0x9e37, 0x85ebca6b) ^ Math.imul(salt + 0x7f4a, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) % among;
}

/**
 * Takes soldiers out of an army with whatever they carried: the dead, deserters, those who stay
 * behind. Who goes is drawn among all of them, so armed and unarmed go in proportion.
 */
export function dismiss(carrier: Carrier, count: number): void {
  const { kit } = carrier;
  for (let n = 0; n < count && carrier.soldiers > 0; n++) {
    const among = carrier.soldiers;
    const who = lot(among, 1);
    if (who < kit.bows) kit.bows -= 1;
    else if (who < kit.bows + kit.swords) kit.swords -= 1;
    // Whether he had a boat is another draw: boats go with any weapon or none.
    if (lot(among, 2) < kit.boats) kit.boats -= 1;
    carrier.soldiers -= 1;
  }
}

/** Loses the boats of soldiers who were killed, when there were `before` soldiers and are `after` now. */
export function sinkBoats(kit: Kit, before: number, after: number): void {
  for (let among = before; among > after && among > 0; among--) {
    if (lot(among, 2) < kit.boats) kit.boats -= 1;
  }
  kit.boats = Math.min(kit.boats, Math.max(0, after));
}
