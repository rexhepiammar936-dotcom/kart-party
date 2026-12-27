// Loads the Kenney Racing Kit models (CC0) used by the game.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeColored } from './static-batch.js';

// Kenney Racing Kit (CC0): only the light posts are still used (plants are made in scenery.js).
export const MODEL_NAMES = ['lightPostLarge'];
// City Circuit: towers and street props from 3dassets.dev "Arcology Towers and Skyways" (CC0).
const ARC_BASE = '/models/arcology/';
export const ARC_MODELS = ['atrium-section', 'bollard-row', 'canopy-shelter', 'corner-tower-section', 'crown-landing-deck', 'crown-mast', 'fusion-vent-stack', 'mechanical-floor', 'plaza-kiosk', 'podium-base', 'residential-section', 'service-core-shaft', 'setback-transition', 'signage-pylon-holographic', 'skybridge-straight-span', 'slim-spire-section', 'terraced-garden-section', 'vertical-wind-turbine', 'water-column'];
// 3dassets.dev "Formula Race Cars and Grand Prix Circuit" (CC0): track pieces, props and the car.
export const GP_MODELS = [
  'straight-10m', 'straight-20m', 'start-finish-straight', 'corner-90', 'corner-45', 'hairpin-180',
  'grandstand-straight', 'pit-garage-bay', 'start-light-gantry', 'marshal-hut', 'media-tower',
  'hospitality-tent', 'distance-board', 'timing-screen', 'broadcast-camera-crane', 'paddock-motorhome', 'podium',
];

const BASE = '/models/racing-kit/';
const GP_BASE = '/models/gp/';
// The players' car: "1990s high-nose racer" from the same 3dassets.dev pack (CC0).
const CAR_URL = GP_BASE + 'high-nose-racer.glb';
// One look per car type (same pack, CC0): Balanced = high-nose racer, Speed = the low ground-effect
// racer, Grip = the wide wedge-airbox racer.
const CAR_TYPE_MODELS = { racer_speed: GP_BASE + 'ground-effect-racer.glb', racer_grip: GP_BASE + 'wedge-airbox-racer.glb' };
let cache = null;

export function loadModels(onProgress) {
  if (cache) return cache;
  const loader = new GLTFLoader();
  const urls = [...MODEL_NAMES.map((n) => [n, BASE + n + '.glb']), ...GP_MODELS.map((n) => [n, GP_BASE + n + '.glb']), ['racer', CAR_URL], ...Object.entries(CAR_TYPE_MODELS),
    ...ARC_MODELS.map((n) => ['arc:' + n, ARC_BASE + n + '.glb'])];
  let done = 0;
  cache = Promise.all(urls.map(([n, url]) => loader.loadAsync(url).then((g) => {
    done++;
    onProgress?.(done / urls.length);
    return [n, g.scene];
  }))).then((list) => Object.fromEntries(list));
  return cache;
}

// The racer is used at real size (5.4 m), matching the real-size track pieces (12 m road).
export const CAR_SCALE = 1;
export const WHEEL_RADIUS = 0.36 * CAR_SCALE;
// The racer's nose points along +Z (stated on its asset page), our forward direction.
export const KART_MODEL_YAW = 0;

/** The car's parts as loaded: clones the model and finds (or makes) one pivot per wheel. */
function carParts(models, carType) {
  const car = (models['racer_' + carType] || models.racer).clone(true);
  car.position.set(0, 0, 0);
  const wheels = {};
  for (const w of WHEELS) {
    // The high-nose racer already groups each wheel under a node at the wheel centre.
    const group = car.getObjectByName('wheel-' + w);
    if (group && !group.isMesh) { wheels[w] = group; continue; }
    const parts = [];
    car.traverse((o) => { if (o.name.includes('/wheel-' + w + '/')) parts.push(o); });
    if (!parts.length) continue;
    const rubber = parts.find((o) => o.name.endsWith('/rubber')) || parts[0];
    const pivot = new THREE.Group();
    pivot.position.copy(rubber.position);
    rubber.parent.add(pivot);
    for (const p of parts) { p.position.sub(pivot.position); pivot.add(p); }
    wheels[w] = pivot;
  }
  const holder = new THREE.Group();
  holder.add(car); holder.scale.setScalar(CAR_SCALE); holder.rotation.y = KART_MODEL_YAW;
  holder.updateMatrixWorld(true);
  return { holder, wheels };
}
const WHEELS = ['front-left', 'front-right', 'rear-left', 'rear-right'];

// Merged geometry per car type, made once and shared by every car of every race: the ~27 meshes of a
// model become 4 body parts (paint, metal, matte, glass) and 1 mesh per wheel.
const protoCache = {};
function carProto(models, carType) {
  if (protoCache[carType]) return protoCache[carType];
  const { holder, wheels } = carParts(models, carType);
  const isWheel = new Map();
  for (const [w, node] of Object.entries(wheels)) node.traverse((o) => isWheel.set(o, w));
  const body = { paint: [], metal: [], matte: [], glass: [] }, wheel = {}, white = new THREE.Color(1, 1, 1);
  const box = new THREE.Box3();
  holder.traverse((o) => {
    if (!o.isMesh) return;
    const w = isWheel.get(o), name = o.material.name;
    if (w) {
      const c = new THREE.Vector3().setFromMatrixPosition(wheels[w].matrixWorld);
      const e = (wheel[w] ||= { pos: c, items: [] });
      e.items.push({ geo: o.geometry, matrix: new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z).multiply(o.matrixWorld), color: name === 'rubber' ? TYRE : name === 'alloy' ? RIM : o.material.color });
    } else {
      const cls = name === 'paint' ? 'paint' : name === 'glass' ? 'glass' : name === 'steel' || name === 'alloy' ? 'metal' : 'matte';
      body[cls].push({ geo: o.geometry, matrix: o.matrixWorld.clone(), color: cls === 'paint' ? white : o.material.color });
      box.expandByObject(o);
    }
  });
  const proto = { body: {}, wheel: {}, box };
  for (const [k, items] of Object.entries(body)) if (items.length) proto.body[k] = mergeColored(items);
  for (const [w, e] of Object.entries(wheel)) proto.wheel[w] = { pos: e.pos, geo: mergeColored(e.items) };
  return (protoCache[carType] = proto);
}
const TYRE = new THREE.Color(0x1a1a1d), RIM = new THREE.Color(0xd8dde2);
const lightGeo = new THREE.BoxGeometry(0.34, 0.1, 0.06);

/**
 * A player's car in the player's colour. Returns a Group with userData {wheels, chassis, brake, mats}:
 * the chassis leans and dips on its suspension while the wheels stay on the road, wheels spin
 * (rotation.x) and the front ones steer (rotation.y), and `brake` is the tail light's material.
 */
export function makeKartModel(models, color, carType = 'balanced') {
  const type = models['racer_' + carType] ? carType : 'balanced';
  const proto = carProto(models, type);
  const mats = {
    paint: new THREE.MeshStandardMaterial({ color, roughness: 0.22, metalness: 0.25, vertexColors: true }),
    metal: new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.75, vertexColors: true }),
    matte: new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, vertexColors: true }),
    glass: new THREE.MeshStandardMaterial({ roughness: 0.08, metalness: 0.6, vertexColors: true }),
  };
  mats.paint.emissive.set(color); mats.paint.emissiveIntensity = 0.1; // keeps the player's colour readable in shade
  const root = new THREE.Group(), chassis = new THREE.Group(), wheels = {};
  root.add(chassis);
  for (const [k, geo] of Object.entries(proto.body)) { const m = new THREE.Mesh(geo, mats[k]); m.receiveShadow = true; chassis.add(m); }
  for (const [w, { pos, geo }] of Object.entries(proto.wheel)) {
    const m = new THREE.Mesh(geo, mats.matte);
    m.position.copy(pos); m.rotation.order = 'YXZ'; // steer around Y first, then spin around the axle
    root.add(m); wheels[w] = m;
  }
  const brake = new THREE.MeshBasicMaterial({ color: 0x4a0806 });
  const light = new THREE.Mesh(lightGeo, brake);
  light.position.set(0, 0.42, proto.box.min.z - 0.01);
  chassis.add(light);
  root.userData = { wheels, chassis, brake, mats };
  return root;
}
/** Frees a car's own materials (its geometry is shared and stays). */
export function disposeKartModel(root) { for (const m of Object.values(root.userData.mats || {})) m.dispose(); root.userData.brake?.dispose(); }
