import type { GameState } from './state';

/**
 * Something that happened in the game and is worth telling the player: the result of an order,
 * a fight, a revolt, deserters. The rules write reports; the interface reads them and words them.
 */
export type ReportKind =
  /** An army took `amount` food from a settlement and stripped `fields` of its fields. */
  | 'gathered'
  /** An army left `amount` food in a settlement's store. */
  | 'supplied'
  /** `amount` villagers joined an army. */
  | 'recruited'
  /** `amount` soldiers stayed behind to hold a settlement. */
  | 'garrisoned'
  /** `amount` soldiers of a garrison rejoined an army. */
  | 'recalled'
  /** A settlement that is hostile and not the army's own handed over nothing. */
  | 'refused'
  /** A settlement held by another leader handed over nothing: its store is his. */
  | 'held'
  /** The order can only be carried out in a settlement of the army's owner. */
  | 'notYours'
  /** There is no way on foot to where the army was sent. */
  | 'noWay'
  /** `amount` soldiers of a garrison slipped away from a hostile settlement. */
  | 'deserted'
  /**
   * A settlement threw off its owner and is independent again. Nothing does that any longer:
   * the kind is kept for what is told of it in games saved before.
   */
  | 'revolt'
  /** An army fell on a settlement or on another army; `amount` stand against it. */
  | 'attacked'
  /** An army took a settlement that `amount` had stood up to defend; 0 where it walked in. */
  | 'captured'
  /** An attacking army broke and fled. */
  | 'repulsed'
  /** An army that was attacked laid down its arms; `amount` of its soldiers joined the victor. */
  | 'surrendered'
  /** An army that was attacked was wiped out. */
  | 'destroyed'
  /** An attacking army gave up the fight before it was decided. */
  | 'brokeOff'
  /** An army was ordered to attack but has no soldiers, or no heart for it. */
  | 'unwilling'
  /** An army was ordered to attack a settlement of its own leader. */
  | 'ownAlready'
  /** Somebody of a settlement that was taken came forward as a captain: he leads army `army`. */
  | 'captain'
  /**
   * The captain of an army that was wiped out, or laid down its arms, got away to a settlement
   * of his leader's, alone: `army` is the army he has still to raise.
   */
  | 'escaped'
  /** The captain of such an army did not get away: `name` is who he was, and `owner` whose man. */
  | 'fell'
  /** A messenger set out with an order for army `army`; he should take about `amount` ticks. */
  | 'dispatched'
  /** A messenger reached army `army` with its order, `amount` ticks after he set out. */
  | 'delivered'
  /** A messenger for army `army` found no way to it, and the order is lost. */
  | 'undelivered'
  /** An army has made `amount` items in a settlement, and everyone who can carry one has one. */
  | 'produced'
  /** An army was ordered to produce in a settlement where nothing is made. */
  | 'nothingMade'
  /**
   * An army can make nothing more in a settlement, after `amount` items: the mine is worked
   * out, or no wood is left within reach.
   */
  | 'spent'
  /** An army put out on the water and left `amount` soldiers without boats on the shore. */
  | 'leftBehind'
  /** `amount` soldiers who had been left behind are with their army again. */
  | 'rejoined'
  /** An army came upon a sheep and killed it: `amount` food. */
  | 'sheep'
  /** Leader `owner` is out of the game: he has no army left and no settlement. */
  | 'beaten'
  /**
   * A leader who had lost every army has come forward again in a settlement of his, alone:
   * `army` is the army he has still to raise.
   */
  | 'returned'
  /** The weather has turned: `amount` is the sky it has turned to. */
  | 'weather';

/** The two sides of a fight, as a report tells of them. */
export interface Fight {
  /** The leader whose army attacked, and the leader of those it attacked; -1 for nobody. */
  by: number;
  against: number;
  /** How many of the attackers had been killed by then, and how many of those attacked. */
  lost: number;
  fallen: number;
  /** For a settlement that was taken: how many of its people fled the fight. Not there where none did. */
  fled?: number;
}

export interface Report extends Fight {
  /** Reports are numbered in the order they happen, from 0. */
  id: number;
  tick: number;
  kind: ReportKind;
  /** Id of the army concerned, or -1 when there is none. In a fight it is the attacker. */
  army: number;
  /** Id of the settlement concerned, or -1 when there is none. */
  settlement: number;
  /**
   * The leader whose business it is: whose army it was, or, with no army, whose settlement,
   * as things stood when it happened. -1 for nobody's.
   */
  owner: number;
  /** Food or people, depending on the kind. */
  amount: number;
  /** Fields stripped, for a gathering; otherwise 0. */
  fields: number;
  /** For a captain who did not get away: his name. Nobody else is named in a report. */
  name?: string;
}

/** Only the latest reports are kept; older ones have long been read. */
const KEPT = 40;
/** What a report that is not about a fight says of one. */
const NO_FIGHT: Fight = { by: -1, against: -1, lost: 0, fallen: 0 };

export function addReport(
  state: GameState,
  kind: ReportKind,
  army: number,
  settlement: number,
  amount = 0,
  fields = 0,
  fight: Fight = NO_FIGHT,
  owner?: number,
  name?: string,
): void {
  const band = army >= 0 ? state.armies.find((candidate) => candidate.id === army) : undefined;
  state.reports.push({
    ...(name === undefined ? {} : { name }),
    id: state.nextReportId,
    tick: state.tick,
    kind,
    army,
    settlement,
    owner: owner ?? band?.owner ?? state.settlements[settlement]?.owner ?? -1,
    amount,
    fields,
    by: fight.by,
    against: fight.against,
    lost: fight.lost,
    fallen: fight.fallen,
    ...(fight.fled ? { fled: fight.fled } : {}),
  });
  state.nextReportId += 1;
  if (state.reports.length > KEPT) state.reports.shift();
}
