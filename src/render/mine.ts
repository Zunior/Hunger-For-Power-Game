import * as THREE from 'three';
import { housePainting } from './housepaint';
import { Painted, join } from './models';
import { SNOW } from './seasons';
import { scramble } from './space';

/**
 * A mine, as miners of the Middle Ages drove one: a level into the hillside. Its mouth is
 * framed in oak, posts under a cap with a brace to either side, and a second frame stands a
 * step inside; dry-stone walls hold the hillside back to the left and right of it. Behind and
 * above is the crag it is driven into, rock from wherever it is seen, mossy on top and white
 * under snow. A track of planks runs out of the mouth, and on it stands a cart for the ore;
 * on a steep hillside its far end stands on legs. Beside the track lie the ore that has been
 * brought out and a few props for the roof. A lantern hangs by the mouth and a pick leans on
 * the wall.
 *
 * It faces +z, and its mouth stands at its origin: what lies behind may sink into the hill.
 */

/** How much bigger than modelled a mine stands on the map. */
export const MINE_SCALE = 1.5;
/** How far below its foot a mine reaches, so that on a slope nothing of it hangs in the air. */
const MINE_FOOT = 0.25;
/** How far the track runs out in front of the mouth, and where on it the cart stands. */
const TRACK = 0.62;
const CART_AT = 0.37;
/**
 * The steepest the track runs down, as its fall over its length. Where the ground falls away
 * faster, the far end of the track stands on legs of this length at most.
 */
const STEEPEST = 0.3;
const LEGS = 0.55;
/** How wide and how high the mouth is between its timbers. */
const MOUTH_WIDE = 0.45;
const MOUTH_HIGH = 0.5;
/** How many points the painting of the rock is across, and how much rock one painting covers. */
const PAINT = 128;
const PAINT_COVERS = 0.72;

const ROCK = new THREE.Color(0xa9a39a);
const MOSS = new THREE.Color(0x8f9478);
const ORE = 0x4d5258;
const IRON = 0x34373a;
const LIT = 0xffd27a;
const OUT = 0x2b2620;

export interface Mine {
  group: THREE.Group;
  /**
   * Lays what lies in front of the mine on the ground it finds there. `groundAt` says how high
   * the ground is at a spot, in the mine's own measure and from its own foot: across it, and
   * out in front of it. A mine that is never told stands on level ground.
   */
  settle(groundAt: (x: number, z: number) => number): void;
  /**
   * Shows how much ore is left in it, from 1 for all there ever was to 0 for none: the heap
   * outside shrinks, and a mine that is worked out has an empty cart and a dark lantern.
   */
  show(left: number): void;
  /** Lays snow on the rock, from 0 for none to 1 for all that will lie. */
  snow(cover: number): void;
}

/** A repeatable number from 0 to 1. */
function roll(a: number, b: number, which: number): number {
  return (scramble(a, b, which) & 0xffff) / 0xffff;
}

let painting: THREE.DataTexture | null = null;

/**
 * What the rock is painted with: beds lying one on another, cracks running down through them,
 * and lichen. It is pale, and takes the colour of each boulder; it runs on into itself at its
 * edges, so it can be laid over a rock of any size.
 */
function rockPainting(): THREE.DataTexture {
  if (painting) return painting;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PAINT;
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = 'rgb(226, 221, 212)';
  pen.fillRect(0, 0, PAINT, PAINT);
  /** Draws something at a spot and again one painting off to every side, so that it meets itself at the edges. */
  const everywhere = (draw: (shiftX: number, shiftY: number) => void): void => {
    for (const shiftY of [-PAINT, 0, PAINT]) for (const shiftX of [-PAINT, 0, PAINT]) draw(shiftX, shiftY);
  };
  // The grain of the stone.
  for (let n = 0; n < 1400; n++) {
    const light = roll(n, 1, 80) < 0.5;
    pen.fillStyle = light ? `rgba(255, 252, 244, ${0.05 + roll(n, 2, 80) * 0.1})` : `rgba(60, 54, 46, ${0.04 + roll(n, 2, 80) * 0.09})`;
    pen.fillRect(roll(n, 3, 80) * PAINT, roll(n, 4, 80) * PAINT, 1 + roll(n, 5, 80) * 2.5, 1 + roll(n, 6, 80) * 1.5);
  }
  // The beds: bands that run across, each a little lighter or darker than the next, and wavy.
  for (let n = 0; n < 9; n++) {
    const y = roll(n, 1, 81) * PAINT;
    const waves = 1 + Math.floor(roll(n, 2, 81) * 3);
    const swell = 1.5 + roll(n, 3, 81) * 3;
    const from = roll(n, 4, 81) * Math.PI * 2;
    pen.strokeStyle = roll(n, 5, 81) < 0.55 ? `rgba(62, 55, 46, ${0.05 + roll(n, 6, 81) * 0.07})` : `rgba(255, 250, 238, ${0.08 + roll(n, 6, 81) * 0.1})`;
    pen.lineWidth = 1.5 + roll(n, 7, 81) * 5;
    everywhere((_, shiftY) => {
      pen.beginPath();
      for (let x = 0; x <= PAINT; x += 4) {
        const at = y + shiftY + Math.sin((x / PAINT) * Math.PI * 2 * waves + from) * swell;
        if (x === 0) pen.moveTo(x, at);
        else pen.lineTo(x, at);
      }
      pen.stroke();
    });
  }
  // The cracks: dark lines that find their way down.
  pen.lineCap = 'round';
  for (let n = 0; n < 12; n++) {
    const startX = roll(n, 1, 82) * PAINT;
    const startY = roll(n, 2, 82) * PAINT;
    pen.strokeStyle = `rgba(38, 33, 28, ${0.2 + roll(n, 3, 82) * 0.2})`;
    pen.lineWidth = 0.7 + roll(n, 4, 82) * 0.6;
    everywhere((shiftX, shiftY) => {
      let x = startX + shiftX;
      let y = startY + shiftY;
      pen.beginPath();
      pen.moveTo(x, y);
      for (let step = 0; step < 5; step++) {
        x += (roll(n, step, 83) - 0.5) * 16;
        y += 5 + roll(n, step, 84) * 12;
        pen.lineTo(x, y);
      }
      pen.stroke();
    });
  }
  // Lichen: pale and greenish blotches.
  for (let n = 0; n < 34; n++) {
    const x = roll(n, 1, 85) * PAINT;
    const y = roll(n, 2, 85) * PAINT;
    const round = 1.5 + roll(n, 3, 85) * 4.5;
    pen.fillStyle = roll(n, 4, 85) < 0.5 ? 'rgba(200, 196, 150, 0.22)' : 'rgba(160, 172, 140, 0.22)';
    everywhere((shiftX, shiftY) => {
      pen.beginPath();
      pen.arc(x + shiftX, y + shiftY, round, 0, Math.PI * 2);
      pen.fill();
    });
  }
  const points = new Uint8Array(pen.getImageData(0, 0, PAINT, PAINT).data);
  painting = new THREE.DataTexture(points, PAINT, PAINT, THREE.RGBAFormat);
  painting.colorSpace = THREE.SRGBColorSpace;
  painting.wrapS = painting.wrapT = THREE.RepeatWrapping;
  painting.generateMipmaps = true;
  painting.minFilter = THREE.LinearMipmapLinearFilter;
  painting.magFilter = THREE.LinearFilter;
  painting.anisotropy = 4;
  painting.needsUpdate = true;
  return painting;
}

/**
 * The boulders of the crag: where the middle of each is, how big it is, how much lower than it
 * is wide, and how light. They stand behind the mouth, over it and to either side, and leave
 * the way in clear.
 */
const BOULDERS: readonly (readonly [x: number, y: number, z: number, size: number, squat: number, shade: number])[] = [
  [0, 0.3, -0.76, 0.5, 0.9, 0.95],
  [0.02, 0.86, -0.3, 0.34, 0.55, 1.05],
  [-0.58, 0.2, -0.36, 0.37, 0.85, 0.92],
  [0.6, 0.22, -0.34, 0.39, 0.88, 0.9],
  [-0.34, 0.64, -0.44, 0.3, 0.8, 1.02],
  [0.36, 0.62, -0.42, 0.31, 0.8, 0.98],
  [0, 0.98, -0.56, 0.25, 0.8, 1.08],
  [-0.74, 0.07, -0.1, 0.2, 0.75, 0.88],
  [0.76, 0.07, -0.12, 0.21, 0.75, 0.9],
  [-0.4, 0.16, -0.9, 0.34, 0.8, 0.86],
  [0.44, 0.18, -0.92, 0.35, 0.8, 0.88],
  [-0.8, 0, 0.16, 0.09, 0.8, 0.94],
  [0.84, 0, 0.13, 0.08, 0.8, 0.9],
  [0.7, 0, 0.24, 0.055, 0.8, 0.98],
];

/** The crag, with for every corner its colour when bare and how flat the rock lies there, for the snow. */
function crag(): { shape: THREE.BufferGeometry; bare: Float32Array; lies: Float32Array } {
  const positions: number[] = [];
  const uvs: number[] = [];
  const bare: number[] = [];
  const lies: number[] = [];
  const corner = new THREE.Vector3();
  const turn = new THREE.Euler();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const facing = new THREE.Vector3();
  const colour = new THREE.Color();
  BOULDERS.forEach(([x, y, z, size, squat, shade], index) => {
    const round = new THREE.IcosahedronGeometry(1, 1);
    const corners = round.getAttribute('position');
    turn.set(index * 0.7, index * 1.3, index * 0.4);
    /** Where a corner of the round shape comes to lie: pushed in or out, squashed, turned, and put in its place. */
    const place = (n: number, into: THREE.Vector3): THREE.Vector3 => {
      into.fromBufferAttribute(corners, n);
      // The same corner is pushed the same way in every face that shares it, or the rock would gape.
      const key = Math.round(into.x * 40) * 7919 + Math.round(into.y * 40) * 104729 + Math.round(into.z * 40);
      const push = 0.8 + roll(key, index, 86) * 0.38;
      return into.multiplyScalar(size * push).applyEuler(turn).multiply(corner.set(1, squat, 1)).add(corner.set(x, y, z));
    };
    for (let face = 0; face < corners.count; face += 3) {
      place(face, a);
      place(face + 1, b);
      place(face + 2, c);
      facing.subVectors(b, a).cross(corner.subVectors(c, a)).normalize();
      // The painting is laid on each face from the side it mostly faces.
      const flat = Math.abs(facing.y) > Math.abs(facing.x) && Math.abs(facing.y) > Math.abs(facing.z);
      const fromSide = !flat && Math.abs(facing.x) > Math.abs(facing.z);
      const lie = Math.max(0, facing.y);
      // Each face a little lighter or darker than the next, and mossy where it lies flat.
      const light = shade * (0.9 + roll(index, face, 87) * 0.2);
      colour.copy(ROCK).multiplyScalar(light).lerp(MOSS, THREE.MathUtils.smoothstep(lie, 0.6, 0.95) * 0.45);
      for (const point of [a, b, c]) {
        positions.push(point.x, point.y, point.z);
        if (flat) uvs.push(point.x / PAINT_COVERS, point.z / PAINT_COVERS);
        else uvs.push((fromSide ? point.z : point.x) / PAINT_COVERS, point.y / PAINT_COVERS);
        bare.push(colour.r, colour.g, colour.b);
        lies.push(lie);
      }
    }
    round.dispose();
  });
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  shape.setAttribute('color', new THREE.Float32BufferAttribute(bare.slice(), 3));
  shape.computeVertexNormals();
  return { shape, bare: Float32Array.from(bare), lies: Float32Array.from(lies) };
}

/** The timbers and the walls of the mouth, with the houses' painting on them: oak and rubble stone. */
function mouth(): THREE.BufferGeometry {
  const built = new Painted();
  const half = MOUTH_WIDE / 2;
  for (const side of [-1, 1]) {
    // The walls that hold the hillside back: the higher next to the mouth, the lower beyond it.
    const wall = (from: number, to: number, high: number, patch: readonly [number, number, number, number]): void => {
      built.block(
        [Math.min(side * from, side * to), -MINE_FOOT, -0.14],
        [Math.max(side * from, side * to), high, 0.1],
        'stone',
        patch,
        side < 0 ? 1 : 0.94,
      );
    };
    wall(half + 0.075, half + 0.25, 0.43, [0, 0, 0.3, 0.78]);
    wall(half + 0.25, half + 0.4, 0.27, [0.4, 0, 0.68, 0.6]);
    // The frame at the mouth: a post, leaning in a little, and a brace from it up to the cap.
    built.beam([side * (half + 0.05), -MINE_FOOT, 0.06], [side * (half + 0.015), 0.53, 0.06], 0.09, 0.105, 'timber', [0, 0, 1, 0.22]);
    built.beam([side * (half + 0.02), 0.3, 0.08], [side * (half - 0.115), 0.525, 0.08], 0.05, 0.05, 'timber', [0, 0.3, 0.5, 0.42], 0.9);
    // The frame a step inside, in the half-dark, and the planks that line the way in between the two.
    built.beam([side * (half + 0.01), -MINE_FOOT, -0.07], [side * (half - 0.005), 0.47, -0.07], 0.06, 0.07, 'timber', [0, 0.5, 1, 0.66], 0.6);
    built.block(
      [Math.min(side * (half + 0.005), side * (half + 0.025)), -MINE_FOOT, -0.13],
      [Math.max(side * (half + 0.005), side * (half + 0.025)), 0.53, 0.02],
      'timber',
      [0, 0, 0.5, 1],
      0.5,
    );
  }
  // The cap across the posts, standing out past them at either end, and the cap of the frame inside.
  built.beam([-half - 0.17, 0.58, 0.06], [half + 0.17, 0.58, 0.06], 0.1, 0.13, 'timber', [0, 0.7, 1, 0.95], 1.05);
  built.beam([-half - 0.05, 0.5, -0.07], [half + 0.05, 0.5, -0.07], 0.07, 0.08, 'timber', [0, 0.5, 1, 0.66], 0.6);
  // Planks laid over the caps, to keep loose rock off whoever goes in.
  built.block([-half - 0.09, 0.63, -0.14], [half + 0.09, 0.655, 0.14], 'timber', [0, 0, 1, 0.5], 0.82);
  // The arm the lantern hangs from, and the helve of the pick that leans on the wall.
  built.beam([half + 0.05, 0.47, 0.1], [half + 0.05, 0.47, 0.24], 0.022, 0.022, 'timber', [0, 0, 0.3, 0.1], 0.9);
  built.beam([-half - 0.3, -0.02, 0.21], [-half - 0.23, 0.34, 0.12], 0.02, 0.02, 'timber', [0, 0.2, 0.5, 0.3], 1.25);
  return built.build();
}

/** The track of planks and the cart on it, without its wheels: oak, with the houses' painting on it. */
function track(): THREE.BufferGeometry {
  const built = new Painted();
  for (const side of [-1, 1]) {
    built.beam([side * 0.075, 0.04, -0.1], [side * 0.075, 0.04, TRACK], 0.022, 0.024, 'timber', [0, 0, 1, 0.1], 1.1);
  }
  for (let z = 0.04; z < TRACK; z += 0.14) {
    built.beam([-0.13, 0.014, z], [0.13, 0.014, z], 0.03, 0.05, 'timber', [0, 0.2, 0.4, 0.3], 0.72);
  }
  // Where the track ends, a baulk across it stops the cart.
  built.beam([-0.12, 0.07, TRACK], [0.12, 0.07, TRACK], 0.06, 0.05, 'timber', [0, 0.4, 0.4, 0.5], 0.9);
  // Legs under its outer half, splayed a little: on level ground they are in the earth and out of sight.
  for (const along of [TRACK * 0.55, TRACK - 0.03]) {
    for (const side of [-1, 1]) {
      built.beam([side * 0.1, 0.03, along], [side * 0.15, -LEGS, along], 0.036, 0.036, 'timber', [0, 0.5, 1, 0.6], 0.8);
    }
    built.beam([-0.14, -0.12, along], [0.14, -0.12, along], 0.03, 0.03, 'timber', [0, 0.6, 0.5, 0.7], 0.7);
  }
  // The cart: a floor of planks and four boards around it.
  const from = CART_AT - 0.15;
  const to = CART_AT + 0.15;
  built.block([-0.095, 0.125, from], [0.095, 0.143, to], 'timber', [0, 0, 1, 0.3], 0.8);
  built.block([-0.108, 0.125, from], [-0.09, 0.255, to], 'timber', [0, 0.3, 1, 0.7], 1.1);
  built.block([0.09, 0.125, from], [0.108, 0.255, to], 'timber', [0, 0.3, 1, 0.7], 1.1);
  built.block([-0.108, 0.125, from - 0.016], [0.108, 0.255, from], 'timber', [0, 0.3, 0.6, 0.7], 1);
  built.block([-0.108, 0.125, to], [0.108, 0.255, to + 0.016], 'timber', [0, 0.3, 0.6, 0.7], 1);
  return built.build();
}

/**
 * A mine. It is made anew for every place one stands, since each lies on its own ground and
 * is under its own snow.
 */
export function createMine(): Mine {
  const group = new THREE.Group();
  const painted = (): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1, vertexColors: true, map: housePainting() });
  const plain = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1, vertexColors: true });
  const oreLook = new THREE.MeshStandardMaterial({ color: ORE, flatShading: true, roughness: 0.7, metalness: 0.25 });

  // The crag the mine is driven into.
  const rock = crag();
  group.add(
    new THREE.Mesh(
      rock.shape,
      new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1, vertexColors: true, map: rockPainting() }),
    ),
  );

  // The way in: dark, behind the timbers and between the walls.
  const dark = new THREE.Mesh(
    new THREE.BoxGeometry(MOUTH_WIDE + 0.03, MOUTH_HIGH + 0.03 + MINE_FOOT, 0.2),
    new THREE.MeshBasicMaterial({ color: 0x100d0a }),
  );
  dark.position.set(0, (MOUTH_HIGH + 0.03 - MINE_FOOT) / 2, -0.21);
  group.add(dark, new THREE.Mesh(mouth(), painted()));

  // What is of iron: the head of the pick, and the top and foot of the lantern. The lantern's light is its own piece.
  const lanternAt = new THREE.Vector3(MOUTH_WIDE / 2 + 0.05, 0.42, 0.22);
  group.add(
    new THREE.Mesh(
      join([
        {
          geometry: new THREE.BoxGeometry(0.2, 0.024, 0.026).rotateZ(0.2).translate(-MOUTH_WIDE / 2 - 0.23, 0.34, 0.12),
          shade: IRON,
        },
        { geometry: new THREE.BoxGeometry(0.05, 0.008, 0.05).translate(lanternAt.x, lanternAt.y + 0.03, lanternAt.z), shade: IRON },
        { geometry: new THREE.BoxGeometry(0.05, 0.008, 0.05).translate(lanternAt.x, lanternAt.y - 0.03, lanternAt.z), shade: IRON },
      ]),
      plain,
    ),
  );
  const light = new THREE.MeshBasicMaterial({ color: LIT });
  const flame = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.052, 0.036), light);
  flame.position.copy(lanternAt);
  group.add(flame);

  // The track and the cart: one piece, tipped to run down the ground in front of the mouth.
  const apron = new THREE.Group();
  const wheels = join(
    [-1, 1].flatMap((side) =>
      [-0.09, 0.09].map((along) => ({
        geometry: new THREE.CylinderGeometry(0.042, 0.042, 0.022, 8)
          .rotateZ(Math.PI / 2)
          .translate(side * 0.075, 0.093, CART_AT + along),
        shade: 0x4a3a2a,
      })),
    ),
  );
  const load = new THREE.Mesh(
    join(
      ([[-0.035, 0.27, -0.07, 0.062], [0.04, 0.275, -0.01, 0.058], [-0.02, 0.268, 0.08, 0.064], [0.045, 0.262, 0.1, 0.045]] as const).map(
        ([x, y, z, size], index) => ({
          geometry: new THREE.IcosahedronGeometry(size, 0).rotateY(index * 1.9).translate(x, y, CART_AT + z),
        }),
      ),
    ),
    oreLook,
  );
  apron.add(new THREE.Mesh(track(), painted()), new THREE.Mesh(wheels, plain), load);
  group.add(apron);

  // What lies on the ground in front: the ore that has been brought out, biggest lump first, and props for the roof.
  const laid: { piece: THREE.Object3D; lift: number }[] = [];
  const lumps: THREE.Mesh[] = [];
  const heap = [
    [0.38, 0.24, 0.12],
    [0.52, 0.17, 0.09],
    [0.29, 0.34, 0.085],
    [0.47, 0.34, 0.075],
    [0.4, 0.13, 0.07],
    [0.58, 0.27, 0.06],
    [0.36, 0.42, 0.055],
  ] as const;
  heap.forEach(([x, z, size], index) => {
    const lump = new THREE.Mesh(new THREE.IcosahedronGeometry(size, 0).rotateY(index * 2.3), oreLook);
    lump.position.set(x, size * 0.6, z);
    group.add(lump);
    lumps.push(lump);
    laid.push({ piece: lump, lift: size * 0.6 });
  });
  const props = new THREE.Mesh(
    join(
      ([[-0.045, 0.04, 0.02], [0.045, 0.04, -0.03], [0, 0.11, 0]] as const).map(([x, y, along], index) => ({
        geometry: new THREE.CylinderGeometry(0.04, 0.043, 0.44, 7).rotateX(Math.PI / 2).translate(x, y, along),
        shade: index === 2 ? 0x7a5a3a : 0x6b4d30,
      })),
    ),
    plain,
  );
  props.position.set(-0.42, 0, 0.36);
  group.add(props);
  laid.push({ piece: props, lift: 0 });

  const colours = rock.shape.getAttribute('color') as THREE.BufferAttribute;
  return {
    group,
    settle(groundAt) {
      for (const { piece, lift } of laid) piece.position.y = groundAt(piece.position.x, piece.position.z) + lift;
      // The track runs straight from the mouth toward where the ground is at its far end,
      // but never steeper than a loaded cart can be held on.
      const fall = (groundAt(0, TRACK) - groundAt(0, 0)) / TRACK;
      apron.position.y = groundAt(0, 0);
      apron.rotation.x = -Math.asin(Math.max(-STEEPEST, Math.min(STEEPEST, fall)));
    },
    show(left) {
      const lying = Math.ceil(lumps.length * Math.max(0, Math.min(1, left)));
      lumps.forEach((lump, index) => {
        lump.visible = index < lying;
      });
      load.visible = left > 0;
      light.color.setHex(left > 0 ? LIT : OUT);
    },
    snow(cover) {
      const values = colours.array;
      for (let n = 0; n < rock.lies.length; n++) {
        // Snow lies where the rock is flat enough to hold it.
        const white = cover * THREE.MathUtils.smoothstep(rock.lies[n]!, 0.25, 0.7);
        values[n * 3] = rock.bare[n * 3]! + (SNOW.r - rock.bare[n * 3]!) * white;
        values[n * 3 + 1] = rock.bare[n * 3 + 1]! + (SNOW.g - rock.bare[n * 3 + 1]!) * white;
        values[n * 3 + 2] = rock.bare[n * 3 + 2]! + (SNOW.b - rock.bare[n * 3 + 2]!) * white;
      }
      colours.needsUpdate = true;
    },
  };
}
