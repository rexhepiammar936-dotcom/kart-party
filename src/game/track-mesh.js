// Builds the 3D track (road, kerbs, grass, barriers, embankments) and scenery from a TrackPath.
import * as THREE from 'three';
import { TRACK } from './tuning.js';
import { instanced } from './models.js';

function roadTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#4a4d55'; g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 1400; i++) { // asphalt grain
    const v = 60 + Math.random() * 30 | 0;
    g.fillStyle = `rgb(${v},${v + 2},${v + 8})`;
    g.fillRect(Math.random() * 128, Math.random() * 256, 1.5, 1.5);
  }
  g.fillStyle = '#f2f2f2';
  g.fillRect(4, 0, 4, 256); g.fillRect(120, 0, 4, 256);   // edge lines
  g.fillRect(62, 0, 4, 120);                              // centre dash
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function checkerTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 16;
  const g = c.getContext('2d');
  for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#fff'; g.fillRect(x * 8, y * 8, 8, 8); }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Generic ribbon along the track. `cols` = array of {lat, dy, color?}; one vertex column per entry.
 * colorFn(row, col) may override colours (kerbs, barrier stripes).
 */
function ribbon(track, cols, { step = 2, colorFn, uv = false, ground = null } = {}) {
  const rows = Math.ceil(track.n / step) + 1;
  const pos = new Float32Array(rows * cols.length * 3);
  const col = new Float32Array(rows * cols.length * 3);
  const uvs = uv ? new Float32Array(rows * cols.length * 2) : null;
  const tmp = new THREE.Color();
  for (let r = 0; r < rows; r++) {
    const i = (r * step) % track.n;
    const rx = -track.tz[i], rz = track.tx[i];
    cols.forEach((c, j) => {
      const k = (r * cols.length + j);
      pos[k * 3] = track.x[i] + rx * c.lat;
      pos[k * 3 + 1] = c.ground ? (ground ?? 0) : track.y[i] + (c.dy || 0);
      pos[k * 3 + 2] = track.z[i] + rz * c.lat;
      tmp.set(colorFn ? colorFn(r, j, i) : c.color || '#ffffff');
      col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b;
      if (uvs) { uvs[k * 2] = j / (cols.length - 1); uvs[k * 2 + 1] = (r * step * track.ds) / 14; }
    });
  }
  const idx = [];
  for (let r = 0; r < rows - 1; r++) for (let j = 0; j < cols.length - 1; j++) {
    const a = r * cols.length + j, b = a + 1, c = a + cols.length, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (uvs) geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function buildTrackScene(track, models) {
  const root = new THREE.Group();
  const theme = track.def.theme;
  const GROUND_Y = -0.4;
  const R = TRACK.roadHalf, O = TRACK.offroadHalf, W = TRACK.wallHalf;
  const vc = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

  // Road
  const road = new THREE.Mesh(
    ribbon(track, [{ lat: -R, dy: 0.03 }, { lat: R, dy: 0.03 }], { uv: true }),
    new THREE.MeshLambertMaterial({ map: roadTexture(), side: THREE.DoubleSide }),
  );
  root.add(road);

  // Kerbs + grass shoulders (side < 0 = left)
  const kerb = 1.0;
  const grassA = theme.grassA, grassB = theme.grassB;
  const shoulder = (side) => ribbon(track, [
    { lat: side * R, dy: 0.04 }, { lat: side * (R + kerb), dy: 0.04 }, { lat: side * (R + kerb), dy: 0.02 }, { lat: side * W, dy: 0.02 },
  ], {
    colorFn: (r, j) => (j < 2 ? ((Math.floor(r / 2) % 2) ? '#e8402e' : '#f4f4f4') : ((Math.floor(r / 6) % 2) ? grassA : grassB)),
  });
  root.add(new THREE.Mesh(shoulder(-1), vc), new THREE.Mesh(shoulder(1), vc));

  // Barriers: red/white striped walls, faces both ways.
  const wallMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const wall = (side) => ribbon(track, [
    { lat: side * W, dy: 0 }, { lat: side * W, dy: 0.9 }, { lat: side * (W + 0.5), dy: 0.9 }, { lat: side * (W + 0.5), dy: 0 },
  ], { colorFn: (r) => ((Math.floor(r / 2) % 2) ? '#d93a2b' : '#f0f0f0') });
  root.add(new THREE.Mesh(wall(-1), wallMat), new THREE.Mesh(wall(1), wallMat));

  // Embankments from the wall down to the ground (for the hilly parts).
  for (const side of [-1, 1]) {
    const g = ribbon(track, [{ lat: side * (W + 0.5), dy: 0 }, { lat: side * (W + 12), ground: true }], { colorFn: () => theme.bank, ground: GROUND_Y + 0.02 });
    root.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  }

  // Ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshLambertMaterial({ color: theme.ground }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = GROUND_Y;
  root.add(ground);

  // Start / finish line
  const p0 = track.pointAt(0);
  const line = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, 1.8), new THREE.MeshLambertMaterial({ map: checkerTexture() }));
  line.rotation.x = -Math.PI / 2;
  line.rotation.z = Math.atan2(p0.tx, p0.tz);
  line.position.set(p0.x, p0.y + 0.05, p0.z);
  root.add(line);

  // ---- scenery (Kenney Racing Kit, CC0) ----
  const M = (x, y, z, yaw, s = 1) => new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(s, s, s));
  const at = (s, lat) => track.pointAt(s, lat);
  const facing = (p, side) => Math.atan2(p.tx, p.tz) + (side < 0 ? -Math.PI / 2 : Math.PI / 2);

  // Banner towers and flags at the start line
  const startProps = [];
  for (const side of [-1, 1]) {
    const p = at(0, side * (W + 1.5));
    startProps.push(M(p.x, p.y, p.z, facing(p, side), 4));
  }
  root.add(instanced(models.bannerTowerRed, [startProps[0]]), instanced(models.bannerTowerGreen, [startProps[1]]));
  const flags = [];
  for (let s = -30; s <= 30; s += 15) for (const side of [-1, 1]) { const p = at(s, side * (W + 0.8)); flags.push(M(p.x, p.y, p.z, facing(p, side), 3)); }
  root.add(instanced(models.flagCheckers, flags));

  // Grandstands along the start straight (left side), pits on the right.
  const stands = [], covered = [], pits = [], tents = [];
  for (let s = -60; s <= 66; s += 6) { const p = at(s, -(W + 7)); (s % 18 === 0 ? covered : stands).push(M(p.x, GROUND_Y, p.z, facing(p, -1), 6)); }
  for (let s = -36; s <= 36; s += 6) { const p = at(s, W + 7); pits.push(M(p.x, GROUND_Y, p.z, facing(p, 1), 6)); }
  for (let t = 0; t < theme.tents; t++) { const s = 150 + t * (track.length - 260) / Math.max(1, theme.tents); const side = t % 2 ? -1 : 1; const p = at(s, side * (W + 9)); tents.push(M(p.x, GROUND_Y, p.z, facing(p, side), 5)); }
  root.add(instanced(models.grandStand, stands), instanced(models.grandStandCovered, covered), instanced(models.pitsGarage, pits), instanced(models.tent, tents));

  // Light posts and pylons around the lap
  const posts = [];
  for (let s = 0; s < track.length; s += 60) { const side = (s / 60) % 2 ? 1 : -1; const p = at(s + 20, side * (W + 2)); posts.push(M(p.x, p.y, p.z, facing(p, side) + Math.PI, 6)); }
  root.add(instanced(models.lightPostLarge, posts));

  // Trees: random spots well away from the track.
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const big = [], small = [];
  let tries = 0;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < track.n; i++) { x0 = Math.min(x0, track.x[i]); x1 = Math.max(x1, track.x[i]); z0 = Math.min(z0, track.z[i]); z1 = Math.max(z1, track.z[i]); }
  while (big.length + small.length < theme.trees && tries++ < 8000) {
    const x = x0 - 110 + rnd() * (x1 - x0 + 220), z = z0 - 110 + rnd() * (z1 - z0 + 220);
    const nn = track.nearest(x, z);
    if (Math.abs(nn.lat) < W + 16) continue;
    (rnd() < 0.5 ? big : small).push(M(x, GROUND_Y, z, rnd() * 6.28, 4 + rnd() * 2.5));
  }
  root.add(instanced(models.treeLarge, big), instanced(models.treeSmall, small));

  return root;
}
