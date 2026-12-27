// Bakes everything that never moves (road pieces, stands, trees, towers...) into a few merged meshes.
// The model packs use plain colours, so colours become vertex colours and thousands of small parts end
// up in one mesh per map cell and material class. Two wins: far fewer draw calls, and cells outside a
// view are skipped (before, every copy of everything was drawn for every player).
import * as THREE from 'three';

const v = new THREE.Vector3(), nm = new THREE.Matrix3(), m4 = new THREE.Matrix4();
const srcCache = new WeakMap(); // geometry -> plain arrays (the packs use quantised, interleaved data)

function source(geo) {
  let s = srcCache.get(geo);
  if (s) return s;
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv, ix = geo.index;
  const pos = new Float32Array(p.count * 3), nor = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i);
    if (n) { nor[i * 3] = n.getX(i); nor[i * 3 + 1] = n.getY(i); nor[i * 3 + 2] = n.getZ(i); } else nor[i * 3 + 1] = 1;
  }
  let u = null;
  if (uv) { u = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { u[i * 2] = uv.getX(i); u[i * 2 + 1] = uv.getY(i); } }
  const idx = new Uint32Array(ix ? ix.count : p.count);
  for (let i = 0; i < idx.length; i++) idx[i] = ix ? ix.getX(i) : i;
  s = { pos, nor, uv: u, idx, count: p.count };
  srcCache.set(geo, s);
  return s;
}

/** Merge [{geo, matrix, color}] into one BufferGeometry with vertex colours. uvMode: null | 'own' | 'world' */
export function mergeColored(items, uvMode = null, uvScale = 1) {
  let nv = 0, ni = 0;
  for (const it of items) { it.s = source(it.geo); nv += it.s.count; ni += it.s.idx.length; }
  const pos = new Float32Array(nv * 3), nor = new Int8Array(nv * 4), col = new Uint8Array(nv * 4), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const uv = uvMode ? new Float32Array(nv * 2) : null;
  let a = 0, b = 0;
  for (const { s, matrix, color, fixedUv } of items) {
    nm.getNormalMatrix(matrix);
    const cr = Math.round(Math.min(1, color.r) * 255), cg = Math.round(Math.min(1, color.g) * 255), cb = Math.round(Math.min(1, color.b) * 255);
    for (let i = 0; i < s.count; i++) {
      const o = a + i;
      v.fromArray(s.pos, i * 3).applyMatrix4(matrix);
      pos[o * 3] = v.x; pos[o * 3 + 1] = v.y; pos[o * 3 + 2] = v.z;
      if (uvMode === 'world') { uv[o * 2] = v.x * uvScale; uv[o * 2 + 1] = v.z * uvScale; }
      else if (uv && fixedUv) { uv[o * 2] = fixedUv[0]; uv[o * 2 + 1] = fixedUv[1]; }
      else if (uv && s.uv) { uv[o * 2] = s.uv[i * 2]; uv[o * 2 + 1] = s.uv[i * 2 + 1]; }
      v.fromArray(s.nor, i * 3).applyMatrix3(nm).normalize();
      nor[o * 4] = v.x * 127; nor[o * 4 + 1] = v.y * 127; nor[o * 4 + 2] = v.z * 127;
      col[o * 4] = cr; col[o * 4 + 1] = cg; col[o * 4 + 2] = cb; col[o * 4 + 3] = 255;
    }
    const flip = matrix.determinant() < 0; // mirrored corner pieces: keep the faces pointing outwards
    for (let i = 0; i < s.idx.length; i += 3) {
      idx[b + i] = a + s.idx[i];
      idx[b + i + 1] = a + s.idx[i + (flip ? 2 : 1)];
      idx[b + i + 2] = a + s.idx[i + (flip ? 1 : 2)];
    }
    a += s.count; b += s.idx.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}

const matColor = (m) => (Array.isArray(m) ? m[0] : m).color;

export class StaticBatch {
  /** @param classes {name: {material, uv, uvScale, cast, receive}} */
  constructor(classes, cell = 90) { this.classes = classes; this.cell = cell; this.cells = new Map(); }

  /** @param uv optional [u, v] written to every vertex (e.g. a per-person phase for the crowd shader) */
  addGeo(geo, matrix, color, cls = 'matte', uv = null) {
    const s = geo.boundingSphere || (geo.computeBoundingSphere(), geo.boundingSphere);
    v.copy(s.center).applyMatrix4(matrix);
    const key = `${cls}|${Math.floor(v.x / this.cell)}|${Math.floor(v.z / this.cell)}`;
    let list = this.cells.get(key);
    if (!list) this.cells.set(key, list = []);
    list.push({ geo, matrix: matrix.clone(), color, fixedUv: uv });
  }

  /** Add a loaded model at each matrix. classOf(material) -> class name, colorOf(material) -> colour. */
  addModel(model, matrices, { classOf = null, colorOf = null, center = true, scale = 1 } = {}) {
    if (!model || !matrices.length) return;
    model.updateMatrixWorld(true);
    const fix = new THREE.Matrix4().makeScale(scale, scale, scale);
    if (center) { // some packs have their origin at a corner: centre on X/Z, base at y = 0
      const box = new THREE.Box3().setFromObject(model), c = box.getCenter(new THREE.Vector3());
      fix.multiply(m4.makeTranslation(-c.x, -box.min.y, -c.z));
    }
    model.traverse((o) => {
      if (!o.isMesh) return;
      const mat = Array.isArray(o.material) ? o.material[0] : o.material;
      const local = new THREE.Matrix4().multiplyMatrices(fix, o.matrixWorld);
      const cls = classOf?.(mat) || (mat.name === 'glass' ? 'glass' : mat.name === 'glow' ? 'glow' : 'matte');
      const color = colorOf?.(mat) || matColor(mat);
      for (const M of matrices) this.addGeo(o.geometry, new THREE.Matrix4().multiplyMatrices(M, local), color, cls);
    });
  }

  build() {
    const group = new THREE.Group();
    group.name = 'static';
    for (const [key, items] of this.cells) {
      const cls = this.classes[key.split('|')[0]];
      const mesh = new THREE.Mesh(mergeColored(items, cls.uv || null, cls.uvScale || 1), cls.material);
      mesh.castShadow = !!cls.cast; mesh.receiveShadow = cls.receive !== false;
      mesh.matrixAutoUpdate = false;
      if (cls.renderOrder) mesh.renderOrder = cls.renderOrder;
      group.add(mesh);
    }
    this.cells.clear();
    return group;
  }
}
