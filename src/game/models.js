// Loads the Kenney Racing Kit models (CC0) used by the game.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Kenney Racing Kit (CC0): only trees and light posts are still used, for the scenery further out.
export const MODEL_NAMES = ['treeLarge', 'treeSmall', 'lightPostLarge'];
// City Circuit: towers and street props from 3dassets.dev "Arcology Towers and Skyways" (CC0).
const ARC_BASE = '/models/arcology/';
export const ARC_MODELS = ['atrium-section', 'bollard-row', 'canopy-shelter', 'corner-tower-section', 'crown-landing-deck', 'crown-mast', 'fusion-vent-stack', 'mechanical-floor', 'plaza-kiosk', 'podium-base', 'residential-section', 'service-core-shaft', 'setback-transition', 'signage-pylon-holographic', 'skybridge-straight-span', 'slim-spire-section', 'terraced-garden-section', 'vertical-wind-turbine', 'water-column'];
// 3dassets.dev "Formula Race Cars and Grand Prix Circuit" (CC0): track pieces, props and the car.
export const GP_MODELS = [
  'straight-10m', 'straight-20m', 'start-finish-straight', 'corner-90', 'corner-45', 'hairpin-180',
  'grandstand-straight', 'pit-garage-bay', 'start-light-gantry', 'tyre-wall-straight', 'marshal-hut', 'media-tower',
  'hospitality-tent', 'distance-board', 'timing-screen', 'broadcast-camera-crane', 'paddock-motorhome', 'podium', 'energy-barrier',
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

/** One InstancedMesh per mesh in the model, so N copies cost one draw call per material. */
export function instanced(model, matrices, { scale = 1, keepOrigin = false } = {}) {
  const group = new THREE.Group();
  model.updateMatrixWorld(true);
  // Kenney models have their origin at a corner: centre them on X/Z, keep the base at y = 0.
  const box = new THREE.Box3().setFromObject(model);
  const c = box.getCenter(new THREE.Vector3());
  // (keepOrigin: models that are already centred on their own stacking point, like the city tower sections)
  const s = new THREE.Matrix4().makeScale(scale, scale, scale).multiply(keepOrigin ? new THREE.Matrix4() : new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z));
  model.traverse((o) => {
    if (!o.isMesh) return;
    const im = new THREE.InstancedMesh(o.geometry, o.material, matrices.length);
    const local = new THREE.Matrix4().multiplyMatrices(s, o.matrixWorld);
    matrices.forEach((m, i) => im.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(m, local)));
    im.instanceMatrix.needsUpdate = true;
    im.frustumCulled = false;
    group.add(im);
  });
  return group;
}

// The racer is used at real size (5.4 m), matching the real-size track pieces (12 m road).
export const CAR_SCALE = 1;
export const WHEEL_RADIUS = 0.36 * CAR_SCALE;
// The racer's nose points along +Z (stated on its asset page), our forward direction.
export const KART_MODEL_YAW = 0;

/**
 * A player's car: the high-nose racer with its 'paint' bodywork in the player's colour.
 * Wheels spin (rotation.x) and the front ones steer (rotation.y); for models without wheel groups,
 * the wheel parts are regrouped under a pivot at the wheel centre. Returns a Group with userData.wheels.
 */
export function makeKartModel(models, color, carType = 'balanced') {
  const car = (models['racer_' + carType] || models.racer).clone(true);
  car.position.set(0, 0, 0);
  car.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    if (o.material.name === 'paint') o.material.color.set(color);
  });
  const wheels = {};
  for (const w of ['front-left', 'front-right', 'rear-left', 'rear-right']) {
    // The high-nose racer already groups each wheel under a node at the wheel centre.
    const group = car.getObjectByName('wheel-' + w);
    if (group && !group.isMesh) { group.rotation.order = 'YXZ'; wheels[w] = group; continue; }
    const parts = [];
    car.traverse((o) => { if (o.name.includes('/wheel-' + w + '/')) parts.push(o); });
    if (!parts.length) continue;
    const rubber = parts.find((o) => o.name.endsWith('/rubber')) || parts[0];
    const pivot = new THREE.Group();
    pivot.name = 'pivot-' + w;
    pivot.rotation.order = 'YXZ'; // steer around Y first, then spin around the axle
    pivot.position.set(rubber.position.x, rubber.position.y, rubber.position.z);
    const parent = rubber.parent;
    parent.add(pivot);
    for (const p of parts) {
      p.position.sub(pivot.position);
      pivot.add(p); // re-parent (removes it from its old parent)
    }
    wheels[w] = pivot;
  }
  const holder = new THREE.Group();
  holder.add(car);
  holder.scale.setScalar(CAR_SCALE);
  holder.rotation.y = KART_MODEL_YAW;
  const root = new THREE.Group();
  root.add(holder);
  root.userData.wheels = wheels;
  return root;
}
