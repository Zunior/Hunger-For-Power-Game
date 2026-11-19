import type { OrderKind } from './orders';
import type { Posture } from './posture';

/**
 * The only way anything outside the simulation changes the game. The player's input and the
 * rival leaders both produce commands; `step` applies them at the start of a tick. A command
 * for an army that does not exist is ignored.
 *
 * A command for the army its leader is with in person takes effect at once. One for any other
 * army of his is carried there by a messenger, who sets out from the leader's army in that
 * tick, and takes effect when he arrives: see `Messenger`.
 */
export type Command =
  | {
      /** Send an army to a tile by the quickest way on foot. It drops any order it was on. */
      type: 'move';
      /** Id of the army. */
      army: number;
      /**
       * Target tile. A tile nobody can stand on means the nearest ground beside it; the order is
       * dropped when there is none, or no way to walk there.
       */
      x: number;
      y: number;
    }
  | {
      /**
       * Send an army to a settlement to do something there. It marches to the settlement's
       * square and carries the order out on arrival, with the posture given here. An attack
       * begins sooner, in the fields or at the edge of the village, where its people come out
       * to meet the army, and lasts until it is decided or the army is ordered elsewhere.
       */
      type: 'order';
      army: number;
      order: OrderKind;
      /** Id of the settlement. */
      settlement: number;
      posture: Posture;
    }
  | {
      /**
       * Send an army after an enemy army, to attack it where it catches it. The posture says
       * how the attack is fought: without killing, until the enemy yields, or without mercy.
       */
      type: 'attack';
      army: number;
      /** Id of the army to attack. */
      target: number;
      posture: Posture;
    }
  | {
      /**
       * Change the posture an army remembers for its next order. An attack it has been ordered
       * to make, or is in the middle of, is fought at the new posture from the next tick.
       */
      type: 'posture';
      army: number;
      posture: Posture;
    };
