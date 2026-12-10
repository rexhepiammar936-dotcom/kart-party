// Builds the 3D track (road, kerbs, grass, barriers, embankments) and scenery from a TrackPath.
import * as THREE from 'three';
import { TRACK } from './tuning.js';
const WIDEN = TRACK.widen || 1;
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

// The corner models are polygons: the curve is made of straight 15° segments, each a rectangle, so a
// corner leaves the joining straight 7.5° off line (a visible kink at every join) and has ~2° lips that
// overlap the straights. Fix, done once per corner model: for every vertex, find its 15° segment and
// its position along/across that segment, then wrap the segment onto the true 26 m arc. Corners then
// meet straights exactly at 0°, with the pack's own road and kerb geometry. Lips fold onto the end lines.
const CORNER_TURN = { 'corner-90': Math.PI / 2, 'corner-45': Math.PI / 4, 'hairpin-180': Math.PI };
const SEG = Math.PI / 12; // 15°, measured from the models (kerb radius swings every 15°, entry edge tilted 7.5°)
const bentCache = new Map();
/** Which 15° segment a triangle belongs to: the one whose chord span contains all three vertices
 * (inside a corner, neighbouring segment rectangles overlap, so single points can be ambiguous). */
export function cornerSegmentOf(tri, turn, R = 26) {
  const nseg = Math.round(turn / SEG);
  const chordHalf = R * Math.sin(SEG / 2);
  let cx = 0, cz = 0;
  for (const [x, z] of tri) { cx += x / 3; cz += z / 3; }
  let a = Math.atan2(cz, -(cx - R));
  if (a < -Math.PI / 2 && turn >= Math.PI) a += 2 * Math.PI;
  const k0 = Math.min(nseg - 1, Math.max(0, Math.floor(a / SEG)));
  let k = k0, best = Infinity;
  for (const kk of [k0, k0 - 1, k0 + 1]) {
    if (kk < 0 || kk >= nseg) continue;
    const ph = (kk + 0.5) * SEG;
    let excess = 0;
    for (const [x, z] of tri) excess += Math.max(0, Math.abs((x - R) * Math.sin(ph) + z * Math.cos(ph)) - chordHalf - 1e-4);
    if (excess < best - 1e-9) { best = excess; k = kk; }
  }
  return k;
}

/** Map a point of segment k of a polygonal corner onto the true arc (lateral offset kept). */
export function bendCornerVertex(x, z, turn, k, R = 26) {
  const dx = x - R;
  const half = SEG / 2;
  const phi = (k + 0.5) * SEG;                       // the segment's mid angle
  const d = dx * -Math.cos(phi) + z * Math.sin(phi); // distance from the centre along the mid radius
  const t = dx * Math.sin(phi) + z * Math.cos(phi);  // position along the segment's chord
  const a2 = Math.min(turn, Math.max(0, phi + (t / (R * Math.sin(half))) * half));
  const r2 = R + (d - R * Math.cos(half)) * WIDEN;   // lateral offset from the centre line (widened)
  return [R - r2 * Math.cos(a2), r2 * Math.sin(a2)];
}

/** Polar coordinates (radius, angle) of a corner vertex, with the tilted entry/exit edges snapped to 0/turn. */
function cornerPolar(x, z, turn, R = 26) {
  const dx = x - R;
  const r = Math.hypot(dx, z);
  let a = Math.atan2(z, -dx);
  if (a < -Math.PI / 2 && turn >= Math.PI) a += 2 * Math.PI;
  const ch = R * Math.sin(SEG / 2), nseg = Math.round(turn / SEG);
  const t0 = dx * Math.sin(SEG / 2) + z * Math.cos(SEG / 2);             // along segment 0's chord
  const phL = (nseg - 0.5) * SEG, tL = dx * Math.sin(phL) + z * Math.cos(phL); // along the last chord
  if (t0 <= -ch + 0.02) a = 0;
  if (tL >= ch - 0.02) a = turn;
  return [r, Math.min(turn, Math.max(0, a))];
}

function bentCorner(model, file) {
  if (bentCache.has(file)) return bentCache.get(file);
  const turn = CORNER_TURN[file];
  const out = model.clone(true);
  out.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(out.matrixWorld).invert();
  const meshes = [];
  out.traverse((o) => { if (o.isMesh) meshes.push(o); }); // collect first: re-parenting while traversing breaks the walk
  for (const o of meshes) {
    // The corner's own asphalt ('trim') is split into small triangles that can't all be bent cleanly;
    // the smooth asphalt strip along the whole track (same material) shows through instead.
    if (o.material?.name === 'trim') { o.parent.remove(o); continue; }
    const toRoot = new THREE.Matrix4().multiplyMatrices(rootInv, o.matrixWorld);
    // Non-indexed: every triangle gets its own vertices, so each can be bent with its own segment.
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    // Quantized (int16) attributes can't hold the new values: copy into plain float attributes first.
    for (const name of ['position', 'normal']) {
      const a = g.getAttribute(name);
      if (!a) continue;
      const f = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
      g.setAttribute(name, new THREE.BufferAttribute(f, 3));
    }
    g.applyMatrix4(toRoot); // now in the model's own space
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const P = [], N = [];
    const ch = 26 * Math.sin(SEG / 2);
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const tri = [0, 1, 2].map((j) => [pos.getX(i + j), pos.getZ(i + j), pos.getY(i + j)]);
      const nrm = [0, 1, 2].map((j) => (nor ? [nor.getX(i + j), nor.getY(i + j), nor.getZ(i + j)] : [0, 1, 0]));
      const k = cornerSegmentOf(tri, turn);
      const ph = (k + 0.5) * SEG;
      const excess = Math.max(...tri.map(([x, z]) => Math.abs((x - 26) * Math.sin(ph) + z * Math.cos(ph)) - ch));
      if (excess <= 0.05) {
        // Part of a 15° segment rectangle: wrap the segment onto the arc.
        for (let j = 0; j < 3; j++) {
          const [nx, nz] = bendCornerVertex(tri[j][0], tri[j][1], turn, k);
          P.push(nx, tri[j][2], nz); N.push(...nrm[j]);
        }
      } else {
        // Built on the 15° boundary lines instead (e.g. painted edge lines): subdivide and place the
        // new points by interpolated radius and angle, so long straight strips follow the curve.
        const pol = tri.map(([x, z]) => cornerPolar(x, z, turn));
        const n = 6;
        const pt = (u, v) => { const w = 1 - u - v; const r = 26 + (w * pol[0][0] + u * pol[1][0] + v * pol[2][0] - 26) * WIDEN; const a = w * pol[0][1] + u * pol[1][1] + v * pol[2][1]; const y = w * tri[0][2] + u * tri[1][2] + v * tri[2][2]; return [26 - r * Math.cos(a), y, r * Math.sin(a)]; };
        for (let a = 0; a < n; a++) for (let b = 0; b < n - a; b++) {
          const A = pt(a / n, b / n), B = pt((a + 1) / n, b / n), C = pt(a / n, (b + 1) / n);
          P.push(...A, ...B, ...C); N.push(...nrm[0], ...nrm[1], ...nrm[2]);
          if (b < n - a - 1) { const D = pt((a + 1) / n, (b + 1) / n); P.push(...B, ...D, ...C); N.push(...nrm[1], ...nrm[2], ...nrm[2]); }
        }
      }
    }
    const g2 = new THREE.BufferGeometry();
    g2.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g2.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g2.computeBoundingSphere();
    o.geometry = g2;
    if (o.parent !== out) { o.parent.remove(o); out.add(o); } // the baked transform must not apply twice
    o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1);
  }
  bentCache.set(file, out);
  return out;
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
    // Asphalt strip along the whole track, using the pieces' own asphalt material: it is the road
    // surface in the corners and hides any small gaps where pieces join.
    let asphalt = null;
    models['straight-20m']?.traverse((o) => { if (o.isMesh && o.material?.name === 'trim' && !asphalt) asphalt = o.material; });
    const underMat = asphalt ? asphalt.clone() : new THREE.MeshLambertMaterial({ color: '#3a3e44' });
    underMat.side = THREE.DoubleSide; // the ribbon's triangles face down; draw both sides
    underMat.vertexColors = false;
    // At 0.095 m it sits just under the straights' asphalt (top at 0.1 m) and forms the corners' road surface.
    const asphaltHalf = 6.05 * WIDEN; // the pieces' asphalt edge (kerbs sit outside it)
    root.add(new THREE.Mesh(ribbon(track, [{ lat: -asphaltHalf, dy: 0.095 }, { lat: asphaltHalf, dy: 0.095 }], { colorFn: () => '#ffffff', step: 1 }), underMat));
    for (const pl of track.course.placements) {
      const m = models[pl.file];
      if (!m) continue;
      const o = (CORNER_TURN[pl.file] ? bentCorner(m, pl.file) : m).clone(true);
      o.position.set(pl.x, 0, pl.z);
      o.rotation.y = pl.yaw;
      // Corners are widened while being bent; straights are widened by scaling across the road.
      const wide = CORNER_TURN[pl.file] ? 1 : WIDEN;
      o.scale.set((pl.mirror ? -1 : 1) * wide, 1, pl.stretch || 1);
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

  // Ground. Tracks with a `sea` (water or lava) sit on an island: the ground is a blob that follows the
  // track's outline with a margin, and the sea fills everything around it.
  let island = null;
  if (theme.sea) {
    let cx = 0, cz = 0;
    for (let i = 0; i < track.n; i++) { cx += track.x[i]; cz += track.z[i]; }
    cx /= track.n; cz /= track.n;
    const N = 72, reach = new Float64Array(N);
    for (let i = 0; i < track.n; i += 4) {
      const a = Math.atan2(track.z[i] - cz, track.x[i] - cx), d = Math.hypot(track.x[i] - cx, track.z[i] - cz);
      for (let j = -3; j <= 3; j++) { const k = (Math.round(((a / (2 * Math.PI)) * N)) + j + N) % N; reach[k] = Math.max(reach[k], d); }
    }
    const radius = new Float64Array(N);
    for (let k = 0; k < N; k++) {
      let m = 0;
      for (let j = -2; j <= 2; j++) m = Math.max(m, reach[(k + j + N) % N]);
      radius[k] = m + 55 + 18 * Math.sin(k * 0.9) + 10 * Math.cos(k * 2.3);
    }
    island = { cx, cz, at: (x, z) => {
      const f = ((Math.atan2(z - cz, x - cx) / (2 * Math.PI)) * N + N) % N, k = Math.floor(f), t = f - k;
      return radius[k] * (1 - t) + radius[(k + 1) % N] * t;
    } };
    const shape = new THREE.Shape();
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * 2 * Math.PI, r = radius[k % N];
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      k ? shape.lineTo(x, -z) : shape.moveTo(x, -z);
    }
    const ground = new THREE.Mesh(new THREE.ShapeGeometry(shape, 4), new THREE.MeshLambertMaterial({ color: theme.ground }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = GROUND_Y;
    // A lighter rim where the land meets the sea (beach / cooled rock)
    const rimShape = new THREE.Shape();
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * 2 * Math.PI, r = radius[k % N] + 6;
      k ? rimShape.lineTo(cx + Math.cos(a) * r, -(cz + Math.sin(a) * r)) : rimShape.moveTo(cx + Math.cos(a) * r, -(cz + Math.sin(a) * r));
    }
    const rim = new THREE.Mesh(new THREE.ShapeGeometry(rimShape, 4), new THREE.MeshLambertMaterial({ color: theme.sea.rim }));
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = GROUND_Y - 0.15;
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), new THREE.MeshStandardMaterial({
      color: theme.sea.color, emissive: theme.sea.emissive || 0x000000, emissiveIntensity: theme.sea.emissive ? 0.9 : 0,
      roughness: theme.sea.emissive ? 0.9 : 0.25, metalness: theme.sea.emissive ? 0 : 0.1,
    }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(cx, GROUND_Y - 0.6, cz);
    root.add(ground, rim, sea);
  } else {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshLambertMaterial({ color: theme.ground }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = GROUND_Y;
    root.add(ground);
  }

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
  // facing(): the yaw that turns a model's +Z side toward the track from the given side (-1 left, +1 right).
  const facing = (p, side) => Math.atan2(p.tx, p.tz) + (side < 0 ? -Math.PI / 2 : Math.PI / 2);
  // Fronts, checked with renders: grandstand seats face -Z; garage door, marshal hut, media tower,
  // timing screen, distance board and podium face +Z.
  const FRONT_MINUS_Z = new Set(['grandstand-straight']);
  const faceTrack = (name, p, side) => facing(p, side) + (FRONT_MINUS_Z.has(name) ? Math.PI : 0);

  // ---- trackside props from the Grand Prix pack (real size, metres) ----
  const place = (name, list) => { if (models[name] && list.length) root.add(instanced(models[name], list)); };
  // Start: light gantry across the track, grandstands on the left, pit garages and paddock on the right.
  const sf = at(0, 0);
  place('start-light-gantry', [new THREE.Matrix4().compose(new THREE.Vector3(sf.x, 0, sf.z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(sf.tx, sf.tz)), new THREE.Vector3(WIDEN, 1, 1))]);
  // Keep the start-area props on the start straight itself (they would pile up around corners).
  const straightAt = (s) => Math.abs(track.k[track.idx(s)]) < 0.004;
  let sA = 0, sB = 0;
  while (sA > -200 && straightAt(sA - 2)) sA -= 2;
  while (sB < 200 && straightAt(sB + 2)) sB += 2;
  const along = (from, to, step, margin, fn) => { for (let s = Math.max(from, sA + margin); s <= Math.min(to, sB - margin); s += step) fn(s); };
  const stands = [], pits = [], homes = [], tents = [];
  along(-90, 90, 6, 4, (s) => { const p = at(s, -(W + 3.5)); stands.push(M(p.x, GROUND_Y, p.z, faceTrack('grandstand-straight', p, -1), 1)); });
  along(-60, 60, 5.4, 4, (s) => { const p = at(s, W + 5); pits.push(M(p.x, GROUND_Y, p.z, faceTrack('pit-garage-bay', p, 1), 1)); });
  along(-50, 50, 12, 8, (s) => { const p = at(s, W + 16); homes.push(M(p.x, GROUND_Y, p.z, Math.atan2(p.tx, p.tz), 1)); });
  along(-40, 40, 10, 8, (s) => { const p = at(s, W + 22); tents.push(M(p.x, GROUND_Y, p.z, 0, 1)); });
  place('grandstand-straight', stands); place('pit-garage-bay', pits); place('paddock-motorhome', homes); place('hospitality-tent', tents);
  { const p = at(Math.max(sA + 6, -30), -(W + 9)); place('media-tower', [M(p.x, GROUND_Y, p.z, faceTrack('media-tower', p, -1), 1)]); }
  { const p = at(Math.min(sB - 6, 30), W + 1.5); place('timing-screen', [M(p.x, GROUND_Y, p.z, faceTrack('timing-screen', p, 1), 1)]); }
  { const p = at(Math.min(sB - 10, 20), W + 28); place('podium', [M(p.x, GROUND_Y, p.z, faceTrack('podium', p, 1), 1)]); }
  // Corners: marshal huts and tyre walls on the outside, distance boards before each corner.
  const huts = [], tyres = [], boards = [], cams = [];
  let prevTurn = 0;
  for (let i = 0; i < track.n; i += 8) {
    const k = track.k[i];
    const turning = Math.abs(k) > 0.02 ? Math.sign(k) : 0;
    const sHere = i * track.ds;
    if (turning && !prevTurn) {
      const outside = -turning; // left turn (k > 0): the outside is the right (+lat)
      // Distance boards face the cars coming toward them (their +Z points back down the track).
      for (const d of [100, 50]) { const p = at(sHere - d, outside * (W + 1.2)); boards.push(M(p.x, GROUND_Y, p.z, Math.atan2(p.tx, p.tz) + Math.PI, 1)); }
      const h = at(sHere + 20, outside * (W + 4)); huts.push(M(h.x, GROUND_Y, h.z, faceTrack('marshal-hut', h, outside), 1));
      if (cams.length < 3) { const c = at(sHere + 35, outside * (W + 7)); cams.push(M(c.x, GROUND_Y, c.z, facing(c, outside), 1)); }
    }
    if (turning) { const p = at(sHere, -turning * (W + 0.9)); tyres.push(M(p.x, GROUND_Y, p.z, Math.atan2(p.tx, p.tz) + Math.PI / 2, 1)); }
    prevTurn = turning;
  }
  place('marshal-hut', huts); place('tyre-wall-straight', tyres); place('distance-board', boards); place('broadcast-camera-crane', cams);

  // Light posts and pylons around the lap
  const posts = [];
  const lamps = [];
  for (let s = 0; s < track.length; s += 60) {
    const side = (s / 60) % 2 ? 1 : -1; const p = at(s + 20, side * (W + 2));
    posts.push(M(p.x, p.y, p.z, facing(p, side) + Math.PI, 6));
    lamps.push({ s: s + 20, side, x: p.x, y: p.y, z: p.z });
  }
  const lampPosts = instanced(models.lightPostLarge, posts);
  root.add(lampPosts);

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
    if (island && Math.hypot(x - island.cx, z - island.cz) > island.at(x, z) - 10) continue; // stay on the island
    (rnd() < 0.5 ? big : small).push(M(x, GROUND_Y, z, rnd() * 6.28, 4 + rnd() * 2.5));
  }
  const trees = [instanced(models.treeLarge, big), instanced(models.treeSmall, small)];
  if (theme.treeTint) {
    // Recolour the leaves (the green materials) for the track's season; trunks stay as they are.
    const tint = new THREE.Color(theme.treeTint);
    for (const t of trees) t.traverse((m) => {
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      m.material = mats.map((mat) => {
        if (!mat.color || mat.color.g <= mat.color.r) return mat;
        const c = mat.clone(); c.color.copy(tint).multiplyScalar(0.55 + mat.color.g * 0.45); return c;
      });
      if (m.material.length === 1) m.material = m.material[0];
    });
  }
  root.add(...trees);
  if (theme.fx === 'city') root.add(buildCity(track, models, W, rnd, x0, x1, z0, z1));
  root.userData = { island, lamps, lampPosts, groundY: GROUND_Y };

  return root;
}

/**
 * City Circuit: towers stacked from the arcology pack's 8 m sections (podium base, a mix of floors,
 * then a crown or a setback with a slim spire), plus street props between the barriers and the towers.
 * Each section type is one InstancedMesh per material, so the whole skyline is a few dozen draw calls.
 */
function buildCity(track, models, W, rnd, x0, x1, z0, z1) {
  const group = new THREE.Group();
  group.name = 'city';
  const A = (n) => models['arc:' + n];
  if (!A('podium-base')) return group;
  const lists = {};
  const put = (name, x, y, z, yaw) => {
    (lists[name] ||= []).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1)));
  };
  const FLOORS = ['residential-section', 'residential-section', 'terraced-garden-section', 'mechanical-floor', 'atrium-section', 'corner-tower-section'];
  const towers = [];
  let tries = 0;
  while (towers.length < 38 && tries++ < 5000) {
    const x = x0 - 130 + rnd() * (x1 - x0 + 260), z = z0 - 130 + rnd() * (z1 - z0 + 260);
    const nn = track.nearest(x, z);
    if (Math.abs(nn.lat) < W + 34) continue;                     // podium (24 m) clear of the barriers and props
    if (towers.some((t) => Math.hypot(t.x - x, t.z - z) < 30)) continue;
    // Face the track, on a 90-degree grid like a city block
    const toward = Math.atan2(track.x[nn.i] - x, track.z[nn.i] - z);
    const yaw = Math.round(toward / (Math.PI / 2)) * (Math.PI / 2);
    towers.push({ x, z, yaw, near: Math.abs(nn.lat) });
  }
  for (const t of towers) {
    put('podium-base', t.x, -0.4, t.z, t.yaw);
    // Towers further from the track are taller, so the skyline rises away from the road.
    const floors = 2 + Math.floor(rnd() * 4 + Math.min(6, (t.near - W) / 30));
    let y = 8 - 0.4;
    for (let f = 0; f < floors; f++) { put(FLOORS[Math.floor(rnd() * FLOORS.length)], t.x, y, t.z, t.yaw); y += 8; }
    const top = rnd();
    if (top < 0.45) put('crown-mast', t.x, y, t.z, t.yaw);
    else if (top < 0.7) put('crown-landing-deck', t.x, y, t.z, t.yaw);
    else {
      put('setback-transition', t.x, y, t.z, t.yaw); y += 8;
      const spire = 2 + Math.floor(rnd() * 3);
      for (let f = 0; f < spire; f++) { put('slim-spire-section', t.x, y, t.z, t.yaw); y += 8; }
    }
  }
  // Street props along the outside of the barriers, facing the road
  const PROPS = ['plaza-kiosk', 'signage-pylon-holographic', 'canopy-shelter', 'bollard-row', 'vertical-wind-turbine', 'water-column', 'fusion-vent-stack'];
  for (let sAt = 10; sAt < track.length; sAt += 24) {
    if (rnd() < 0.25) continue;
    const side = rnd() < 0.5 ? -1 : 1;
    const p = track.pointAt(sAt, side * (W + 7 + rnd() * 6));
    const q = track.pointAt(sAt, 0);
    put(PROPS[Math.floor(rnd() * PROPS.length)], p.x, p.y - 0.4, p.z, Math.atan2(q.x - p.x, q.z - p.z));
  }
  for (const [name, list] of Object.entries(lists)) group.add(instanced(A(name), list, { keepOrigin: true }));
  // Materials the night can light up: 'glow' (lamps, signs) and 'glass' (windows)
  group.userData.nightMats = [];
  group.traverse((m) => {
    if (!m.isMesh) return;
    if (m.material.name === 'glow' || m.material.name === 'glass') {
      if (!group.userData.nightMats.includes(m.material)) group.userData.nightMats.push(m.material);
    }
  });
  return group;
}
