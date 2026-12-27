// Particle systems: one THREE.Points per system (one draw call for all cars), fixed-size ring buffers,
// no per-frame allocation. A small custom shader gives every particle its own size and fade, and
// sizes particles by the height of the split-screen viewport being drawn (setViewportHeight).
// Additive systems are for sparks/flames/glows; normal-blended ones for smoke and dust.
import * as THREE from 'three';

let dotTex = null;
function dotTexture() {
  if (dotTex) return dotTex;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.8)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 32, 32);
  dotTex = new THREE.CanvasTexture(c);
  return dotTex;
}

const VERT = `
attribute vec3 pcolor; attribute float palpha; attribute float psize;
uniform float scale; varying vec3 vC; varying float vA;
void main() {
  vC = pcolor; vA = palpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = psize * scale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
uniform sampler2D map; varying vec3 vC; varying float vA;
void main() {
  float a = texture2D(map, gl_PointCoord).a * vA;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vC, a);
}`;

/** Shared material factory (also used by the item glows). */
export function pointsMaterial(additive) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: dotTexture() }, scale: { value: 400 } },
    vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

export class Particles {
  /**
   * @param opts {additive=true, grow=0 (size multiplier added over the life), alpha=1, floor=0.12}
   */
  constructor(scene, max = 1500, size = 0.45, opts = {}) {
    this.max = max;
    this.size = size;
    this.grow = opts.grow || 0;
    this.alpha0 = opts.alpha ?? 1;
    this.floor = opts.floor ?? 0.12;
    this.pos = new Float32Array(max * 3).fill(-1000);
    this.col = new Float32Array(max * 3);
    this.alpha = new Float32Array(max);
    this.psize = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.base = new Float32Array(max);     // start size
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max).fill(1);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.next = 0;
    this.live = 0;
    this.top = 0;                          // slots used so far (nothing above it was ever filled)
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('palpha', new THREE.BufferAttribute(this.alpha, 1));
    geo.setAttribute('psize', new THREE.BufferAttribute(this.psize, 1));
    for (const a of Object.values(geo.attributes)) a.setUsage(THREE.DynamicDrawUsage);
    this.geo = geo;
    this.mat = pointsMaterial(opts.additive !== false);
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = opts.additive === false ? 2 : 3;
    scene.add(this.points);
  }

  /** Size of points is relative to the viewport height (call before rendering each split-screen view). */
  setViewportHeight(h) { this.mat.uniforms.scale.value = h * 0.5; } // same sizing rule as THREE.PointsMaterial

  emit(x, y, z, vx, vy, vz, life, color, gravity = 9.8, size = 0, drag = 0) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    if (i >= this.top) this.top = i + 1;
    this.live++;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = color.r; this.col[i3 + 1] = color.g; this.col[i3 + 2] = color.b;
    this.life[i] = life; this.maxLife[i] = life; this.grav[i] = gravity; this.drag[i] = drag;
    this.base[i] = size || this.size;
    this.psize[i] = this.base[i];
    this.alpha[i] = this.alpha0;
  }

  update(dt) {
    // Nothing alive: no maths, no upload, no draw call. Slots start again from 0, so buffers stay short.
    if (!this.live) { this.points.visible = false; this.next = this.top = 0; return; }
    let live = 0;
    for (let i = 0; i < this.top; i++) {
      if (this.life[i] <= 0) continue;
      const i3 = i * 3;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i3 + 1] = -1000; this.alpha[i] = 0; continue; }
      live++;
      if (this.drag[i]) { const f = Math.exp(-this.drag[i] * dt); this.vel[i3] *= f; this.vel[i3 + 1] *= f; this.vel[i3 + 2] *= f; }
      this.vel[i3 + 1] -= this.grav[i] * dt;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] = Math.max(this.floor, this.pos[i3 + 1] + this.vel[i3 + 1] * dt);
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const f = this.life[i] / this.maxLife[i];
      this.alpha[i] = this.alpha0 * Math.min(1, f * 1.5);
      this.psize[i] = this.base[i] * (1 + this.grow * (1 - f));
    }
    this.live = live;
    this.points.visible = live > 0;
    this.geo.setDrawRange(0, this.top);
    const a = this.geo.attributes;
    for (const n in a) { a[n].clearUpdateRanges(); a[n].addUpdateRange(0, this.top * a[n].itemSize); }
    a.position.needsUpdate = a.pcolor.needsUpdate = a.palpha.needsUpdate = a.psize.needsUpdate = true;
  }

  dispose() {
    this.points.parent?.remove(this.points);
    this.geo.dispose();
    this.mat.dispose();
  }
}

/**
 * Skid marks: a ring buffer of thin quads laid on the road. Old marks are overwritten by new ones, so
 * memory stays fixed. One draw call for every car.
 */
export class SkidMarks {
  constructor(scene, maxSegs = 2400) {
    this.max = maxSegs;
    this.pos = new Float32Array(maxSegs * 6 * 3).fill(-1000);
    this.next = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo = geo;
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: 0x16161a, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.used = 0;
    geo.setDrawRange(0, 0);
  }

  /** Add one segment from (x0,z0) to (x1,z1) at height y, width w. */
  add(x0, z0, x1, z1, y, w = 0.32) {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    if (len < 1e-3) return;
    const nx = (-dz / len) * w / 2, nz = (dx / len) * w / 2;
    const o = this.next * 18;
    this.next = (this.next + 1) % this.max;
    const p = this.pos;
    const v = [x0 - nx, z0 - nz, x0 + nx, z0 + nz, x1 + nx, z1 + nz, x0 - nx, z0 - nz, x1 + nx, z1 + nz, x1 - nx, z1 - nz];
    for (let j = 0; j < 6; j++) { p[o + j * 3] = v[j * 2]; p[o + j * 3 + 1] = y; p[o + j * 3 + 2] = v[j * 2 + 1]; }
    const a = this.geo.attributes.position;
    a.addUpdateRange(o, 18); a.needsUpdate = true;     // send only the new quad to the graphics card
    this.used = Math.max(this.used, this.next || this.max);
    this.geo.setDrawRange(0, this.used * 6);
  }

  dispose() { this.mesh.parent?.remove(this.mesh); this.geo.dispose(); this.mesh.material.dispose(); }
}
