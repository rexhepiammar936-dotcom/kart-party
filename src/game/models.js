// Loads the Kenney Racing Kit models (CC0) used by the game.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const MODEL_NAMES = [
  'treeLarge', 'treeSmall', 'grandStand', 'grandStandCovered', 'flagCheckers', 'flagRed', 'flagGreen',
  'bannerTowerRed', 'bannerTowerGreen', 'overheadLights', 'tent', 'tentClosed', 'lightPostLarge', 'pylon', 'pitsGarage', 'radarEquipment',
];

const BASE = '/models/racing-kit/';
// The player's car: "Current ground-effect racer" from 3dassets.dev (CC0), extracted to its own file.
const CAR_URL = '/models/gp/ground-effect-racer.glb';
let cache = null;

export function loadModels(onProgress) {
  if (cache) return cache;
  const loader = new GLTFLoader();
  const urls = [...MODEL_NAMES.map((n) => [n, BASE + n + '.glb']), ['racer', CAR_URL]];
  let done = 0;
  cache = Promise.all(urls.map(([n, url]) => loader.loadAsync(url).then((g) => {
    done++;
    onProgress?.(done / urls.length);
    return [n, g.scene];
  }))).then((list) => Object.fromEntries(list));
  return cache;
}

/** One InstancedMesh per mesh in the model, so N copies cost one draw call per material. */
export function instanced(model, matrices, { scale = 1 } = {}) {
  const group = new THREE.Group();
  model.updateMatrixWorld(true);
  // Kenney models have their origin at a corner: centre them on X/Z, keep the base at y = 0.
  const box = new THREE.Box3().setFromObject(model);
  const c = box.getCenter(new THREE.Vector3());
  const s = new THREE.Matrix4().makeScale(scale, scale, scale).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z));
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

// The racer is 5.4 m long in real size; scaled so it is about 3.6 m, matching the game's kart physics.
export const CAR_SCALE = 0.67;
export const WHEEL_RADIUS = 0.36 * CAR_SCALE;
// The racer's front wheels are at +Z, so it already faces our forward direction (+Z).
export const KART_MODEL_YAW = 0;

/**
 * A player's car: the ground-effect racer with its 'paint' bodywork in the player's colour.
 * Each wheel's parts are regrouped under a pivot at the wheel centre so the wheels can spin
 * (rotation.x) and the front ones can steer (rotation.y). Returns a Group with userData.wheels.
 */
export function makeKartModel(models, color) {
  const car = models.racer.clone(true);
  car.position.set(0, 0, 0);
  car.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    if (o.material.name === 'paint') o.material.color.set(color);
  });
  const wheels = {};
  for (const w of ['front-left', 'front-right', 'rear-left', 'rear-right']) {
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
