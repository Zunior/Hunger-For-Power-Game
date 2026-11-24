import * as THREE from 'three';
import { BALD, DIFFER, PLAIN, bodyOf, soldierBody, villagerBody, wearing, type Body } from './render/bodies';
import { MUZZLE, createGun, createGunner, moveGun, showGun } from './render/cannon';
import { buildFields, type CropName } from './render/fields';
import { createBatch, rowing, setFigureTime, type Batch } from './render/figures';
import { TREE_DETAIL, foliageMaterial, leafSize, woodMaterial } from './render/foliage';
import { housePainting } from './render/housepaint';
import {
  BARK,
  BOW_ARM,
  CAPTAIN_SIZE,
  CAP_KINDS,
  CARRIED,
  CROWNS,
  EVERGREENS,
  FIGURES,
  HOUSES,
  HOUSE_COLOURS,
  IN_USE,
  SEAT,
  STEEL_LOOK,
  TOOLS,
  sheepModel,
  townHall,
  trunk,
  windmill,
  type FigureModel,
} from './render/models';
import { leaderName, ownerColour } from './render/owners';
import { SNOW, createSeasonLook, seasonLook, snowCover, type SeasonLook } from './render/seasons';
import { buildShots } from './render/shots';
import { MILL_BUILT } from './render/buildings';
import { MINE_SCALE, createMine } from './render/mine';
import { FIRST_RIVAL, PLAYER } from './sim/armies';
import { TICKS_PER_YEAR } from './sim/calendar';

/**
 * The models the game is drawn with, each turning slowly on a stand of its own, to be looked at
 * and chosen between while the game is being built. They are the very shapes the game draws,
 * in the colours of a season and of a leader that can be picked here. Importing this module
 * puts the page up, in place of the game: see `?models` in main.ts.
 */

const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;
const LEADERS = [PLAYER, FIRST_RIVAL, FIRST_RIVAL + 1, FIRST_RIVAL + 2] as const;
/** How fast a model turns by itself, in turns of the head per second, and how far it can be tipped. */
const TURN = 0.45;
const MOST_TILT = 1.2;
const LEAST_TILT = 0.05;
/** How the eye stands to a model until it is dragged: a little above it. */
const TILT = 0.42;
/** How much of its stand a model fills. */
const FILL = 0.74;
const VIEW = 30;
/** A person on his stand stands for so many seconds, then walks on the spot for so many, and so on. */
const STANDS = 5;
const WALKS = 4;
/** How long he takes to fall into step and out of it, in seconds. */
const STEPS_OFF = 0.35;
/** How high a man holds the arm he strikes with, in radians, as in a fight, and how often it comes down, as a rate. */
const READY_ARM = 1.6;
const STRIKE_RATE = 5;
/** A cannon on its stand fires once in this many seconds, as in the game, at something this far off. */
const ROUND = 5;
const RANGE = 1.3;
/** How fast a cannon on its stand is taken along, in tiles a second, and how far around its captain his men would stand. */
const HAUL_PACE = 0.8;
const GUN_ROOM = 0.4;

/** One model on its stand. */
interface Exhibit {
  name: string;
  about: string;
  scene: THREE.Scene;
  /** The model itself, standing on the ground at the origin. */
  model: THREE.Group;
  ground: THREE.Mesh;
  sun: THREE.DirectionalLight;
  /** How tall and how wide it is, for standing the eye off far enough. */
  tall: number;
  wide: number;
  /** Puts it in the colours of a season and of a leader. */
  dress(look: SeasonLook, snow: number, leader: number): void;
  /** For a model that moves: shows it as it is after so many seconds. */
  move?: (seconds: number) => void;
  /** It is on the water: its stand is the sea, not a meadow. */
  afloat?: boolean;
  stage: HTMLElement;
  turn: number;
  tilt: number;
  held: boolean;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/** How many times a name stands in a list of models in use, in words. */
function useOf(name: string, list: readonly string[], kind: string): string {
  const times = list.filter((other) => other === name).length;
  return times === 0 ? 'not in use' : `in use: ${times} of every ${list.length} ${kind}`;
}

function painted(side: THREE.Side = THREE.FrontSide): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1, vertexColors: true, side });
}

/** A stand for a model: its own light, and a round of ground under it. */
function exhibit(
  name: string,
  about: string,
  model: THREE.Group,
  tall: number,
  wide: number,
  dress: Exhibit['dress'],
): Exhibit {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color();
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.1);
  sun.position.set(2.2, 3.4, 1.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.01;
  const reach = Math.max(tall, wide) * 1.4;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -reach;
  sun.shadow.camera.right = sun.shadow.camera.top = reach;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 12;
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(Math.max(tall, wide) * 0.95, 28).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ roughness: 1 }),
  );
  ground.receiveShadow = true;
  model.traverse((piece) => {
    if (!(piece instanceof THREE.Mesh) || piece.material instanceof THREE.MeshBasicMaterial) return;
    piece.castShadow = true;
    piece.receiveShadow = true;
  });
  scene.add(new THREE.HemisphereLight(0xdfe9f2, 0x8a7a62, 2.2), sun, ground, model);
  return {
    name,
    about,
    scene,
    model,
    ground,
    sun,
    tall,
    wide,
    dress,
    stage: make('div', 'model-stage'),
    turn: 0.6,
    tilt: TILT,
    held: false,
  };
}

function tree(name: string): Exhibit {
  const evergreen = EVERGREENS.has(name);
  const bark = new THREE.MeshStandardMaterial({ color: BARK, flatShading: true, roughness: 1 });
  // The tree as the game draws it from close by: the plain crown as its heart, and around it
  // the boughs and the leaves.
  const heart = painted();
  const crown = new THREE.Mesh(CROWNS[name]!(), heart);
  const detail = TREE_DETAIL[name]!();
  const foliage = foliageMaterial(detail.needles);
  const leaves = new THREE.Mesh(detail.leaves, foliage);
  const model = new THREE.Group();
  model.add(new THREE.Mesh(trunk(), bark), crown, new THREE.Mesh(detail.wood, woodMaterial()), leaves);
  const list = evergreen ? IN_USE.conifers : IN_USE.broadleaves;
  return exhibit(name, useOf(name, list, evergreen ? 'conifers' : 'broadleaves'), model, 1.3, 0.8, (look, snow) => {
    heart.color.copy(evergreen ? look.conifer : look.broadleaf).lerp(SNOW, snow * (evergreen ? 0.55 : 0.4));
    foliage.color.copy(heart.color);
    // A broadleaf is bare in winter: its leaves are gone, and of its crown a knot of twigs is left.
    crown.scale.setScalar(evergreen ? 1 : look.crownSize);
    leaves.scale.setScalar(evergreen ? 1 : leafSize(look.crownSize));
    // The knot of twigs stands for the bare tree from far off; close by the boughs are there instead.
    crown.visible = evergreen || leafSize(look.crownSize) >= 0.5;
  });
}

function house(name: string): Exhibit {
  const shape = HOUSES[name]!();
  // Both pieces wear the houses' painting; the roof's is grey, and takes the colour of what covers it.
  const walls = painted();
  walls.map = housePainting();
  const roof = painted(THREE.DoubleSide);
  roof.map = housePainting();
  const model = new THREE.Group();
  model.add(new THREE.Mesh(shape.walls, walls), new THREE.Mesh(shape.roof, roof));
  const cover = new THREE.Color(shape.cover === 'thatch' ? HOUSE_COLOURS.thatch : HOUSE_COLOURS.tile);
  return exhibit(name, useOf(name, IN_USE.houses, 'houses'), model, name === 'townhouse' ? 0.85 : 0.62, 0.8, (look) => {
    // Snow settles on roofs once it has come down to where people live.
    const roofSnow = Math.max(0, Math.min(1, (10 - look.snowLine) / 14));
    roof.color.copy(cover).lerp(SNOW, roofSnow * 0.85);
  });
}

function hall(): Exhibit {
  const shape = townHall();
  const walls = painted();
  const roof = painted(THREE.DoubleSide);
  const model = new THREE.Group();
  model.add(new THREE.Mesh(shape.walls, walls), new THREE.Mesh(shape.roof, roof));
  return exhibit('town hall', 'in use: one in every settlement (Quaternius’s Fantasy House)', model, 1.1, 0.9, (look) => {
    const roofSnow = Math.max(0, Math.min(1, (10 - look.snowLine) / 14));
    roof.color.copy(shape.roofColour).lerp(SNOW, roofSnow * 0.85);
  });
}

function mill(): Exhibit {
  const model = new THREE.Group();
  model.add(new THREE.Mesh(windmill(), painted()));
  return exhibit('windmill', `in use: one by every settlement of ${MILL_BUILT} people or more (Pixel’s Windmill)`, model, 1.7, 1.3, () => {});
}

/** A sheep, as it stands grazing. */
function sheep(): Exhibit {
  const model = new THREE.Group();
  model.add(new THREE.Mesh(sheepModel(), painted()));
  return exhibit('sheep', 'in use: a few small flocks on every island (Poly by Google’s Sheep)', model, 0.26, 0.32, () => {});
}

/** What is particular about a person on his stand. */
interface Bearing {
  /** How much darker than his leader's colour he is dressed. */
  dim?: number;
  /** What he has in his hand. */
  carried?: THREE.BufferGeometry;
  /** He holds it out now and then, as an archer does his bow. */
  aims?: boolean;
  /** He lifts it now and then and strikes with it, as in a fight. */
  strikes?: boolean;
  /** It is of steel, and shines a little. */
  steel?: boolean;
  /** How tall he is with what he carries, where that is more than a man. */
  tall?: number;
  /** What he is like, where he is not just as his model is: his size, his limbs, and what he has on. */
  body?: Readonly<Body>;
}

/** A person, who stands a while and walks a while, as in the game. */
function person(name: string, about: string, shape: FigureModel, led: boolean, bearing: Bearing = {}): Exhibit {
  const { dim = 1, carried, aims = false, strikes = false, steel = false, body } = bearing;
  const batches: Batch[] = [createBatch([shape.clothes, shape.rest], 1, { tinted: true })];
  if (carried) batches.push(createBatch([carried], 1, steel ? { material: STEEL_LOOK } : {}));
  const model = new THREE.Group();
  for (const batch of batches) model.add(...batch.meshes);
  const cloth = new THREE.Color();
  const tall = bearing.tall ?? 0.46;
  const own = name.length * 1.3;
  const stand = exhibit(name, about, model, tall, 0.42, (_look, _snow, leader) => {
    // A soldier wears his leader's colour; a villager's clothes are his own, and come with what he is like.
    if (led) cloth.set(ownerColour(leader)).multiplyScalar(dim);
  });
  stand.move = (seconds) => {
    const at = (seconds + own) % (STANDS + WALKS);
    // He falls into step as his standing ends, and out of it as his walk does.
    const stride = Math.max(0, Math.min(1, (at - STANDS) / STEPS_OFF, (STANDS + WALKS - at) / STEPS_OFF));
    // An archer holds his bow out through the middle of the time he stands; whoever has
    // something to strike with holds it up then, and brings it down again and again.
    const out = aims || strikes ? Math.max(0, Math.min(1, (at - 1.2) / 0.4, (STANDS - 1.2 - at) / 0.4)) : 0;
    const blow = Math.max(0, Math.sin(seconds * STRIKE_RATE + own)) ** 2;
    const arm = aims ? -BOW_ARM * out : READY_ARM * out * (1 - blow);
    for (const batch of batches) {
      batch.clear();
      batch.add(0, 0, 0, 0, stride, own, arm, cloth, body);
      batch.done();
    }
  };
  return stand;
}

/** What the kinds of cap are called, and the colour each is shown in: its place among the caps' colours. */
const CAPS_SHOWN: Record<string, readonly [name: string, dye: number]> = {
  sajkaca: ['šajkača', 3],
  subara: ['šubara', 0],
  hat: ['hat', 6],
  knitted: ['knitted cap', 5],
};

/** A villager of the usual size, in clothes picked for him, with this hair and this cap on, if any. */
function dressed(hair: number, cap = 0, capDye = 0): Body {
  return bodyOf(1, 1, 1, wearing(3, 2, 0, hair, cap, capDye));
}

/** A villager on his stand. */
function villager(name: string, about: string, body: Readonly<Body>, bearing: Bearing = {}): Exhibit {
  return person(name, about, FIGURES.villager(), false, { tall: 0.5, ...bearing, body });
}

/** A soldier in his boat, as on the water in the game: he rests on his oars a while, and rows a while. */
function boatman(): Exhibit {
  const shape = FIGURES.soldier();
  const man = createBatch([shape.clothes, shape.rest], 1, { tinted: true });
  const boat = createBatch([CARRIED.boat()], 1, { material: { map: housePainting(), side: THREE.DoubleSide } });
  const model = new THREE.Group();
  model.add(...man.meshes, ...boat.meshes);
  const cloth = new THREE.Color();
  const own = 2.1;
  const stand = exhibit('in his boat', 'in use: every soldier of an army on the water', model, 0.52, 0.86, (_look, _snow, leader) => {
    cloth.set(ownerColour(leader));
  });
  stand.afloat = true;
  stand.move = (seconds) => {
    const at = (seconds + own) % (STANDS + WALKS);
    const effort = Math.max(0, Math.min(1, (at - STANDS) / STEPS_OFF, (STANDS + WALKS - at) / STEPS_OFF));
    // He sits a little forward of the middle with his back to the bow; his boat is told how hard he rows.
    man.clear();
    man.add(0, -SEAT.down, SEAT.forward, Math.PI, 0, own, rowing(seconds, own, effort), cloth);
    man.done();
    boat.clear();
    boat.add(0, 0, 0, 0, 0, own, effort);
    boat.done();
  };
  return stand;
}

/**
 * A block of four farmed tiles as the game draws them, laid out flat: bare soil, and on it the
 * rows of one crop, with the stalks that stand out of them from close by and, after the
 * harvest, the sheaves. `grown` is how far the crop has come back since it was last taken: 1
 * standing, 0 nothing but furrows.
 */
function field(name: string, about: string, crop: CropName, grown: number): Exhibit {
  const soil = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 });
  const crops = buildFields({ size: 2, heightAt: () => 0.02 }, { most: 4, only: crop });
  const tiles = new Map([0, 1, 2, 3].map((tile) => [tile, grown] as const));
  const model = new THREE.Group();
  model.add(new THREE.Mesh(new THREE.BoxGeometry(2, 0.02, 2).translate(0, 0.01, 0), soil), crops.group);
  const stand = exhibit(name, about, model, 0.7, 2.5, (look, snow) => {
    soil.color.copy(look.soil).lerp(SNOW, snow);
    crops.update(tiles, look, () => snow);
    crops.near(0, 0, 0);
  });
  // As in the game, the stalks throw no shadows and take none.
  model.traverse((piece) => {
    if (piece.userData.unshaded === true) piece.castShadow = piece.receiveShadow = false;
  });
  stand.move = (seconds) => crops.sway(seconds);
  return stand;
}

/** A mine, with all its ore still in it or with none left. */
function mine(name: string, about: string, left: number): Exhibit {
  const made = createMine();
  made.group.scale.setScalar(MINE_SCALE);
  made.show(left);
  const model = new THREE.Group();
  // It stands with its mouth at the middle of things; here the middle of the whole of it is wanted.
  made.group.position.z = 0.35;
  model.add(made.group);
  return exhibit(name, about, model, 1.7, 3.1, (_look, snow) => made.snow(snow));
}

/**
 * A cannon with the two soldiers who serve it, as in the game: firing round after round at
 * something off its stand, taken along a while and set down a while, or on its raft.
 */
function cannon(name: string, about: string, doing: 'fires' | 'hauled' | 'afloat'): Exhibit {
  const shape = FIGURES.soldier();
  const men = createBatch([shape.clothes, shape.rest], 2, { tinted: true });
  const gun = createGun(0, 0, 0, GUN_ROOM);
  if (doing !== 'afloat') gun.crew.push(createGunner(gun.x - 0.3, gun.y), createGunner(gun.x + 0.3, gun.y));
  // Whatever it fires flies over level ground, measured from the middle of the stand.
  const fired = buildShots({ size: 0, heightAt: () => 0 });
  const model = new THREE.Group();
  model.add(gun.cannon.group, ...men.meshes, fired.group);
  const cloth = new THREE.Color();
  const stand = exhibit(name, about, model, 0.62, doing === 'fires' ? 1.5 : 1.3, (_look, _snow, leader) => {
    cloth.set(ownerColour(leader));
  });
  stand.afloat = doing === 'afloat';
  // As in the game, smoke throws no shadow and takes none.
  fired.group.traverse((piece) => {
    piece.castShadow = piece.receiveShadow = false;
  });
  // Its captain is not shown: he walks off the way the gun is taken, and it stays in the middle.
  let lead = 0;
  let last = -1;
  let round = -1;
  stand.move = (seconds) => {
    const elapsed = last < 0 ? 0 : Math.max(0, Math.min(0.25, seconds - last));
    last = seconds;
    if (doing === 'hauled' && seconds % (STANDS + WALKS) > STANDS) lead += elapsed * HAUL_PACE;
    const firing = doing === 'fires';
    moveGun(gun, {
      time: seconds,
      elapsed,
      leadX: 0,
      leadY: lead,
      room: GUN_ROOM,
      foe: firing ? { x: 0, y: 40 } : null,
      afloat: doing === 'afloat',
      loading: firing ? seconds % ROUND : null,
      round: ROUND,
    });
    if (firing && Math.floor(seconds / ROUND) !== round) {
      if (round >= 0 && gun.inAction) {
        gun.firedAt = seconds;
        const aheadX = Math.sin(gun.facing);
        const aheadY = Math.cos(gun.facing);
        fired.blast(aheadX * MUZZLE.forward, aheadY * MUZZLE.forward, aheadX * RANGE, aheadY * RANGE);
      }
      round = Math.floor(seconds / ROUND);
    }
    // The gun stays in the middle of its stand, wherever it has got to.
    showGun(gun, seconds, gun.x, gun.y, () => 0);
    men.clear();
    gun.crew.forEach((man, n) => men.add(man.x - gun.x, 0, man.y - gun.y, man.facing, man.stride, 1 + n * 2.3, man.arm, cloth));
    men.done();
    fired.update(seconds);
  };
  return stand;
}

const sections: { title: string; about: string; exhibits: Exhibit[] }[] = [
  {
    title: 'Trees',
    about: 'Each wood is a mix of the crowns in use. Their colour is the season’s.',
    exhibits: Object.keys(CROWNS).map(tree),
  },
  {
    title: 'Houses',
    about: 'Each settlement is a mix of the houses in use. No two roofs are quite one colour.',
    exhibits: [...Object.keys(HOUSES).map(house), hall(), mill()],
  },
  {
    title: 'People',
    about:
      'A soldier wears his leader’s colour, a villager clothes of his own. Each stands a while, looking about him, and walks a while.',
    exhibits: [
      villager('villager', 'in use: everyone of a settlement, each in his own clothes', villagerBody(1)),
      person('soldier', 'in use: the men at a cannon, parties fetching wood and ore', FIGURES.soldier(), true),
      person('with a wooden sword', 'in use: every soldier until he is given a bow or a sword of steel', FIGURES.soldier(), true, {
        carried: CARRIED.woodenSword(),
        strikes: true,
      }),
      person('swordsman', 'in use: a soldier who has been given a sword of steel', FIGURES.soldier(), true, {
        carried: CARRIED.sword(),
        strikes: true,
        steel: true,
      }),
      person('archer', 'in use: a soldier of an army that has bows', FIGURES.soldier(), true, {
        carried: CARRIED.bow(),
        aims: true,
      }),
      boatman(),
      person('runner', 'in use: messengers', FIGURES.runner(), true),
      person('captain', 'in use: the captain of an army on the map, with a wooden sword until he is given one of steel', FIGURES.captain(), true, {
        dim: 0.82,
        carried: CARRIED.woodenSword(CAPTAIN_SIZE),
        tall: 0.62,
      }),
    ],
  },
  {
    title: 'Soldiers',
    about:
      'The men of one army are all in their leader’s colour, and no two of them are built alike: one is taller, one broader in the shoulder, one stout and one slight.',
    exhibits: [
      person('the stoutest', 'in use: no soldier is broader, or thicker through', FIGURES.soldier(), true, {
        carried: CARRIED.woodenSword(),
        body: bodyOf(1, 1, 1, 0, 1 + DIFFER.broad, 1 + DIFFER.stout),
      }),
      person('the slightest', 'in use: no soldier is narrower, or thinner', FIGURES.soldier(), true, {
        carried: CARRIED.woodenSword(),
        body: bodyOf(1, 1, 1, 0, 1 - DIFFER.broad, 1 - DIFFER.stout),
      }),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((nth) =>
        person(`soldier ${nth + 1}`, 'in use: one of an army, as the game makes him', FIGURES.soldier(), true, {
          carried: CARRIED.woodenSword(),
          body: soldierBody(1, nth, { ...PLAIN }),
        }),
      ),
    ],
  },
  {
    title: 'Villagers',
    about:
      'No two are alike. Each has a size of his own, legs and arms a little longer or shorter than the next man’s, and a build of his own: broad or narrow, stout or slight. His tunic, his hose and his shoes are each of another dull colour, his hair is of one of the colours hair has, or he is bald, and nearly every other one has a cap on, one of the kinds in use. Soldiers differ in size, limb and build only: they are in uniform.',
    exhibits: [
      ...CAP_KINDS.map((kind, nth) => {
        const [name, dye] = CAPS_SHOWN[kind] ?? [kind, 0];
        return villager(name, useOf(kind, IN_USE.caps, 'caps'), dressed(2, nth + 1, dye));
      }),
      villager('bare-headed', 'in use: every villager without a cap who has hair', dressed(4)),
      villager('bald', 'in use: about one villager in nine', dressed(BALD)),
      villager(
        'the tallest',
        'in use: nobody is taller, longer in the leg or longer in the arm',
        bodyOf(1 + DIFFER.height, 1 + DIFFER.legs, 1 + DIFFER.arms, wearing(5, 1, 3, 1)),
      ),
      villager(
        'the shortest',
        'in use: nobody is shorter, shorter in the leg or shorter in the arm',
        bodyOf(1 - DIFFER.height, 1 - DIFFER.legs, 1 - DIFFER.arms, wearing(7, 5, 1, 5)),
      ),
      villager(
        'the stoutest',
        'in use: nobody is broader, or thicker through',
        bodyOf(1, 1, 1, wearing(2, 4, 2, 3), 1 + DIFFER.broad, 1 + DIFFER.stout),
      ),
      villager(
        'the slightest',
        'in use: nobody is narrower, or thinner',
        bodyOf(1, 1, 1, wearing(9, 3, 4, 0), 1 - DIFFER.broad, 1 - DIFFER.stout),
      ),
      ...[2, 3, 4, 5, 6, 7, 8, 9].map((id) => villager(`villager ${id}`, 'in use: one of a settlement, as the game makes him', villagerBody(id))),
    ],
  },
  {
    title: 'Tools',
    about:
      'What the people of a village take up when it is attacked: each of them one of the tools in use, always the same one. None of them adds anything to how he fights.',
    exhibits: Object.keys(TOOLS).map((name, nth) =>
      villager(name, useOf(name, IN_USE.tools, 'villagers under arms'), villagerBody(20 + nth), {
        carried: TOOLS[name]!(),
        strikes: true,
        tall: 0.6,
      }),
    ),
  },
  {
    title: 'The cannon',
    about:
      'A gun of bronze on a carriage of oak, one to an army. Two of its soldiers serve it: they take it along by the trail, run it out to a flank in a fight, load it and fire it.',
    exhibits: [
      cannon('cannon', 'in use: the cannon of an army in a fight, a round every five seconds', 'fires'),
      cannon('cannon on the march', 'in use: the cannon of an army on its way, behind the last of its men', 'hauled'),
      cannon('cannon on its raft', 'in use: the cannon of an army on the water, towed by its captain', 'afloat'),
    ],
  },
  {
    title: 'Fields',
    about:
      'Where a settlement’s food grows: rows of crops on every farmed tile, corn on most and greens on some. Shoots in spring, ripe in summer, stubble and sheaves in autumn, next to nothing in winter.',
    exhibits: [
      field('corn', useOf('corn', IN_USE.crops, 'blocks of fields'), 'corn', 1),
      field('greens', useOf('greens', IN_USE.crops, 'blocks of fields'), 'greens', 1),
      field('field growing back', 'in use: some days after its crop was taken', 'corn', 0.45),
      field('stripped field', 'in use: a field whose crop has just been taken', 'corn', 0),
    ],
  },
  {
    title: 'Works',
    about: 'What stands on the map besides houses. A mine’s heap of ore shrinks as it is worked out.',
    exhibits: [
      mine('mine', 'in use: wherever swords or cannon are made', 1),
      mine('mine worked out', 'in use: a mine with no ore left in it', 0),
    ],
  },
  {
    title: 'Animals',
    about: 'Sheep graze the open land between the settlements, a few to a pasture. An army that comes upon one has its meat.',
    exhibits: [sheep()],
  },
];
const exhibits = sections.flatMap((section) => section.exhibits);

// --- the page ---------------------------------------------------------------------------------

const page = make('div', 'models');
page.id = 'models';
const head = make('header', 'models-head');
const back = make('button', 'menu-button models-back', 'Back to the game');
back.type = 'button';
back.addEventListener('click', () => window.location.assign(window.location.pathname));
const title = make('h1', 'models-title', 'Models');
const lead = make(
  'p',
  'models-lead',
  'The shapes the game is drawn with. Drag one to turn it. Which of them the game uses is the list IN_USE in src/render/models.ts.',
);
head.append(title, lead);

let season = 1;
let leader: number = PLAYER;
const look = createSeasonLook();
const picks = make('div', 'models-picks');

/** A row of buttons of which one is on: a thing to set, as in the menus. */
function choice(label: string, names: readonly string[], chosen: () => number, pick: (index: number) => void): void {
  const row = make('div', 'menu-row menu-set models-set');
  const options = make('div', 'menu-options');
  options.setAttribute('role', 'radiogroup');
  options.setAttribute('aria-label', label);
  const buttons = names.map((name, index) => {
    const button = make('button', 'menu-option', name);
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.addEventListener('click', () => {
      pick(index);
      show();
    });
    options.append(button);
    return button;
  });
  const show = (): void => {
    buttons.forEach((button, index) => {
      button.classList.toggle('is-on', index === chosen());
      button.setAttribute('aria-checked', String(index === chosen()));
    });
  };
  show();
  row.append(make('span', 'menu-label', label), options);
  picks.append(row);
}

/** Puts every model in the colours of the season and the leader that are picked. */
function dressAll(): void {
  // The middle of the season: each holds its look through its middle half.
  seasonLook(((season + 0.5) / SEASONS.length) * TICKS_PER_YEAR, look);
  // How much snow lies where people live and trees stand, a little above the sea.
  const snow = snowCover(look, 5, 0);
  for (const each of exhibits) {
    each.dress(look, snow, leader);
    (each.scene.background as THREE.Color).copy(look.sky).lerp(SNOW, 0.25);
    const ground = (each.ground.material as THREE.MeshStandardMaterial).color;
    if (each.afloat) ground.copy(look.water);
    else ground.copy(look.grass).lerp(SNOW, snow);
    each.sun.color.copy(look.sun);
    each.sun.intensity = look.sunStrength;
  }
}

choice('Season', SEASONS, () => season, (index) => {
  season = index;
  dressAll();
});
choice(
  'Leader',
  LEADERS.map((owner) => leaderName(owner)),
  () => LEADERS.indexOf(leader as (typeof LEADERS)[number]),
  (index) => {
    leader = LEADERS[index]!;
    dressAll();
  },
);
head.append(picks, back);
page.append(head);

for (const section of sections) {
  const part = make('section', 'models-section');
  part.append(make('h2', 'models-kind', section.title), make('p', 'models-about', section.about));
  const row = make('div', 'models-row');
  for (const each of section.exhibits) {
    const card = make('figure', 'model-card');
    const words = make('figcaption', 'model-words');
    words.append(make('span', 'model-name', each.name), make('span', 'model-use', each.about));
    card.classList.toggle('is-unused', each.about === 'not in use');
    card.append(each.stage, words);
    row.append(card);
    // A drag turns the model, and tips it toward the eye or away.
    let lastX = 0;
    let lastY = 0;
    each.stage.addEventListener('pointerdown', (event) => {
      each.held = true;
      lastX = event.clientX;
      lastY = event.clientY;
      each.stage.setPointerCapture(event.pointerId);
    });
    each.stage.addEventListener('pointermove', (event) => {
      if (!each.held) return;
      each.turn += (event.clientX - lastX) * 0.012;
      each.tilt = Math.max(LEAST_TILT, Math.min(MOST_TILT, each.tilt + (event.clientY - lastY) * 0.008));
      lastX = event.clientX;
      lastY = event.clientY;
    });
    const release = (): void => {
      each.held = false;
    };
    each.stage.addEventListener('pointerup', release);
    each.stage.addEventListener('pointercancel', release);
  }
  part.append(row);
  page.append(part);
}

// One picture over the whole window, drawn into wherever a stand is in it. It takes no press:
// those go to the stands under it.
const canvas = make('canvas', 'models-canvas');
document.body.append(page, canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
const camera = new THREE.PerspectiveCamera(VIEW, 1, 0.05, 60);
const half = THREE.MathUtils.degToRad(VIEW / 2);

dressAll();

let last = performance.now();
/** How long the page has been shown, in seconds: what the people on it move by. */
let shownFor = 0;
function frame(now: number): void {
  const elapsed = Math.min(now - last, 250) / 1000;
  last = now;
  shownFor += elapsed;
  setFigureTime(shownFor);
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (canvas.width !== Math.round(width * renderer.getPixelRatio()) || canvas.height !== Math.round(height * renderer.getPixelRatio())) {
    renderer.setSize(width, height, false);
  }
  renderer.setScissorTest(false);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.setScissorTest(true);
  for (const each of exhibits) {
    if (!each.held) each.turn += elapsed * TURN;
    const box = each.stage.getBoundingClientRect();
    if (box.width < 2 || box.bottom < 0 || box.top > height) continue;
    each.model.rotation.y = each.turn;
    each.move?.(shownFor);
    // Far enough off that the model fills its stand, whichever of the two is the narrower.
    const aspect = box.width / box.height;
    const need = Math.max(each.tall / 2, each.wide / 2 / Math.min(1, aspect)) / FILL;
    const off = need / Math.tan(half);
    const middle = each.tall * 0.45;
    camera.aspect = aspect;
    camera.position.set(0, middle + Math.sin(each.tilt) * off, Math.cos(each.tilt) * off);
    camera.lookAt(0, middle, 0);
    camera.updateProjectionMatrix();
    renderer.setViewport(box.left, height - box.bottom, box.width, box.height);
    renderer.setScissor(box.left, height - box.bottom, box.width, box.height);
    renderer.render(each.scene, camera);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
