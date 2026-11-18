import { orderMove, updateArmies, updateArmiesDaily, updateBands, type Army } from './armies';
import { TICKS_PER_DAY } from './calendar';
import type { Command } from './commands';
import { restSettlementsDaily, updateBattles } from './battles';
import { leadArmy, sendMessenger, updateMessengers } from './messengers';
import { giveAttack, giveOrder, isOrderKind, updateOrders } from './orders';
import { isPosture } from './posture';
import { updateLeadersDaily, updatePower } from './power';
import { addReport } from './reports';
import { rivalCommands } from './rivals';
import { updateFlock, updateFlockDaily } from './sheep';
import type { GameState } from './state';
import { updateSettlementsDaily, updateVillagers } from './villagers';
import { updateWeather } from './weather';

/**
 * Advances the game by one tick. Mutates the state in place. `commands` are the player's;
 * the rival leaders add their own, and both are applied alike.
 */
export function step(state: GameState, commands: readonly Command[]): void {
  for (const command of commands) applyCommand(state, command);
  for (const command of rivalCommands(state)) applyCommand(state, command);
  updateWeather(state);
  updateArmies(state);
  updateBands(state);
  updateMessengers(state, (army, command) => obey(state, army, command));
  updateOrders(state);
  updateBattles(state);
  updateFlock(state);
  updateVillagers(state);
  state.tick += 1;
  if (state.tick % TICKS_PER_DAY === 0) {
    updateSettlementsDaily(state);
    updateArmiesDaily(state);
    updateFlockDaily(state);
    restSettlementsDaily(state);
    updateLeadersDaily(state);
  }
  updatePower(state);
}

/** Whether a command says something an army could be told at all. */
function makesSense(command: Command): boolean {
  switch (command.type) {
    case 'move':
      return true;
    case 'order':
      return isOrderKind(command.order) && isPosture(command.posture);
    case 'attack':
    case 'posture':
      return isPosture(command.posture);
  }
}

/**
 * A command for the army its leader is with is obeyed at once. For any other army of his it is
 * given to a messenger, who sets out from the leader's army and has to get there first.
 */
function applyCommand(state: GameState, command: Command): void {
  const army = state.armies.find((candidate) => candidate.id === command.army);
  // Soldiers who were left behind at the water have no captain to take an order.
  if (!army || army.follows >= 0 || !makesSense(command)) return;
  // A leader who has no army of his own any more has nowhere to send from: his word arrives.
  const from = army.lead ? null : leadArmy(state, army.owner);
  if (from) sendMessenger(state, from, army, command);
  else obey(state, army, command);
}

/** An army does what a command tells it. */
function obey(state: GameState, army: Army, command: Command): void {
  switch (command.type) {
    case 'move':
      // Being sent somewhere else is the end of whatever the army was on its way to do.
      army.order = null;
      if (!orderMove(state, army, command.x, command.y)) addReport(state, 'noWay', army.id, -1);
      break;
    case 'order':
      giveOrder(state, army, command.order, command.settlement, command.posture);
      break;
    case 'attack':
      giveAttack(state, army, command.target, command.posture);
      break;
    case 'posture':
      army.posture = command.posture;
      // An attack already ordered, or already being fought, is fought this way from now on.
      if (army.order?.kind === 'attack') army.order.posture = command.posture;
      break;
  }
}
