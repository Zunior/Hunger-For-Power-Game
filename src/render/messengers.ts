import * as THREE from 'three';
import { boatSpeed } from '../sim/armies';
import { TICKS_PER_SECOND } from '../sim/calendar';
import type { GameState } from '../sim/state';
import { POINTS_PER_TILE, type World } from '../sim/world/world';
import { WHO, whoIs, type Apart, type Stand } from './apart';
import type { Spot } from './crowd';
import { PLAIN, runnerBody, type Body } from './bodies';
import { createBatch, facingAlong } from './figures';
import { ownerColour } from './owners';
import { FIGURES } from './models';
import { surfaceY } from './space';
import { createWake, roundedSpot, wayAhead, wayMark, type Wake } from './ways';

/** The most messengers drawn at once, and the most points one dotted line is laid with. */
const MAX_SHOWN = 24;
const LINE_POINTS = 400;
const LINE_LIFT = 0.2;
const LINE_COLOUR = 0xfff1a8;
/** How fully a runner strides: more than anyone who walks. */
const RUN = 1.3;
/** How many stretches of his way ahead are looked at to draw him on a rounder one. */
const NEAR_STRETCHES = 3;
/** The most game time one frame may account for, in seconds. */
const MAX_ELAPSED = 0.5;

export interface MessengersView {
  group: THREE.Group;
  /** Remembers where every messenger is. Call just before the simulation moves them. */
  capture(state: GameState): void;
  /**
   * Shows every order that is on its way: a runner, `alpha` of the way from the captured
   * position to now, and a dotted line from him along the way he has still to go to the
   * captain the order is for.
   */
  update(state: GameState, alpha: number): void;
}

export function buildMessengers(world: World, apart: Apart): MessengersView {
  const half = world.size / 2;
  const group = new THREE.Group();

  // A runner is slighter than a soldier, and bare-headed.
  const figure = FIGURES.runner();
  const runners = createBatch([figure.clothes, figure.rest], MAX_SHOWN, { tinted: true });
  group.add(...runners.meshes);

  const lines: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial>[] = [];
  for (let n = 0; n < MAX_SHOWN; n++) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LINE_POINTS * 3), 3));
    geometry.setAttribute('lineDistance', new THREE.BufferAttribute(new Float32Array(LINE_POINTS), 1));
    const line = new THREE.Line(
      geometry,
      new THREE.LineDashedMaterial({
        color: LINE_COLOUR,
        dashSize: 0.32,
        gapSize: 0.3,
        transparent: true,
        opacity: 0.95,
      }),
    );
    line.frustumCulled = false;
    line.visible = false;
    lines.push(line);
    group.add(line);
  }

  const before = new Map<number, { x: number; y: number }>();
  /** What is remembered of each runner's way, to draw him on a rounder one than he goes by the rules. */
  const wakes = new Map<number, Wake>();
  const colour = new THREE.Color();
  const body: Body = { ...PLAIN };
  const rounded: Spot = { x: 0, y: 0 };
  const stand: Stand = { x: 0, y: 0, pace: 0 };
  /** He goes on foot, and by boat over water. */
  const speedOf = (tileX: number, tileY: number): number => boatSpeed(world, tileX, tileY);
  let lastTime: number | null = null;

  return {
    group,
    capture(state) {
      for (const messenger of state.messengers) {
        const spot = before.get(messenger.id);
        if (spot) {
          spot.x = messenger.x;
          spot.y = messenger.y;
        } else {
          before.set(messenger.id, { x: messenger.x, y: messenger.y });
        }
      }
    },
    update(state, alpha) {
      const shown = Math.min(state.messengers.length, MAX_SHOWN);
      const time = (state.tick + alpha) / TICKS_PER_SECOND;
      const elapsed = lastTime === null ? 0 : Math.max(0, Math.min(MAX_ELAPSED, time - lastTime));
      lastTime = time;
      runners.clear();
      const alive = new Set<number>();

      for (let n = 0; n < shown; n++) {
        const messenger = state.messengers[n]!;
        alive.add(messenger.id);
        const was = before.get(messenger.id) ?? messenger;
        // Where he is by the rules, and where he is drawn: on a rounder way, and clear of
        // whoever is in it.
        let wake = wakes.get(messenger.id);
        if (!wake) {
          wake = createWake();
          wakes.set(messenger.id, wake);
        }
        const mark = wayMark(messenger);
        if (wake.mark !== mark) {
          wake.mark = mark;
          wake.way = wayAhead(world, messenger, speedOf, NEAR_STRETCHES);
        }
        roundedSpot(
          wake,
          (was.x + (messenger.x - was.x) * alpha) / POINTS_PER_TILE + 0.5,
          (was.y + (messenger.y - was.y) * alpha) / POINTS_PER_TILE + 0.5,
          wake.way.ends,
          elapsed,
          rounded,
        );
        const at = apart.place(whoIs(WHO.runner, messenger.id), rounded.x, rounded.y, stand);
        const x = at.x;
        const y = at.y;
        // He runs the way he moved in this tick, or else toward where he is bound.
        const moved = messenger.x !== was.x || messenger.y !== was.y;
        const facing = moved
          ? facingAlong(messenger.x - was.x, messenger.y - was.y)
          : facingAlong(messenger.toX - messenger.x, messenger.toY - messenger.y);
        // A paler shade of his leader's colour, so that he is not taken for a soldier.
        colour.setHex(ownerColour(messenger.owner)).lerp(WHITE, 0.45);
        runnerBody(messenger.id, body);
        runners.add(x - half, Math.max(0, surfaceY(world, x, y)), y - half, facing, RUN, messenger.id * 1.9, 0, colour, body);

        // The way he has still to go: the stretch he is on, then tile by tile to where the
        // captain stood when he last looked.
        const line = lines[n]!;
        const positions = line.geometry.getAttribute('position') as THREE.BufferAttribute;
        const distances = line.geometry.getAttribute('lineDistance') as THREE.BufferAttribute;
        let count = 0;
        let covered = 0;
        let lastX = x;
        let lastY = y;
        const put = (px: number, py: number): void => {
          if (count === LINE_POINTS) return;
          covered += Math.hypot(px - lastX, py - lastY);
          lastX = px;
          lastY = py;
          positions.setXYZ(count, px - half, Math.max(0, surfaceY(world, px, py)) + LINE_LIFT, py - half);
          distances.setX(count, covered);
          count += 1;
        };
        put(x, y);
        const toX = messenger.toX / POINTS_PER_TILE + 0.5;
        const toY = messenger.toY / POINTS_PER_TILE + 0.5;
        // A long stretch over uneven ground is laid in short pieces, so it follows the hills.
        const pieces = Math.max(1, Math.ceil(Math.hypot(toX - x, toY - y) * 2));
        for (let piece = 1; piece <= pieces; piece++) {
          put(x + ((toX - x) * piece) / pieces, y + ((toY - y) * piece) / pieces);
        }
        for (const tile of messenger.route) put((tile % world.size) + 0.5, Math.floor(tile / world.size) + 0.5);
        positions.needsUpdate = true;
        distances.needsUpdate = true;
        line.geometry.setDrawRange(0, count);
        line.visible = count > 1;
      }
      for (let n = shown; n < MAX_SHOWN; n++) lines[n]!.visible = false;
      for (const id of before.keys()) {
        if (!alive.has(id)) before.delete(id);
      }
      for (const id of wakes.keys()) {
        if (!alive.has(id)) wakes.delete(id);
      }

      runners.done();
    },
  };
}

const WHITE = new THREE.Color(0xffffff);
