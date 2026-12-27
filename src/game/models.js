// Loads the Kenney Racing Kit models (CC0) used by the game.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { kartMaterial } from './kart-material.js';
import { KARTS } from '../shared/config.js';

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
const KART_BASE = '/models/karts/'; // our own designs, see scripts/karts
let cache = null;

export function loadModels(onProgress) {
  if (cache) return cache;
  const loader = new GLTFLoader();
  const urls = [...MODEL_NAMES.map((n) => [n, BASE + n + '.glb']), ...GP_MODELS.map((n) => [n, GP_BASE + n + '.glb']), ...Object.keys(KARTS).map((id) => ['kart:' + id, KART_BASE + id + '.glb']),
    ...ARC_MODELS.map((n) => ['arc:' + n, ARC_BASE + n + '.glb'])];
  let done = 0;
  cache = Promise.all(urls.map(([n, url]) => loader.loadAsync(url).then((g) => {
    done++;
    onProgress?.(done / urls.length);
    return [n, g.scene];
  }))).then((list) => Object.fromEntries(list));
  return cache;
}

// ---- karts ----
// Each kart file has a body, a driver and four wheels (every wheel with its own pivot), each in a full and a
// "~far" version, and markers where the exhausts end. Geometry is read once and shared by every kart.
const WHEELS = ['front-left', 'front-right', 'rear-left', 'rear-right'];
const protos = {};
function kartProto(models, id) {
  if (protos[id]) return protos[id];
  const scene = models['kart:' + id];
  scene.updateMatrixWorld(true);
  const root = scene.children[0], geo = (name, moveToKart) => {
    const node = root.children.find((c) => c.userData.name === name || c.name === name.replace('~', '')) , mesh = node.children[0], src = mesh.geometry, g = new THREE.BufferGeometry();
    // positions are stored as whole half-millimetres: turn them into metres once
    const p = src.attributes.position, out = new Float32Array(p.count * 3), s = mesh.scale.x, o = moveToKart ? node.position : ZERO;
    for (let i = 0; i < p.count; i++) { out[i * 3] = p.getX(i) * s + o.x; out[i * 3 + 1] = p.getY(i) * s + o.y; out[i * 3 + 2] = p.getZ(i) * s + o.z; }
    g.setAttribute('position', new THREE.BufferAttribute(out, 3));
    for (const k of ['normal', 'color', '_pbr']) g.setAttribute(k, src.attributes[k]);
    g.setIndex(src.index); g.computeBoundingSphere(); g.computeBoundingBox();
    return { g, at: node.position.clone() };
  };
  const box = new THREE.Box3(), pr = { body: geo('body', true).g, bodyFar: geo('body~far', true).g, driver: geo('driver', true).g, driverFar: geo('driver~far', true).g, wheels: {}, exhausts: [], box };
  for (const w of WHEELS) { const a = geo('wheel-' + w); pr.wheels[w] = { near: a.g, far: geo('wheel-' + w + '~far').g, at: a.at, r: w[0] === 'f' ? root.userData.frontRadius : root.userData.rearRadius }; }
  for (const c of root.children) if (c.name.startsWith('exhaust')) pr.exhausts.push(c.position.clone());
  box.union(pr.body.boundingBox).union(pr.driver.boundingBox);
  return (protos[id] = pr);
}
const ZERO = new THREE.Vector3();

/**
 * A player's kart in the player's colour. Returns a Group with userData:
 *   chassis   leans and dips on its suspension (body + driver) while the wheels stay on the road
 *   driver    the racer, for small movements of their own
 *   wheels    {name: mesh}, spin = rotation.x, steer = rotation.y; mesh.userData = {r: radius, y: rest height}
 *   exhausts  [Vector3], brake(on), detail(near): full model or the light one, box: size
 */
export function makeKartModel(models, color, id = 'classic') {
  const pr = kartProto(models, models['kart:' + id] ? id : 'classic');
  const mat = kartMaterial(color), root = new THREE.Group(), chassis = new THREE.Group(), wheels = {};
  root.add(chassis);
  const mesh = (g, parent) => { const m = new THREE.Mesh(g, mat); m.receiveShadow = true; parent.add(m); return m; };
  const body = mesh(pr.body, chassis), driver = mesh(pr.driver, chassis);
  for (const [w, q] of Object.entries(pr.wheels)) {
    const m = wheels[w] = mesh(q.near, root);
    m.position.copy(q.at); m.rotation.order = 'YXZ'; // steer around Y first, then spin around the axle
    m.userData = { r: q.r, y: q.at.y };
  }
  let near = true;
  root.userData = { chassis, driver, wheels, mat, exhausts: pr.exhausts, box: pr.box, rear: pr.wheels['rear-left'].at,
    brake: (on) => { mat.userData.kart.uBrake.value = on ? 1 : 0; },
    detail: (full) => {
      if (full === near) return;
      near = full;
      body.geometry = full ? pr.body : pr.bodyFar; driver.geometry = full ? pr.driver : pr.driverFar;
      for (const w of WHEELS) wheels[w].geometry = full ? pr.wheels[w].near : pr.wheels[w].far;
    } };
  return root;
}
/** Frees a kart's own material (its geometry is shared and stays). */
export function disposeKartModel(root) { root.userData.mat.dispose(); }
