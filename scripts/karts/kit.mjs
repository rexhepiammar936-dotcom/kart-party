// Small modelling kit for the karts: smooth lofted bodies, tubes, wings, wheels and a driver, all from
// Three.js geometry, plus a compact GLB writer. Units: metres. +Z = forward, +Y = up, ground at y = 0.
//
// Every surface has a "finish": a colour plus how it reacts to light, stored per vertex, so a whole kart body
// is drawn as ONE mesh with ONE material (see src/game/kart-material.js):
//   _PBR = [roughness, metalness, paint, light]   paint: 1 = takes the player's colour
//                                                 light: 85 = headlight lens, 170 = glow strip, 255 = brake light
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const fin = (hex, rough = 0.5, metal = 0, paint = 0, light = 0) => ({ c: new THREE.Color(hex), rough, metal, paint, light });
export const F = {
  paint: fin('#ffffff', 0.2, 0.1, 1), paintDark: fin('#8c8c8c', 0.28, 0.1, 1), paintLight: fin('#ffffff', 0.25, 0, 0.55),
  white: fin('#f3f1ea', 0.3), cream: fin('#efe2c2', 0.35), black: fin('#17181c', 0.42), carbon: fin('#24262c', 0.35, 0.3), rubber: fin('#1b1b1e', 0.85), seat: fin('#2b2c33', 0.8),
  chrome: fin('#e9edf2', 0.1, 1), steel: fin('#9aa3ad', 0.32, 0.9), dark: fin('#3a3f47', 0.45, 0.7), gold: fin('#e0ac3a', 0.22, 0.95), copper: fin('#c0703a', 0.28, 0.9),
  glass: fin('#10202e', 0.06, 0.55), orange: fin('#ff7a1e', 0.4), yellow: fin('#ffc928', 0.35), red: fin('#d8322a', 0.4), tan: fin('#8a5430', 0.6), blue: fin('#2f6fd8', 0.4),
  lens: fin('#fff6dc', 0.08, 0.1, 0, 85), glow: fin('#38e0ff', 0.3, 0, 0, 170), brake: fin('#ff2a1a', 0.2, 0, 0, 255), skin: fin('#e8b48c', 0.6),
};

// ---- geometry makers ----
const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** Box with softly bevelled edges: 44 triangles, shaded as if rounded. */
export function box(w, h, d, r = 0.05) {
  r = Math.min(r, w / 2.05, h / 2.05, d / 2.05);
  const H = [w / 2, h / 2, d / 2], pos = [], nor = [], idx = [], id = {};
  for (let ax = 0; ax < 3; ax++) for (const sg of [-1, 1]) for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, p = [0, 0, 0], n = [0, 0, 0], c = [0, 0, 0]; p[ax] = sg * H[ax]; p[u] = a * (H[u] - r); p[v] = b * (H[v] - r); n[ax] = sg; c[ax] = sg; c[u] = a; c[v] = b;
    id[ax + c.join()] = pos.length / 3; pos.push(...p); nor.push(...n);
  }
  const g = (ax, c) => id[ax + c.join()], tri = (a, b, c) => { const P = (i) => V(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), A = P(a), N = P(b).sub(A).cross(P(c).sub(A)); N.dot(A.add(P(b)).add(P(c))) > 0 ? idx.push(a, b, c) : idx.push(a, c, b); }, quad = (a, b, c, e) => { tri(a, b, c); tri(a, c, e); };
  for (let ax = 0; ax < 3; ax++) { const u = (ax + 1) % 3, v = (ax + 2) % 3, C = (q, a, b) => { const c = [0, 0, 0]; c[ax] = q; c[u] = a; c[v] = b; return c; };
    for (const q of [-1, 1]) { quad(g(ax, C(q, -1, -1)), g(ax, C(q, 1, -1)), g(ax, C(q, 1, 1)), g(ax, C(q, -1, 1))); }
    for (const a of [-1, 1]) for (const b of [-1, 1]) quad(g(u, C(-1, a, b)), g(u, C(1, a, b)), g(v, C(1, a, b)), g(v, C(-1, a, b))); }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) tri(g(0, [x, y, z]), g(1, [x, y, z]), g(2, [x, y, z]));
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); G.setIndex(idx); return G;
}
export const cyl = (r1, r2, h, n = 16) => new THREE.CylinderGeometry(r1, r2, h, n);
export const ball = (r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
export const lathe = (pts, n = 24) => toCreasedNormals(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n), 0.7);
export const torus = (R, r, n = 8, m = 24, arc = Math.PI * 2) => new THREE.TorusGeometry(R, r, n, m, arc);
export function tube(pts, r = 0.04, seg = null, n = 7, closed = false) {
  const c = pts.length === 2 ? new THREE.LineCurve3(V(...pts[0]), V(...pts[1])) : new THREE.CatmullRomCurve3(pts.map((p) => V(...p)), closed, 'catmullrom', 0.5);
  return new THREE.TubeGeometry(c, seg || (pts.length === 2 ? 1 : pts.length * 3), r, Math.min(n, 8), closed);
}
export function spring(a, b, r = 0.07, turns = 5, wire = 0.018) {
  const A = V(...a), B = V(...b), d = B.clone().sub(A), L = d.length(); d.normalize();
  const u = V(0, 0, 1).cross(d).normalize(), w = d.clone().cross(u), pts = [];
  for (let i = 0; i <= turns * 8; i++) { const t = i / (turns * 8), q = t * turns * Math.PI * 2; pts.push(A.clone().addScaledVector(d, L * t).addScaledVector(u, Math.cos(q) * r).addScaledVector(w, Math.sin(q) * r)); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 7, wire, 3);
}
/** Extruded outline (points in the YZ plane, given as [z, y]) with bevelled edges, `t` thick along X, centred. */
export function plate(pts, t = 0.04, bevel = 0.012) {
  const s = new THREE.Shape(); pts.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, t - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 8 });
  g.translate(0, 0, -(t - bevel * 2) / 2);
  return g.applyMatrix4(new THREE.Matrix4().makeBasis(V(0, 0, 1), V(0, 1, 0), V(-1, 0, 0))); // shape x -> +Z, extrusion -> X
}

const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
/**
 * A smooth hull through cross-sections along Z. Each section: {z, y, w, h, d, n, m, x}: centre height y, half
 * width w, height above (h) and below (d) the centre, squareness of the top (n) and bottom (m): 2 = round,
 * 4+ = boxy. Finishes may be a function (centroid, normal, {u: 0..1 along, v: 0..1 around from the right side}).
 */
export function loft(secs, { rings = 20, sides = 24 } = {}) {
  const K = ['z', 'y', 'w', 'h', 'd', 'n', 'm', 'x'], S = secs.map((s) => ({ n: 2.6, m: 3, x: 0, d: s.h, ...s }));
  const at = (t) => { const f = t * (S.length - 1), i = Math.min(S.length - 2, Math.floor(f)), u = f - i, o = {}; for (const k of K) { const p = [S[Math.max(0, i - 1)][k], S[i][k], S[i + 1][k], S[Math.min(S.length - 1, i + 2)][k]]; o[k] = cr(...p, u); if (k === 'w' || k === 'h' || k === 'd') o[k] = Math.max(0.002, Math.min(Math.max(p[1], p[2]) * 1.12, o[k])); if (k === 'n' || k === 'm') o[k] = Math.max(1.4, o[k]); } return o; };
  const pos = [], idx = [], fuv = [], P = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), 2 / e);
  for (let r = 0; r <= rings; r++) {
    const s = at(r / rings);
    for (let j = 0; j < sides; j++) { const a = (j / sides) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), e = q >= 0 ? s.n : s.m; pos.push(s.x + s.w * P(c, e), s.y + (q >= 0 ? s.h : s.d) * P(q, e), s.z); }
  }
  const quad = (a, b, c, d, u0, v0, u1, v1) => { idx.push(a, b, c, a, c, d); fuv.push([u0, v0, u1, v0, u1, v1], [u0, v0, u1, v1, u0, v1]); };
  for (let r = 0; r < rings; r++) for (let j = 0; j < sides; j++) { const a = r * sides + j, b = r * sides + ((j + 1) % sides); quad(a, a + sides, b + sides, b, r / rings, j / sides, (r + 1) / rings, (j + 1) / sides); }
  for (const [r, flip] of [[0, 1], [rings, 0]]) { // caps
    const c = pos.length / 3, s = at(r / rings); pos.push(s.x, s.y + (s.h - s.d) * 0.4, s.z);
    for (let j = 0; j < sides; j++) { const a = r * sides + j, b = r * sides + ((j + 1) % sides); idx.push(c, flip ? a : b, flip ? b : a); { const u = r ? 1.01 : -0.01, v = (j + 0.5) / sides; fuv.push([u, v, u, v, u, v]); } }
  }
  const swapUv = (t) => { const f = fuv[t]; fuv[t] = [f[0], f[1], f[4], f[5], f[2], f[3]]; };
  // orientation: make the faces point outwards
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; swapUv(i / 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const flipAll = (() => { let vol = 0; const a = V(), b = V(), c = V(), p = g.attributes.position; for (let i = 0; i < idx.length; i += 3) { a.fromBufferAttribute(p, idx[i]); b.fromBufferAttribute(p, idx[i + 1]); c.fromBufferAttribute(p, idx[i + 2]); vol += a.dot(b.cross(c)); } return vol < 0; })();
  if (flipAll) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; swapUv(i / 3); } g.setIndex(idx); g.computeVertexNormals(); }
  g.userData.fuv = fuv;
  return g;
}
/** A wing: aerofoil section swept along X. sweep/rise move the tips back/up, taper narrows them. */
export function wing({ span, chord, t = 0.05, camber = 0.05, sweep = 0, rise = 0, taper = 1, seg = 10 }) {
  const prof = []; const N = 9;
  for (let i = 0; i <= N; i++) { const x = i / N; prof.push([0.5 - x, camber * Math.sin(Math.PI * x) + t * 1.6 * Math.sqrt(Math.max(0, x * (1 - x))) * (1.15 - x * 0.5)]); }
  for (let i = N - 1; i > 0; i--) { const x = i / N; prof.push([0.5 - x, camber * Math.sin(Math.PI * x) - t * 0.35 * Math.sqrt(x * (1 - x))]); }
  const M = prof.length, pos = [], idx = [];
  for (let s = 0; s <= seg; s++) { const f = (s / seg) * 2 - 1, k = Math.abs(f), c = chord * (1 + (taper - 1) * k); for (const [z, y] of prof) pos.push(f * span / 2, y + rise * k * k, z * c - sweep * k); }
  for (let s = 0; s < seg; s++) for (let j = 0; j < M; j++) { const a = s * M + j, b = s * M + (j + 1) % M; idx.push(a, b, a + M, b, b + M, a + M); }
  for (const s of [0, seg]) for (let j = 1; j < M - 1; j++) s ? idx.push(s * M, s * M + j, s * M + j + 1) : idx.push(0, j + 1, j);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return toCreasedNormals(g, 0.8);
}

// ---- collecting parts ----
export class Kart {
  constructor(name) { this.name = name; this.nodes = {}; this.marks = {}; }
  /** o: {node, at, rot, s (scale), mirror: also add the X-mirrored copy} */
  add(geo, finish, o = {}) {
    const M = new THREE.Matrix4().compose(V(...(o.at || [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.rot || [0, 0, 0]))), typeof o.s === 'number' ? V(o.s, o.s, o.s) : V(...(o.s || [1, 1, 1])));
    this.put(geo, finish, M, o.node || 'body');
    if (o.mirror) this.put(geo, finish, new THREE.Matrix4().makeScale(-1, 1, 1).multiply(M), o.node || 'body');
    return this;
  }
  put(geo, finish, M, node) {
    const n = (this.nodes[node] ||= { v: [], map: new Map(), idx: [] });
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const p = geo.attributes.position, q = geo.attributes.normal, ix = geo.index, cnt = ix ? ix.count : p.count, N = new THREE.Matrix3().getNormalMatrix(M), flip = M.determinant() < 0;
    // Where a finish changes inside a triangle (a stripe, a visor edge) the triangle is cut along the line, so
    // colour edges are smooth whatever the mesh underneath looks like.
    const fn = typeof finish === 'function', look = (c) => finish(c.p, c.n, c.uv ? { u: c.uv[0], v: c.uv[1] } : {});
    const mid = (a, b, t) => ({ p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize(), uv: a.uv && [a.uv[0] + (b.uv[0] - a.uv[0]) * t, a.uv[1] + (b.uv[1] - a.uv[1]) * t] });
    const cross = (a, b, fa) => { let lo = 0, hi = 1; for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (look(mid(a, b, m)) === fa) lo = m; else hi = m; } return mid(a, b, (lo + hi) / 2); };
    const emit = (A, f) => {
      if (!f) return;
      if (A[1].p.clone().sub(A[0].p).cross(A[2].p.clone().sub(A[0].p)).lengthSq() < 4e-12) return;
      for (const j of flip ? [0, 2, 1] : [0, 1, 2]) {
        const { p: a, n: b } = A[j];
        const r = [Math.round(a.x / Q), Math.round(a.y / Q), Math.round(a.z / Q), Math.round(b.x * 127), Math.round(b.y * 127), Math.round(b.z * 127),
          Math.round(f.c.r * 255), Math.round(f.c.g * 255), Math.round(f.c.b * 255), Math.round(f.rough * 255), Math.round(f.metal * 255), Math.round(f.paint * 255), f.light];
        const key = r.join(); let id = n.map.get(key); if (id === undefined) { id = n.v.length; n.map.set(key, id); n.v.push(r); } n.idx.push(id);
      }
    };
    const cut = (A, depth) => {
      const f = A.map(look), [a, b, c] = A;
      if (f[0] === f[1] && f[1] === f[2]) {
        if (depth > 0 && [look(mid(mid(a, b, 0.5), c, 1 / 3)), look(mid(a, b, 0.5)), look(mid(b, c, 0.5)), look(mid(c, a, 0.5))].some((x) => x !== f[0])) { const x = mid(a, b, 0.5), y = mid(b, c, 0.5), z = mid(c, a, 0.5); for (const T of [[a, x, z], [x, b, y], [z, y, c], [x, y, z]]) cut(T, depth - 1); return; }
        return emit(A, f[0]);
      }
      const odd = f[0] === f[1] ? 2 : f[1] === f[2] ? 0 : f[0] === f[2] ? 1 : -1;
      if (odd < 0) { if (depth <= 0) return emit(A, f[0]); const x = mid(a, b, 0.5), y = mid(b, c, 0.5), z = mid(c, a, 0.5); for (const T of [[a, x, z], [x, b, y], [z, y, c], [x, y, z]]) cut(T, depth - 1); return; }
      const o = A[odd], p1 = A[(odd + 1) % 3], p2 = A[(odd + 2) % 3], fo = f[odd], fr = f[(odd + 1) % 3], x = cross(o, p1, fo), y = cross(o, p2, fo);
      emit([o, x, y], fo); emit([x, p1, p2], fr); emit([x, p2, y], fr);
    };
    for (let i = 0; i < cnt; i += 3) {
      const uv = geo.userData.fuv?.[i / 3], A = [0, 1, 2].map((j) => { const k = ix ? ix.getX(i + j) : i + j; return { p: V().fromBufferAttribute(p, k).applyMatrix4(M), n: V().fromBufferAttribute(q, k).applyMatrix3(N).normalize(), uv: uv && [uv[j * 2], uv[j * 2 + 1]] }; });
      if (fn) cut(A, 2); else emit(A, finish);
    }
  }
  get tris() { return Object.values(this.nodes).reduce((s, n) => s + n.idx.length / 3, 0); }
  /** Fewer triangles where nobody will miss them; colour edges and shading are kept. */
  async simplify(ratio, error) {
    await MeshoptSimplifier.ready;
    const out = {};
    for (const [name, n] of Object.entries(this.nodes)) {
      const C = n.v.length, pos = new Float32Array(C * 3), att = new Float32Array(C * 10);
      n.v.forEach((r, i) => { for (let k = 0; k < 3; k++) { pos[i * 3 + k] = r[k] * Q; att[i * 10 + k] = r[3 + k] / 127; } for (let k = 0; k < 7; k++) att[i * 10 + 3 + k] = r[6 + k] / 255; });
      const [ix] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(n.idx), pos, 3, att, 10, [0.35, 0.35, 0.35, 1, 1, 1, 0.3, 0.3, 1, 1], null, Math.floor(n.idx.length * ratio / 3) * 3, name.startsWith('wheel') && error > 0.01 ? error * 2.2 : error, ['ErrorAbsolute', 'Prune']);
      const map = new Map(), v = [], idx = []; for (const i of ix) { let j = map.get(i); if (j === undefined) { j = v.length; map.set(i, j); v.push(n.v[i]); } idx.push(j); }
      out[name] = { v, idx };
    }
    return out;
  }
  /** pivots: {node: [x, y, z]}: the node's origin (its vertices are given relative to it already). */
  glb(pivots, marks, extras) {
    const bin = []; let off = 0; const views = [], acc = [], meshes = [], nodes = [], push = (buf, target, stride) => { const pad = (4 - (off % 4)) % 4; if (pad) { bin.push(Buffer.alloc(pad)); off += pad; } views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, target, ...(stride ? { byteStride: stride } : {}) }); bin.push(buf); off += buf.length; return views.length - 1; };
    const kids = [];
    for (const [name, n] of Object.entries(this.nodes)) {
      const C = n.v.length, b = Buffer.alloc(C * 20), mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      n.v.forEach((r, i) => { const o = i * 20; for (let k = 0; k < 3; k++) { b.writeInt16LE(r[k], o + k * 2); mn[k] = Math.min(mn[k], r[k]); mx[k] = Math.max(mx[k], r[k]); b.writeInt8(r[3 + k], o + 8 + k); b.writeUInt8(r[6 + k], o + 12 + k); } b.writeUInt8(255, o + 15); for (let k = 0; k < 4; k++) b.writeUInt8(r[9 + k], o + 16 + k); });
      const v = push(b, 34962, 20), i16 = C < 65536, ib = i16 ? Buffer.from(new Uint16Array(n.idx).buffer) : Buffer.from(new Uint32Array(n.idx).buffer), iv = push(ib, 34963), a0 = acc.length;
      acc.push({ bufferView: v, byteOffset: 0, componentType: 5122, count: C, type: 'VEC3', min: mn, max: mx }, { bufferView: v, byteOffset: 8, componentType: 5120, normalized: true, count: C, type: 'VEC3' },
        { bufferView: v, byteOffset: 12, componentType: 5121, normalized: true, count: C, type: 'VEC4' }, { bufferView: v, byteOffset: 16, componentType: 5121, normalized: true, count: C, type: 'VEC4' }, { bufferView: iv, componentType: i16 ? 5123 : 5125, count: n.idx.length, type: 'SCALAR' });
      meshes.push({ name, primitives: [{ attributes: { POSITION: a0, NORMAL: a0 + 1, COLOR_0: a0 + 2, _PBR: a0 + 3 }, indices: a0 + 4, material: 0 }] });
      nodes.push({ name: name + '-mesh', mesh: meshes.length - 1, scale: [Q, Q, Q] });
      nodes.push({ name, translation: pivots[name.replace('~far', '')] || [0, 0, 0], children: [nodes.length - 1] }); kids.push(nodes.length - 1);
    }
    for (const [name, p] of Object.entries(marks || {})) { nodes.push({ name, translation: p }); kids.push(nodes.length - 1); }
    nodes.push({ name: this.name, children: kids, extras });
    const js = { asset: { version: '2.0', generator: 'Kart Party scripts/karts' }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'], scene: 0, scenes: [{ nodes: [nodes.length - 1] }], nodes, meshes, materials: [{ name: 'kart', pbrMetallicRoughness: { roughnessFactor: 0.4, metallicFactor: 0 } }], accessors: acc, bufferViews: views, buffers: [{ byteLength: off }] };
    let j = Buffer.from(JSON.stringify(js)); j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]); let B = Buffer.concat(bin); B = Buffer.concat([B, Buffer.alloc((4 - (B.length % 4)) % 4)]);
    const h = Buffer.alloc(12); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + j.length + B.length, 8); const c = (l, t) => { const x = Buffer.alloc(8); x.writeUInt32LE(l, 0); x.writeUInt32LE(t, 4); return x; };
    return Buffer.concat([h, c(j.length, 0x4e4f534a), j, c(B.length, 0x004e4942), B]);
  }
}
const Q = 0.0005; // vertex positions are stored in half millimetres

// ---- wheels (built around the origin, axle along X, outer face at +X) ----
export function wheel(K, node, side, o) {
  const { R, W, style = 'spoke', spokes = 5, rim = F.chrome, tyreLine = null, rimR = R * 0.62, knobs = 0, cap = F.paint, slick = false } = o, h = W / 2, put = (g, f, at = [0, 0, 0], rot = [0, 0, 0], s) => {
    const M = new THREE.Matrix4().compose(V(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), s ? V(...s) : V(1, 1, 1)); if (side < 0) M.premultiply(new THREE.Matrix4().makeScale(-1, 1, 1)); K.put(g, f, M, node); };
  const X = (g) => g.rotateZ(-Math.PI / 2); // lathe axis Y -> +X
  const b = Math.min(0.08, W * 0.22), prof = [[rimR, -h * 0.86], [rimR + 0.03, -h * 0.97], [R - b, -h], [R - b * 0.3, -h + b * 0.35], [R, -h + b]];
  const gr = slick || knobs ? [] : [-0.28, 0.28]; for (const g of gr) prof.push([R, W * g - 0.02], [R - 0.022, W * g - 0.012], [R - 0.022, W * g + 0.012], [R, W * g + 0.02]);
  prof.push([R, h - b], [R - b * 0.3, h - b * 0.35], [R - b, h], [rimR + 0.03, h * 0.97], [rimR, h * 0.86]);
  put(X(lathe(prof, 26)), (c, n) => { const r = Math.hypot(c.y, c.z); return tyreLine && n.x * side > 0.8 && r > R * 0.76 && r < R * 0.87 ? tyreLine : F.rubber; });
  if (knobs) for (let i = 0; i < knobs; i++) for (const sx of [-1, 0, 1]) { const a = ((i + (sx ? 0.5 : 0)) / knobs) * Math.PI * 2; put(box(W * (sx ? 0.3 : 0.26), 0.075, (Math.PI * 2 * R / knobs) * 0.56, 0.02, 1), F.rubber, [sx * W * 0.34, Math.cos(a) * (R + 0.018), Math.sin(a) * (R + 0.018)], [a, 0, 0]); }
  put(X(lathe([[rimR, -h * 0.86], [rimR * 0.94, -h * 0.5], [rimR * 0.9, h * 0.45], [rimR * 0.95, h * 0.8], [rimR + 0.012, h * 0.93], [rimR + 0.02, h * 0.84]], 24)), rim);  // barrel + lip
  put(X(cyl(rimR * 0.62, rimR * 0.62, 0.03, 16)), F.dark, [h * 0.1, 0, 0]);                       // brake disc
  put(box(0.09, 0.16, 0.1, 0.02, 1), F.orange, [h * 0.12, rimR * 0.5, 0]);                          // caliper
  put(X(lathe([[0.001, h * 0.92], [rimR * 0.16, h * 0.9], [rimR * 0.22, h * 0.7], [rimR * 0.24, h * 0.1], [0.001, h * 0.05]].reverse(), 16)), F.steel);   // hub
  put(X(cyl(rimR * 0.13, rimR * 0.16, 0.05, 6)), cap, [h * 0.95, 0, 0]);
  if (style === 'spoke') for (let i = 0; i < spokes; i++) { const a = (i / spokes) * Math.PI * 2; put(box(0.055, rimR * 0.82, rimR * 0.24, 0.022, 1), rim, [h * 0.62, Math.cos(a) * rimR * 0.55, Math.sin(a) * rimR * 0.55], [a, 0, 0.12]); }
  if (style === 'twin') for (let i = 0; i < spokes; i++) for (const d of [-0.16, 0.16]) { const a = (i / spokes) * Math.PI * 2 + d; put(box(0.045, rimR * 0.84, rimR * 0.1, 0.016, 1), rim, [h * 0.62, Math.cos(a) * rimR * 0.54, Math.sin(a) * rimR * 0.54], [a, 0, 0.1]); }
  if (style === 'dish') { put(X(lathe([[0.02, h * 0.5], [rimR * 0.5, h * 0.52], [rimR * 0.86, h * 0.72], [rimR * 0.92, h * 0.78], [rimR * 0.9, h * 0.6], [0.02, h * 0.4]].reverse(), 28)), cap); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; put(X(cyl(rimR * 0.1, rimR * 0.1, 0.03, 10)), F.black, [h * 0.6, Math.cos(a) * rimR * 0.62, Math.sin(a) * rimR * 0.62]); } }
  if (style === 'wire') for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2, e = a + (i % 2 ? 0.42 : -0.42); put(tube([[h * 0.72, Math.cos(e) * rimR * 0.2, Math.sin(e) * rimR * 0.2], [h * (i % 2 ? 0.7 : 0.3), Math.cos(a) * rimR * 0.95, Math.sin(a) * rimR * 0.95]], 0.011, 1, 4), F.chrome); }
  if (style === 'turbine') { put(X(lathe([[0.02, h * 0.62], [rimR * 0.9, h * 0.8], [rimR * 0.92, h * 0.6], [0.02, h * 0.42]].reverse(), 28)), rim); for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; put(box(0.03, rimR * 0.5, rimR * 0.13, 0.012, 1), F.black, [h * 0.79, Math.cos(a) * rimR * 0.55, Math.sin(a) * rimR * 0.55], [a + 0.35, 0, 0.14]); } put(X(torus(rimR * 0.84, 0.02, 6, 28).rotateX(Math.PI / 2)), o.ring || F.glow, [h * 0.84, 0, 0]); }
}

/** The racer: suit, helmet in the player's colour with a dark visor, arms to the steering wheel at `hands`. */
export function driver(K, [x, y, z], { s = 1, hands, suit = F.white, sleeve = F.black, gear = 'full' }) {
  const N = { node: 'driver' }, P = (g, f, at, rot, sc) => K.add(g, f, { ...N, at: [x + at[0] * s, y + at[1] * s, z + at[2] * s], rot, s: sc ? sc.map((v) => v * s) : s });
  P(loft([{ z: -0.22, y: 0, w: 0.17, h: 0.13, d: 0.13 }, { z: 0, y: 0, w: 0.23, h: 0.15, d: 0.14 }, { z: 0.22, y: 0, w: 0.27, h: 0.15, d: 0.14 }, { z: 0.36, y: 0, w: 0.15, h: 0.1, d: 0.1 }], { rings: 10, sides: 18 }), (c, n, { v }) => (v > 0.2 && v < 0.3 ? F.paint : suit), [0, 0.26, 0], [-Math.PI / 2, 0, 0]);
  const hy = 0.86; // helmet centre
  P(cyl(0.1, 0.12, 0.12, 12), F.black, [0, 0.62, 0]);
  if (gear === 'full') {
    P(new THREE.SphereGeometry(0.27, 22, 16), (c, n) => { const a = Math.atan2(n.x, n.z), e = Math.asin(Math.max(-1, Math.min(1, n.y))); if (Math.abs(a) < 1.2 && e > -0.16 && e < 0.4) return F.glass; if (Math.abs(a) < 1.35 && e > -0.24 && e < 0.48) return F.black; return Math.abs(n.x) < 0.2 && e > 0.4 ? F.white : F.paint; }, [0, hy, 0], undefined, [1, 0.98, 1.1]);
    P(loft([{ z: -0.02, y: 0, w: 0.2, h: 0.09, d: 0.08 }, { z: 0.06, y: 0, w: 0.17, h: 0.075, d: 0.07 }, { z: 0.1, y: 0, w: 0.1, h: 0.04, d: 0.04 }].map((q) => ({ ...q, n: 3, m: 3 })), { rings: 6, sides: 16 }), F.paint, [0, hy - 0.155, 0.17]);
  } else { // open helmet and goggles, scarf (retro)
    P(ball(0.2, 18, 14), F.skin, [0, hy - 0.03, 0.03]); P(new THREE.SphereGeometry(0.255, 24, 12, 0, Math.PI * 2, 0, 1.75), (c, n) => (n.z > 0.62 && n.y < 0.5 ? null : F.tan), [0, hy, -0.02]);
    for (const d of [-1, 1]) { P(cyl(0.085, 0.095, 0.06, 14), F.chrome, [d * 0.095, hy + 0.03, 0.2], [Math.PI / 2, 0, 0]); P(ball(0.075, 12, 8), F.glass, [d * 0.095, hy + 0.03, 0.215], undefined, [1, 1, 0.5]); P(box(0.05, 0.16, 0.15, 0.02, 1), F.tan, [d * 0.21, hy - 0.12, 0.02]); }
    P(torus(0.14, 0.06, 8, 18), F.paint, [0, 0.62, 0.02], [Math.PI / 2, 0, 0]); K.add(tube([[x, y + 0.63 * s, z - 0.12 * s], [x + 0.1, y + 0.74 * s, z - 0.42 * s], [x - 0.04, y + 0.7 * s, z - 0.72 * s]], 0.07 * s, 8, 6), F.paint, N);
  }
  for (const d of [-1, 1]) { // arms
    const sh = [x + d * 0.25 * s, y + 0.46 * s, z + 0.02 * s], ha = [x + d * hands.w, hands.y, hands.z], el = [x + d * (0.36 * s), (sh[1] + ha[1]) / 2 - 0.09 * s, (sh[2] + ha[2]) / 2 - 0.03];
    K.add(ball(0.105 * s, 12, 8), suit, { ...N, at: sh }); K.add(tube([sh, el, ha], 0.075 * s, 8, 9), (c) => (Math.hypot(c.x - el[0], c.y - el[1], c.z - el[2]) < 0.12 * s ? sleeve : suit), N); K.add(ball(0.068 * s, 10, 8), F.black, { ...N, at: ha });
  }
}
export function steering(K, [x, y, z], r = 0.2, tilt = -0.5) {
  const o = { node: 'driver' };
  K.add(torus(r, 0.026, 7, 22), F.black, { ...o, at: [x, y, z], rot: [tilt, 0, 0] }); K.add(cyl(0.05, 0.06, 0.05, 12), F.paint, { ...o, at: [x, y, z], rot: [Math.PI / 2 + tilt, 0, 0] });
  for (const a of [0, 2.1, -2.1]) K.add(box(0.03, r, 0.02, 0.008, 1), F.steel, { ...o, at: [x + Math.sin(a) * r * 0.5, y - Math.cos(a) * r * 0.5 * Math.cos(tilt), z - Math.cos(a) * r * 0.5 * Math.sin(tilt)], rot: [tilt, 0, a] });
  K.add(tube([[x, y, z], [x, y - 0.22, z + 0.42]], 0.028), F.dark, {});
}
export function seat(K, [x, y, z], { w = 0.36, h = 0.78, finish = F.seat, trim = F.paint } = {}) {
  K.add(loft([{ z: 0, y: 0, w: w * 0.8, h: 0.07, d: 0.07, n: 4 }, { z: h * 0.35, y: 0, w: w, h: 0.12, d: 0.08, n: 4 }, { z: h * 0.8, y: 0, w: w * 0.92, h: 0.1, d: 0.08, n: 4 }, { z: h, y: 0, w: w * 0.55, h: 0.06, d: 0.06, n: 3 }], { rings: 12, sides: 20 }), (c, n, { v }) => (Math.abs(v - 0.02) < 0.05 || Math.abs(v - 0.5) < 0.06 ? trim : finish), { at: [x, y, z], rot: [-Math.PI / 2 - 0.2, 0, 0] });
  K.add(box(w * 1.9, 0.14, 0.5, 0.06), finish, { at: [x, y + 0.02, z + 0.26] });
}
/** A-arms and a coil-over from the body to one wheel hub (and its mirror). */
export function suspension(K, hub, inner, { spring: col = F.yellow, up = 0.34 } = {}) {
  const [hx, hy, hz] = hub, [ix, iy, iz] = inner, m = { mirror: true };
  for (const dy of [0.09, -0.09]) for (const dz of [-0.2, 0.2]) K.add(tube([[hx, hy + dy, hz], [ix, iy + dy * 0.9, iz + dz]], 0.024, 1, 6), F.steel, m);
  K.add(tube([[hx * 0.92, hy + 0.02, hz], [ix, iy + up, iz]], 0.034, 1, 8), F.dark, m); K.add(spring([hx * 0.86, hy + 0.06, hz], [ix * 1.05, iy + up * 0.94, iz]), col, m);
}
/** Rear number light, tail lights etc. */
export const lamp = (K, at, r = 0.09, f = F.brake, ring = F.chrome, dir = -1) => { K.add(cyl(r * 1.25, r * 1.35, 0.06, 18), ring, { at, rot: [Math.PI / 2, 0, 0], mirror: true }); K.add(ball(r * 1.05, 14, 8), f, { at: [at[0], at[1], at[2] + 0.02 * dir], s: [1, 1, 0.5], mirror: true }); };
export { THREE, V };
