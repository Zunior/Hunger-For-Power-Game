import * as THREE from 'three';
import { TICKS_PER_SECOND, dayOf } from '../sim/calendar';
import { REGROW_DAYS, isField } from '../sim/settlements';
import type { GameState } from '../sim/state';
import { Sky } from '../sim/weather';
import { BODY, createApart } from './apart';
import { buildArmies } from './armies';
import { buildBattles, createFightWatch } from './battles';
import { MILL_ROOM, buildBuildings } from './buildings';
import { createCameraRig, type Board, type CameraRig } from './camera';
import { buildCaptains, type CaptainLook } from './captains';
import type { Sides } from './crowd';
import { buildDefenders } from './defenders';
import { buildFields } from './fields';
import { buildFlock } from './flock';
import { setFigureTime, setFigureView } from './figures';
import { buildGarrisons } from './garrison';
import { buildGhosts } from './ghosts';
import { createHomes } from './homes';
import { buildMessengers } from './messengers';
import { buildPeople } from './people';
import { buildShots } from './shots';
import { createSeasonLook, seasonLook } from './seasons';
import { surfaceY } from './space';
import { buildTerrain } from './terrain';
import { buildTrees } from './trees';
import { buildTufts } from './tufts';
import { buildWeather } from './weather';
import { buildWorks } from './works';

/** Sharp enough on phones without paying for every pixel of a very dense screen. */
const MAX_PIXEL_RATIO = 2;
/** How much of that sharpness is kept, along each side, when the picture is set to be fast. */
const FAST_SHARE = 0.6;
/** The sky under rain and under snow, how far it turns to that, and what is left of the light. */
const RAIN_SKY = new THREE.Color(0x8d98a2);
const SNOW_SKY = new THREE.Color(0xc6ced5);
const OVERCAST = 0.65;
const RAIN_LIGHT = 0.72;
const SNOW_LIGHT = 0.84;
/** How bright the light from the sky itself is on a clear day. */
const SKY_LIGHT = 2.2;
/**
 * Shadows. The sun throws them over a square of ground around the middle of the board:
 * `SHADOW_LEAST` tiles to each side at the closest, and otherwise `SHADOW_SPREAD` times as far
 * as the board reaches, growing in steps so that the shadows do not swim while the view moves
 * in or out. The picture of them is `SHADOW_MAP` points across.
 */
const SHADOW_MAP = 2048;
const SHADOW_LEAST = 16;
const SHADOW_SPREAD = 1.05;
const SHADOW_STEP = 1.25;
/** Where the sun stands, but for its height, which is the season's. */
const SUN_EAST = 70;
const SUN_SOUTH = -35;
const UP = new THREE.Vector3(0, 1, 0);
/** How far off the sky is drawn. It is all around the eye, wherever the eye goes. */
const SKY_FAR = 1500;
/**
 * The picture is drawn in three goes, each of what is on its layer: the sky; the island, cut
 * off at the sides of the board; and, whole, what stands outside the board or before it: the
 * captains, the faces where the board cuts the island off, and what falls from the sky.
 */
const ISLAND_LAYER = 0;
const SKY_LAYER = 1;
const ABOVE_LAYER = 2;
/** A point this little outside the board, in tiles, is still on it: the board's own edge. */
const ON_EDGE = 1e-3;
/**
 * The island is cut off this much outside the board, as a share of its reach: a hair, so that
 * where a side of the board lies on the edge of the map, the map's own cut face is not cut.
 */
const SIDE_SLACK = 0.002;

export interface TileRef {
  x: number;
  y: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
  /** False when the point is behind the camera or outside the picture. */
  visible: boolean;
}

export interface View {
  readonly camera: CameraRig;
  /** Remembers where everything stands. Call just before each tick of the simulation. */
  capture(state: GameState): void;
  /**
   * Draws the state, with moving things `alpha` of the way from the captured positions to now.
   * `captains` are those who stand around the far side of the map, and how each is doing.
   */
  render(state: GameState, alpha: number, dtSeconds: number, captains: readonly CaptainLook[]): void;
  resize(): void;
  /** The tile under a point of the canvas, in CSS pixels, or null when the point misses the map. */
  pick(x: number, y: number): TileRef | null;
  /**
   * The spot of the map under a point of the canvas, in CSS pixels: in tiles from the map's
   * corner, fractions and all, so that its whole part names the tile `pick` would. Null when
   * the point misses the map.
   */
  spot(x: number, y: number): { x: number; y: number } | null;
  /**
   * Where a spot on the map appears on screen, as of the last frame. The spot is given in tiles
   * from the map's corner, fractions allowed, and `lift` above the ground.
   */
  project(x: number, y: number, lift: number): ScreenPoint;
  /** Where an army was drawn in the last frame, in tiles from the map's corner. */
  armySpot(id: number): { x: number; y: number } | null;
  /**
   * Where the top of the head of an army's captain appears on screen, as of the last frame;
   * where its captain is not with it, that of a soldier in its middle. Null when the army
   * was not drawn.
   */
  armyHead(id: number): ScreenPoint | null;
  /** Jumps to looking at a spot of the map, given in tiles from its corner, from a distance. */
  lookAt(x: number, y: number, distance: number): void;
  /**
   * Glides over to looking at a spot of the map, from as far off as now, or from `closeTo`
   * if that is nearer.
   */
  glideTo(x: number, y: number, closeTo?: number): void;
  /**
   * Where a captain's name plate belongs on screen, as of the last frame: the top of his
   * head, which may be above the upper edge of the window while the rest of him is in the
   * picture. Null when he is not standing at the map, or nothing of him is in the picture.
   */
  captainPlate(id: number): { x: number; y: number } | null;
  /** The captain standing at the map under a point of the canvas, in CSS pixels, if there is one. */
  captainAt(x: number, y: number): number | null;
  /** How the map is looked at: the spot in tiles from its corner, the side, and from how far. */
  pose(): ViewPose;
  /** Looks at the map as a pose says, at once. */
  restore(pose: ViewPose): void;
  /**
   * The part of the map that is in the picture: where its four corners meet the ground, in
   * tiles from the map's corner, from the upper left clockwise.
   */
  footprint(): { x: number; y: number }[];
  /** Counts up each time the land has been painted anew: with the day, or when a tree has fallen. */
  readonly painted: number;
  /**
   * Paints the land as a map seen from straight above, in the colours it has in the picture
   * just now: every tile, row by row, as red, green, blue and opacity from 0 to 255.
   */
  paintMap(pixels: Uint8ClampedArray): void;
  /** Draws as sharp as the screen allows and with shadows, or coarser and without, which is faster. */
  setSharp(sharp: boolean): void;
  /** Whether rain and snow are drawn as they fall. */
  setFalling(shown: boolean): void;
}

export interface ViewPose {
  x: number;
  y: number;
  yaw: number;
  distance: number;
}

/**
 * The picture of the game, drawn on `canvas`. `over` says how many CSS pixels along the upper
 * edge of the window are taken by what is drawn over the picture there: the bar, and with it
 * the captains' name plates over their heads. The captains and the far side of the board
 * stand below that.
 */
export function createView(
  canvas: HTMLCanvasElement,
  state: GameState,
  over: () => { bar: number; plates: number } = () => ({ bar: 0, plates: 0 }),
): View {
  const world = state.world;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  // The captains at the map are cut off where the map hides them.
  renderer.localClippingEnabled = true;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  renderer.shadowMap.enabled = true;
  // The picture is drawn in three goes into one: see `ISLAND_LAYER`. The shadows are worked out
  // once a frame, with the island.
  renderer.autoClear = false;
  renderer.shadowMap.autoUpdate = false;
  /** The four upright planes the island is cut off at: the sides of the board. */
  const boardSides = [0, 1, 2, 3].map(() => new THREE.Plane());

  const scene = new THREE.Scene();
  // The sky behind everything; the dome covers it but for a gap at the very top.
  const sky = new THREE.Color();
  // Strong enough that slopes and cut faces turned away from the sun stay readable.
  const skylight = new THREE.HemisphereLight(0xdfe9f2, 0x8a7a62, SKY_LIGHT);
  const sun = new THREE.DirectionalLight();
  // The light falls on all three layers alike.
  skylight.layers.enableAll();
  sun.layers.enableAll();
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  // Enough to keep a slope from shading itself in stripes, and no more.
  sun.shadow.bias = -0.001;
  sun.shadow.normalBias = 0.035;
  // A soft edge, as under a sun that is not a point.
  sun.shadow.radius = 2;
  scene.add(skylight, sun, sun.target);

  // The sky: paler toward the horizon, deeper overhead, and darker below, where the eye
  // looks past the edge of the map into nothing.
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(SKY_FAR, 24, 16),
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false }),
  );
  dome.geometry.setAttribute(
    'color',
    new THREE.BufferAttribute(new Float32Array(dome.geometry.getAttribute('position').count * 3), 3),
  );
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  dome.layers.set(SKY_LAYER);
  scene.add(dome);

  const half = world.size / 2;
  const terrain = buildTerrain(world);
  const trees = buildTrees(world, state.felled);
  const tufts = buildTufts(world, state);
  const buildings = buildBuildings(world, state);
  const crops = buildFields({ size: world.size, heightAt: (x, y) => surfaceY(world, x, y) });
  // Whoever is drawn on land is drawn clear of everyone else: all of them ask the same keeper.
  const apart = createApart(world);
  // Whose house is whose: the same for a villager at his work and under arms.
  const homes = createHomes();
  const people = buildPeople(world, apart, homes);
  // The two sides of every fight find one another here, so that each man has a man of his own.
  const sides: Sides = new Map();
  const armies = buildArmies(world, apart, sides);
  const garrisons = buildGarrisons(world);
  const defenders = buildDefenders(world, apart, sides, homes);
  const fights = buildBattles(world);
  const ghosts = buildGhosts(world);
  const messengers = buildMessengers(world, apart);
  const shots = buildShots({ size: world.size, heightAt: (x, y) => surfaceY(world, x, y) });
  const works = buildWorks(world, state, apart);
  const flock = buildFlock(world, apart);
  const captains = buildCaptains(world, ABOVE_LAYER);
  terrain.boardCut.traverse((part) => part.layers.set(ABOVE_LAYER));
  /** Everything that stands on the map and throws a shadow on it. */
  const standing = [trees, buildings, crops, people, armies, garrisons, defenders, messengers, works, flock].map(
    (part) => part.group,
  );
  const watch = createFightWatch();
  scene.add(
    terrain.group,
    trees.group,
    tufts.group,
    buildings.group,
    crops.group,
    people.group,
    armies.group,
    garrisons.group,
    defenders.group,
    fights.group,
    ghosts.group,
    messengers.group,
    shots.group,
    works.group,
    flock.group,
    captains.group,
    terrain.boardCut,
  );

  const rig = createCameraRig(world.size, (x, z) => {
    if (x < -half || z < -half || x > half || z > half) return 0;
    return Math.max(0, surfaceY(world, x + half, z + half));
  });

  // What falls from the sky is drawn in front of the eye, so it hangs on the camera, and the
  // camera is part of the scene for that.
  const weather = buildWeather();
  weather.group.traverse((part) => part.layers.set(ABOVE_LAYER));
  rig.camera.add(weather.group);
  scene.add(rig.camera);
  /** The game time, in seconds, at which the weather was last drawn. */
  let weatherAt = -1;

  const look = createSeasonLook();
  /** Every field's tile, with how far its crop has grown back: 0 just stripped, 1 standing. */
  const fields = new Map<number, number>();
  let shownDay = -1;
  let shownReports = -1;
  let shownFelled = -1;
  let painted = 0;

  const horizon = new THREE.Color();
  const overhead = new THREE.Color();
  const below = new THREE.Color();
  const shade = new THREE.Color();

  /** Paints the sky around the colour it has just now. */
  function paintSky(): void {
    horizon.copy(sky).lerp(shade.setHex(0xffffff), 0.3);
    overhead.copy(sky).multiplyScalar(0.84);
    below.copy(sky).multiplyScalar(0.7).lerp(shade.setHex(0x4d5a66), 0.18);
    const points = dome.geometry.getAttribute('position');
    const colours = dome.geometry.getAttribute('color') as THREE.BufferAttribute;
    for (let n = 0; n < points.count; n++) {
      const height = points.getY(n) / SKY_FAR;
      if (height >= 0) shade.copy(horizon).lerp(overhead, THREE.MathUtils.smoothstep(height, 0, 0.6));
      else shade.copy(horizon).lerp(below, THREE.MathUtils.smoothstep(-height, 0.02, 0.85));
      colours.setXYZ(n, shade.r, shade.g, shade.b);
    }
    colours.needsUpdate = true;
  }

  const sunWay = new THREE.Vector3();
  const across = new THREE.Vector3();
  const upward = new THREE.Vector3();
  const looked = new THREE.Vector3();
  /** How many tiles to each side of the spot looked at the shadows reach just now. */
  let reach = 0;
  /** That many reach over the whole map, whichever way it is turned. */
  const whole = half * 1.5;

  /**
   * Stands the sun over the spot that is looked at, and lays its shadows over as much of the
   * ground around that spot as is in the picture.
   */
  function aimSun(board: Board): void {
    sunWay.set(SUN_EAST, look.sunHeight, SUN_SOUTH).normalize();
    // Over the board: nothing else of the island is in the picture.
    looked.set(board.x, board.y, board.z);
    let next = SHADOW_LEAST;
    while (next < board.reach * SHADOW_SPREAD && next < whole) next *= SHADOW_STEP;
    if (next >= whole) {
      // All of the map at once: then it is the map the shadows are laid over, not the spot.
      next = whole;
      looked.set(0, 0, 0);
    }
    const cast = sun.shadow.camera;
    if (next !== reach) {
      reach = next;
      cast.left = cast.bottom = -reach;
      cast.right = cast.top = reach;
      cast.near = 1;
      cast.far = reach * 4 + 80;
      cast.updateProjectionMatrix();
    }
    // The spot moves in whole points of the shadows' picture, or their edges would crawl.
    across.crossVectors(UP, sunWay).normalize();
    upward.crossVectors(sunWay, across);
    const point = (2 * reach) / SHADOW_MAP;
    // The coarser the shadows' picture, the further a slope has to be kept from shading itself.
    sun.shadow.normalBias = Math.max(0.05, point * 3.6);
    const aside = looked.dot(across);
    const up = looked.dot(upward);
    looked
      .addScaledVector(across, Math.round(aside / point) * point - aside)
      .addScaledVector(upward, Math.round(up / point) * point - up);
    sun.target.position.copy(looked);
    sun.target.updateMatrixWorld();
    sun.position.copy(looked).addScaledVector(sunWay, reach * 2 + 40);
  }

  /**
   * Lets everything that stands on the map throw a shadow and be shaded. What is drawn
   * without light, a ring or a mark, is no thing and throws none. Armies come and go, so
   * this is done again every frame; there is little to go through.
   */
  function shadeAll(): void {
    for (const part of standing) {
      part.traverse((piece) => {
        if (!(piece instanceof THREE.Mesh) || piece.material instanceof THREE.MeshBasicMaterial) return;
        // Some things are left out on purpose: the leaves of the trees from close by.
        if (piece.userData.unshaded === true) return;
        piece.castShadow = true;
        piece.receiveShadow = true;
      });
    }
  }

  /**
   * Brings everything that does not change from frame to frame up to date: colours, snow,
   * light, fields, felled trees, houses, banners and garrisons.
   */
  function showDay(current: GameState): void {
    seasonLook(current.tick, look);
    // Before the ground is painted: where the last tree of a tile is down, it is grass now.
    trees.fell(current.felled);
    fields.clear();
    for (const settlement of current.settlements) {
      for (const site of settlement.sites) {
        if (!isField(site, current.tick)) continue;
        fields.set(site.path[site.path.length - 1]!, 1 - site.bare / REGROW_DAYS);
      }
    }
    const snowOn = (x: number, y: number): number => terrain.snowOn(look, x, y);
    terrain.recolour(look, fields);
    painted += 1;
    crops.update(fields, look, snowOn);
    trees.recolour(look, snowOn);
    tufts.recolour(look, snowOn);
    works.recolour(snowOn);
    buildings.update(current, look);
    garrisons.update(current);
    terrain.water.color.copy(look.water);
    sky.copy(look.sky);
    sun.color.copy(look.sun);
    // Under rain or snow the sky is grey and the light flat.
    const falling = current.weather.sky;
    const light = falling === Sky.Rain ? RAIN_LIGHT : falling === Sky.Snow ? SNOW_LIGHT : 1;
    if (falling !== Sky.Clear) sky.lerp(falling === Sky.Rain ? RAIN_SKY : SNOW_SKY, OVERCAST);
    sun.intensity = look.sunStrength * light;
    skylight.intensity = SKY_LIGHT * light;
    paintSky();
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const seaSurface = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const onSea = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const lower = new THREE.Vector3();

  /** Where the point in `projected` is on screen, once it has been seen through the camera. */
  function onScreen(): ScreenPoint {
    const inFront = projected.z > -1 && projected.z < 1;
    const inPicture = Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1;
    return {
      x: ((projected.x + 1) / 2) * canvas.clientWidth,
      y: ((1 - projected.y) / 2) * canvas.clientHeight,
      visible: inFront && inPicture,
    };
  }

  function tileUnder(point: THREE.Vector3): TileRef | null {
    const x = Math.floor(point.x + half);
    const y = Math.floor(point.z + half);
    return x >= 0 && y >= 0 && x < world.size && y < world.size ? { x, y } : null;
  }

  /** Lays the four planes the island is cut off at along the sides of the board. */
  function fitSides(board: Board): void {
    const backX = Math.sin(board.yaw);
    const backZ = Math.cos(board.yaw);
    const rightX = Math.cos(board.yaw);
    const rightZ = -Math.sin(board.yaw);
    [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].forEach(([back, right], n) => {
      // The way out of the board through this side: the near, the far, the right and the left.
      const outX = back! * backX + right! * rightX;
      const outZ = back! * backZ + right! * rightZ;
      boardSides[n]!.normal.set(-outX, 0, -outZ);
      boardSides[n]!.constant = outX * board.x + outZ * board.z + board.reach * (1 + SIDE_SLACK);
    });
  }

  /** Whether a point of the scene, as seen from above, is on the board. */
  function onBoard(x: number, z: number): boolean {
    const slack = SIDE_SLACK * rig.board().reach;
    return boardSides.every((side) => side.normal.x * x + side.normal.z * z + side.constant - slack >= -ON_EDGE);
  }

  /** The first of what a ray meets of the land that is on the board, or undefined. */
  function landOnBoard(): THREE.Intersection | undefined {
    return raycaster.intersectObject(terrain.land, false).find((hit) => onBoard(hit.point.x, hit.point.z));
  }

  /** What is seen at a point of the canvas, in CSS pixels: a point of the land or of the sea. Null where it is sky. */
  function under(x: number, y: number): THREE.Vector3 | null {
    pointer.set((x / canvas.clientWidth) * 2 - 1, 1 - (y / canvas.clientHeight) * 2);
    raycaster.setFromCamera(pointer, rig.camera);
    const hit = landOnBoard();
    // Land above the waterline is touched directly. Anything lower is seen through the sea,
    // so there the water surface decides which tile is meant. Off the board there is nothing.
    if (hit && hit.point.y >= 0) return hit.point;
    const sea = raycaster.ray.intersectPlane(seaSurface, onSea);
    return sea && onBoard(sea.x, sea.z) ? sea : null;
  }

  return {
    camera: rig,
    capture(current) {
      people.capture(current);
      armies.capture(current);
      messengers.capture(current);
      flock.capture(current);
    },
    render(current, alpha, dtSeconds, looks) {
      const day = dayOf(current.tick);
      // Besides the turn of the day, anything the rules report (fields stripped, soldiers left
      // behind, a revolt) can change the picture, and so does a tree that is felled.
      if (day !== shownDay || current.nextReportId !== shownReports || current.felled.length !== shownFelled) {
        shownDay = day;
        shownReports = current.nextReportId;
        shownFelled = current.felled.length;
        showDay(current);
      }
      // Everyone's legs and arms go by the game's clock: faster when it runs fast, not at all when it stands.
      const gameSeconds = (current.tick + alpha) / TICKS_PER_SECOND;
      setFigureTime(gameSeconds);
      // The eye is moved first: only the people it will see are put into the picture.
      rig.update(dtSeconds);
      setFigureView(rig.camera);
      // Nobody walks through anybody. The soldiers who stand guard do not move for anyone.
      apart.begin(gameSeconds);
      for (let n = 0; n < garrisons.spots.length; n += 2) apart.block(garrisons.spots[n]!, garrisons.spots[n + 1]!, BODY);
      for (let n = 0; n < buildings.mills.length; n += 2) apart.block(buildings.mills[n]!, buildings.mills[n + 1]!, MILL_ROOM);
      // Nor through a sheep.
      flock.update(current, alpha);
      people.update(current, alpha);
      // Whoever has been killed since the last frame leaves the crowd he stood in, and his
      // spirit rises from the spot. Whoever was struck down and spared only leaves the fight.
      const fallen = watch.update(current);
      armies.update(current, alpha, fallen.armies, fallen.sparedArmies, ghosts.raise, shots);
      defenders.update(
        current,
        alpha,
        fallen.settlements,
        fallen.sparedSettlements,
        ghosts.raise,
        people.lastSeen,
      );
      fights.update(current, alpha);
      ghosts.update(current, alpha);
      messengers.update(current, alpha);
      shots.update(gameSeconds);
      works.update(current, alpha);
      // Rain and snow fall by the game's clock too.
      const passed = weatherAt < 0 ? 0 : Math.max(0, Math.min(0.5, gameSeconds - weatherAt));
      weatherAt = gameSeconds;
      weather.update(current.weather.sky, passed);
      // The sea runs with the game's clock too, but no faster than a sea does.
      terrain.swell(Math.min(passed, dtSeconds * 1.5));
      // The board as it is now: the island is cut off at its sides, and on its near side the
      // cut is drawn as the edge of the map is.
      const board = rig.board();
      fitSides(board);
      terrain.cutBoard(board);
      // Far enough to one side that slopes facing away from the sun fall into shade.
      aimSun(board);
      // Around the spot that is looked at, the trees stand in their boughs and leaves.
      const heading = rig.pose();
      trees.near(heading.x, heading.z, heading.distance);
      tufts.near(heading.x, heading.z, heading.distance);
      // And the corn stands in stalks, which the wind blows through by the game's clock.
      crops.near(heading.x, heading.z, heading.distance);
      crops.sway(gameSeconds);
      shadeAll();
      dome.position.copy(rig.camera.position);
      // The captains stand behind the far side of the board, wherever it is on the map.
      captains.update(looks, board, rig.camera.position, dtSeconds);
      renderer.setClearColor(sky);
      renderer.clear();
      // The sky first, whole; then the island, cut off at the sides of the board, with the
      // shadows; then, whole again, what stands outside the board or before it.
      renderer.clippingPlanes = [];
      rig.camera.layers.set(SKY_LAYER);
      renderer.render(scene, rig.camera);
      renderer.clippingPlanes = boardSides;
      rig.camera.layers.set(ISLAND_LAYER);
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, rig.camera);
      renderer.clippingPlanes = [];
      rig.camera.layers.set(ABOVE_LAYER);
      renderer.render(scene, rig.camera);
    },
    resize() {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height, false);
      const { bar, plates } = over();
      rig.resize(width, height, plates, bar);
    },
    pick(x, y) {
      const point = under(x, y);
      return point ? tileUnder(point) : null;
    },
    spot(x, y) {
      const point = under(x, y);
      return point && tileUnder(point) ? { x: point.x + half, y: point.z + half } : null;
    },
    project(x, y, lift) {
      projected.set(x - half, Math.max(0, surfaceY(world, x, y)) + lift, y - half);
      // What is off the board is not in the picture.
      const shown = onBoard(projected.x, projected.z);
      projected.project(rig.camera);
      const point = onScreen();
      point.visible = point.visible && shown;
      return point;
    },
    armySpot: (id) => armies.spot(id),
    armyHead(id) {
      if (!armies.crown(id, projected)) return null;
      const shown = onBoard(projected.x, projected.z);
      projected.project(rig.camera);
      const point = onScreen();
      point.visible = point.visible && shown;
      return point;
    },
    lookAt: (x, y, distance) => rig.focus(x - half, y - half, distance),
    glideTo: (x, y, closeTo) => rig.glideTo(x - half, y - half, closeTo),
    captainPlate(id) {
      if (!captains.span(id, projected, lower)) return null;
      projected.project(rig.camera);
      lower.project(rig.camera);
      const inFront = projected.z > -1 && projected.z < 1 && lower.z > -1 && lower.z < 1;
      // In the picture: not off to a side, his hips not above its upper edge, his head not
      // below its lower one.
      if (!inFront || Math.abs(projected.x) > 1 || lower.y > 1 || projected.y < -1) return null;
      return {
        x: ((projected.x + 1) / 2) * canvas.clientWidth,
        y: ((1 - projected.y) / 2) * canvas.clientHeight,
      };
    },
    captainAt(x, y) {
      pointer.set((x / canvas.clientWidth) * 2 - 1, 1 - (y / canvas.clientHeight) * 2);
      raycaster.setFromCamera(pointer, rig.camera);
      const met = captains.hit(raycaster);
      if (!met) return null;
      // A hill of the board in front of him is what was pressed, not he.
      const ground = landOnBoard();
      return ground && ground.distance < met.distance ? null : met.id;
    },
    pose() {
      const { x, z, yaw, distance } = rig.pose();
      return { x: x + half, y: z + half, yaw, distance };
    },
    restore(pose) {
      rig.restore({ x: pose.x - half, z: pose.y - half, yaw: pose.yaw, distance: pose.distance });
    },
    footprint() {
      // The corners of the board: far to the left, far to the right, near to the right and near
      // to the left, each so far back toward the eye and so far to the right.
      const { x, z, yaw, reach } = rig.board();
      return [
        [-1, -1],
        [-1, 1],
        [1, 1],
        [1, -1],
      ].map(([back, right]) => ({
        x: x + (back! * Math.sin(yaw) + right! * Math.cos(yaw)) * reach + half,
        y: z + (back! * Math.cos(yaw) - right! * Math.sin(yaw)) * reach + half,
      }));
    },
    get painted() {
      return painted;
    },
    paintMap: (pixels) => terrain.paint(look, fields, pixels),
    setSharp(sharp) {
      const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
      renderer.setPixelRatio(sharp ? ratio : ratio * FAST_SHARE);
      // Shadows are the dearest part of the picture: a fast one goes without them.
      sun.castShadow = sharp;
      if (canvas.clientWidth > 0 && canvas.clientHeight > 0) {
        renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
      }
    },
    setFalling(shown) {
      weather.group.visible = shown;
    },
  };
}
