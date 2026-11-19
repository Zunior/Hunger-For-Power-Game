import * as THREE from 'three';
import { TICKS_PER_YEAR } from '../sim/calendar';

/** Everything about the picture that changes through the year. */
export interface SeasonLook {
  grass: THREE.Color;
  forestFloor: THREE.Color;
  hill: THREE.Color;
  /** The ground of a farmed tile, showing between the rows: tilled earth, then straw. */
  soil: THREE.Color;
  /** The rows on a farmed tile: green shoots, ripe crops, stubble. */
  crop: THREE.Color;
  /** How tall those rows stand, in tiles. Next to nothing in winter. */
  cropHeight: number;
  /** How much of the corn stands in sheaves on the stubble, from 0 to 1: after the harvest, for a while. */
  sheaves: number;
  /** Each broadleaf tree's crown sits somewhere between these two colours. */
  broadleaf: THREE.Color;
  broadleafAlt: THREE.Color;
  conifer: THREE.Color;
  /** Share of broadleaf trees in blossom, from 0 to 1. */
  blossom: number;
  /** Size of broadleaf crowns; small in winter, when the trees are bare. */
  crownSize: number;
  /** Height above the sea, in height steps, above which snow lies. Far above the peaks means none. */
  snowLine: number;
  sky: THREE.Color;
  sun: THREE.Color;
  sunStrength: number;
  /** How high the sun stands; lower gives longer shading on slopes. */
  sunHeight: number;
  water: THREE.Color;
}

/** A look written down as plain numbers: colours as hex values. */
type Key = Record<keyof SeasonLook, number>;

/** The look in the middle of spring, summer, autumn and winter. */
const KEYS: readonly Key[] = [
  {
    grass: 0x8dbb5c, forestFloor: 0x6c9a50, hill: 0x9ea868,
    soil: 0x8f7d5c, crop: 0x7fb04c, cropHeight: 0.07, sheaves: 0,
    broadleaf: 0x9acb62, broadleafAlt: 0x86c05a, conifer: 0x3f6b47,
    blossom: 0.2, crownSize: 1, snowLine: 140,
    sky: 0xb9d4e6, sun: 0xfff4e0, sunStrength: 2.0, sunHeight: 85, water: 0x3d7ea6,
  },
  {
    grass: 0x6f9f4a, forestFloor: 0x4f7f3e, hill: 0x93995a,
    soil: 0x9a8a55, crop: 0xd9bb4c, cropHeight: 0.24, sheaves: 0,
    broadleaf: 0x4c8a3a, broadleafAlt: 0x5a9440, conifer: 0x35603f,
    blossom: 0, crownSize: 1, snowLine: 140,
    sky: 0xa3cdee, sun: 0xfff0c8, sunStrength: 2.3, sunHeight: 115, water: 0x3786b3,
  },
  {
    grass: 0xa9a352, forestFloor: 0x8a7a44, hill: 0xa3915a,
    soil: 0x97835a, crop: 0xc2a765, cropHeight: 0.05, sheaves: 1,
    broadleaf: 0xd48a2e, broadleafAlt: 0xb8452a, conifer: 0x3c6444,
    blossom: 0, crownSize: 0.92, snowLine: 80,
    sky: 0xd8d0bd, sun: 0xffd29a, sunStrength: 1.9, sunHeight: 60, water: 0x4a7690,
  },
  {
    grass: 0xb9b8a6, forestFloor: 0x9a9a8c, hill: 0xaaa79a,
    soil: 0xa39a88, crop: 0x8f8573, cropHeight: 0.025, sheaves: 0,
    broadleaf: 0x7c6c5c, broadleafAlt: 0x6f6257, conifer: 0x3b5f48,
    blossom: 0, crownSize: 0.5, snowLine: -12,
    sky: 0xd3dae0, sun: 0xf3f5ff, sunStrength: 1.6, sunHeight: 50, water: 0x5c7686,
  },
];

const COLOUR_FIELDS = [
  'grass', 'forestFloor', 'hill', 'soil', 'crop', 'broadleaf', 'broadleafAlt', 'conifer', 'sky', 'sun', 'water',
] as const;
const NUMBER_FIELDS = ['cropHeight', 'sheaves', 'blossom', 'crownSize', 'snowLine', 'sunStrength', 'sunHeight'] as const;

export function createSeasonLook(): SeasonLook {
  const look = {} as SeasonLook;
  for (const field of COLOUR_FIELDS) look[field] = new THREE.Color();
  for (const field of NUMBER_FIELDS) look[field] = 0;
  return look;
}

const from = new THREE.Color();
const to = new THREE.Color();

/**
 * Fills `out` with the look for a moment in the game. Each season holds its look through its
 * middle half and blends into the next one across the change of season, so the year turns
 * gradually: snow creeps down the hills, leaves colour, crops grow tall and are cut.
 */
export function seasonLook(tick: number, out: SeasonLook): SeasonLook {
  const seasons = KEYS.length;
  // Measured from the middle of spring, so 0 to 1 runs from mid-spring to mid-summer.
  const position = ((((tick % TICKS_PER_YEAR) / TICKS_PER_YEAR) * seasons - 0.5) % seasons + seasons) % seasons;
  const index = Math.floor(position);
  const a = KEYS[index]!;
  const b = KEYS[(index + 1) % seasons]!;
  const blend = THREE.MathUtils.smoothstep(position - index, 0.25, 0.75);
  for (const field of COLOUR_FIELDS) {
    out[field].copy(from.setHex(a[field])).lerp(to.setHex(b[field]), blend);
  }
  for (const field of NUMBER_FIELDS) out[field] = a[field] + (b[field] - a[field]) * blend;
  return out;
}

/** Slightly off-white, so slopes under snow still show their shading instead of burning out. */
export const SNOW = new THREE.Color(0xdde4e9);

/** How much of something at this height is under snow, from 0 to 1. `jitter` roughens the line. */
export function snowCover(look: SeasonLook, heightAboveSea: number, jitter: number): number {
  return Math.max(0, Math.min(1, (heightAboveSea + jitter - look.snowLine) / 6));
}
