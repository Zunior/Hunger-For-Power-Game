import { createInput } from './input/input';
import { createLoop } from './loop';
import type { Bearing, CaptainLook } from './render/captains';
import { armyInWords, armyName, armyTitle, leaderName, ownerColour, ownerCss } from './render/owners';
import { createView, type TileRef } from './render/view';
import { campaign, menu, saves, settings, showGame } from './shell';
import { PLAYER, armyTile, carryLimit, isMarching, type Army } from './sim/armies';
import { attackOf, isFighting, siegeOf } from './sim/battles';
import { TICKS_PER_DAY, TICKS_PER_SECOND, dayOf } from './sim/calendar';
import { ISLANDS, isOpen, survivors } from './sim/campaign';
import { CAPTAIN_FROM } from './sim/captains';
import type { Command } from './sim/commands';
import { isMined } from './sim/crafts';
import { moodOf } from './sim/loyalty';
import { messengerFor } from './sim/messengers';
import { isOrderKind, type OrderKind } from './sim/orders';
import { POSTURE_NAMES, isPosture, type Posture } from './sim/posture';
import { WIN_SHARE, powerOf } from './sim/power';
import { leaderCommands } from './sim/rivals';
import { JOB_NAMES, NOBODY, SiteKind, countFields, sizeName, type Settlement } from './sim/settlements';
import { step } from './sim/step';
import { countJobs } from './sim/villagers';
import { PACE, SKY_NAMES, Sky } from './sim/weather';
import { POINTS_PER_TILE, SEA_LEVEL, TERRAIN_NAMES, terrainAt, tileLevel } from './sim/world/world';
import { leaveFor, takeOpening, type Start } from './start';
import { AUTOSAVE, type Slot } from './storage/saves';
import type { Settings } from './storage/settings';
import { createArrow } from './ui/arrow';
import { ARROWHEAD_ROOM, createArrowhead } from './ui/arrowhead';
import { createBar } from './ui/bar';
import { createBattlePanel } from './ui/battlePanel';
import { createEnding } from './ui/ending';
import { createFeed, noticeOf } from './ui/feed';
import { createLabels, type LabelItem } from './ui/labels';
import { createMinimap } from './ui/minimap';
import { ATTACK, MOVE, attackMenu, battleMenu, craftOf, orderMenu, standingOf } from './ui/orderMenu';
import { createMeter, type PowerPart } from './ui/power';
import { makeReadoutPressable } from './ui/readout';
import { createRoster, type RosterEntry } from './ui/roster';
import { newGameScreen, pauseScreen, type News, type Playing, type Shell } from './ui/screens';
import { createWheel } from './ui/wheel';
import { capital, dateInWords, kitInWords, listInWords, plural } from './ui/words';

/**
 * The game as it is played. Importing this module begins play of the game that was made ready
 * for it: a page plays one game from its opening on, and another is begun on a fresh page.
 */

const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
const status = document.querySelector<HTMLElement>('#status')!;
const labels = createLabels(document.querySelector<HTMLElement>('#labels')!);
const arrowhead = createArrowhead(document.querySelector<HTMLElement>('#labels')!);
/** Drops for a moment on the spot an army was just sent to, its point on the ground there. */
const arrow = createArrow(document.querySelector<HTMLElement>('#labels')!, (x, y) => view.project(x, y, 0));
const feed = createFeed(document.querySelector<HTMLElement>('#feed')!, (at) => lookAt(at));
const wheel = createWheel(document.querySelector<HTMLElement>('#wheel')!);
const battlePanel = createBattlePanel(document.querySelector<HTMLElement>('#battle')!, (index) => {
  if (isPosture(index)) fightOn(index);
});
const bar = createBar(document.querySelector<HTMLElement>('#bar')!, {
  menu: () => openMenu(),
  pause: () => togglePause(),
  faster: () => nextSpeed(),
});
/**
 * The name plates of the captains, at the left edge of the window under the bar, over the
 * readout. When they come to take another width, the picture is fitted anew, for the captains
 * at the map keep right of them.
 */
const plates = document.querySelector<HTMLElement>('#captains')!;
const roster = createRoster(plates, (id) => pickCaptain(id), status, () => view.resize());
const meter = createMeter(bar.strip);
const ending = createEnding(document.querySelector<HTMLElement>('#ending')!);
/** How many pictures are drawn each second, for whoever has asked to see it. */
const rate = document.querySelector<HTMLElement>('#rate')!;

const opening = takeOpening();
const state = opening.state;
const seed = state.seed;
/** The computer leads the player's armies too: for watching a game play itself. */
const watching = opening.watching;

/** Commands waiting for the next tick. */
const pending: Command[] = [];
/** The tile last looked at, shown in the readout and marked on the ground. An order does not change it. */
let selected: TileRef | null = null;
/** The army of the player's that takes his orders when he has picked no other: his own, or failing that a captain's. */
function firstArmy(): number | null {
  const own = state.armies.filter((army) => army.owner === PLAYER && army.follows < 0);
  return (own.find((army) => army.lead) ?? own[0])?.id ?? null;
}

/** An army of the player's that takes orders, by its number; null where there is none such. */
function ownArmy(id: number | null): number | null {
  return state.armies.some((army) => army.id === id && army.owner === PLAYER && army.follows < 0) ? id : null;
}

/** The army that receives the player's orders: in a saved game, the one that did when it was saved. */
let commanded: number | null = ownArmy(opening.view?.commanded ?? null) ?? firstArmy();
/**
 * The posture last chosen on the wheel for each army. The game remembers it too, but only
 * learns of a change at its next tick, which is never while it is paused.
 */
const postures = new Map<number, Posture>();
/** Brings an open wheel's numbers up to date; the game goes on while the player decides. */
let refreshWheel: (() => void) | null = null;
/** Reports up to this number have been shown in the feed. Those from skipped days are not news. */
let heard = state.nextReportId;
let fps = 0;

/**
 * How far from the ground the game opens, looking at the player's army, and how close the view
 * comes in on an army when its captain is pressed (since 2026-12-12, when the board came to be
 * drawn half as wide again and the eye a quarter nearer to it, 33, so that it holds about as much
 * of the map as before; before, 45).
 */
const OPENING_DISTANCE = 33;
/** A click this many tiles from an army still counts as a click on it. */
const ARMY_REACH = 1;
/** How close to a settlement's centre a tile must be to count as part of it in the readout. */
const SETTLEMENT_REACH = 4;
/** An order for a tile this close to a settlement's centre is an order about the settlement. */
const ORDER_REACH = 3;

/** What an army on its way to a settlement is going there to do. */
const ERRANDS: Record<OrderKind, string> = {
  gather: 'gather food',
  supply: 'leave food',
  recruit: 'recruit',
  garrison: 'leave a garrison',
  recall: 'call back the garrison',
  attack: 'attack',
  produce: 'make things',
};

/**
 * How far under the bar the captains' crowns keep, in CSS pixels (since 2026-12-12, at the
 * player's word, when their name plates went to the left edge of the window; before, 54 more,
 * for the plates over their heads).
 */
const UNDER_BAR = 6;
/** How far right of their name plates the captains keep, in CSS pixels. */
const BESIDE_PLATES = 8;
const view = createView(canvas, state, () => ({
  bar: bar.bottom(),
  plates: bar.bottom() + UNDER_BAR,
  side: plates.getBoundingClientRect().right + BESIDE_PLATES,
}));
const minimap = createMinimap(
  document.querySelector<HTMLElement>('#minimap')!,
  state.world.size,
  (x, y) => view.glideTo(x, y),
  () => view.pose(),
);
/** How many days pass between one time the game keeps itself and the next. */
const AUTOSAVE_DAYS = 5;
const loop = createLoop(1000 / TICKS_PER_SECOND, () => {
  view.capture(state);
  step(state, watching ? [...pending, ...leaderCommands(state, PLAYER)] : pending);
  pending.length = 0;
  // The game keeps itself every few days, so that little is lost whatever becomes of the page.
  if (state.tick % (AUTOSAVE_DAYS * TICKS_PER_DAY) === 0) autosave();
});
/** How fast the game runs when nothing holds it: 1, 2 or 4. */
let playSpeed = 1;
/** The player has paused the game. A game that was saved opens paused, to be looked at first. */
let paused = opening.loaded;

/** Sets the game going or holds it: it stands while paused, under a menu and under the screen at its end. */
function setPace(): void {
  loop.speed = paused || menu.isOpen || ending.isOpen ? 0 : playSpeed;
  showBar();
  showStatus();
}

function commandedArmy(): Army | null {
  return state.armies.find((army) => army.id === commanded) ?? null;
}

/** The player's army standing on or right beside a tile, if there is one. */
function ownArmyAt(tile: TileRef): Army | null {
  for (const army of state.armies) {
    // Soldiers who were left behind at the water have no captain to take an order.
    if (army.owner !== PLAYER || army.follows >= 0) continue;
    const at = armyTile(state.world, army);
    const x = at % state.world.size;
    const y = Math.floor(at / state.world.size);
    if (Math.max(Math.abs(x - tile.x), Math.abs(y - tile.y)) <= ARMY_REACH) return army;
  }
  return null;
}

/** An army that is not the player's, standing on or right beside a tile, if there is one. */
function foeAt(tile: TileRef): Army | null {
  for (const army of state.armies) {
    if (army.owner === PLAYER) continue;
    const at = armyTile(state.world, army);
    const x = at % state.world.size;
    const y = Math.floor(at / state.world.size);
    if (Math.max(Math.abs(x - tile.x), Math.abs(y - tile.y)) <= ARMY_REACH) return army;
  }
  return null;
}

/** The settlement whose centre is nearest to a tile, if any is within `reach` tiles of it. */
function settlementAt(tile: TileRef, reach: number): Settlement | null {
  let nearest: Settlement | null = null;
  let nearestDistance = reach + 1;
  for (const settlement of state.settlements) {
    const distance = Math.max(Math.abs(settlement.x - tile.x), Math.abs(settlement.y - tile.y));
    if (distance < nearestDistance) {
      nearest = settlement;
      nearestDistance = distance;
    }
  }
  return nearest;
}

/** A spot of the map, in tiles from its corner, fractions and all: where the player pointed. */
interface Spot {
  x: number;
  y: number;
}

/** Sends an army to the tile a spot is on, and shows on the spot itself that it was sent. */
function march(army: Army, spot: Spot): void {
  pending.push({ type: 'move', army: army.id, x: Math.floor(spot.x), y: Math.floor(spot.y) });
  arrow.drop(spot.x, spot.y);
}

/** What the battle panel last showed, so that it is worked out again only when something changed. */
let battleShown = '';

/**
 * Shows the battle panel while the army the player commands is attacking: the ways it can
 * fight on. How the fight is going the panel does not say; that is seen on the field.
 */
function showBattle(): void {
  const army = commandedArmy();
  const battle = army ? attackOf(state, army.id) : null;
  if (!army || !battle) {
    battlePanel.show(null);
    battleShown = '';
    return;
  }
  // His own army fights as the player says from the moment he says it. A captain fights as
  // the last messenger told him, whatever is on its way to him now.
  const posture = army.lead ? (postures.get(army.id) ?? army.posture) : battle.posture;
  const coming = army.lead ? null : comingPosture(army, posture);
  const now = `${battle.id}/${army.id}/${posture}/${coming}`;
  if (now === battleShown) return;
  battleShown = now;
  battlePanel.show(battleMenu(state, army, battle, posture, coming));
}

/**
 * The way of fighting that is on its way to a captain and differs from how he fights now: the
 * last the player chose, whether the messenger has set out already or only will at the next tick.
 */
function comingPosture(army: Army, now: Posture): Posture | null {
  const queued = pending.filter((command) => command.type === 'posture' && command.army === army.id).at(-1);
  const carried = queued ?? messengerFor(state, army.id)?.command;
  return carried && carried.type === 'posture' && carried.posture !== now ? carried.posture : null;
}

/** The player has picked another way for the army to fight on in the attack it is making. */
function fightOn(posture: Posture): void {
  const army = commandedArmy();
  if (!army) return;
  postures.set(army.id, posture);
  pending.push({ type: 'posture', army: army.id, posture });
  showBattle();
  showStatus();
}

/**
 * The player has pressed one of his captains, or his name plate: that army takes his orders
 * now, and the view comes in on it, from the whole table down to the army itself.
 */
function pickCaptain(id: number): void {
  const army = state.armies.find((candidate) => candidate.id === id && candidate.owner === PLAYER);
  if (!army) return;
  commanded = army.id;
  selected = null;
  const spot = view.armySpot(army.id);
  view.glideTo(
    spot?.x ?? army.x / POINTS_PER_TILE + 0.5,
    spot?.y ?? army.y / POINTS_PER_TILE + 0.5,
    OPENING_DISTANCE,
  );
  showStatus();
}

/** How a captain holds himself, by what his army is about. */
function bearingOf(army: Army): Bearing {
  if (isFighting(state, army.id)) return 'fighting';
  if (army.food === 0) return 'hungry';
  return isMarching(army) ? 'marching' : 'standing';
}

/**
 * Brings the name plates of the captains up to date, and returns how each captain is to be
 * drawn standing at the map: the player himself first, then his captains as they came.
 */
function showRoster(): CaptainLook[] {
  const own = state.armies.filter((army) => army.owner === PLAYER && army.follows < 0);
  roster.update(
    own.map((army): RosterEntry => {
      const days = Math.floor(army.food / (army.soldiers + 1));
      return {
        id: army.id,
        name: army.lead ? 'You' : army.name,
        stripes: army.stripes,
        has: `${plural(army.soldiers, 'soldier', 'soldiers')} · ${bearingOf(army)}`,
        about: messengerFor(state, army.id) ? 'order on its way' : `food ${days} d · morale ${army.morale}`,
        kit: kitInWords(army.kit),
        picked: army.id === commanded,
        fighting: isFighting(state, army.id),
      };
    }),
  );
  return own.map((army): CaptainLook => ({
    id: army.id,
    colour: ownerColour(army.owner),
    lead: army.lead,
    stripes: army.stripes,
    bearing: bearingOf(army),
    waiting: messengerFor(state, army.id) !== null,
    picked: army.id === commanded,
    steel: army.kit.sword,
    army: view.armySpot(army.id) ?? { x: army.x / POINTS_PER_TILE + 0.5, y: army.y / POINTS_PER_TILE + 0.5 },
  }));
}

/**
 * Opens the command wheel for a settlement: a plain march to the spot that was pointed at, and
 * whatever the army can do in the settlement, at the posture set in the middle of the wheel.
 */
function openWheel(x: number, y: number, army: Army, settlement: Settlement, spot: Spot): void {
  let posture = postures.get(army.id) ?? army.posture;
  const content = () => orderMenu(state, army, settlement, posture);
  refreshWheel = () => wheel.show(content());
  wheel.open(x, y, content(), {
    choose(id) {
      if (id === MOVE) {
        march(army, spot);
      } else if (isOrderKind(id)) {
        pending.push({ type: 'order', army: army.id, order: id, settlement: settlement.id, posture });
        // It is the settlement the army goes to, wherever about it the wheel was opened.
        arrow.drop(settlement.x + 0.5, settlement.y + 0.5);
      }
    },
    centre() {
      posture = ((posture + 1) % 3) as Posture;
      postures.set(army.id, posture);
      // A captain is told the posture with the order itself: a messenger for every press of
      // the switch would be a crowd on the road.
      if (army.lead) pending.push({ type: 'posture', army: army.id, posture });
      wheel.show(content());
    },
  });
}

/**
 * Opens the command wheel for an enemy army: a plain march to the spot that was pointed at, or
 * an attack, pressed as hard and carried as far as the posture in the middle of the wheel says.
 */
function openAttack(x: number, y: number, army: Army, foe: Army, spot: Spot): void {
  let posture = postures.get(army.id) ?? army.posture;
  // The enemy may be gone by the time the wheel is looked at again.
  const content = () => (state.armies.includes(foe) ? attackMenu(state, army, foe, posture) : null);
  const first = content();
  if (!first) return;
  refreshWheel = () => {
    const next = content();
    if (next) wheel.show(next);
    else wheel.close();
  };
  wheel.open(x, y, first, {
    choose(id) {
      if (id === MOVE) {
        march(army, spot);
      } else if (id === ATTACK) {
        pending.push({ type: 'attack', army: army.id, target: foe.id, posture });
        // It is the enemy the army goes after, and he may have moved on while the wheel was open.
        const at = view.armySpot(foe.id) ?? spot;
        arrow.drop(at.x, at.y);
      }
    },
    centre() {
      posture = ((posture + 1) % 3) as Posture;
      postures.set(army.id, posture);
      if (army.lead) pending.push({ type: 'posture', army: army.id, posture });
      refreshWheel?.();
    },
  });
}

const input = createInput(canvas, {
  pan: (dx, dy) => view.camera.pan(dx, dy),
  rotate: (radians) => view.camera.rotate(radians),
  zoom: (factor) => view.camera.zoom(factor),
  tap(x, y) {
    // A captain standing at the map is pressed like his name plate.
    const captain = view.captainAt(x, y);
    if (captain !== null) {
      pickCaptain(captain);
      return;
    }
    const tile = view.pick(x, y);
    const army = tile ? ownArmyAt(tile) : null;
    if (army) {
      // A click on an army picks it as the one to command; it is not a look at the ground.
      commanded = army.id;
      selected = null;
    } else {
      // The readout tells what was clicked; nothing is drawn on the ground for it.
      selected = tile;
    }
    showStatus();
  },
  context(x, y) {
    const spot = view.spot(x, y);
    const army = commandedArmy();
    if (!spot || !army) return;
    const tile = { x: Math.floor(spot.x), y: Math.floor(spot.y) };
    const foe = foeAt(tile);
    const settlement = settlementAt(tile, ORDER_REACH);
    // Open country offers nothing but a march, so there the army simply sets off.
    if (foe) openAttack(x, y, army, foe, spot);
    else if (settlement) openWheel(x, y, army, settlement, spot);
    else march(army, spot);
  },
  togglePause: () => togglePause(),
  speed(multiplier) {
    playSpeed = multiplier;
    // A speed key also sets a paused game going, but not under the screen at its end.
    if (!ending.isOpen) paused = false;
    setPace();
  },
  // A menu over the game has the keys to itself.
  blocked: () => menu.isOpen,
  key(code) {
    if (ending.isOpen) return false;
    // The wheel has the first say; the battle panel's keys work while the wheel is put away.
    if (wheel.key(code) || (!wheel.isOpen && battlePanel.key(code))) return true;
    if (code !== 'Escape') return false;
    openMenu();
    return true;
  },
});

/** Pauses the game, or sets it going again. */
function togglePause(): void {
  // The screen at the end of a game holds the game until the player has chosen.
  if (ending.isOpen || menu.isOpen) return;
  paused = !paused;
  setPace();
}

/** The next speed: 1, then 2, then 4, then 1 again. A paused game stays paused. */
function nextSpeed(): void {
  playSpeed = playSpeed >= 4 ? 1 : playSpeed * 2;
  setPace();
}

function describeSettlement(settlement: Settlement): string[] {
  const siege = siegeOf(state, settlement.id);
  // People the player does not lead cannot be counted while they fight: how it goes for
  // them is seen on the field, in who falls.
  if (siege && settlement.owner !== PLAYER) {
    return [`${settlement.name} · ${standingOf(settlement)} · under attack`];
  }
  const jobs = countJobs(state, settlement);
  const mouths = settlement.population + settlement.garrison;
  const days = mouths > 0 ? Math.floor(settlement.food / mouths) : 0;
  const fields = countFields(settlement, state.tick);
  const working = [SiteKind.Farm, SiteKind.Fishing, SiteKind.Pasture]
    .filter((kind) => jobs.byKind[kind] > 0)
    .map((kind) => `${jobs.byKind[kind]} ${JOB_NAMES[kind]}s out`);
  const craft = craftOf(settlement);
  return [
    [
      `${settlement.name} · ${sizeName(settlement.population)} of ${settlement.population}`,
      standingOf(settlement),
      `loyalty ${settlement.loyalty} (${moodOf(settlement.loyalty)})`,
      ...(settlement.garrison > 0 ? [`garrison ${settlement.garrison}`] : []),
      ...(craft ? [craft.line] : []),
      ...(siege ? ['under attack'] : []),
    ].join(' · '),
    [
      `food ${settlement.food} (${days} days)`,
      ...(fields.all > 0 ? [`${fields.standing} of ${fields.all} fields in crop`] : []),
      ...working,
      `${jobs.atHome} at home`,
    ].join(' · '),
  ];
}

/** What an army is doing, in a few words. */
function errandOf(army: Army): string {
  const order = army.order;
  if (!order) {
    if (isFighting(state, army.id)) return 'under attack';
    return isMarching(army) ? 'marching' : 'standing';
  }
  if (order.army >= 0) {
    const target = state.armies.find((candidate) => candidate.id === order.army);
    const whom = target ? armyInWords(target.owner) : 'the enemy';
    return isFighting(state, army.id) ? `fighting ${whom}` : `going after ${whom}`;
  }
  const where = state.settlements[order.settlement];
  const place = where?.name ?? 'a settlement';
  if (order.kind === 'attack') return attackOf(state, army.id) ? `attacking ${place}` : `going to attack ${place}`;
  if (order.kind === 'produce') {
    const item = where?.makes ?? 'things';
    if (isMarching(army)) return `going to make ${item} at ${place}`;
    // While a party is out, nothing is being made yet.
    if (where && army.fetching > 0) return `fetching ${isMined(where) ? 'ore' : 'wood'} for ${item} at ${place}`;
    return `making ${item} at ${place}`;
  }
  return `going to ${ERRANDS[order.kind]} at ${place}`;
}

function describeArmy(army: Army): string {
  const days = Math.floor(army.food / (army.soldiers + 1));
  const mood = army.food === 0 ? (army.morale === 0 ? 'starving, soldiers are leaving' : 'hungry') : null;
  const kit = kitInWords(army.kit);
  if (army.owner !== PLAYER) {
    // An army in a fight cannot be counted, nor its heart read: who falls is seen on the field.
    if (isFighting(state, army.id)) return `${armyName(army.owner)} · fighting`;
    // What another leader's army is seen to be doing, not what it has been ordered to do.
    return [
      armyName(army.owner),
      `${army.soldiers} soldiers`,
      `morale ${army.morale}`,
      army.food > 0 ? `food for ${days} days` : 'no food',
      bearingOf(army),
    ].join(' · ');
  }
  return [
    army.lead ? 'Your army' : `${army.name}, your captain`,
    ...(army.stripes > 0 ? [plural(army.stripes, 'stripe', 'stripes')] : []),
    `${army.soldiers} soldiers`,
    `food ${army.food} of ${carryLimit(army)} (${days} days)`,
    `morale ${army.morale}`,
    `posture ${POSTURE_NAMES[army.lead ? (postures.get(army.id) ?? army.posture) : army.posture]}`,
    errandOf(army),
    ...(kit === '' ? [] : [kit]),
    ...(mood ? [mood] : []),
    ...(messengerFor(state, army.id) ? ['an order is on its way'] : []),
  ].join(' · ');
}

/**
 * Brings the bar along the upper edge up to date: the date, what holds the game or falls from
 * the sky, and how fast the game runs.
 */
function showBar(): void {
  const falling = state.weather.sky;
  bar.update({
    date: capital(dateInWords(state.tick)),
    note: [
      ...(paused ? ['paused'] : []),
      // What is falling, and what it leaves of a march's pace.
      ...(falling === Sky.Clear ? [] : [`${SKY_NAMES[falling]}, marching at ${PACE[falling]}%`]),
    ].join(' · '),
    paused,
    speed: playSpeed,
  });
}

/** The readout: the army that takes the orders, and whatever was last looked at. */
function showStatus(): void {
  const lines: string[] = [];
  const army = commandedArmy();
  if (army) lines.push(describeArmy(army));
  if (selected) {
    const terrain = TERRAIN_NAMES[terrainAt(state.world, selected.x, selected.y)];
    const height = Math.round(tileLevel(state.world, selected.x, selected.y) / 4) - SEA_LEVEL;
    lines.push(`tile ${selected.x}, ${selected.y} · ${terrain} · height ${height}`);
    const foe = foeAt(selected);
    if (foe) lines.push(describeArmy(foe));
    const settlement = settlementAt(selected, SETTLEMENT_REACH);
    if (settlement) lines.push(...describeSettlement(settlement));
  }
  // A line that has to break breaks after a dot: what stands between two dots stays together.
  const whole = (line: string): string =>
    line
      .split(' · ')
      .map((part) => part.replace(/ /g, ' '))
      .join(' · ');
  status.textContent = lines.map(whole).join('\n');
}

function showLabels(): void {
  const tags: LabelItem[] = state.settlements.map((settlement) => {
    const siege = siegeOf(state, settlement.id) !== null;
    // While a place that is not the player's is fought for, its tag does not count its
    // people or its guard: the dead are to be seen, not read off.
    const counted = !siege || settlement.owner === PLAYER;
    return {
      text:
        settlement.name +
        (counted ? ` ${settlement.population}` : '') +
        (settlement.makes ? ` · ${craftOf(settlement)?.tag}` : '') +
        (counted && settlement.garrison > 0 ? ` · guard ${settlement.garrison}` : '') +
        (siege ? ' · under attack' : ''),
      owner: settlement.owner === NOBODY ? null : ownerCss(settlement.owner),
      // High enough to clear the tower of the town hall and the banner flying from it.
      ...view.project(settlement.x + 0.5, settlement.y + 0.5, 2.5),
    };
  });
  for (const army of state.armies) {
    const spot = view.armySpot(army.id);
    if (!spot) continue;
    const at = view.project(spot.x, spot.y, 1.7);
    // The tag of the army that takes the orders floats clear of the arrowhead over its captain.
    const head = army.id === commanded ? view.armyHead(army.id) : null;
    if (head) at.y = Math.min(at.y, head.y - ARROWHEAD_ROOM);
    tags.push({
      text:
        // Those left behind at the water show how long their food will last them.
        // And an army that is not the player's shows no number while it fights.
        (army.follows >= 0
          ? `Left behind ${army.soldiers} · food ${Math.floor(army.food / Math.max(1, army.soldiers))} d`
          : army.owner !== PLAYER && isFighting(state, army.id)
            ? armyTitle(army)
            : `${armyTitle(army)} ${army.soldiers}`) + (isFighting(state, army.id) ? ' · fighting' : ''),
      owner: ownerCss(army.owner),
      // Under the name of an army of the player's: its morale, of a hundred, and its food, of
      // what it can carry.
      bars:
        army.owner === PLAYER
          ? [
              { kind: 'morale', share: army.morale / 100 },
              { kind: 'food', share: army.food / carryLimit(army) },
            ]
          : [],
      ...at,
    });
  }
  labels.update(tags);
  // The arrowhead itself: over the captain of the army that takes the orders.
  const head = commanded === null ? null : view.armyHead(commanded);
  arrowhead.place(head?.visible ? head : null);
  // And the arrow on the spot an army was just sent to, for as long as it is there.
  arrow.follow();
}

/** Brings the strip along the upper edge up to date: who has how many of the island's people. */
function showPower(): void {
  const power = powerOf(state);
  const part = (leader: number): PowerPart => ({
    label: leaderName(leader),
    colour: ownerCss(leader),
    people: power.of[leader] ?? 0,
  });
  // The player's from the left, the rivals' from the right, and between them those who are nobody's.
  meter.update(
    [
      part(PLAYER),
      { label: 'Free', colour: null, people: power.free },
      ...state.leaders.filter((leader) => leader !== PLAYER).map(part),
    ],
    WIN_SHARE.of / WIN_SHARE.outOf,
  );
}

/**
 * Whether the screen at the end of the game has been shown: it is shown once, and not again
 * when a game that was decided before it was saved is taken up.
 */
let endingShown = opening.loaded && state.outcome !== null;

/** Set once the page is being left for another game: nothing more is kept of this one. */
let leaving = false;

/** Saves the game as it stands, with how the map is being looked at. False when the device would not keep it. */
function keep(slot: Slot): boolean {
  return saves.write(slot, state, { ...view.pose(), commanded }, Date.now());
}

/** The game keeps itself, in the slot that is its own. */
function autosave(): void {
  if (!leaving) keep(AUTOSAVE);
}

/** Leaves this game for another, or for the main menu at null: on a fresh page, this game kept first. */
function leave(start: Start | null): void {
  // Except where it is the kept game itself that is to be read: that must not be written over.
  if (!(start?.kind === 'load' && start.slot === AUTOSAVE)) autosave();
  leaving = true;
  leaveFor(start);
}

/** What the feed has told, the oldest first, to be read again under News. */
const news: News[] = [];
const NEWS_KEPT = 40;
/** The colour of a mark on the small map for news that is nobody's doing. */
const PING_COLOUR = '#fff1a8';

/** Glides over to a spot of the map and comes in on it, as when a captain is pressed. */
function lookAt(at: { x: number; y: number }): void {
  view.glideTo(at.x, at.y, OPENING_DISTANCE);
}

const playing: Playing = {
  seed,
  island: state.island,
  tick: () => state.tick,
  resume: () => closeMenu(),
  save: (slot) => keep(slot),
  news: () => news,
  look(at) {
    closeMenu();
    lookAt(at);
  },
  leave: () => leave(null),
};

const shell: Shell = {
  menu,
  saves,
  campaign,
  settings: () => settings.now(),
  set: (change) => settings.change(change),
  begin: (start) => leave(start),
};

/** Opens the menu over the game. The game is held while it shows. */
function openMenu(): void {
  if (ending.isOpen) return;
  wheel.close();
  menu.show(pauseScreen(shell, playing));
  setPace();
}

function closeMenu(): void {
  menu.hide();
  setPace();
}

/** Makes the game look and behave as the player has set it. */
function applySettings(now: Settings): void {
  view.setSharp(now.sharp);
  view.setFalling(now.falling);
  rate.hidden = !now.fps;
}

/** The land as the small map last showed it: it is painted again when the view has repainted its own. */
let mapPainted = -1;

/** Brings the small map up to date: the land when it has changed, and everything that stands on it. */
function showMinimap(now: number): void {
  if (view.painted !== mapPainted) {
    mapPainted = view.painted;
    minimap.land((pixels) => view.paintMap(pixels));
  }
  minimap.draw(now, () => ({
    places: state.settlements.map((settlement) => ({
      x: settlement.x + 0.5,
      y: settlement.y + 0.5,
      colour: settlement.owner === NOBODY ? null : ownerCss(settlement.owner),
      // Big enough to give a captain when it is taken.
      big: settlement.population >= CAPTAIN_FROM,
      attacked: siegeOf(state, settlement.id) !== null,
    })),
    armies: state.armies.map((army) => ({
      x: army.x / POINTS_PER_TILE + 0.5,
      y: army.y / POINTS_PER_TILE + 0.5,
      colour: ownerCss(army.owner),
      picked: army.id === commanded,
      fighting: isFighting(state, army.id),
      band: army.follows >= 0,
    })),
    seen: view.footprint(),
  }));
}

/**
 * Once the game is decided, holds it and says how it came out. The player can begin again, or
 * go on: the island lives on after it has a winner. On an island of the campaign the way on
 * is the next island where this one is won, and this one again where it is lost.
 */
function showEnding(): void {
  const outcome = state.outcome;
  if (!outcome || endingShown) return;
  endingShown = true;
  wheel.close();
  const power = powerOf(state);
  const days = plural(dayOf(outcome.tick) + 1, 'day', 'days');
  // In people, not in hundredths: two thirds is 66 and a bit, and would read as too little.
  const mine = power.of[PLAYER] ?? 0;
  const winner = leaderName(outcome.leader);
  const theirs = power.of[outcome.leader] ?? 0;
  const won = outcome.result === 'won';
  const island = state.island;
  // An island of the campaign that is won is counted the moment it is: the next one opens,
  // and whoever is alive on it has a stripe more on the islands to come.
  const counted = island > 0 ? campaign.record(state) : null;
  const next = counted && isOpen(counted.progress, island + 1) ? island + 1 : null;
  const last = island === ISLANDS.length;
  /** What winning the island has brought, where it is one of the campaign. */
  let brought = '';
  if (won && counted?.further) {
    const captains = survivors(state).map((army) => army.name);
    const who =
      captains.length === 0
        ? 'You have earned a stripe.'
        : `You and your ${captains.length === 1 ? 'captain' : 'captains'} ${listInWords(captains)} have each earned a stripe.`;
    brought = ` ${who} ${last ? 'That was the last island.' : `Island ${island + 1} is open.`}`;
  } else if (won && counted && island <= counted.progress.won) {
    brought = ' It was won before, so nobody earns a stripe this time.';
  }
  // In a game of its own the first button leads to the choice of a new game; in the campaign
  // to the next island, or to this one again.
  const again = island === 0 ? 'New game' : won ? (next ? 'Next island' : 'Main menu') : 'Try again';
  const content = won
    ? {
        title: counted?.further && last ? 'The campaign is won' : 'The island is yours',
        text: `You hold ${mine} of its ${power.total} people: two thirds, and that is enough. It took ${days}.${brought}`,
        colour: ownerCss(PLAYER),
        again,
        on: 'Play on',
      }
    : outcome.how === 'power'
      ? {
          title: `${winner} has the island`,
          text: `${winner} holds ${theirs} of its ${power.total} people: two thirds, and that is enough. You hold ${mine}. It took ${days}.`,
          colour: ownerCss(outcome.leader),
          again,
          on: 'Play on',
        }
      : {
          title: 'You are beaten',
          text: `Not a soldier is left to you, and no settlement. You lasted ${days}.`,
          colour: outcome.leader >= 0 ? ownerCss(outcome.leader) : ownerCss(PLAYER),
          again,
          on: 'Watch on',
        };
  ending.show(content, {
    again() {
      if (island > 0) {
        leave(won ? (next ? { kind: 'island', island: next } : null) : { kind: 'island', island });
        return;
      }
      ending.hide();
      menu.show(newGameScreen(shell, () => openMenu()));
      setPace();
    },
    on() {
      ending.hide();
      setPace();
    },
  });
  setPace();
}

/** Puts whatever the rules have reported since the last look into the feed. */
function tellNews(): void {
  if (state.nextReportId === heard) return;
  for (const report of state.reports) {
    if (report.id < heard) continue;
    const notice = noticeOf(state, report);
    if (notice === null) continue;
    feed.push(notice);
    news.push({ text: notice.text, tick: report.tick, at: notice.at });
    if (news.length > NEWS_KEPT) news.shift();
    if (notice.marked && notice.at) minimap.ping(notice.at, notice.colour ?? PING_COLOUR, performance.now());
  }
  heard = state.nextReportId;
  showStatus();
}

let last = performance.now();
/** Whether a first picture has been drawn. */
let drawn = false;
let frames = 0;
let countedSince = last;

function frame(now: number): void {
  const elapsed = now - last;
  last = now;
  const dtSeconds = Math.min(elapsed, 250) / 1000;
  // While the wheel is open the view holds still, so the wheel stays over what it is about.
  if (!wheel.isOpen && !menu.isOpen) input.update(dtSeconds);
  const alpha = loop.advance(elapsed);
  // An army that is no more takes no orders: they go to the player's own again.
  if (!commandedArmy()) commanded = firstArmy();
  view.render(state, alpha, dtSeconds, showRoster());
  // The first picture is there: what covered the window while the island was made can go.
  if (!drawn) {
    drawn = true;
    showGame();
  }
  showLabels();
  showBattle();
  showPower();
  showBar();
  showMinimap(now);
  tellNews();
  showEnding();

  frames += 1;
  if (now - countedSince >= 1000) {
    fps = Math.round((frames * 1000) / (now - countedSince));
    frames = 0;
    countedSince = now;
    rate.textContent = `${fps} fps`;
    showStatus();
    if (wheel.isOpen) refreshWheel?.();
  }
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => view.resize());
view.resize();
applySettings(settings.now());
settings.watch(applySettings);
// A saved game is looked at as it was when it was saved; a new one opens on the player's army.
const first = commandedArmy();
if (opening.view) view.restore(opening.view);
else if (first) view.lookAt(first.x / POINTS_PER_TILE + 0.5, first.y / POINTS_PER_TILE + 0.5, OPENING_DISTANCE);
// What had been told before the game was saved, or in days that were skipped, is not told
// again; it can be read under News.
for (const report of state.reports) {
  const notice = noticeOf(state, report);
  if (notice !== null) news.push({ text: notice.text, tick: report.tick, at: notice.at });
}
// On a low screen the readout is one line until it is pressed, with the pointer or the keyboard.
makeReadoutPressable(status);
// Whatever becomes of the page, the game as it stands is kept: a phone may close an app that
// is out of sight without a word.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') autosave();
});
window.addEventListener('pagehide', () => autosave());
setPace();
requestAnimationFrame(frame);
