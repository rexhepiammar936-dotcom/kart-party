// The stage: polished floor, three layered platforms with a metal number and a name board each, the big
// WINNER screen on a truss, light towers, flags and the audience. Nothing here moves by itself; the
// ceremony (podium.js) animates what is returned.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { flagMaterial } from '../scenery.js';
import { PLACE, canvasTex, checkerTex, fitText } from './materials.js';

/** x, z: centre; w, d: size; h: height of the top above the floor. Order: 1st, 2nd (left), 3rd (right). */
export const PLATFORMS = [
  { x: 0, z: -1, w: 7.6, d: 9.2, h: 3.8 },
  { x: -7.3, z: 0.7, w: 6.5, d: 6.6, h: 2.85 },
  { x: 7.3, z: 0.7, w: 6.5, d: 6.6, h: 2.2 },
];
export const SCREEN = { w: 19, h: 5.6, y: 14.4, z: -9 };

const DIGITS = [
  [[0, 0.76], [0.3, 1], [0.58, 1], [0.58, 0], [0.28, 0], [0.28, 0.7], [0.1, 0.58]],
  [[0, 0.68], [0, 0.86], [0.14, 1], [0.62, 1], [0.76, 0.86], [0.76, 0.56], [0.64, 0.45], [0.3, 0.3], [0.3, 0.25], [0.76, 0.25], [0.76, 0], [0, 0], [0, 0.4], [0.12, 0.51], [0.47, 0.66], [0.47, 0.76], [0.29, 0.76], [0.29, 0.68]],
  [[0, 0.72], [0, 0.86], [0.14, 1], [0.62, 1], [0.76, 0.86], [0.76, 0.6], [0.66, 0.5], [0.76, 0.4], [0.76, 0.14], [0.62, 0], [0.14, 0], [0, 0.14], [0, 0.28], [0.29, 0.28], [0.29, 0.24], [0.47, 0.24], [0.47, 0.39], [0.22, 0.39], [0.22, 0.61], [0.47, 0.61], [0.47, 0.76], [0.29, 0.76], [0.29, 0.72]],
];
/** A block with cut-off front corners: grow makes it wider, y0..y1 its height. */
function slab(p, grow, y0, y1, cut = 1.1, bevel = 0.05) {
  const w = p.w / 2 + grow, d = p.d / 2 + grow, s = new THREE.Shape();
  [[-w, d], [w, d], [w, -d + cut], [w - cut, -d], [-w + cut, -d], [-w, -d + cut]].forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); // shape y = -z, so -d is the front
  return new THREE.ExtrudeGeometry(s, { depth: y1 - y0 - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 }).rotateX(-Math.PI / 2).translate(0, y0 + bevel, 0);
}

function platform(i, M, keep, tex) {
  const p = PLATFORMS[i], g = new THREE.Group(), add = (geos, mat, o = {}) => { const m = new THREE.Mesh(keep(geos.length > 1 ? mergeGeometries(geos) : geos[0]), mat); m.castShadow = o.cast !== false; m.receiveShadow = true; g.add(m); return m; };
  const front = p.d / 2;
  add([slab(p, 0.42, 0, 0.34), slab(p, 0.0, 0.52, p.h - 0.42)], M.body);                       // foot and core
  add([slab(p, 0.24, 0.32, 0.54), slab(p, 0.16, p.h - 0.44, p.h - 0.24)], M.metal[i]);           // two polished bands
  add([slab(p, 0.26, p.h - 0.22, p.h)], M.trim);                                                 // deck
  const edge = add([slab(p, 0.2, p.h - 0.26, p.h - 0.2, 1.1, 0.01)], M.glow[i], { cast: false }); // light line under the deck
  // checkered band across the top and racing stripes on the deck
  const uv = (geo, w, h) => { const u = geo.attributes.uv; for (let k = 0; k < u.count; k++) u.setXY(k, u.getX(k) * w, u.getY(k) * h); return geo; };
  add([uv(new THREE.PlaneGeometry(p.w - 1.7, 0.5).rotateX(-Math.PI / 2), (p.w - 1.7) / 1, 0.5).translate(0, p.h + 0.012, front - 0.12)], tex.checkMat, { cast: false });
  add([-1.72, -1.42, 1.42, 1.72].map((x) => new THREE.PlaneGeometry(0.16, p.d - 1.3).rotateX(-Math.PI / 2).translate(x, p.h + 0.01, -0.28)), M.brushed[i], { cast: false });
  // corner posts with a light on top of the foot
  add([-1, 1].map((s) => new THREE.CylinderGeometry(0.09, 0.09, p.h - 0.9, 12).translate(s * (p.w / 2 + 0.1), p.h / 2, front - 1.2)), M.metal[i]);
  // the big number, standing proud of the front
  const nh = Math.min(p.h - 1.12, 1.95), shape = new THREE.Shape(DIGITS[i].map(([x, y]) => new THREE.Vector2(x * nh + y * nh * 0.12, y * nh)));
  const num = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.03, bevelSegments: 2 });
  const nx = -p.w / 2 + 1.12, ny = 0.56 + (p.h - 1.0 - nh) / 2 + 0.03; num.translate(nx, ny, front + 0.02);
  add([num], M.metal[i]);
  // name board to its right (drawn in setBoard)
  const bx0 = nx + nh * 0.88 + 0.22, bw = p.w / 2 - 0.98 - bx0, bh = Math.min(p.h - 1.08, 1.75);
  const mat = keep(new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false })), board = new THREE.Mesh(keep(new THREE.PlaneGeometry(bw, bh)), mat);
  board.position.set(bx0 + bw / 2, 0.56 + (p.h - 1.0) / 2 + 0.02, front + 0.035); board.visible = false; g.add(board);
  g.position.set(p.x, 0, p.z);
  return { group: g, board, bw, bh, edge };
}
/** Name, time and kart on a platform's board. */
export function setBoard(pl, i, { name, time, kart, color }) {
  const m = pl.board.material; m.map?.dispose();
  const H = 300, W = Math.round((pl.bw / pl.bh) * H);
  m.map = canvasTex(W, H, (g) => {
    g.fillStyle = '#0c0d10'; g.beginPath(); g.roundRect(3, 3, W - 6, H - 6, 16); g.fill();
    g.fillStyle = color; g.fillRect(3, 24, 12, H - 48);
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#ffffff'; fitText(g, name, 38, 98, W - 66, 118, 850, 'italic');
    g.fillStyle = PLACE[i].css; const w = fitText(g, time, 38, 214, (W - 66) * (kart ? 0.6 : 1), 74, 750);
    if (kart) { g.fillStyle = '#a7aab3'; g.textAlign = 'right'; fitText(g, kart, W - 28, 216, W - 90 - w, 62, 650); }
  });
  m.needsUpdate = true;
}

/** @param q {shadows, reflect} */
export function makeStage(scene, M, keep, q) {
  // --- evening sky behind it all, warm near the horizon, with the lights of the grandstands ---
  const dome = new THREE.Mesh(keep(new THREE.SphereGeometry(100, 32, 16)), keep(new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 p; float h1(vec2 v){ return fract(sin(dot(v, vec2(127.1, 311.7))) * 43758.5); }
      void main(){ float h = p.y, a = atan(p.x, -p.z); vec3 c = mix(vec3(0.17, 0.075, 0.03), vec3(0.035, 0.03, 0.075), smoothstep(0.0, 0.32, h)); c = mix(c, vec3(0.006, 0.007, 0.018), smoothstep(0.25, 0.75, h));
        c += vec3(0.5, 0.24, 0.06) * exp(-h * 16.0) * (0.3 + 0.3 * cos(a)) * step(0.0, h);
        vec2 g = vec2(a * 42.0, h * 60.0), i = floor(g), f = fract(g) - 0.5; float r = h1(i); float band = smoothstep(0.02, 0.06, h) * smoothstep(0.24, 0.1, h);
        c += mix(vec3(1.0, 0.7, 0.35), vec3(0.6, 0.75, 1.0), h1(i + 7.0)) * step(0.9, r) * smoothstep(0.34, 0.0, length(f)) * band * 0.55;
        gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}` })));
  dome.renderOrder = -1; scene.add(dome);
  // --- floor: dark and polished; a mirror just underneath shows through a little ---
  const floor = new THREE.Mesh(keep(new THREE.CircleGeometry(90, 64).rotateX(-Math.PI / 2)), keep(new THREE.MeshStandardMaterial({ color: 0x2a2e3d, metalness: 0.1, roughness: 0.42, transparent: q.reflect, opacity: q.reflect ? 0.86 : 1, envMap: scene.environment, envMapIntensity: 0.12 }))); // own strength: the warm lamps would turn it brown
  floor.receiveShadow = true; scene.add(floor);
  let mirror = null;
  if (q.reflect) { mirror = new Reflector(keep(new THREE.CircleGeometry(34, 40)), { textureWidth: 768, textureHeight: 432, clipBias: 0.002, multisample: 0 }); mirror.rotation.x = -Math.PI / 2; mirror.position.y = -0.03; scene.add(mirror); keep(mirror); }
  const ring = (r0, r1, mat, y = 0.012) => { const m = new THREE.Mesh(keep(new THREE.RingGeometry(r0, r1, 96).rotateX(-Math.PI / 2)), mat); m.position.y = y; scene.add(m); return m; };
  const checkMat = keep(new THREE.MeshStandardMaterial({ map: keep(checkerTex(2, 2)), roughness: 0.5 }));
  const cr = ring(14.4, 15.6, keep(new THREE.MeshBasicMaterial({ map: keep(checkerTex(2, 2)), color: 0x9a9a9a }))); { const u = cr.geometry.attributes.uv, p = cr.geometry.attributes.position; for (let i = 0; i < u.count; i++) { const x = p.getX(i), z = p.getZ(i); u.setXY(i, (Math.atan2(z, x) / (2 * Math.PI)) * 76, Math.hypot(x, z) > 15 ? 1 : 0); } }
  const rim = keep(new THREE.MeshBasicMaterial({ color: 0xf6b81a })); ring(15.7, 15.85, rim); ring(14.1, 14.2, rim);

  const platforms = PLATFORMS.map((_, i) => platform(i, M, keep, { checkMat }));
  for (const p of platforms) scene.add(p.group);
  // turntable under the winner
  const table = new THREE.Group(), disc = new THREE.Mesh(keep(new THREE.CylinderGeometry(3.2, 3.3, 0.1, 56)), M.trim), lip = new THREE.Mesh(keep(new THREE.TorusGeometry(3.25, 0.05, 8, 64).rotateX(Math.PI / 2)), M.glow[0]);
  disc.position.y = 0.05; lip.position.y = 0.08; disc.receiveShadow = true; table.add(disc, lip); table.position.set(0, PLATFORMS[0].h, 0.95); platforms[0].group.add(table);

  // --- WINNER screen on a truss ---
  const S = SCREEN, wall = new THREE.Group(); scene.add(wall);
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z), truss = [];
  const beam = (x0, y0, x1, y1, z) => { const L = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0), n = Math.round(L / 1.1); for (const o of [-0.32, 0.32]) truss.push(new THREE.CylinderGeometry(0.07, 0.07, L, 7).rotateZ(Math.PI / 2).translate(0, o, 0).rotateZ(a).translate((x0 + x1) / 2, (y0 + y1) / 2, z)); for (let i = 0; i < n; i++) truss.push(new THREE.CylinderGeometry(0.035, 0.035, Math.hypot(L / n, 0.64), 5).rotateZ(Math.PI / 2 + (i % 2 ? 1 : -1) * Math.atan2(0.64, L / n)).translate(-L / 2 + (i + 0.5) * (L / n), 0, 0).rotateZ(a).translate((x0 + x1) / 2, (y0 + y1) / 2, z)); };
  for (const s of [-1, 1]) beam(s * (S.w / 2 + 1.1), 0, s * (S.w / 2 + 1.1), S.y + S.h / 2 + 0.8, S.z - 0.5);
  beam(-S.w / 2 - 1.1, S.y + S.h / 2 + 0.85, S.w / 2 + 1.1, S.y + S.h / 2 + 0.85, S.z - 0.5);
  wall.add(new THREE.Mesh(keep(mergeGeometries(truss)), M.truss));
  wall.add(new THREE.Mesh(keep(box(S.w + 0.5, S.h + 0.5, 0.4, 0, S.y, S.z - 0.3)), M.body));
  const frame = new THREE.Mesh(keep(mergeGeometries([box(S.w + 0.62, 0.1, 0.1, 0, S.y + S.h / 2 + 0.2, S.z), box(S.w + 0.62, 0.1, 0.1, 0, S.y - S.h / 2 - 0.2, S.z), box(0.1, S.h + 0.5, 0.1, -S.w / 2 - 0.26, S.y, S.z), box(0.1, S.h + 0.5, 0.1, S.w / 2 + 0.26, S.y, S.z)])), keep(new THREE.MeshBasicMaterial({ color: 0x000000 })));
  wall.add(frame);
  const screenMat = keep(new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false })), screen = new THREE.Mesh(keep(new THREE.PlaneGeometry(S.w, S.h)), screenMat);
  screen.position.set(0, S.y, S.z - 0.06); wall.add(screen);

  // --- flags: checkered, on tall poles either side ---
  const cloth = [], poles = [];
  for (const [x, z, h] of [[-13.4, -3, 9.5], [13.4, -3, 9.5], [-16.2, -6, 11.5], [16.2, -6, 11.5]]) { const c = new THREE.PlaneGeometry(3.4, 2.1, 14, 3), u = c.attributes.uv; c.translate(1.7, 0, 0); void u; if (x > 0) c.rotateY(Math.PI); cloth.push(c.translate(x, h - 1.3, z)); poles.push(new THREE.CylinderGeometry(0.07, 0.1, h, 10).translate(x, h / 2, z), new THREE.SphereGeometry(0.17, 12, 8).translate(x, h + 0.08, z)); }
  const fm = keep(flagMaterial()); fm.vertexColors = false; fm.map = keep(checkerTex(10, 6));
  scene.add(new THREE.Mesh(keep(mergeGeometries(cloth)), fm), new THREE.Mesh(keep(mergeGeometries(poles)), M.metal[0]));

  // --- audience: dark heads and shoulders behind barriers, with a few phone lights ---
  const N = 210, crowd = new THREE.InstancedMesh(keep(mergeGeometries([new THREE.SphereGeometry(0.26, 8, 6).translate(0, 0.62, 0), new THREE.CapsuleGeometry(0.32, 0.5, 3, 8).translate(0, 0, 0)])), keep(new THREE.MeshLambertMaterial({ color: 0xffffff })), N), m4 = new THREE.Matrix4(), col = new THREE.Color(), spots = [];
  for (let i = 0; i < N; i++) { const a = Math.PI * (0.06 + 0.88 * ((i * 0.618) % 1)), r = 20 + (i % 5) * 1.5, x = -Math.cos(a) * r * 1.25, z = -Math.sin(a) * r * 0.8 - 1, y = 0.7 + (i % 5) * 0.55; crowd.setMatrixAt(i, m4.makeTranslation(x, y, z)); spots.push([x, y, z]); crowd.setColorAt(i, col.setHSL([0.02, 0.12, 0.58, 0.35, 0.8, 0.5][i % 6], 0.45, 0.13 + (i % 4) * 0.035)); }
  scene.add(crowd);
  const rail = new THREE.Mesh(keep(new THREE.TorusGeometry(1, 0.004, 5, 80, Math.PI * 0.92)), M.metal[0]); rail.scale.set(23.6, 15, 23); rail.rotation.set(-Math.PI / 2, 0, Math.PI * 0.04); rail.position.set(0, 1.25, -0.6); scene.add(rail);
  return { platforms, table, screenMat, frameMat: frame.material, rim, crowd, spots, flags: fm, mirror };
}
/** The WINNER screen's picture. Everything keeps a wide margin, and long names shrink to fit. */
export function setScreen(st, { title, name, time, kart, color }) {
  st.screenMat.map?.dispose();
  st.screenMat.map = canvasTex(1536, Math.round(1536 * SCREEN.h / SCREEN.w), (g, W, H) => {
    const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#1a1b21'); bg.addColorStop(0.5, '#2b2419'); bg.addColorStop(1, '#1a1b21'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.save(); g.globalAlpha = 0.5; for (const s of [0, 1]) for (let y = 0; y < 15; y++) for (let x = 0; x < 5; x++) { if ((x + y) & 1) continue; g.fillStyle = `rgba(246,184,26,${0.5 - x * 0.1})`; const q = 32; g.fillRect(s ? W - (x + 1) * q : x * q, y * q, q, q); } g.restore();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const gold = g.createLinearGradient(0, 60, 0, 190); gold.addColorStop(0, '#fff3c0'); gold.addColorStop(0.5, '#ffc93a'); gold.addColorStop(1, '#d98a12');
    g.fillStyle = '#c9cbd2'; fitText(g, title, W / 2, 36, W - 420, 36, 650);
    g.fillStyle = gold; g.shadowColor = '#000c'; g.shadowBlur = 14; fitText(g, 'WINNER', W / 2, 134, W - 420, 142, 900, 'italic');
    g.fillStyle = color; g.fillRect(W / 2 - 330, 208, 660, 8);
    g.fillStyle = '#ffffff'; fitText(g, name, W / 2, 298, W - 400, 142, 850, 'italic');
    g.shadowBlur = 0; g.fillStyle = '#ffd98a'; fitText(g, [time, kart].filter(Boolean).join('   '), W / 2, 408, W - 420, 52, 700);
  });
  st.screenMat.needsUpdate = true;
}
