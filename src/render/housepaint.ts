import * as THREE from 'three';
import { HOUSE_CELLS, HOUSE_CELLS_ACROSS, HOUSE_CELLS_DOWN, type HouseCell } from './models';
import { scramble } from './space';

/**
 * What the houses are painted with: one picture in eight pieces, which the models in models.ts
 * put on their walls and roofs. The walls are those of a village of the Middle Ages: dark oak
 * frames filled with pale plaster, standing on a footing of rubble stone; walls of plain daub
 * for the poorer sort; plank doors, small leaded windows. The two roofs, fired tiles and
 * thatch, are painted grey, and take their colour from each house: so one roof is a little
 * redder than the next, and all of them whiten under snow.
 */

/** How many points one piece of the painting is across. */
const CELL = 128;

const PLASTER = '#e2d6b6';
const DAUB = '#c8b186';
const OAK = '#3a2a1e';
const MORTAR = '#8c8577';

type Pen = CanvasRenderingContext2D;

/** A run of repeatable numbers from 0 to 1, so that the painting is the same every time. */
function dice(seed: number): () => number {
  let drawn = 0;
  return () => (scramble(seed, drawn++, 53) & 0xffffff) / 0x1000000;
}

/** A wall surface: one colour, mottled, weathered darker toward the ground. */
function plaster(pen: Pen, roll: () => number, colour: string, stains: number): void {
  pen.fillStyle = colour;
  pen.fillRect(0, 0, CELL, CELL);
  for (let n = 0; n < stains; n++) {
    const dark = roll() < 0.6;
    pen.fillStyle = dark ? `rgba(70, 55, 35, ${0.03 + roll() * 0.05})` : `rgba(255, 250, 235, ${0.04 + roll() * 0.06})`;
    const wide = 8 + roll() * 30;
    pen.fillRect(roll() * CELL - wide / 2, roll() * CELL, wide, 4 + roll() * 22);
  }
  const damp = pen.createLinearGradient(0, CELL * 0.55, 0, CELL);
  damp.addColorStop(0, 'rgba(60, 50, 35, 0)');
  damp.addColorStop(1, 'rgba(60, 50, 35, 0.28)');
  pen.fillStyle = damp;
  pen.fillRect(0, 0, CELL, CELL);
}

/** Rubble masonry in a box: stones of every size laid in rough courses, in mortar. */
function rubble(pen: Pen, roll: () => number, left: number, top: number, wide: number, tall: number): void {
  pen.fillStyle = MORTAR;
  pen.fillRect(left, top, wide, tall);
  for (let y = top; y < top + tall; ) {
    const course = 7 + roll() * 6;
    for (let x = left - roll() * 8; x < left + wide; ) {
      const stone = 9 + roll() * 15;
      const grey = 112 + roll() * 62;
      pen.fillStyle = `rgb(${Math.round(grey * 1.03)}, ${Math.round(grey)}, ${Math.round(grey * 0.93)})`;
      const fromX = Math.max(left, x + 1);
      const toX = Math.min(left + wide, x + stone);
      const toY = Math.min(top + tall, y + course - 1);
      if (toX > fromX && toY > y) {
        pen.fillRect(fromX, y, toX - fromX, toY - y);
        // The upper edge of a stone catches the light, the lower lies in its own shade.
        pen.fillStyle = 'rgba(255, 255, 255, 0.14)';
        pen.fillRect(fromX, y, toX - fromX, 1);
        pen.fillStyle = 'rgba(0, 0, 0, 0.16)';
        pen.fillRect(fromX, toY - 1, toX - fromX, 1);
      }
      x += stone;
    }
    y += course;
  }
}

/** A length of oak from one point to another, with its grain. */
function beam(pen: Pen, roll: () => number, fromX: number, fromY: number, toX: number, toY: number, thick: number): void {
  pen.lineCap = 'butt';
  pen.strokeStyle = OAK;
  pen.lineWidth = thick;
  pen.beginPath();
  pen.moveTo(fromX, fromY);
  pen.lineTo(toX, toY);
  pen.stroke();
  // A lighter edge to one side and a streak or two of grain along it.
  const long = Math.hypot(toX - fromX, toY - fromY) || 1;
  const sideX = (-(toY - fromY) / long) * thick * 0.3;
  const sideY = ((toX - fromX) / long) * thick * 0.3;
  for (const [shift, shade] of [[1, 'rgba(120, 92, 66, 0.55)'], [-0.6, 'rgba(20, 12, 6, 0.4)']] as const) {
    pen.strokeStyle = shade;
    pen.lineWidth = 1;
    pen.beginPath();
    pen.moveTo(fromX + sideX * shift + (roll() - 0.5), fromY + sideY * shift);
    pen.lineTo(toX + sideX * shift, toY + sideY * shift + (roll() - 0.5));
    pen.stroke();
  }
}

/** A door of upright planks under two iron bands, with a ring to pull it by. */
function door(pen: Pen, left: number, top: number, wide: number, tall: number): void {
  pen.fillStyle = '#2a1c12';
  pen.fillRect(left - 2, top - 2, wide + 4, tall + 2);
  pen.fillStyle = '#5b412c';
  pen.fillRect(left, top, wide, tall);
  for (let x = left; x < left + wide; x += wide / 4) {
    pen.fillStyle = 'rgba(25, 15, 8, 0.5)';
    pen.fillRect(x, top, 1, tall);
    pen.fillStyle = 'rgba(160, 125, 90, 0.25)';
    pen.fillRect(x + 1.5, top, 1, tall);
  }
  pen.fillStyle = '#2b2b2e';
  pen.fillRect(left, top + tall * 0.2, wide, 3);
  pen.fillRect(left, top + tall * 0.72, wide, 3);
  pen.beginPath();
  pen.arc(left + wide * 0.78, top + tall * 0.5, 2, 0, Math.PI * 2);
  pen.fill();
}

/** A small window: dark behind a lattice of leading, in an oak frame. */
function leaded(pen: Pen, left: number, top: number, wide: number, tall: number): void {
  pen.fillStyle = OAK;
  pen.fillRect(left - 3, top - 3, wide + 6, tall + 6);
  pen.fillStyle = '#1d232a';
  pen.fillRect(left, top, wide, tall);
  pen.save();
  pen.beginPath();
  pen.rect(left, top, wide, tall);
  pen.clip();
  pen.strokeStyle = 'rgba(190, 205, 215, 0.42)';
  pen.lineWidth = 1;
  for (let across = -tall; across < wide + tall; across += 5) {
    pen.beginPath();
    pen.moveTo(left + across, top);
    pen.lineTo(left + across + tall, top + tall);
    pen.moveTo(left + across + tall, top);
    pen.lineTo(left + across, top + tall);
    pen.stroke();
  }
  pen.restore();
  // The upright in the middle of the window.
  pen.fillStyle = OAK;
  pen.fillRect(left + wide / 2 - 1, top, 2, tall);
}

/** The frame of a long wall: sill and plate, posts, a rail between them, and braces at the corners. */
function longFrame(pen: Pen, roll: () => number): void {
  const footing = 18;
  const sill = CELL - footing - 6;
  rubble(pen, roll, 0, CELL - footing, CELL, footing);
  beam(pen, roll, 0, sill + 3, CELL, sill + 3, 7);
  beam(pen, roll, 0, 4, CELL, 4, 8);
  for (const x of [4, 43, 85, 124]) beam(pen, roll, x, 8, x, sill, 7);
  beam(pen, roll, 8, 55, 40, 55, 5);
  beam(pen, roll, 88, 55, 120, 55, 5);
  beam(pen, roll, 9, 50, 38, 10, 5);
  beam(pen, roll, 119, 50, 90, 10, 5);
}

const PAINT: Record<HouseCell, (pen: Pen, roll: () => number) => void> = {
  /** The long wall with the door in it. */
  frameFront(pen, roll) {
    plaster(pen, roll, PLASTER, 46);
    longFrame(pen, roll);
    beam(pen, roll, 46, 52, 82, 52, 5);
    door(pen, 51, 58, 26, 46);
    leaded(pen, 54, 17, 20, 24);
  },
  /** The long wall at the back: no door, a cross of braces in its place. */
  frameBack(pen, roll) {
    plaster(pen, roll, PLASTER, 46);
    longFrame(pen, roll);
    beam(pen, roll, 46, 55, 82, 55, 5);
    beam(pen, roll, 47, 60, 81, 102, 4);
    beam(pen, roll, 81, 60, 47, 102, 4);
    leaded(pen, 54, 17, 20, 24);
    leaded(pen, 15, 68, 16, 20);
  },
  /** An end wall: its lower half the wall itself, its upper half the three-cornered gable. */
  frameGable(pen, roll) {
    plaster(pen, roll, PLASTER, 46);
    const half = CELL / 2;
    rubble(pen, roll, 0, CELL - 9, CELL, 9);
    beam(pen, roll, 0, CELL - 11, CELL, CELL - 11, 5);
    for (const x of [4, 64, 124]) beam(pen, roll, x, half, x, CELL - 12, 7);
    beam(pen, roll, 8, half + 28, 60, half + 28, 4);
    beam(pen, roll, 68, half + 28, 120, half + 28, 4);
    // The gable: a tie beam, the rafters up to the ridge, a king post and two struts.
    beam(pen, roll, 0, half, CELL, half, 8);
    beam(pen, roll, 0, half, 64, 0, 9);
    beam(pen, roll, CELL, half, 64, 0, 9);
    beam(pen, roll, 64, 6, 64, half, 6);
    beam(pen, roll, 64, 26, 34, half - 2, 4);
    beam(pen, roll, 64, 26, 94, half - 2, 4);
    leaded(pen, 78, half + 5, 14, 16);
  },
  /** Fired tiles, in grey: course over course, each tile a shade of its own, the lower edge of each course in shadow. */
  tiles(pen, roll) {
    const courses = 16;
    const tall = CELL / courses;
    for (let course = 0; course < courses; course++) {
      const top = course * tall;
      for (let x = course % 2 === 0 ? 0 : -4; x < CELL; x += 8) {
        const grey = 178 + roll() * 62;
        pen.fillStyle = `rgb(${Math.round(grey)}, ${Math.round(grey)}, ${Math.round(grey)})`;
        pen.fillRect(x, top, 7, tall);
        pen.fillStyle = 'rgba(0, 0, 0, 0.26)';
        pen.fillRect(x + 7, top, 1, tall);
      }
      pen.fillStyle = 'rgba(0, 0, 0, 0.5)';
      pen.fillRect(0, top + tall - 2, CELL, 2);
      pen.fillStyle = 'rgba(255, 255, 255, 0.16)';
      pen.fillRect(0, top, CELL, 1);
    }
  },
  /** Thatch, in grey: straw laid in thick layers from the ridge down, each ending in a ragged, shaded edge. */
  thatch(pen, roll) {
    pen.fillStyle = 'rgb(196, 196, 196)';
    pen.fillRect(0, 0, CELL, CELL);
    for (let n = 0; n < 900; n++) {
      const grey = 135 + roll() * 115;
      pen.strokeStyle = `rgb(${Math.round(grey)}, ${Math.round(grey)}, ${Math.round(grey)})`;
      pen.lineWidth = 1 + roll();
      const x = roll() * CELL;
      const y = roll() * CELL;
      pen.beginPath();
      pen.moveTo(x, y);
      pen.lineTo(x + (roll() - 0.5) * 3, y + 10 + roll() * 26);
      pen.stroke();
    }
    for (let layer = 1; layer <= 4; layer++) {
      const edge = (layer * CELL) / 4;
      for (let x = 0; x < CELL; x += 3) {
        pen.fillStyle = `rgba(0, 0, 0, ${0.22 + roll() * 0.2})`;
        pen.fillRect(x, edge - 3 - roll() * 3, 3, 3 + roll() * 3);
      }
    }
  },
  /** Rubble stone, for a chimney or the ground floor of a better house. */
  stone(pen, roll) {
    rubble(pen, roll, 0, 0, CELL, CELL);
  },
  /** A wall of daub: plain, stained, with a low door and one unglazed window. Its upper left is bare wall. */
  daub(pen, roll) {
    plaster(pen, roll, DAUB, 70);
    // The withies under the daub show through as faint upright lines.
    for (let x = 3; x < CELL; x += 7) {
      pen.fillStyle = `rgba(80, 60, 35, ${0.03 + roll() * 0.05})`;
      pen.fillRect(x + roll() * 2, 0, 1.5, CELL);
    }
    beam(pen, roll, 0, 3, CELL, 3, 6);
    door(pen, 52, 66, 24, 62);
    pen.fillStyle = OAK;
    pen.fillRect(91, 30, 20, 20);
    pen.fillStyle = '#1b1712';
    pen.fillRect(94, 33, 14, 14);
  },
  /** Oak, with its grain: for a beam that stands out from a wall, or the boards along a roof's edge. */
  timber(pen, roll) {
    pen.fillStyle = OAK;
    pen.fillRect(0, 0, CELL, CELL);
    for (let n = 0; n < 70; n++) {
      pen.fillStyle = roll() < 0.5 ? `rgba(125, 95, 68, ${0.1 + roll() * 0.25})` : `rgba(12, 7, 3, ${0.15 + roll() * 0.25})`;
      pen.fillRect(0, roll() * CELL, CELL, 1 + roll() * 1.5);
    }
  },
};

let painting: THREE.DataTexture | null = null;

/** The painting of the houses. There is one, shared by every house and by the page of models. */
export function housePainting(): THREE.DataTexture {
  if (painting) return painting;
  const canvas = document.createElement('canvas');
  canvas.width = CELL * HOUSE_CELLS_ACROSS;
  canvas.height = CELL * HOUSE_CELLS_DOWN;
  const pen = canvas.getContext('2d')!;
  for (const cell of Object.keys(HOUSE_CELLS) as HouseCell[]) {
    const index = HOUSE_CELLS[cell];
    pen.save();
    pen.translate((index % HOUSE_CELLS_ACROSS) * CELL, Math.floor(index / HOUSE_CELLS_ACROSS) * CELL);
    pen.beginPath();
    pen.rect(0, 0, CELL, CELL);
    pen.clip();
    PAINT[cell](pen, dice(index + 1));
    pen.restore();
  }
  // Kept with its lowest row first, as a painting is laid on a shape: up the wall is up the picture.
  const painted = pen.getImageData(0, 0, canvas.width, canvas.height).data;
  const points = new Uint8Array(painted.length);
  const row = canvas.width * 4;
  for (let y = 0; y < canvas.height; y++) {
    points.set(painted.subarray((canvas.height - 1 - y) * row, (canvas.height - y) * row), y * row);
  }
  painting = new THREE.DataTexture(points, canvas.width, canvas.height, THREE.RGBAFormat);
  painting.colorSpace = THREE.SRGBColorSpace;
  painting.generateMipmaps = true;
  painting.minFilter = THREE.LinearMipmapLinearFilter;
  painting.magFilter = THREE.LinearFilter;
  painting.anisotropy = 4;
  painting.needsUpdate = true;
  return painting;
}
