import * as THREE from 'three';
import { scramble } from './space';

/**
 * What the ground is painted with from close by. The land has a colour for every corner of
 * every tile; that alone is a smooth wash. Over it lies a grain: turf is blotched and flecked,
 * rock is cracked and ridged, sand and bare earth are fine-grained. The three are kept in the
 * three colours of one small picture that repeats over the map, and each spot of ground takes
 * of each what kind of ground it is. A second picture gives the same ground its small ups and
 * downs, which catch the light.
 */

/** How many points the pictures are across. They repeat without a seam. */
const GRAIN = 256;
/** How many tiles of the map one repeat of the grain covers, and one of the small ups and downs. */
export const GRAIN_TILES = 5;
export const RELIEF_TILES = 3;

/** A repeatable number from 0 to 1 for a point of a grid that repeats every `period` points. */
function knot(x: number, y: number, period: number, seed: number): number {
  const wrapX = ((x % period) + period) % period;
  const wrapY = ((y % period) + period) % period;
  return (scramble(wrapX, wrapY, seed) & 0xffff) / 0xffff;
}

/**
 * Smooth noise from 0 to 1 that repeats over the picture: `cells` lumps across it, each running
 * softly into the next.
 */
function lumps(x: number, y: number, cells: number, seed: number): number {
  const px = (x / GRAIN) * cells;
  const py = (y / GRAIN) * cells;
  const gx = Math.floor(px);
  const gy = Math.floor(py);
  const u = THREE.MathUtils.smoothstep(px - gx, 0, 1);
  const v = THREE.MathUtils.smoothstep(py - gy, 0, 1);
  const top = knot(gx, gy, cells, seed) + (knot(gx + 1, gy, cells, seed) - knot(gx, gy, cells, seed)) * u;
  const bottom =
    knot(gx, gy + 1, cells, seed) + (knot(gx + 1, gy + 1, cells, seed) - knot(gx, gy + 1, cells, seed)) * u;
  return top + (bottom - top) * v;
}

/** A fleck for one point of the picture, from 0 to 1, different for every point. */
function fleck(x: number, y: number, seed: number): number {
  return (scramble(x, y, seed) & 0xff) / 255;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Turf: blotches of longer and shorter grass, and the flecks of single blades. Around one half. */
function turf(x: number, y: number): number {
  const blotch = lumps(x, y, 6, 1) * 0.5 + lumps(x, y, 17, 2) * 0.3 + lumps(x, y, 47, 3) * 0.2;
  // Blades lie more or less one way: a fleck is stretched along y.
  const blades = fleck(x, y >> 2, 4) * 0.6 + fleck(x, y, 5) * 0.4;
  return clamp(0.5 + (blotch - 0.5) * 0.55 + (blades - 0.5) * 0.3);
}

/** Rock: ridges, faint beds lying one over the other, and dark cracks. Around one half. */
function rock(x: number, y: number): number {
  const ridge = 1 - Math.abs(lumps(x, y, 7, 6) * 2 - 1);
  const bed = Math.sin((y / GRAIN) * Math.PI * 2 * 9 + lumps(x, y, 5, 7) * 7) * 0.5 + 0.5;
  const crack = Math.abs(lumps(x, y, 11, 8) - 0.5) < 0.018 || Math.abs(lumps(x, y, 23, 9) - 0.5) < 0.012 ? 0.3 : 0;
  const grit = fleck(x, y, 10);
  return clamp(0.5 + (ridge - 0.5) * 0.4 + (bed - 0.5) * 0.14 + (grit - 0.5) * 0.18 - crack);
}

/** Sand and bare earth: fine grain, and the faintest ripple. Around one half. */
function sand(x: number, y: number): number {
  const ripple = Math.sin(((x + lumps(x, y, 4, 11) * 40) / GRAIN) * Math.PI * 2 * 14) * 0.5 + 0.5;
  return clamp(0.5 + (lumps(x, y, 29, 12) - 0.5) * 0.22 + (fleck(x, y, 13) - 0.5) * 0.26 + (ripple - 0.5) * 0.07);
}

/** The small ups and downs of the ground: soft bumps, and a little grit on them. */
function relief(x: number, y: number): number {
  return clamp(lumps(x, y, 9, 14) * 0.45 + lumps(x, y, 31, 15) * 0.35 + fleck(x, y, 16) * 0.2);
}

function picture(paint: (x: number, y: number) => readonly [number, number, number]): THREE.DataTexture {
  const points = new Uint8Array(GRAIN * GRAIN * 4);
  for (let y = 0; y < GRAIN; y++) {
    for (let x = 0; x < GRAIN; x++) {
      const [r, g, b] = paint(x, y);
      const at = (y * GRAIN + x) * 4;
      points[at] = Math.round(r * 255);
      points[at + 1] = Math.round(g * 255);
      points[at + 2] = Math.round(b * 255);
      points[at + 3] = 255;
    }
  }
  const made = new THREE.DataTexture(points, GRAIN, GRAIN, THREE.RGBAFormat);
  made.wrapS = made.wrapT = THREE.RepeatWrapping;
  made.generateMipmaps = true;
  made.minFilter = THREE.LinearMipmapLinearFilter;
  made.magFilter = THREE.LinearFilter;
  made.anisotropy = 4;
  made.needsUpdate = true;
  return made;
}

/** How high the water stands at a point of its picture: ripples of three sizes, one over another. */
function ripple(x: number, y: number): number {
  return lumps(x, y, 6, 17) * 0.5 + lumps(x, y, 14, 18) * 0.32 + lumps(x, y, 33, 19) * 0.18;
}

/**
 * The ripples of the sea, as the way the water faces at every point: what makes a flat sheet
 * catch the sun like water. It repeats without a seam.
 */
export function ripplePicture(): THREE.DataTexture {
  const steep = 26;
  const made = picture((x, y) => {
    const acrossX = (ripple(x + 1, y) - ripple(x - 1, y)) * steep;
    const acrossY = (ripple(x, y + 1) - ripple(x, y - 1)) * steep;
    const long = Math.hypot(acrossX, acrossY, 1);
    return [0.5 - (acrossX / long) * 0.5, 0.5 - (acrossY / long) * 0.5, 0.5 + 0.5 / long];
  });
  return made;
}

/** The grain of the ground: turf in red, rock in green, sand and earth in blue. */
export function grainPicture(): THREE.DataTexture {
  return picture((x, y) => [turf(x, y), rock(x, y), sand(x, y)]);
}

/** The small ups and downs of the ground, as how high each point stands. */
export function reliefPicture(): THREE.DataTexture {
  return picture((x, y) => {
    const high = relief(x, y);
    return [high, high, high];
  });
}

/**
 * Makes a material paint its ground with the grain. The mesh it is used on gives every corner
 * a `ground`: how much of it is turf, rock, and sand or earth; what is left of one is plain,
 * as under snow.
 */
export function withGrain(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const grain = { value: grainPicture() };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grain = grain;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 ground;\nvarying vec3 vGround;\nvarying vec2 vGrainUv;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvGround = ground;\nvGrainUv = position.xz / ${GRAIN_TILES.toFixed(1)};`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D grain;\nvarying vec3 vGround;\nvarying vec2 vGrainUv;',
      )
      .replace(
        '#include <color_fragment>',
        [
          '#include <color_fragment>',
          // Twice over, once small and once large, so that the repeat does not show from far off.
          'vec3 grainNear = texture2D( grain, vGrainUv ).rgb;',
          'vec3 grainFar = texture2D( grain, vGrainUv * 0.23 + 0.37 ).rgb;',
          'vec3 grainBoth = grainNear * 0.62 + grainFar * 0.38;',
          'float grainPlain = max( 0.0, 1.0 - vGround.x - vGround.y - vGround.z );',
          'diffuseColor.rgb *= ( dot( grainBoth, vGround ) + grainPlain * 0.5 ) * 2.0;',
        ].join('\n'),
      );
  };
  return material;
}
