// Builds the 3D track (road, kerbs, grass, barriers, embankments) and scenery from a TrackPath.
import * as THREE from 'three';
import { TRACK } from './tuning.js';
const WIDEN = TRACK.widen || 1;
import { StaticBatch } from './static-batch.js';
import { addPlants, addCrowd, addFlag, addArch, crowdMaterial, flagMaterial, noiseTexture, rubberTexture, barrierTexture, adsTexture, fenceTexture } from './scenery.js';

/**
 * Generic ribbon along the track. `cols` = array of {lat, dy, color?}; one vertex column per entry.
 * colorFn(row, col) may override colours (kerbs, barrier stripes).
 */
function ribbon(track, cols, { step = 2, colorFn, uv = false, ground = null, uvLen = 14, from = 0, count = track.n } = {}) {
  const rows = Math.ceil(count / step) + 1;
  const pos = new Float32Array(rows * cols.length * 3);
  const col = new Float32Array(rows * cols.length * 3);
  const uvs = uv ? new Float32Array(rows * cols.length * 2) : null;
  const tmp = new THREE.Color();
  for (let r = 0; r < rows; r++) {
    const i = (from + r * step) % track.n;
    const rx = -track.tz[i], rz = track.tx[i];
    cols.forEach((c, j) => {
      const k = (r * cols.length + j);
      pos[k * 3] = track.x[i] + rx * c.lat;
      pos[k * 3 + 1] = c.ground ? (ground ?? 0) : track.y[i] + (c.dy || 0);
      pos[k * 3 + 2] = track.z[i] + rz * c.lat;
      tmp.set(colorFn ? colorFn(r, j, i) : c.color || '#ffffff');
      col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b;
      if (uvs) {
        if (uv === 'world') { uvs[k * 2] = pos[k * 3] / uvLen; uvs[k * 2 + 1] = pos[k * 3 + 2] / uvLen; }
        else { uvs[k * 2] = c.u ?? j / (cols.length - 1); uvs[k * 2 + 1] = (r * step * track.ds) / uvLen; }
      }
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

// Tyre wall (3.6 m of three-high stacks), 1/9th of the triangles of the pack's model and striped.
let tyreGeo = null;
function tyreWall(batch, M) {
  tyreGeo ||= new THREE.CylinderGeometry(0.34, 0.34, 0.27, 9);
  const L = new THREE.Matrix4();
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
    batch.addGeo(tyreGeo, new THREE.Matrix4().multiplyMatrices(M, L.makeTranslation(-1.44 + i * 0.72, 0.15 + j * 0.29, 0)), j === 1 ? TYRE_LIGHT[i % 2] : TYRE_DARK);
  }
}
const TYRE_DARK = new THREE.Color('#1b1c20'), TYRE_LIGHT = [new THREE.Color('#e23b2c'), new THREE.Color('#f2f2ee')];

/**
 * The whole static scene. @param opts {weather, shadows}
 * Returns a Group; userData: {island, lamps, groundY, mats (materials the weather changes), dispose()}.
 */
export function buildTrackScene(track, models, opts = {}) {
  const root = new THREE.Group();
  const theme = track.def.theme, id = opts.id || 'meadow';
  const night = opts.weather === 'night', wet = opts.weather === 'rain';
  const GROUND_Y = -0.4;
  const R = TRACK.roadHalf, O = TRACK.offroadHalf, W = TRACK.wallHalf;
  const trash = [];
  const keep = (x) => { trash.push(x); return x; };
  const roadNoise = keep(noiseTexture('road')), grassNoise = keep(noiseTexture('grass'));

  // ---- materials: one per kind of surface, shared by the whole scene ----
  const mats = {
    matte: keep(new THREE.MeshLambertMaterial({ vertexColors: true })),
    // Wet asphalt mirrors the sky a little; dry asphalt is plain and cheap.
    road: keep(wet ? new THREE.MeshStandardMaterial({ color: 0x9aa0aa, map: roadNoise, roughness: 0.32, metalness: 0.1, side: THREE.DoubleSide })
      : new THREE.MeshLambertMaterial({ color: 0xffffff, map: roadNoise, side: THREE.DoubleSide })),
    glass: keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.55 })),
    glow: keep(new THREE.MeshBasicMaterial({ vertexColors: true })),
    plain: keep(new THREE.MeshLambertMaterial({ vertexColors: true })),
    crowd: keep(crowdMaterial()),
    flag: keep(flagMaterial()),
    verge: keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, map: grassNoise })),
  };
  if (night) { mats.glass.emissive.set(0x5a78c8); mats.glass.emissiveIntensity = 0.12; }
  const batch = new StaticBatch({
    matte: { material: mats.matte, cast: true }, glass: { material: mats.glass, cast: true }, glow: { material: mats.glow, receive: false },
    plain: { material: mats.plain }, crowd: { material: mats.crowd, uv: 'own' }, flag: { material: mats.flag, uv: 'own', receive: false },
  });
  const add = (g, m, o = {}) => { keep(g); const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = o.receive !== false; mesh.castShadow = !!o.cast; mesh.matrixAutoUpdate = true; if (o.order) mesh.renderOrder = o.order; root.add(mesh); return mesh; };

  // ---- road: the 3dassets.dev track pieces placed along the course (mirrored for right-hand corners,
  // stretched along their length for the few "S:x" fill-in straights), over one smooth asphalt strip ----
  const asphaltHalf = 6.05 * WIDEN; // the pieces' asphalt edge (kerbs sit outside it)
  mats.road.color.set(wet ? 0x4a4f58 : id === 'dunes' ? 0x6a625c : id === 'snow' || id === 'alpine' ? 0x5d6570 : id === 'volcano' ? 0x45414a : 0x565b66);
  add(ribbon(track, [{ lat: -asphaltHalf, dy: 0.101 }, { lat: asphaltHalf, dy: 0.101 }], { step: 1, uv: 'world', uvLen: 11 }), mats.road);
  // Rubber laid down on the racing line
  const rubber = keep(rubberTexture());
  add(ribbon(track, [{ lat: -asphaltHalf, dy: 0.106 }, { lat: asphaltHalf, dy: 0.106 }], { step: 2, uv: true, uvLen: 44 }),
    keep(new THREE.MeshLambertMaterial({ map: rubber, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })), { order: 0 });
  const isTrim = (m) => m.name === 'trim';
  for (const pl of track.course?.placements || []) {
    const m = models[pl.file];
    if (!m) continue;
    const corner = CORNER_TURN[pl.file];
    const src = corner ? bentCorner(m, pl.file) : m;
    // Corners are widened while being bent; straights are widened by scaling across the road.
    const M = new THREE.Matrix4().compose(new THREE.Vector3(pl.x, 0, pl.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), pl.yaw),
      new THREE.Vector3((pl.mirror ? -1 : 1) * (corner ? 1 : WIDEN), 1, pl.stretch || 1));
    // (the pieces' own asphalt is hidden under the strip, so it is left out)
    src.updateMatrixWorld(true);
    src.traverse((o) => { if (o.isMesh && !isTrim(o.material)) batch.addGeo(o.geometry, new THREE.Matrix4().multiplyMatrices(M, o.matrixWorld), o.material.color, 'plain'); });
  }

  // ---- grass shoulders with mowing stripes ----
  const grassA = theme.grassA, grassB = theme.grassB;
  for (const side of [-1, 1]) {
    add(ribbon(track, [{ lat: side * (R - 0.3), dy: -0.03 }, { lat: side * (R + 0.2), dy: -0.01 }, { lat: side * (W + 0.05), dy: -0.01 }],
      { colorFn: (r, j) => (j === 0 ? '#8a7f6a' : (Math.floor(r / 6) % 2) ? grassA : grassB), uv: 'world', uvLen: 7 }), mats.verge);
  }

  // ---- barriers: striped blocks; advertising boards on the straights ----
  const wallTex = keep(barrierTexture()), wallMat = keep(new THREE.MeshLambertMaterial({ map: wallTex, side: THREE.DoubleSide }));
  const swapUv = (g, len) => { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) { const a = u.getX(i), b = u.getY(i); u.setXY(i, b, a); } return g; };
  for (const side of [-1, 1]) {
    add(swapUv(ribbon(track, [{ lat: side * W, dy: -0.05, u: 0.02 }, { lat: side * W, dy: 0.95, u: 0.98 }, { lat: side * (W + 0.5), dy: 0.95, u: 0.94 }, { lat: side * (W + 0.5), dy: -0.05, u: 0.1 }], { uv: true, uvLen: 6 })), wallMat, { cast: true });
  }
  const adMat = keep(new THREE.MeshLambertMaterial({ map: keep(adsTexture()), side: THREE.DoubleSide }));
  const netMat = keep(new THREE.MeshLambertMaterial({ map: keep(fenceTexture()), transparent: true, alphaTest: 0.25, side: THREE.DoubleSide }));
  // Runs of straight road (for the boards) and of corners (for the catch fences on the outside)
  const runs = [];
  { let start = 0, kind = null;
    const kindAt = (i) => { const k = track.k[i % track.n]; return Math.abs(k) < 0.004 ? 0 : Math.sign(k); };
    for (let i = 0; i <= track.n; i++) { const k = i === track.n ? 9 : kindAt(i); if (k !== kind) { if (kind !== null && i - start > 30) runs.push([start, i - start, kind]); start = i; kind = k; } } }
  runs.forEach(([from, count, kind], ri) => {
    if (kind === 0) {
      if (count * track.ds < 40) return;
      for (const side of [-1, 1]) {
        if ((ri + (side > 0 ? 1 : 0)) % 2) continue; // boards on alternating sides, so both looks stay
        const g = swapUv(ribbon(track, [{ lat: side * (W - 0.04), dy: 0.02, u: 0 }, { lat: side * (W - 0.04), dy: 0.92, u: 1 }], { uv: true, uvLen: 54, from, count }));
        if (side > 0) { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, -u.getX(i)); }
        add(g, adMat);
      }
    } else {
      const side = -kind; // left turn (k > 0): the outside is the right (+lat)
      add(swapUv(ribbon(track, [{ lat: side * (W + 0.6), dy: 0.9, u: 0 }, { lat: side * (W + 0.6), dy: 3.6, u: 3.6 }], { uv: true, uvLen: 0.75, from, count })), netMat, { receive: false });
      for (let i = 0; i <= count; i += Math.round(4 / track.ds)) { const p = track.pointAt((from + i) * track.ds, side * (W + 0.65)); batch.addGeo(POST, new THREE.Matrix4().makeTranslation(p.x, p.y + 1.6, p.z), POST_C); }
    }
  });

  // Embankments from the wall down to the ground (for the hilly parts).
  for (const side of [-1, 1]) add(ribbon(track, [{ lat: side * (W + 0.5), dy: 0 }, { lat: side * (W + 12), ground: true }], { colorFn: () => theme.bank, ground: GROUND_Y + 0.02, uv: 'world', uvLen: 9 }), mats.verge);

  // ---- ground. Tracks with a `sea` (water or lava) sit on an island: the ground is a blob that follows
  // the track's outline with a margin, and the sea fills everything around it. ----
  const groundTex = keep(grassNoise.clone()); groundTex.repeat.set(1 / 16, 1 / 16);
  const groundMat = keep(new THREE.MeshLambertMaterial({ color: theme.ground, map: groundTex }));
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
    const blobShape = (grow) => { const sh = new THREE.Shape(); for (let k = 0; k <= N; k++) { const a = (k / N) * 2 * Math.PI, r = radius[k % N] + grow, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; k ? sh.lineTo(x, -z) : sh.moveTo(x, -z); } return new THREE.ShapeGeometry(sh, 4); };
    // (the shape's own UVs are its metres, which is what the ground texture wants)
    const ground = add(blobShape(0), groundMat); ground.rotation.x = -Math.PI / 2; ground.position.y = GROUND_Y;
    // A lighter rim where the land meets the sea (beach / cooled rock), and foam or glowing cracks beyond it
    const rim = add(blobShape(6), keep(new THREE.MeshLambertMaterial({ color: theme.sea.rim }))); rim.rotation.x = -Math.PI / 2; rim.position.y = GROUND_Y - 0.15;
    const foam = add(blobShape(9), keep(new THREE.MeshBasicMaterial({ color: theme.sea.emissive ? 0xffc14a : 0xd9fbff, transparent: true, opacity: theme.sea.emissive ? 0.8 : 0.45, depthWrite: false })), { receive: false });
    foam.rotation.x = -Math.PI / 2; foam.position.y = GROUND_Y - 0.42;
    const seaTex = keep(grassNoise.clone()); seaTex.repeat.set(60, 60);
    const sea = add(new THREE.PlaneGeometry(2400, 2400), keep(theme.sea.emissive
      ? new THREE.MeshBasicMaterial({ color: theme.sea.color, map: seaTex })
      : new THREE.MeshStandardMaterial({ color: theme.sea.color, roughness: 0.22, metalness: 0.1, map: seaTex })), { receive: false });
    sea.rotation.x = -Math.PI / 2; sea.position.set(cx, GROUND_Y - 0.6, cz);
    root.userData.seaTex = seaTex;
  } else {
    const g = new THREE.PlaneGeometry(2000, 2000); { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 2000, u.getY(i) * 2000); }
    const ground = add(g, groundMat); ground.rotation.x = -Math.PI / 2; ground.position.y = GROUND_Y;
  }

  // ---- trackside props from the Grand Prix pack (real size, metres) ----
  const M = (x, y, z, yaw, s = 1) => new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(s, s, s));
  const at = (s, lat) => track.pointAt(s, lat);
  // facing(): the yaw that turns a model's +Z side toward the track from the given side (-1 left, +1 right).
  const facing = (p, side) => Math.atan2(p.tx, p.tz) + (side < 0 ? -Math.PI / 2 : Math.PI / 2);
  // Fronts, checked with renders: grandstand seats face -Z; garage door, marshal hut, media tower,
  // timing screen, distance board and podium face +Z.
  const FRONT_MINUS_Z = new Set(['grandstand-straight']);
  const faceTrack = (name, p, side) => facing(p, side) + (FRONT_MINUS_Z.has(name) ? Math.PI : 0);
  const taken = []; // [x, z, radius] of placed props, so plants never grow through them
  const team = new THREE.Color(TEAM[id] || '#2563d6');
  const place = (name, list, r = 4) => { batch.addModel(models[name], list, { colorOf: (m) => (m.name === 'paint' ? team : null) }); for (const m of list) taken.push([m.elements[12], m.elements[14], r]); };
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Start: light gantry across the track, grandstands on the left, pit garages and paddock on the right.
  const sf = at(0, 0);
  batch.addModel(models['start-light-gantry'], [new THREE.Matrix4().compose(new THREE.Vector3(sf.x, 0, sf.z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(sf.tx, sf.tz)), new THREE.Vector3(WIDEN, 1, 1))]);
  // Keep the start-area props on the start straight itself (they would pile up around corners).
  const straightAt = (s) => Math.abs(track.k[track.idx(s)]) < 0.004;
  let sA = 0, sB = 0;
  while (sA > -200 && straightAt(sA - 2)) sA -= 2;
  while (sB < 200 && straightAt(sB + 2)) sB += 2;
  const along = (from, to, step, margin, fn) => { for (let s = Math.max(from, sA + margin); s <= Math.min(to, sB - margin); s += step) fn(s); };
  const stands = [], pits = [], homes = [], tents = [];
  along(-90, 90, 6, 4, (s) => { const p = at(s, -(W + 3.5)); stands.push(M(p.x, GROUND_Y, p.z, faceTrack('grandstand-straight', p, -1), 1.25)); });
  along(-60, 60, 5.4, 4, (s) => { const p = at(s, W + 5); pits.push(M(p.x, GROUND_Y, p.z, faceTrack('pit-garage-bay', p, 1), 1)); });
  along(-50, 50, 12, 8, (s) => { const p = at(s, W + 16); homes.push(M(p.x, GROUND_Y, p.z, Math.atan2(p.tx, p.tz), 1)); });
  along(-40, 40, 10, 8, (s) => { const p = at(s, W + 22); tents.push(M(p.x, GROUND_Y, p.z, 0, 1)); });
  // Extra stands on the outside of two corners' exits, where the action is
  const cornerRuns = runs.filter((q) => q[2] !== 0 && q[1] * track.ds > 25);
  for (const q of [cornerRuns[1], cornerRuns[Math.floor(cornerRuns.length * 0.6)]]) {
    if (!q) continue;
    const side = -q[2], s0 = (q[0] + q[1]) * track.ds + 14;
    for (let j = 0; j < 4; j++) { const s = s0 + j * 7.6; if (!straightAt(s)) break; const p = at(s, side * (W + 5)); stands.push(M(p.x, GROUND_Y, p.z, faceTrack('grandstand-straight', p, side), 1.25)); }
  }
  place('grandstand-straight', stands, 5); place('pit-garage-bay', pits, 5); place('paddock-motorhome', homes, 8); place('hospitality-tent', tents, 7);
  for (const m of stands) addCrowd(batch, m, rnd);
  { const p = at(Math.max(sA + 6, -30), -(W + 9)); place('media-tower', [M(p.x, GROUND_Y, p.z, faceTrack('media-tower', p, -1), 1)], 6); }
  { const p = at(Math.min(sB - 6, 30), W + 1.5); place('timing-screen', [M(p.x, GROUND_Y, p.z, faceTrack('timing-screen', p, 1), 1)]); }
  { const p = at(Math.min(sB - 10, 20), W + 28); place('podium', [M(p.x, GROUND_Y, p.z, faceTrack('podium', p, 1), 1)], 6); }
  // Flags along the start straight and at every corner
  const FLAGS = [`#${team.getHexString()}`, '#f6b81a', '#f4f4f2', '#dc3427'];
  let fi = 0;
  along(-80, 80, 13, 5, (s) => { for (const side of [-1, 1]) { const p = at(s, side * (W + (side < 0 ? 7.6 : 1.4))); addFlag(batch, p.x, GROUND_Y, p.z, Math.atan2(p.tx, p.tz) - Math.PI / 2, side < 0 ? 6.5 : 4.6, FLAGS[fi++ % 4]); } });
  // Corners: marshal huts and tyre walls on the outside, distance boards before each corner.
  const huts = [], boards = [], cams = [];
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
      for (const d of [-6, 40]) { const p = at(sHere + d, outside * (W + 2.2)); addFlag(batch, p.x, GROUND_Y, p.z, Math.atan2(p.tx, p.tz) - Math.PI / 2, 5, FLAGS[fi++ % 4]); }
      if (cams.length < 3) { const c = at(sHere + 35, outside * (W + 7)); cams.push(M(c.x, GROUND_Y, c.z, facing(c, outside), 1)); }
    }
    // tyres stand on the track side of the barrier's outside face
    if (turning) { const p = at(sHere, -turning * (W + 0.9)); tyreWall(batch, M(p.x, GROUND_Y + 0.4, p.z, Math.atan2(p.tx, p.tz) + Math.PI / 2, 1)); }
    prevTurn = turning;
  }
  place('marshal-hut', huts); place('distance-board', boards, 2); place('broadcast-camera-crane', cams);
  // Sector arches a third and two thirds round the lap, moved to the nearest straight bit
  for (const f of [1 / 3, 2 / 3]) {
    let s = f * track.length, best = s, bk = 9;
    for (let d = -60; d <= 60; d += 4) { const k = Math.max(...[-12, 0, 12].map((e) => Math.abs(track.k[track.idx(s + d + e)]))); if (k < bk) { bk = k; best = s + d; } }
    if (bk < 0.01) addArch(batch, at(best, 0), W + 1.6, `#${team.getHexString()}`, '#f4f4f2');
  }

  // Light posts around the lap (not at night: the floodlights stand there)
  const lamps = [], posts = [];
  for (let s = 0; s < track.length; s += 60) {
    const side = (s / 60) % 2 ? 1 : -1; const p = at(s + 20, side * (W + 2));
    posts.push(M(p.x, p.y, p.z, facing(p, side) + Math.PI, 6));
    lamps.push({ s: s + 20, side, x: p.x, y: p.y, z: p.z });
  }
  if (!night) batch.addModel(models.lightPostLarge, posts);

  // ---- plants, rocks, houses; towers in the city ----
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < track.n; i++) { x0 = Math.min(x0, track.x[i]); x1 = Math.max(x1, track.x[i]); z0 = Math.min(z0, track.z[i]); z1 = Math.max(z1, track.z[i]); }
  if (theme.fx === 'city') buildCity(batch, track, models, W, rnd, x0, x1, z0, z1, taken, night);
  addPlants(batch, track, id, { bounds: [x0, x1, z0, z1], rnd, W, GROUND_Y, free: (x, z, r) => {
    if (Math.abs(track.nearest(x, z).lat) < W + r) return false;
    if (taken.some((t) => Math.hypot(t[0] - x, t[1] - z) < t[2] + Math.min(r, 3))) return false;
    return !island || Math.hypot(x - island.cx, z - island.cz) < island.at(x, z) - 8; // stay on the island
  } });

  const baked = batch.build();
  for (const m of baked.children) trash.push(m.geometry);
  root.add(baked);
  root.userData = { ...root.userData, island, lamps, groundY: GROUND_Y, mats, wallMat, bounds: [x0, x1, z0, z1], dispose: () => { for (const t of trash) t.dispose(); } };
  return root;
}
const LIT = new THREE.Color('#ffc46b');
const POST = new THREE.BoxGeometry(0.1, 4, 0.1), POST_C = new THREE.Color('#aab0ba');
const TEAM = { meadow: '#2563d6', dunes: '#d9601e', alpine: '#1f9fd6', woods: '#b8321f', volcano: '#e8481a', lagoon: '#0fa3a3', city: '#7a3ff0', snow: '#2f7fe0' };

/**
 * City Circuit: towers stacked from the arcology pack's 8 m sections (podium base, a mix of floors,
 * then a crown or a setback with a slim spire), plus street props between the barriers and the towers.
 */
function buildCity(batch, track, models, W, rnd, x0, x1, z0, z1, taken, night) {
  const A = (n) => models['arc:' + n];
  if (!A('podium-base')) return;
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
    taken.push([x, z, 17]);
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
    if (taken.some((t) => Math.hypot(t[0] - p.x, t[1] - p.z) < t[2] + 3) || Math.abs(track.nearest(p.x, p.z).lat) < W + 5) continue;
    const q = track.pointAt(sAt, 0);
    put(PROPS[Math.floor(rnd() * PROPS.length)], p.x, p.y - 0.4, p.z, Math.atan2(q.x - p.x, q.z - p.z));
    taken.push([p.x, p.z, 3.5]);
  }
  for (const [name, list] of Object.entries(lists)) batch.addModel(A(name), list, night
    ? { center: false, classOf: (m) => (m.name === 'teal' || m.name === 'amber' ? 'glow' : null), colorOf: (m) => (m.name === 'teal' ? LIT : null) } // windows light up
    : { center: false });
}
