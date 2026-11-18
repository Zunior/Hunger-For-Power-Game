/**
 * The one place that reads raw mouse, keyboard and touch events. Everything else in the game
 * receives the actions below and never needs to know which device produced them.
 */
export interface InputHandlers {
  /** The ground should follow a drag of this many screen pixels. */
  pan(dxPixels: number, dyPixels: number): void;
  /** Turn the island clockwise on screen by this angle. */
  rotate(radians: number): void;
  /** Factors above 1 move closer, below 1 further away. */
  zoom(factor: number): void;
  /** A click or tap at this point of the game surface, in CSS pixels: look at what is there. */
  tap(x: number, y: number): void;
  /** A right-click or a long press at this point: give an order for it. */
  context(x: number, y: number): void;
  togglePause(): void;
  /** Play at one, two or four times normal speed. */
  speed(multiplier: number): void;
  /**
   * A key went down, named by its position on the keyboard (`KeyG`, `Space`, `Escape`). The
   * interface gets the first say: returning true means it has used the key, and the key then
   * does nothing else.
   */
  key(code: string): boolean;
  /** Whether something lies over the game that has the keys to itself, such as a menu. */
  blocked(): boolean;
}

export interface Input {
  /** Applies whatever is being held down (keys, the mouse at the screen edge). Call once a frame. */
  update(dtSeconds: number): void;
  /** Whether the view slides while the mouse rests at the edge of the window. */
  setEdge(on: boolean): void;
}

/** How far a pointer may wander, and how long it may stay down, and still count as a tap. */
const TAP_SLOP = 8;
const TAP_MAX_MS = 400;
/** A finger held still for this long gives an order instead of a tap. */
const LONG_PRESS_MS = 450;
const ROTATE_PER_PIXEL = 0.006;
const WHEEL_ZOOM = 0.0015;
/** Pixels per wheel line, for browsers that report the wheel in lines. */
const WHEEL_LINE = 33;
/** Pan speed for keys and the screen edge, in screen pixels per second. */
const HELD_PAN_SPEED = 900;
/** Turning speed for keys, in radians per second. */
const HELD_TURN_SPEED = 1.6;
/** Width of the strip along each edge where a resting mouse pans the view. */
const EDGE_MARGIN = 10;
/** The number keys 1, 2 and 3 set the game speed. */
const SPEED_KEYS: Record<string, number> = { Digit1: 1, Digit2: 2, Digit3: 4 };

const LEFT = 0;
const MIDDLE = 1;
const RIGHT = 2;

interface Pointer {
  x: number;
  y: number;
  startX: number;
  startY: number;
  startTime: number;
  /** Set once the pointer has wandered too far to be a tap, a click or a long press. */
  moved: boolean;
  /** Which mouse button went down; always LEFT for a finger. */
  button: number;
  /** Set when a long press has already given its order, so lifting the finger does nothing more. */
  spent: boolean;
  /** The pending long press of a finger, if any. */
  longPress: number | undefined;
}

export function createInput(element: HTMLElement, handlers: InputHandlers): Input {
  const pointers = new Map<number, Pointer>();
  const held = new Set<string>();
  /** Set once a second finger lands; no tap is reported until every finger has lifted. */
  let severalFingers = false;
  let mouse: { x: number; y: number } | null = null;
  let edge = true;

  function local(event: PointerEvent): { x: number; y: number } {
    const box = element.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  function forgetLongPress(pointer: Pointer): void {
    if (pointer.longPress === undefined) return;
    window.clearTimeout(pointer.longPress);
    pointer.longPress = undefined;
  }

  element.addEventListener('pointerdown', (event) => {
    const isMouse = event.pointerType === 'mouse';
    if (isMouse && event.button > RIGHT) return;
    const { x, y } = local(event);
    element.setPointerCapture(event.pointerId);
    const pointer: Pointer = {
      x,
      y,
      startX: x,
      startY: y,
      startTime: event.timeStamp,
      moved: false,
      button: isMouse ? event.button : LEFT,
      spent: false,
      longPress: undefined,
    };
    pointers.set(event.pointerId, pointer);
    if (pointers.size > 1) {
      severalFingers = true;
      for (const other of pointers.values()) forgetLongPress(other);
    } else if (!isMouse) {
      pointer.longPress = window.setTimeout(() => {
        pointer.longPress = undefined;
        if (pointer.moved || pointers.size !== 1) return;
        pointer.spent = true;
        handlers.context(pointer.x, pointer.y);
      }, LONG_PRESS_MS);
    }
    // Stops the middle button from starting the browser's own scroll mode.
    if (event.button === MIDDLE) event.preventDefault();
  });

  element.addEventListener('pointermove', (event) => {
    const { x, y } = local(event);
    if (event.pointerType === 'mouse') mouse = { x, y };
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    const dx = x - pointer.x;
    const dy = y - pointer.y;
    if (Math.hypot(x - pointer.startX, y - pointer.startY) > TAP_SLOP) {
      pointer.moved = true;
      forgetLongPress(pointer);
    }

    if (pointers.size === 1) {
      if (pointer.spent) {
        // The long press has given its order; the finger resting on the screen does nothing more.
      } else if (pointer.button === MIDDLE) {
        handlers.rotate(-dx * ROTATE_PER_PIXEL);
      } else if (pointer.button === RIGHT) {
        // A right-click that stays put is an order; only a real drag turns the view.
        if (pointer.moved) handlers.rotate(-dx * ROTATE_PER_PIXEL);
      } else if (pointer.moved) {
        handlers.pan(dx, dy);
      }
    } else if (pointers.size === 2) {
      // Two fingers: spreading zooms, twisting turns, moving together slides.
      const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)![1];
      const beforeX = pointer.x - other.x;
      const beforeY = pointer.y - other.y;
      const afterX = x - other.x;
      const afterY = y - other.y;
      const before = Math.hypot(beforeX, beforeY);
      const after = Math.hypot(afterX, afterY);
      if (before > 0 && after > 0) {
        handlers.zoom(after / before);
        let turn = Math.atan2(afterY, afterX) - Math.atan2(beforeY, beforeX);
        if (turn > Math.PI) turn -= Math.PI * 2;
        if (turn < -Math.PI) turn += Math.PI * 2;
        handlers.rotate(turn);
      }
      handlers.pan(dx / 2, dy / 2);
    }
    pointer.x = x;
    pointer.y = y;
  });

  function release(event: PointerEvent): void {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    pointers.delete(event.pointerId);
    forgetLongPress(pointer);
    const stayedPut = event.type === 'pointerup' && !severalFingers && !pointer.moved && !pointer.spent;
    if (stayedPut && pointer.button === RIGHT) {
      handlers.context(pointer.x, pointer.y);
    } else if (stayedPut && pointer.button === LEFT && event.timeStamp - pointer.startTime < TAP_MAX_MS) {
      handlers.tap(pointer.x, pointer.y);
    }
    if (pointers.size === 0) severalFingers = false;
  }
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);
  element.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') mouse = null;
  });
  // The right button belongs to the game, not to the browser's menu.
  element.addEventListener('contextmenu', (event) => event.preventDefault());

  element.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * WHEEL_LINE : event.deltaY;
      handlers.zoom(Math.exp(-pixels * WHEEL_ZOOM));
    },
    { passive: false },
  );

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // A key that something else has used already is not the game's, nor is any while a menu shows.
    if (event.defaultPrevented || handlers.blocked()) return;
    if (!event.repeat && handlers.key(event.code)) {
      event.preventDefault();
      return;
    }
    if (event.code === 'KeyP' && !event.repeat) handlers.togglePause();
    const speed = SPEED_KEYS[event.code];
    if (speed !== undefined) handlers.speed(speed);
    held.add(event.code);
  });
  window.addEventListener('keyup', (event) => held.delete(event.code));
  window.addEventListener('blur', () => {
    held.clear();
    mouse = null;
  });

  const down = (...codes: string[]): boolean => codes.some((code) => held.has(code));

  return {
    update(dtSeconds) {
      // Positive values slide the ground right and down, which moves the view left and forward.
      let across = 0;
      let along = 0;
      if (down('KeyA', 'ArrowLeft')) across += 1;
      if (down('KeyD', 'ArrowRight')) across -= 1;
      if (down('KeyW', 'ArrowUp')) along += 1;
      if (down('KeyS', 'ArrowDown')) along -= 1;
      if (edge && mouse && pointers.size === 0 && document.hasFocus()) {
        if (mouse.x < EDGE_MARGIN) across += 1;
        if (mouse.x > element.clientWidth - EDGE_MARGIN) across -= 1;
        if (mouse.y < EDGE_MARGIN) along += 1;
        if (mouse.y > element.clientHeight - EDGE_MARGIN) along -= 1;
      }
      if (across !== 0 || along !== 0) {
        handlers.pan(across * HELD_PAN_SPEED * dtSeconds, along * HELD_PAN_SPEED * dtSeconds);
      }

      let turn = 0;
      if (down('KeyQ')) turn += 1;
      if (down('KeyE')) turn -= 1;
      if (turn !== 0) handlers.rotate(turn * HELD_TURN_SPEED * dtSeconds);
    },
    setEdge(on) {
      edge = on;
    },
  };
}
