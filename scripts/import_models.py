"""
Turns the GLB models in `models/` into `src/render/imported.ts`, which the game draws them from,
and writes who made each one, and under what licence, into `src/credits.ts`.

The game draws everything as plain coloured triangles, so that is what is kept of a model: its
triangles, placed as its file places them, each in one colour: its material's base colour, or,
where the material is painted from a picture, the colour of the picture at the middle of the
triangle. Which material a triangle had is kept too, by name, so that a part of a model can be
told from the rest (the roof of a house, say). Corners are kept as whole numbers within the
model's bounds, and those that are shared are kept once.

Run it again whenever a model is added or changed: python scripts/import_models.py
It needs Python 3 and Pillow, which reads the pictures; the game itself needs neither.
"""
import base64
import io
import json
import math
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'models'
TARGET = ROOT / 'src' / 'render' / 'imported.ts'
# Who made each model and under what licence: small, for the menu's credits, which are not to carry the models with them.
CREDITS = ROOT / 'src' / 'credits.ts'

# Every model the game is given, with where it came from and under what licence. The names are
# what the game asks for them by.
MODELS = {
    'fantasy-house': ('fantasy-house.glb', 'Fantasy House', 'Quaternius', 'CC0', 'https://poly.pizza/m/BH2XHWUNmF'),
    'sickle': ('sickle.glb', 'Sickle', 'Pichuliru', 'CC0', 'https://poly.pizza/m/tQOrJKM3pz'),
    'felling-axe': ('felling-axe.glb', 'Axe', 'CreativeTrio', 'CC0', 'https://poly.pizza/m/OhZDdlrx29'),
    'short-sword': ('short-sword.glb', 'Short Sword', 'joney_lol', 'CC-BY', 'https://poly.pizza/m/8euoHHy9Le'),
    'longbow': ('longbow.glb', 'Bow', 'Zsky', 'CC-BY', 'https://poly.pizza/m/XkJVO6cACA'),
    'scythe': ('scythe.glb', 'Scythe', 'FloopBadModels123', 'CC-BY', 'https://poly.pizza/m/gEPfoXAXQf'),
    'sheep': ('sheep-blackface.glb', 'Sheep', 'Poly by Google', 'CC-BY', 'https://poly.pizza/m/dXBMV4AY2DL'),
    'windmill': ('windmill.glb', 'Windmill', 'Pixel', 'CC-BY', 'https://poly.pizza/m/9BIMVqxyHV'),
}

FORMATS = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
SIZES = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
NORMALISED = {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}


def read_glb(data: bytes):
    magic, version, _ = struct.unpack_from('<III', data, 0)
    if magic != 0x46546C67 or version != 2:
        raise ValueError('not a glTF 2 binary file')
    at, gltf, binary = 12, None, b''
    while at < len(data):
        length, kind = struct.unpack_from('<II', data, at)
        body = data[at + 8 : at + 8 + length]
        if kind == 0x4E4F534A:
            gltf = json.loads(body)
        elif kind == 0x004E4942:
            binary = body
        at += 8 + length
    if gltf is None:
        raise ValueError('no JSON chunk')
    if any(buffer.get('uri') for buffer in gltf.get('buffers', [])):
        raise ValueError('only models with everything inside the one file are read')
    return gltf, binary


def accessor(gltf, binary: bytes, index: int) -> list[tuple]:
    acc = gltf['accessors'][index]
    view = gltf['bufferViews'][acc['bufferView']]
    code, width = FORMATS[acc['componentType']]
    size = SIZES[acc['type']]
    stride = view.get('byteStride') or size * width
    start = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
    out = []
    for n in range(acc['count']):
        values = struct.unpack_from('<' + code * size, binary, start + n * stride)
        if acc.get('normalized'):
            most = NORMALISED[acc['componentType']]
            values = tuple(max(-1.0, v / most) for v in values)
        out.append(values)
    return out


def multiply(a, b):
    return [sum(a[k * 4 + row] * b[col * 4 + k] for k in range(4)) for col in range(4) for row in range(4)]


def local_matrix(node) -> list[float]:
    if 'matrix' in node:
        return list(node['matrix'])
    tx, ty, tz = node.get('translation', [0, 0, 0])
    qx, qy, qz, qw = node.get('rotation', [0, 0, 0, 1])
    sx, sy, sz = node.get('scale', [1, 1, 1])
    return [
        (1 - 2 * (qy * qy + qz * qz)) * sx, 2 * (qx * qy + qw * qz) * sx, 2 * (qx * qz - qw * qy) * sx, 0,
        2 * (qx * qy - qw * qz) * sy, (1 - 2 * (qx * qx + qz * qz)) * sy, 2 * (qy * qz + qw * qx) * sy, 0,
        2 * (qx * qz + qw * qy) * sz, 2 * (qy * qz - qw * qx) * sz, (1 - 2 * (qx * qx + qy * qy)) * sz, 0,
        tx, ty, tz, 1,
    ]


def to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def to_srgb(c: float) -> float:
    c = max(0.0, min(1.0, c))
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def pictures(gltf, binary: bytes) -> dict[int, Image.Image]:
    """Every picture a material can be painted from, by the number of its texture."""
    out = {}
    for number, texture in enumerate(gltf.get('textures', [])):
        image = gltf['images'][texture['source']]
        view = gltf['bufferViews'][image['bufferView']]
        start = view.get('byteOffset', 0)
        out[number] = Image.open(io.BytesIO(binary[start : start + view['byteLength']])).convert('RGB')
    return out


def triangles(path: Path):
    """Every triangle of the model as its file places it: its three corners, its colour as linear red, green and blue, and its material's name."""
    gltf, binary = read_glb(path.read_bytes())
    painted = pictures(gltf, binary)
    out = []

    def visit(index: int, parent: list[float]) -> None:
        node = gltf['nodes'][index]
        matrix = multiply(parent, local_matrix(node))
        if 'mesh' in node:
            for primitive in gltf['meshes'][node['mesh']]['primitives']:
                if primitive.get('mode', 4) != 4:
                    continue
                attributes = primitive['attributes']
                points = accessor(gltf, binary, attributes['POSITION'])
                uvs = accessor(gltf, binary, attributes['TEXCOORD_0']) if 'TEXCOORD_0' in attributes else None
                tints = accessor(gltf, binary, attributes['COLOR_0']) if 'COLOR_0' in attributes else None
                material = gltf['materials'][primitive['material']] if 'material' in primitive else {}
                pbr = material.get('pbrMetallicRoughness', {})
                base = pbr.get('baseColorFactor', [1, 1, 1, 1])
                picture = painted.get(pbr['baseColorTexture']['index']) if 'baseColorTexture' in pbr else None
                indices = [i[0] for i in accessor(gltf, binary, primitive['indices'])] if 'indices' in primitive else list(range(len(points)))
                for n in range(0, len(indices) - 2, 3):
                    corner_ids = indices[n : n + 3]
                    corners = []
                    for i in corner_ids:
                        x, y, z = points[i]
                        corners.append((
                            matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
                            matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
                            matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
                        ))
                    colour = list(base[:3])
                    if picture is not None and uvs is not None:
                        u = sum(uvs[i][0] for i in corner_ids) / 3
                        v = sum(uvs[i][1] for i in corner_ids) / 3
                        px = int((u % 1.0) * picture.width) % picture.width
                        py = int((v % 1.0) * picture.height) % picture.height
                        sample = picture.getpixel((px, py))
                        colour = [colour[k] * to_linear(sample[k] / 255) for k in range(3)]
                    if tints is not None:
                        colour = [colour[k] * sum(tints[i][k] for i in corner_ids) / 3 for k in range(3)]
                    out.append((corners, colour, material.get('name', '')))
        for child in node.get('children', []):
            visit(child, matrix)

    identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    for root in gltf['scenes'][gltf.get('scene', 0)]['nodes']:
        visit(root, identity)
    return out


def pack(name: str, entry) -> str:
    file = entry[0]
    found = triangles(SOURCE / file)
    low = [min(c[k] for t in found for c in t[0]) for k in range(3)]
    high = [max(c[k] for t in found for c in t[0]) for k in range(3)]
    span = [max(high[k] - low[k], 1e-9) for k in range(3)]
    shared: dict[tuple, int] = {}
    points: list[int] = []
    corners: list[int] = []
    colours: list[int] = []
    materials: list[str] = []
    material_of: list[int] = []
    for triangle, colour, material in found:
        for corner in triangle:
            key = tuple(round((corner[k] - low[k]) / span[k] * 65535) for k in range(3))
            if key not in shared:
                shared[key] = len(shared)
                points.extend(key)
            corners.append(shared[key])
        colours.extend(round(to_srgb(c) * 255) for c in colour)
        if material not in materials:
            materials.append(material)
        material_of.append(materials.index(material))
    wide = len(shared) > 65535
    encode = lambda code, values: base64.b64encode(struct.pack('<' + code * len(values), *values)).decode('ascii')
    fields = {
        'low': [round(v, 6) for v in low],
        'span': [round(v, 6) for v in span],
        'points': encode('H', points),
        'corners': encode('I' if wide else 'H', corners),
        'wide': wide,
        'colours': encode('B', colours),
        'materials': materials,
        'material': encode('B', material_of),
    }
    print(f'{name}: {len(found)} triangles, {len(shared)} corners, {len(materials)} materials', file=sys.stderr)
    return f'  {json.dumps(name)}: {json.dumps(fields)},'


def main() -> None:
    body = '\n'.join(pack(name, entry) for name, entry in MODELS.items())
    TARGET.write_text(
        '// Made by scripts/import_models.py from the files in models/. Do not change it by hand: run that again.\n'
        '/* eslint-disable */\n'
        'import type { ImportedModel } from \'./importing\';\n\n'
        'export const IMPORTED: Record<string, ImportedModel> = {\n' + body + '\n};\n',
        encoding='utf-8',
        newline='\n',
    )
    print(f'wrote {TARGET.relative_to(ROOT)} ({TARGET.stat().st_size} bytes)', file=sys.stderr)
    lines = [
        f'  {{ title: {json.dumps(title)}, author: {json.dumps(author)}, licence: {json.dumps(licence)}, source: {json.dumps(url)} }},'
        for _, title, author, licence, url in MODELS.values()
    ]
    header = (
        '// Made by scripts/import_models.py. Do not change it by hand: run that again.\n\n'
        '/** A model the game is drawn with that somebody else made: what it is, who made it, its licence, and where it is from. */\n'
        'export interface Credit {\n'
        '  title: string;\n'
        '  author: string;\n'
        "  licence: 'CC0' | 'CC-BY';\n"
        '  source: string;\n'
        '}\n\n'
        '/** Every model the game takes from a file, in the order the files are listed. */\n'
    )
    CREDITS.write_text(
        header + 'export const CREDITS: readonly Credit[] = [\n' + '\n'.join(lines) + '\n];\n',
        encoding='utf-8',
        newline='\n',
    )
    print(f'wrote {CREDITS.relative_to(ROOT)}', file=sys.stderr)


if __name__ == '__main__':
    main()
