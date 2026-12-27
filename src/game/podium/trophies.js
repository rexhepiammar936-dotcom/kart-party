// The three trophies. makeTrophy(place, materials, keep) returns a Group standing on y = 0.
//   1st: a tall two-handled cup with fluted bowl, laurel wings, a ring of studs and a wheel on top
//   2nd: a slender lidless cup with handles     3rd: a plate-shaped cup on a stem
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const lathe = (p, n = 40) => new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), n);
const at = (g, x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s)));
const tube = (pts, r, n = 20) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n, r, 9);
const merge = (list) => mergeGeometries(list.map((g) => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }));
const handle = (s, x, y, h, out) => tube([[s * x, y + h, 0], [s * (x + out), y + h * 1.04, 0], [s * (x + out * 1.15), y + h * 0.55, 0], [s * (x + out * 0.4), y + h * 0.18, 0], [s * x * 0.7, y, 0]], 0.055);

function gold() {
  const m = [lathe([[0, 0], [0.62, 0], [0.62, 0.1], [0.5, 0.16], [0.22, 0.26], [0.13, 0.5], [0.12, 0.72], [0.24, 0.8], [0.26, 0.9], [0.14, 0.98], [0.2, 1.06], [0.55, 1.3], [0.78, 1.72], [0.86, 2.2], [0.94, 2.26], [0.94, 2.33], [0.84, 2.33], [0.72, 1.76], [0, 1.4]], 56)];
  for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); m.push(tube([[c * 0.27, 1.1, s * 0.27], [c * 0.62, 1.36, s * 0.62], [c * 0.79, 1.7, s * 0.79]], 0.035, 8)); m.push(at(new THREE.SphereGeometry(0.045, 8, 6), c * 0.88, 2.12, s * 0.88)); }
  m.push(at(new THREE.TorusGeometry(0.8, 0.035, 8, 56), 0, 1.8, 0, Math.PI / 2), handle(1, 0.8, 1.32, 0.82, 0.55), handle(-1, 0.8, 1.32, 0.82, 0.55));
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) { const a = 0.25 + i * 0.21; m.push(at(new THREE.SphereGeometry(0.13, 10, 6).scale(1, 0.24, 0.5), s * (0.5 + Math.sin(a) * 0.62), 0.3 + (1 - Math.cos(a)) * 0.7, 0.14, 0, 0, s * (0.35 + a * 0.75))); } // laurel
  // a racing wheel on top, held by the lid
  m.push(lathe([[0.84, 2.33], [0.8, 2.4], [0.45, 2.52], [0.12, 2.58], [0.1, 2.7], [0, 2.7]].reverse(), 48), at(new THREE.TorusGeometry(0.34, 0.095, 10, 32), 0, 3.1, 0), at(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 14), 0, 3.1, 0, Math.PI / 2));
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3; m.push(at(new THREE.BoxGeometry(0.26, 0.06, 0.06), Math.cos(a) * 0.18, 3.1 + Math.sin(a) * 0.18, 0, 0, 0, a)); }
  return merge(m);
}
const silver = () => merge([lathe([[0, 0], [0.46, 0], [0.46, 0.09], [0.2, 0.18], [0.1, 0.42], [0.1, 0.72], [0.19, 0.8], [0.12, 0.9], [0.3, 1.04], [0.5, 1.4], [0.55, 1.95], [0.62, 2.02], [0.55, 2.04], [0.46, 1.42], [0, 1.1]], 44), at(new THREE.TorusGeometry(0.53, 0.025, 7, 44), 0, 1.6, 0, Math.PI / 2), handle(1, 0.52, 1.08, 0.74, 0.34), handle(-1, 0.52, 1.08, 0.74, 0.34)]);
const bronze = () => merge([lathe([[0, 0], [0.42, 0], [0.42, 0.09], [0.18, 0.17], [0.09, 0.38], [0.11, 0.56], [0.2, 0.63], [0.11, 0.7], [0.34, 0.8], [0.66, 1.05], [0.8, 1.34], [0.87, 1.38], [0.79, 1.41], [0.6, 1.12], [0, 0.88]], 44), at(new THREE.TorusGeometry(0.72, 0.024, 7, 44), 0, 1.2, 0, Math.PI / 2)]);

export function makeTrophy(place, mats, keep) {
  const g = new THREE.Group(), cup = new THREE.Mesh(keep([gold, silver, bronze][place]()), mats.metal[place]);
  const w = [1.5, 1.12, 1.05][place], h = [0.55, 0.36, 0.3][place];
  const base = new THREE.Mesh(keep(new THREE.CylinderGeometry(w * 0.5, w * 0.58, h, 8)), mats.marble), band = new THREE.Mesh(keep(new THREE.CylinderGeometry(w * 0.545, w * 0.555, h * 0.28, 8)), mats.metal[place]);
  base.position.y = h / 2; band.position.y = h * 0.45; cup.position.y = h;
  for (const m of [cup, base, band]) { m.castShadow = true; g.add(m); }
  g.userData.height = h + [3.55, 2.05, 1.42][place];
  return g;
}
