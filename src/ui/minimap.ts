/** A spot on the map, in tiles from its corner; fractions are allowed. */
export interface MapPoint {
  x: number;
  y: number;
}

export interface MapPlace extends MapPoint {
  /** The colour of the leader who holds the settlement, as a style sheet wants it; null for nobody's. */
  colour: string | null;
  big: boolean;
  attacked: boolean;
}

export interface MapArmy extends MapPoint {
  colour: string;
  /** The army that takes the player's orders. */
  picked: boolean;
  fighting: boolean;
  /** Soldiers left behind at the water, with no captain: drawn smaller. */
  band: boolean;
}

export interface MapPicture {
  places: readonly MapPlace[];
  armies: readonly MapArmy[];
  /** The part of the map that is in the window: the four corners of the picture, on the ground. */
  seen: readonly MapPoint[];
}

export interface Minimap {
  /**
   * Paints the land anew. `paint` fills in every tile, row by row, as red, green, blue and
   * opacity, each from 0 to 255.
   */
  land(paint: (pixels: Uint8ClampedArray) => void): void;
  /**
   * Draws the map with everything on it as it stands. Call once a frame: it draws only every
   * few frames, and asks `picture` for what to draw only then.
   */
  draw(nowMs: number, picture: () => MapPicture): void;
  /** Marks a spot for a few seconds: something has happened there. */
  ping(at: MapPoint, colour: string, nowMs: number): void;
}

/** No sharper than this, however dense the screen. */
const MAX_PIXEL_RATIO = 2;
/** The map is drawn again no sooner than this after the last time. */
const DRAW_MS = 60;
/** A mark for something that happened beats this many times, each beat this long. */
const PING_BEATS = 3;
const PING_MS = 1100;
/** How long the mark of a fight is on and off. */
const BLINK_MS = 420;
/** The marks are drawn at their full size on a map this wide, and smaller on a smaller one. */
const FULL_SIDE = 150;
const LEAST_MARK = 0.65;
const DARK = '#14191d';
const PALE = '#fff1a8';
const FREE = '#e8ecef';
const ALARM = '#ff5a3c';
/** With the keyboard on the map, an arrow moves the view this share of the island's side. */
const KEY_STEP = 1 / 8;
/** Which way each arrow moves the view on the map, north up. */
const KEY_WAYS: Readonly<Record<string, MapPoint>> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

interface Ping extends MapPoint {
  colour: string;
  since: number;
}

/**
 * The small map: the whole island seen from straight above, north up, with every settlement
 * in its holder's colour, every army, and the part that is in the window outlined. A press
 * or a drag on it brings the view to that spot; `jump` is told where. The keyboard can reach
 * it too: there the arrows move the view an eighth of the island at a time, from the spot
 * `heading` says the view is looking at or on its way to.
 */
export function createMinimap(
  container: HTMLElement,
  size: number,
  jump: (x: number, y: number) => void,
  heading: () => MapPoint,
): Minimap {
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-roledescription', 'map');
  canvas.setAttribute('aria-label', 'Map of the island. The arrow keys move the view across it.');
  container.replaceChildren(canvas);
  const pen = canvas.getContext('2d')!;
  // The land, a pixel to the tile. It is painted when it changes, and only stretched each frame.
  const land = document.createElement('canvas');
  land.width = size;
  land.height = size;
  const landPen = land.getContext('2d')!;
  const tiles = landPen.createImageData(size, size);

  let pings: Ping[] = [];
  let drawnAt = -Infinity;
  let pressed = false;

  function go(event: PointerEvent): void {
    const box = canvas.getBoundingClientRect();
    if (box.width === 0) return;
    const x = ((event.clientX - box.left) / box.width) * size;
    const y = ((event.clientY - box.top) / box.height) * size;
    jump(Math.max(0, Math.min(size, x)), Math.max(0, Math.min(size, y)));
    drawnAt = -Infinity;
  }
  canvas.addEventListener('pointerdown', (event) => {
    pressed = true;
    canvas.setPointerCapture(event.pointerId);
    go(event);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (pressed) go(event);
  });
  const release = (): void => {
    pressed = false;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  // A press does not give the map the keyboard: after one the arrows go on sliding the view.
  canvas.addEventListener('mousedown', (event) => event.preventDefault());
  canvas.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const way = KEY_WAYS[event.key];
    if (!way) return;
    // The arrow is the map's: the game does not slide the view with it as well.
    event.preventDefault();
    // A held arrow moves the view once, not as fast as the key repeats.
    if (event.repeat) return;
    const from = heading();
    const step = size * KEY_STEP;
    jump(
      Math.max(0, Math.min(size, from.x + way.x * step)),
      Math.max(0, Math.min(size, from.y + way.y * step)),
    );
    drawnAt = -Infinity;
  });

  return {
    land(paint) {
      paint(tiles.data);
      landPen.putImageData(tiles, 0, 0);
      drawnAt = -Infinity;
    },
    draw(nowMs, make) {
      if (nowMs - drawnAt < DRAW_MS) return;
      const side = container.clientWidth;
      if (side === 0) return;
      drawnAt = nowMs;
      const picture = make();
      const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
      const pixels = Math.round(side * ratio);
      if (canvas.width !== pixels) {
        canvas.width = pixels;
        canvas.height = pixels;
      }
      // From here on everything is measured in CSS pixels of the map as it is shown.
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.imageSmoothingEnabled = true;
      pen.clearRect(0, 0, side, side);
      pen.drawImage(land, 0, 0, side, side);
      const scale = side / size;
      const mark = Math.max(LEAST_MARK, Math.min(1, side / FULL_SIDE));
      const blink = Math.floor(nowMs / BLINK_MS) % 2 === 0;

      for (const place of picture.places) {
        const x = place.x * scale;
        const y = place.y * scale;
        const radius = (place.big ? 4.5 : 3.5) * mark;
        pen.beginPath();
        pen.arc(x, y, radius, 0, Math.PI * 2);
        pen.fillStyle = place.colour ?? FREE;
        pen.fill();
        pen.lineWidth = 1;
        pen.strokeStyle = DARK;
        pen.stroke();
        if (place.attacked && blink) {
          pen.beginPath();
          pen.arc(x, y, radius + 2.5 * mark, 0, Math.PI * 2);
          pen.lineWidth = 1.5;
          pen.strokeStyle = ALARM;
          pen.stroke();
        }
      }

      for (const army of picture.armies) {
        const x = army.x * scale;
        const y = army.y * scale;
        const reach = (army.band ? 2 : 3.2) * mark;
        // A diamond, so that an army is never taken for a settlement.
        pen.beginPath();
        pen.moveTo(x, y - reach);
        pen.lineTo(x + reach, y);
        pen.lineTo(x, y + reach);
        pen.lineTo(x - reach, y);
        pen.closePath();
        pen.fillStyle = army.colour;
        pen.fill();
        pen.lineWidth = 1;
        pen.strokeStyle = army.fighting && blink ? ALARM : '#ffffff';
        pen.stroke();
        if (army.picked) {
          pen.beginPath();
          pen.arc(x, y, reach + 3 * mark, 0, Math.PI * 2);
          pen.lineWidth = 1.5;
          pen.strokeStyle = PALE;
          pen.stroke();
        }
      }

      if (picture.seen.length > 2) {
        pen.beginPath();
        picture.seen.forEach((corner, index) => {
          if (index === 0) pen.moveTo(corner.x * scale, corner.y * scale);
          else pen.lineTo(corner.x * scale, corner.y * scale);
        });
        pen.closePath();
        pen.lineJoin = 'round';
        pen.lineWidth = 3;
        pen.strokeStyle = 'rgba(20, 25, 29, 0.55)';
        pen.stroke();
        pen.lineWidth = 1.25;
        pen.strokeStyle = PALE;
        pen.stroke();
      }

      pings = pings.filter((ping) => nowMs - ping.since < PING_BEATS * PING_MS);
      for (const ping of pings) {
        const beat = ((nowMs - ping.since) % PING_MS) / PING_MS;
        pen.beginPath();
        pen.arc(ping.x * scale, ping.y * scale, (3 + beat * 13) * mark, 0, Math.PI * 2);
        pen.globalAlpha = 1 - beat;
        pen.lineWidth = 2;
        pen.strokeStyle = ping.colour;
        pen.stroke();
        pen.globalAlpha = 1;
      }
    },
    ping(at, colour, nowMs) {
      pings.push({ x: at.x, y: at.y, colour, since: nowMs });
    },
  };
}
