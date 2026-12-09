// Loads the Kenney Racing Kit models (CC0) used by the game.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const MODEL_NAMES = [
  'raceCarWhite', 'treeLarge', 'treeSmall', 'grandStand', 'grandStandCovered', 'flagCheckers', 'flagRed', 'flagGreen',
  'bannerTowerRed', 'bannerTowerGreen', 'overheadLights', 'tent', 'tentClosed', 'lightPostLarge', 'pylon', 'pitsGarage', 'radarEquipment',
];

const BASE = '/models/racing-kit/';
let cache = null;

export function loadModels(onProgress) {
  if (cache) return cache;
  const loader = new GLTFLoader();
  let done = 0;
  cache = Promise.all(MODEL_NAMES.map((n) => loader.loadAsync(BASE + n + '.glb').then((g) => {
    done++;
    onProgress?.(done / MODEL_NAMES.length);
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

/** A kart: Kenney race car tinted in the player's colour, centred, facing +Z, about 3.4 m long. */
export function makeKartModel(models, color) {
  const car = models.raceCarWhite.clone(true);
  car.traverse((o) => {
    if (o.isMesh) {
      o.material = o.material.clone();
      if (o.material.name === 'grey') o.material.color.set(color); // the white car's body
    }
  });
  const box = new THREE.Box3().setFromObject(car);
  const c = box.getCenter(new THREE.Vector3());
  car.position.set(-c.x, -box.min.y, -c.z);
  const holder = new THREE.Group();
  holder.add(car);
  holder.scale.setScalar(2.3);
  holder.rotation.y = KART_MODEL_YAW;
  const root = new THREE.Group();
  root.add(holder);
  return root;
}

// The Kenney car already faces +Z (our forward), checked with a side-view render.
export const KART_MODEL_YAW = 0;
