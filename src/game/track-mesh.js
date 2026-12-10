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

  // Road: the 3dassets.dev track pieces placed along the course (mirrored for right-hand corners,
  // stretched along their length for the few "S:x" fill-in straights). Falls back to a ribbon.
  if (track.course) {
    // Asphalt underlay just below the pieces, using the pieces' own asphalt material, so the
    // small gaps where pieces join show road instead of ground.
    let asphalt = null;
    models['straight-20m']?.traverse((o) => { if (o.isMesh && o.material?.name === 'trim' && !asphalt) asphalt = o.material; });
    const underMat = asphalt ? asphalt.clone() : new THREE.MeshLambertMaterial({ color: '#3a3e44' });
    underMat.side = THREE.DoubleSide; // the ribbon's triangles face down; draw both sides
    underMat.vertexColors = false;
    root.add(new THREE.Mesh(ribbon(track, [{ lat: -R, dy: -0.004 }, { lat: R, dy: -0.004 }], { colorFn: () => '#ffffff' }), underMat));
    for (const pl of track.course.placements) {
      const m = models[pl.file];
      if (!m) continue;
      const o = m.clone(true);
      o.position.set(pl.x, 0, pl.z);
      o.rotation.y = pl.yaw;
      o.scale.set(pl.mirror ? -1 : 1, 1, pl.stretch || 1);
      root.add(o);
    }
  }
  const road = track.course ? null : new THREE.Mesh(
    ribbon(track, [{ lat: -R, dy: 0.03 }, { lat: R, dy: 0.03 }], { uv: true }),
    new THREE.MeshLambertMaterial({ map: roadTexture(), side: THREE.DoubleSide }),
  );
  if (road) root.add(road);

  // Kerbs + grass shoulders (side < 0 = left)
  const kerb = track.course ? 0 : 1.0; // the track pieces bring their own kerbs
  const grassA = theme.grassA, grassB = theme.grassB;
  const shoulder = (side) => ribbon(track, [
    // With track pieces, the grass starts just under the kerb (slightly below the road surface) so it never shows through.
    { lat: side * (R - (track.course ? 0.3 : 0)), dy: track.course ? -0.03 : 0.02 }, { lat: side * (R + kerb), dy: track.course ? -0.01 : 0.03 },
    { lat: side * (R + kerb), dy: track.course ? -0.01 : 0.02 }, { lat: side * W, dy: track.course ? -0.01 : 0.02 },
  ], {
    colorFn: (r, j) => (j < 2 && !track.course ? ((Math.floor(r / 2) % 2) ? '#e8402e' : '#f4f4f4') : ((Math.floor(r / 6) % 2) ? grassA : grassB)),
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
  if (!track.course) root.add(line);

  // ---- scenery (Kenney Racing Kit, CC0) ----
  const M = (x, y, z, yaw, s = 1) => new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(s, s, s));
  const at = (s, lat) => track.pointAt(s, lat);
  const facing = (p, side) => Math.atan2(p.tx, p.tz) + (side < 0 ? -Math.PI / 2 : Math.PI / 2);

  // ---- trackside props from the Grand Prix pack (real size, metres) ----
  const place = (name, list) => { if (models[name] && list.length) root.add(instanced(models[name], list)); };
  // Start: light gantry across the track, grandstands on the left, pit garages and paddock on the right.
  const sf = at(0, 0);
  place('start-light-gantry', [M(sf.x, 0, sf.z, Math.atan2(sf.tx, sf.tz), 1)]);
  const stands = [], pits = [], homes = [], tents = [];
  for (let s = -54; s <= 54; s += 6) { const p = at(s, -(W + 3.5)); stands.push(M(p.x, GROUND_Y, p.z, facing(p, -1) + Math.PI / 2, 1)); }
  for (let s = -40; s <= 40; s += 5.4) { const p = at(s, W + 5); pits.push(M(p.x, GROUND_Y, p.z, facing(p, 1) - Math.PI / 2, 1)); }
  for (let s = -36; s <= 36; s += 12) { const p = at(s, W + 16); homes.push(M(p.x, GROUND_Y, p.z, Math.atan2(p.tx, p.tz), 1)); }
  for (let s = -30; s <= 30; s += 10) { const p = at(s, W + 22); tents.push(M(p.x, GROUND_Y, p.z, 0, 1)); }
  place('grandstand-straight', stands); place('pit-garage-bay', pits); place('paddock-motorhome', homes); place('hospitality-tent', tents);
  { const p = at(22, -(W + 9)); place('media-tower', [M(p.x, GROUND_Y, p.z, facing(p, -1) + Math.PI / 2, 1)]); }
  { const p = at(-18, W + 1.5); place('timing-screen', [M(p.x, GROUND_Y, p.z, facing(p, 1) + Math.PI / 2, 1)]); }
  { const p = at(48, W + 12); place('podium', [M(p.x, GROUND_Y, p.z, facing(p, 1) + Math.PI / 2, 1)]); }
  // Corners: marshal huts and tyre walls on the outside, distance boards before each corner.
  const huts = [], tyres = [], boards = [], cams = [];
  let prevTurn = 0;
  for (let i = 0; i < track.n; i += 8) {
    const k = track.k[i];
    const turning = Math.abs(k) > 0.02 ? Math.sign(k) : 0;
    const sHere = i * track.ds;
    if (turning && !prevTurn) {
      const outside = -turning; // left turn (k > 0): the outside is the right (+lat)
      for (const d of [100, 50]) { const p = at(sHere - d, outside * (W + 1.2)); boards.push(M(p.x, GROUND_Y, p.z, facing(p, outside) + Math.PI / 2, 1)); }
      const h = at(sHere + 20, outside * (W + 4)); huts.push(M(h.x, GROUND_Y, h.z, facing(h, outside) + Math.PI / 2, 1));
      if (cams.length < 3) { const c = at(sHere + 35, outside * (W + 7)); cams.push(M(c.x, GROUND_Y, c.z, facing(c, outside), 1)); }
    }
    if (turning) { const p = at(sHere, -turning * (W + 0.9)); tyres.push(M(p.x, GROUND_Y, p.z, Math.atan2(p.tx, p.tz) + Math.PI / 2, 1)); }
    prevTurn = turning;
  }
  place('marshal-hut', huts); place('tyre-wall-straight', tyres); place('distance-board', boards); place('broadcast-camera-crane', cams);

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
