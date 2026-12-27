// Themed scenery: plants, rocks, crowds, flags, banners, fences and arches. Everything is simple
// Three.js geometry in plain colours, baked into the static batch (static-batch.js), so it costs
// almost nothing per item. Purely visual: nothing here touches the track's path or collisions.
import * as THREE from 'three';

const G = {}; // shared source geometries (never drawn themselves, only baked)
const geo = (name, make) => (G[name] ||= make());
const flat = (g) => { const n = g.index ? g.toNonIndexed() : g; n.computeVertexNormals(); return n; };
const blob = () => geo('blob', () => flat(new THREE.IcosahedronGeometry(1, 1)));
const rockG = () => geo('rock', () => { const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const f = 0.82 + 0.3 * Math.abs(Math.sin(p.getX(i) * 9 + p.getY(i) * 5 + p.getZ(i) * 7)); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f); } g.computeVertexNormals(); return g; });
const trunk = () => geo('trunk', () => new THREE.CylinderGeometry(0.7, 1, 1, 6).translate(0, 0.5, 0));
const cone = () => geo('cone', () => flat(new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0)));
const box = () => geo('box', () => new THREE.BoxGeometry(1, 1, 1));
const cyl = () => geo('cyl', () => new THREE.CylinderGeometry(1, 1, 1, 10));
const leaf = () => geo('leaf', () => { // palm leaf: a bent strip along +X
  const g = new THREE.PlaneGeometry(1, 0.32, 4, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, 0.28 * x - 0.75 * x * x); p.setZ(i, p.getZ(i) * (1.1 - x)); }
  g.computeVertexNormals();
  const back = g.clone(), ix = back.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; }
  const a = g.toNonIndexed(), b = back.toNonIndexed(), pos = new Float32Array(a.attributes.position.array.length * 2), nor = new Float32Array(pos.length);
  pos.set(a.attributes.position.array); pos.set(b.attributes.position.array, pos.length / 2); nor.set(a.attributes.normal.array); nor.set(a.attributes.normal.array, pos.length / 2);
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); return out;
});
const person = () => geo('person', () => { // spectator: body + head; 
  const b = new THREE.BoxGeometry(0.36, 0.5, 0.26).translate(0, 0.25, 0); return b; });
const head = () => geo('head', () => new THREE.BoxGeometry(0.2, 0.22, 0.2).translate(0, 0.62, 0));
const cloth = () => geo('cloth', () => new THREE.PlaneGeometry(2.2, 1.3, 6, 1).translate(1.1, 0, 0));

const T = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
const TRS = (x, y, z, ry, sx, sy = sx, sz = sx, rx = 0, rz = 0) => new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz));
const C = (hex) => new THREE.Color(hex);
const pick = (a, r) => a[Math.floor(r() * a.length) % a.length];

// ---- plants and rocks: fn(batch, x, y, z, size, rnd, palette) ----
const PLANTS = {
  broadleaf(b, x, y, z, s, r, p) {
    const h = (2.2 + r() * 1.4) * s, c = C(pick(p.leaves, r));
    b.addGeo(trunk(), TRS(x, y, z, 0, 0.3 * s, h, 0.3 * s), C(p.bark));
    const w = (1.7 + r() * 0.7) * s;
    b.addGeo(blob(), TRS(x, y + h + w * 0.55, z, r() * 6, w, w * 0.95, w), c);
    b.addGeo(blob(), TRS(x + w * 0.55, y + h + w * 0.1, z + w * 0.3, r() * 6, w * 0.62), c.clone().multiplyScalar(0.86));
  },
  pine(b, x, y, z, s, r, p) {
    const h = (6 + r() * 4) * s, c = C(pick(p.leaves, r));
    b.addGeo(trunk(), TRS(x, y, z, 0, 0.26 * s, h * 0.3, 0.26 * s), C(p.bark));
    for (let i = 0; i < 3; i++) {
      const w = (2.1 - i * 0.55) * s, y0 = y + h * (0.16 + i * 0.24);
      b.addGeo(cone(), TRS(x, y0, z, r() * 6, w, h * 0.4, w), c);
      if (p.snow) b.addGeo(cone(), TRS(x, y0 + h * 0.17, z, r() * 6, w * 0.62, h * 0.25, w * 0.62), C('#ffffff'));
    }
  },
  palm(b, x, y, z, s, r, p) {
    const h = (6 + r() * 3) * s, lean = (r() - 0.5) * 0.3, ry = r() * 6.28;
    b.addGeo(trunk(), TRS(x, y, z, ry, 0.24 * s, h, 0.24 * s, 0, lean), C(p.bark));
    const tx = x - Math.sin(lean) * h * Math.cos(ry), tz = z + Math.sin(lean) * h * Math.sin(ry), ty = y + Math.cos(lean) * h;
    for (let i = 0; i < 8; i++) b.addGeo(leaf(), TRS(tx, ty, tz, i * 0.785 + ry, 3.4 * s), C(pick(p.leaves, r)));
    for (let i = 0; i < 3; i++) b.addGeo(blob(), TRS(tx + Math.cos(i * 2.1) * 0.3, ty - 0.25, tz + Math.sin(i * 2.1) * 0.3, 0, 0.2), C('#7a4a22'));
  },
  cactus(b, x, y, z, s, r, p) {
    const h = (2.6 + r() * 2) * s, c = C(pick(p.leaves, r)), ry = r() * 6.28;
    b.addGeo(cyl(), TRS(x, y + h / 2, z, 0, 0.34 * s, h, 0.34 * s), c);
    b.addGeo(blob(), TRS(x, y + h, z, 0, 0.34 * s), c);
    for (const d of [1, -1]) {
      if (r() < 0.25) continue;
      const ax = Math.cos(ry) * d, az = -Math.sin(ry) * d, ah = h * (0.4 + r() * 0.2), L = 0.85 * s;
      b.addGeo(cyl(), TRS(x + ax * L * 0.5, y + ah, z + az * L * 0.5, ry, 0.2 * s, L, 0.2 * s, 0, Math.PI / 2), c);
      b.addGeo(cyl(), TRS(x + ax * L, y + ah + 0.5 * s, z + az * L, 0, 0.21 * s, 1.1 * s, 0.21 * s), c);
      b.addGeo(blob(), TRS(x + ax * L, y + ah + 1.05 * s, z + az * L, 0, 0.21 * s), c);
    }
  },
  dead(b, x, y, z, s, r, p) {
    const h = (3 + r() * 2) * s, c = C(p.bark);
    b.addGeo(trunk(), TRS(x, y, z, 0, 0.24 * s, h, 0.24 * s, 0, (r() - 0.5) * 0.3), c);
    for (let i = 0; i < 3; i++) b.addGeo(trunk(), TRS(x, y + h * (0.45 + i * 0.16), z, r() * 6.28, 0.1 * s, h * 0.45, 0.1 * s, 0, 0.8), c);
  },
  bush(b, x, y, z, s, r, p) {
    const c = C(pick(p.bush, r)), w = (0.6 + r() * 0.5) * s;
    b.addGeo(blob(), TRS(x, y + w * 0.4, z, r() * 6, w * 1.25, w * 0.9, w), c);
    if (p.snow) b.addGeo(blob(), TRS(x, y + w * 0.75, z, r() * 6, w * 0.95, w * 0.6, w * 0.8), C('#ffffff'));
  },
  rock(b, x, y, z, s, r, p) {
    const w = (0.5 + r() * 0.9) * s;
    b.addGeo(rockG(), TRS(x, y + w * 0.25, z, r() * 6, w * 1.3, w * (0.7 + r() * 0.5), w), C(pick(p.rock, r)));
  },
  flowers(b, x, y, z, s, r, p) {
    const c = C(pick(p.flower, r));
    for (let i = 0; i < 6; i++) b.addGeo(blob(), TRS(x + (r() - 0.5) * 2.2, y + 0.22, z + (r() - 0.5) * 2.2, 0, 0.13 + r() * 0.06), c, 'plain');
  },
  hay(b, x, y, z, s, r) { b.addGeo(cyl(), TRS(x, y + 0.75, z, r() * 6, 0.75, 1.3, 0.75, Math.PI / 2), C('#e3c25c')); },
  crystal(b, x, y, z, s, r, p) {
    for (let i = 0; i < 4; i++) b.addGeo(cone(), TRS(x + (r() - 0.5), y, z + (r() - 0.5), r() * 6, 0.25 + r() * 0.2, 1 + r() * 1.6, 0.25 + r() * 0.2, (r() - 0.5) * 0.7, (r() - 0.5) * 0.7), C(pick(p.glow, r)), 'glow');
  },
  parasol(b, x, y, z, s, r) {
    b.addGeo(cyl(), TRS(x, y + 1.1, z, 0, 0.05, 2.2, 0.05), C('#f4f4f4'));
    b.addGeo(cone(), TRS(x, y + 1.9, z, r() * 6, 1.6, 0.6, 1.6), C(pick(['#ff5a4a', '#ffd23a', '#3aa6ff', '#ff7ac0'], r)));
    b.addGeo(box(), TRS(x + 1.1, y + 0.06, z, r() * 6, 0.9, 0.08, 1.9), C(pick(['#ffffff', '#ffe08a', '#8fe0ff'], r)));
  },
  cabin(b, x, y, z, s, r) {
    const ry = Math.floor(r() * 4) * 1.57;
    b.addGeo(box(), TRS(x, y + 1.5, z, ry, 5, 3, 4), C('#8a5a34'));
    b.addGeo(geo('roof', () => flat(new THREE.CylinderGeometry(1, 1, 1, 3).rotateX(Math.PI / 2).rotateZ(Math.PI / 2 * 0))), TRS(x, y + 3.7, z, ry + Math.PI / 2, 2.9, 1.5, 5.8), C('#ffffff'));
    b.addGeo(box(), TRS(x + Math.sin(ry) * 2.02, y + 1.6, z + Math.cos(ry) * 2.02, ry, 1.1, 1, 0.08), C('#ffdf8a'), 'glow');
  },
};
const THEMES = {
  meadow: { big: ['broadleaf', 'broadleaf', 'broadleaf', 'pine'], small: ['bush', 'bush', 'flowers', 'flowers', 'hay', 'rock'], n: 230, near: 170, leaves: ['#4caf3e', '#5dbb45', '#3f9c3c', '#79c14a'], bark: '#7a5433', bush: ['#4aa53c', '#67b848'], rock: ['#a7a9a4', '#8f9490'], flower: ['#ff6fa8', '#ffd23a', '#ffffff', '#b57bff'] },
  dunes: { big: ['cactus', 'cactus', 'rock', 'palm'], small: ['cactus', 'rock', 'rock', 'bush'], n: 120, near: 120, leaves: ['#4f8f4a', '#5f9c4c'], bark: '#9a6b3e', bush: ['#a8953f', '#8f8a3c'], rock: ['#c07a4a', '#b0683e', '#cf9460'], flower: ['#ff8a5a'] },
  alpine: { big: ['pine', 'pine', 'pine', 'rock'], small: ['rock', 'bush', 'rock'], n: 300, near: 130, snow: true, leaves: ['#2f6f4a', '#3a7d52', '#28603f'], bark: '#5e4330', bush: ['#3a7d52'], rock: ['#8d99a8', '#a7b2bf'], flower: ['#ffffff'], cabins: 5 },
  snow: { big: ['pine', 'pine', 'pine', 'dead'], small: ['rock', 'bush', 'rock'], n: 300, near: 130, snow: true, leaves: ['#3d7a6a', '#2f6858', '#4c8a78'], bark: '#5e4a40', bush: ['#4c8a78'], rock: ['#9fb0c4', '#b9c7d8'], flower: ['#bfe4ff'], cabins: 7 },
  woods: { big: ['broadleaf', 'broadleaf', 'broadleaf', 'pine'], small: ['bush', 'rock', 'bush', 'flowers'], n: 400, near: 170, leaves: ['#e0742a', '#d9512c', '#eda03a', '#c43f2a', '#b98a2c'], bark: '#5c3d27', bush: ['#c9662c', '#b5832e'], rock: ['#8a8376', '#767064'], flower: ['#d63d2e', '#f0d9b0'] },
  volcano: { big: ['dead', 'rock', 'rock', 'dead'], small: ['rock', 'rock', 'crystal'], n: 110, near: 130, leaves: ['#5a4a38'], bark: '#2c2422', bush: ['#4a3a30'], rock: ['#3a3130', '#4c403c', '#2c2626'], flower: ['#ff7a2a'], glow: ['#ff7a1e', '#ff4a1a', '#ffb03a'] },
  lagoon: { big: ['palm', 'palm', 'palm', 'broadleaf'], small: ['bush', 'flowers', 'parasol', 'rock', 'bush'], n: 130, near: 140, leaves: ['#3fae52', '#59c25a', '#2f9a58'], bark: '#a9814e', bush: ['#48b456', '#74cc58'], rock: ['#cbbf9d', '#b7ab8c'], flower: ['#ff5f8f', '#ffcf3a', '#ff8f3a'] },
  city: { big: [], small: ['broadleaf', 'bush', 'bush'], n: 0, near: 90, leaves: ['#58b05a', '#6cc06a'], bark: '#6a5a4c', bush: ['#58b05a'], rock: ['#9aa0a8'], flower: ['#ffd23a'] },
};

/** Plants and rocks. `free(x, z, r)` says whether a spot is clear of the track and of placed props. */
export function addPlants(batch, track, id, { bounds, rnd, free, W, GROUND_Y }) {
  const th = THEMES[id] || THEMES.meadow, [x0, x1, z0, z1] = bounds;
  let n = 0;
  for (let tries = 0; n < th.n && tries < 9000; tries++) {
    const x = x0 - 100 + rnd() * (x1 - x0 + 200), z = z0 - 100 + rnd() * (z1 - z0 + 200);
    if (!free(x, z, 15)) continue;
    PLANTS[pick(th.big, rnd)](batch, x, GROUND_Y, z, 1.1 + rnd() * 0.9, rnd, th); n++;
  }
  for (let i = 0; i < (th.cabins || 0) * 40 && th.cabins; i++) {
    const x = x0 - 40 + rnd() * (x1 - x0 + 80), z = z0 - 40 + rnd() * (z1 - z0 + 80);
    if (!free(x, z, 14)) continue;
    PLANTS.cabin(batch, x, GROUND_Y, z, 1, rnd, th); if (++n > th.n + th.cabins) break;
  }
  // Smaller things close behind the barriers: these are what gives a feeling of speed.
  for (let i = 0; i < th.near; i++) {
    const s = ((i + rnd() * 0.8) / th.near) * track.length, side = rnd() < 0.5 ? -1 : 1, lat = side * (W + 2.6 + rnd() * 10);
    const p = track.pointAt(s, lat);
    if (!free(p.x, p.z, 2.4)) continue;
    const kind = pick(th.small, rnd);
    PLANTS[kind](batch, p.x, GROUND_Y, p.z, kind === 'broadleaf' ? 0.9 : 1, rnd, th);
  }
}

const SHIRTS = ['#e6402e', '#2e7de6', '#f2c12e', '#36b24a', '#ffffff', '#f07e1f', '#a24be0', '#e84aa6', '#1fc4c4'], SKIN = ['#f1c9a5', '#d9a077', '#a8714a', '#6e4a33'];
/** People on the six rows of a grandstand (see the model: rows 0.6 m apart, 0.35 m high, seats face -Z). */
export function addCrowd(batch, standMatrix, rnd) {
  for (let row = 0; row < 6; row++) for (let i = 0; i < 9; i++) {
    if (rnd() < 0.22) continue;
    const local = TRS(-2.6 + i * 0.65 + (rnd() - 0.5) * 0.16, 0.24 + row * 0.35, -1.5 + row * 0.6, (rnd() - 0.5) * 0.7, 1, 0.92 + rnd() * 0.2, 1);
    const m = new THREE.Matrix4().multiplyMatrices(standMatrix, local);
    const ph = [rnd() * 6.28, 0.3 + rnd()]; // own rhythm and height, so the crowd never moves as one
    batch.addGeo(person(), m, C(pick(SHIRTS, rnd)), 'crowd', ph);
    batch.addGeo(head(), m, C(pick(SKIN, rnd)), 'crowd', ph);
  }
}

export function addFlag(batch, x, y, z, yaw, h, color) {
  batch.addGeo(cyl(), TRS(x, y + h / 2, z, 0, 0.06, h, 0.06), C('#e8eaee'));
  batch.addGeo(cloth(), TRS(x, y + h - 0.75, z, yaw, 1), C(color), 'flag');
}

/** Inflatable arch over the road (sector markers): a half ring of segments plus a banner. */
export function addArch(batch, p, half, color, accent) {
  const yaw = Math.atan2(p.tx, p.tz), base = TRS(p.x, p.y - 0.4, p.z, yaw, 1), N = 14, H = 8.2;
  let last = null;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI, c = Math.cos(a), s = Math.sin(a);
    const x = half * Math.sign(c) * Math.pow(Math.abs(c), 0.5), y = H * Math.pow(s, 0.6); // squared-off arch, clear of the road
    if (last) {
      const dx = x - last[0], dy = y - last[1], L = Math.hypot(dx, dy);
      batch.addGeo(cyl(), new THREE.Matrix4().multiplyMatrices(base, TRS((x + last[0]) / 2, (y + last[1]) / 2, 0, 0, 0.62, L, 0.62, 0, -Math.atan2(dx, dy))), C(i % 2 ? color : accent));
      batch.addGeo(blob(), new THREE.Matrix4().multiplyMatrices(base, TRS(last[0], last[1], 0, 0, 0.66)), C(accent)); // rounded joints
    }
    last = [x, y];
  }
}

// ---- materials that move in the vertex shader (one shared clock) ----
export const sceneClock = { value: 0 };
export function crowdMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.clock = sceneClock;
    s.vertexShader = 'uniform float clock;\n' + s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ntransformed.y += max(0.0, sin(clock * (4.5 + uv.y * 2.0) + uv.x)) * 0.17 * uv.y;');
  };
  return m;
}
export function flagMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.clock = sceneClock;
    s.vertexShader = 'uniform float clock;\n' + s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nfloat w = uv.x * sin(uv.x * 7.0 - clock * 7.0 + position.x * 0.7) * 0.32; transformed.y += w * 0.35; transformed.x += w * 0.6; transformed.z += w * 0.6;');
  };
  return m;
}

// ---- textures ----
const canvasTex = (w, h, draw, { repeat = true, srgb = true, aniso = 8 } = {}) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t;
};
/** Light grey speckle and soft patches; multiplies the ground/road colour. Tiles in both directions. */
export const noiseTexture = (kind) => canvasTex(256, 256, (g, S) => {
  g.fillStyle = kind === 'road' ? '#dcdce0' : '#e2e2de'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 18 + Math.random() * 44, l = Math.random() < 0.5 ? '255,255,255' : '90,90,90';
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { const q = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r); q.addColorStop(0, `rgba(${l},${kind === 'road' ? 0.1 : 0.16})`); q.addColorStop(1, `rgba(${l},0)`); g.fillStyle = q; g.fillRect(x + dx - r, y + dy - r, 2 * r, 2 * r); }
  }
  for (let i = 0; i < (kind === 'road' ? 5200 : 2600); i++) { const v = Math.random() < 0.5 ? 255 : 60; g.fillStyle = `rgba(${v},${v},${v},${0.08 + Math.random() * 0.16})`; const s = kind === 'road' ? 1 + Math.random() : 1.2; g.fillRect(Math.random() * S, Math.random() * S, s, kind === 'road' ? s : 2 + Math.random() * 3); }
});
/** Dark tyre lines where everyone drives, on a transparent strip across the road. */
export const rubberTexture = () => canvasTex(256, 256, (g, W, H) => {
  for (const [x, w, a] of [[78, 26, 0.3], [112, 22, 0.26], [144, 22, 0.26], [178, 26, 0.3], [128, 90, 0.16]]) {
    const q = g.createLinearGradient(x - w, 0, x + w, 0); q.addColorStop(0, 'rgba(8,8,10,0)'); q.addColorStop(0.5, `rgba(8,8,10,${a})`); q.addColorStop(1, 'rgba(8,8,10,0)'); g.fillStyle = q; g.fillRect(x - w, 0, w * 2, H);
  }
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${Math.random() < 0.6 ? '10,10,12' : '190,190,200'},${Math.random() * 0.09})`; g.fillRect(20 + Math.random() * 216, Math.random() * H, 1 + Math.random() * 3, 8 + Math.random() * 40); }
});
export const barrierTexture = () => canvasTex(128, 64, (g, W, H) => {
  g.fillStyle = '#f4f4f2'; g.fillRect(0, 0, W, H); g.fillStyle = '#dc3427'; g.fillRect(0, 0, W / 2, H);
  g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(0, H * 0.62, W, H * 0.38); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, 0, W, 5);
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, 0, 2, H); g.fillRect(W / 2, 0, 2, H);
});
const ADS = [['KART PARTY', '#1b1d22', '#f6b81a'], ['TURBO ×3', '#d9431e', '#ffffff'], ['DRIFT CLUB', '#2563d6', '#ffffff'], ['NITRO COLA', '#a21caf', '#ffe14a'], ['SNOWBALL TYRES', '#0f8f8a', '#ffffff'], ['LUCKY BOX', '#f6b81a', '#1b1d22']];
export const adsTexture = () => canvasTex(2048, 64, (g, W, H) => ADS.forEach(([t, bg, fg], i) => {
  const w = W / ADS.length, x = i * w;
  g.fillStyle = bg; g.fillRect(x, 0, w, H); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, 0, w, 4); g.fillStyle = '#e9e9e6'; g.fillRect(x, 0, 5, H);
  g.font = 'italic 900 40px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fg; g.fillText(t, x + w / 2, H / 2 + 2, w - 40);
}));
export const fenceTexture = () => canvasTex(64, 64, (g, S) => { g.strokeStyle = 'rgba(225,230,238,0.75)'; g.lineWidth = 2.2; for (let i = -1; i < 3; i++) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32 + 64, 64); g.moveTo(i * 32 + 32, 0); g.lineTo(i * 32 - 32, 64); g.stroke(); } });
