import * as THREE from 'three';
import { IMPORTED } from './imported';

/**
 * Models that somebody else made, read from files: `scripts/import_models.py` turns each into
 * plain coloured triangles, as `imported.ts` holds them, and this makes geometry of them again.
 * What they are and who made them is in `src/credits.ts`.
 */

/** A model as `imported.ts` keeps it. The numbers are packed, each list as base64 text. */
export interface ImportedModel {
  /** The model's lowest corner and its size along each axis, in its own measure. */
  low: number[];
  span: number[];
  /** Its corners: three whole numbers each, from 0 to 65535 within `low` and `span`. */
  points: string;
  /** Its triangles: three corners each, as numbers of 32 bits where `wide`, else of 16. */
  corners: string;
  wide: boolean;
  /** The colour of each triangle: red, green and blue, as a screen shows them, a byte each. */
  colours: string;
  /** The names of the model's materials, and which of them each triangle had. */
  materials: string[];
  material: string;
}

/** A colour of a triangle: red, green and blue from 0 to 1, as a screen shows them. */
export type Shade = [r: number, g: number, b: number];

/** Which of a model's triangles to take, and in what colours. */
export interface Taking {
  /** Only those of these materials; or all but those of these. */
  only?: readonly string[];
  except?: readonly string[];
  /** A colour for each triangle, given the one it has. */
  recolour?: (shade: Shade, material: string) => Shade;
}

function bytesOf(text: string): Uint8Array {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let n = 0; n < raw.length; n++) out[n] = raw.charCodeAt(n);
  return out;
}

/** What has been unpacked already, by name: unpacking costs a little, and a model is asked for many times. */
interface Unpacked {
  points: Float32Array;
  corners: Uint16Array | Uint32Array;
  colours: Uint8Array;
  materials: readonly string[];
  material: Uint8Array;
}
const unpacked = new Map<string, Unpacked>();

function unpack(name: string): Unpacked {
  const known = unpacked.get(name);
  if (known) return known;
  const model = IMPORTED[name];
  if (!model) throw new Error(`No model called ${name} has been imported.`);
  const raw = bytesOf(model.points);
  const quantised = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
  const points = new Float32Array(quantised.length);
  for (let n = 0; n < quantised.length; n++) {
    const axis = n % 3;
    points[n] = model.low[axis]! + (quantised[n]! / 65535) * model.span[axis]!;
  }
  const cornerBytes = bytesOf(model.corners);
  const corners = model.wide
    ? new Uint32Array(cornerBytes.buffer, cornerBytes.byteOffset, cornerBytes.byteLength / 4)
    : new Uint16Array(cornerBytes.buffer, cornerBytes.byteOffset, cornerBytes.byteLength / 2);
  const result: Unpacked = {
    points,
    corners,
    colours: bytesOf(model.colours),
    materials: model.materials,
    material: bytesOf(model.material),
  };
  unpacked.set(name, result);
  return result;
}

/**
 * A model made from a file, in its own measure and as its file places it: every triangle with
 * corners of its own and in its own colour, as the colour of each corner. Like the models
 * made in code it has no normals yet; flat shading needs none.
 */
export function importedGeometry(name: string, taking: Taking = {}): THREE.BufferGeometry {
  const model = unpack(name);
  const keep = (material: string): boolean =>
    (!taking.only || taking.only.includes(material)) && !(taking.except ?? []).includes(material);
  const positions: number[] = [];
  const colours: number[] = [];
  const colour = new THREE.Color();
  const triangles = model.corners.length / 3;
  for (let t = 0; t < triangles; t++) {
    const material = model.materials[model.material[t]!] ?? '';
    if (!keep(material)) continue;
    let shade: Shade = [model.colours[t * 3]! / 255, model.colours[t * 3 + 1]! / 255, model.colours[t * 3 + 2]! / 255];
    if (taking.recolour) shade = taking.recolour(shade, material);
    // As a screen shows it in the file; the picture is worked out in linear light.
    colour.setRGB(shade[0], shade[1], shade[2], THREE.SRGBColorSpace);
    for (let c = 0; c < 3; c++) {
      const corner = model.corners[t * 3 + c]!;
      positions.push(model.points[corner * 3]!, model.points[corner * 3 + 1]!, model.points[corner * 3 + 2]!);
      colours.push(colour.r, colour.g, colour.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  return geometry;
}

/** How far a model reaches along each axis, in its own measure. */
export function importedSpan(name: string): readonly number[] {
  const model = IMPORTED[name];
  if (!model) throw new Error(`No model called ${name} has been imported.`);
  return model.span;
}
