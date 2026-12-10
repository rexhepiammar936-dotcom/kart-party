// Weather and track details on the TV. Visual only, except rain, which also lowers grip a little (see
// WEATHER.rain.grip, applied by the race through RaceLogic opts.grip).
//   * Weather (lobby option): day, sunset, night (lamp glows + headlights), rain (streaks around each camera)
//   * Track details (theme.fx): lava bubbles, boats on the sea, falling leaves
import * as THREE from 'three';
import { pointsMaterial } from './particles.js';

export const WEATHER = {
  day: { name: 'Day' },
  sunset: { name: 'Sunset', sky: 0xf2a066, mix: 0.75, hemi: [0xffd0a0, 0x6a4a3a, 1.2], sun: [0xffb070, 1.3], sunPos: [200, 40, 60], fog: [90, 380] },
  night: { name: 'Night', sky: 0x0a1024, mix: 1, hemi: [0x5a6aa8, 0x1a1a2a, 0.55], sun: [0x8fa6ff, 0.45], sunPos: [-60, 120, -40], fog: [60, 320] },
  rain: { name: 'Rain', sky: 0x8a96a6, mix: 0.85, hemi: [0xc8d2e0, 0x4a5560, 1.0], sun: [0xdde6f0, 0.6], sunPos: [60, 120, 40], fog: [50, 260], grip: 0.88 },
};

const tmpC = new THREE.Color();

export class Atmosphere {
  /** @param ctx {scene, renderer, hemi, sun, track, trackRoot, weather, theme} */
  constructor(ctx) {
    Object.assign(this, ctx);
    this.w = WEATHER[ctx.weather] || WEATHER.day;
    this.disposables = [];
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.applyLight();
    if (ctx.weather === 'night') this.buildNight();
    if (ctx.weather === 'rain') this.buildRain();
    this.buildTrackFx();
  }

  applyLight() {
    const w = this.w;
    if (!w.sky) return;
    const sky = tmpC.set(this.theme.sky).lerp(new THREE.Color(w.sky), w.mix).getHex();
    this.renderer.setClearColor(sky);
    this.scene.fog.color.set(sky);
    this.scene.fog.near = w.fog[0]; this.scene.fog.far = w.fog[1];
    this.hemi.color.set(w.hemi[0]); this.hemi.groundColor.set(w.hemi[1]); this.hemi.intensity = w.hemi[2];
    this.sun.color.set(w.sun[0]); this.sun.intensity = w.sun[1];
    this.sun.position.set(...w.sunPos);
  }

  // ---- night: warm glows on every lamp post, a pool of light under it, headlights on the cars ----
  buildNight() {
    const lamps = this.trackRoot.userData.lamps || [];
    const n = lamps.length;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), a = new Float32Array(n).fill(0.9), sz = new Float32Array(n).fill(7);
    const poolGeo = new THREE.CircleGeometry(7, 24).rotateX(-Math.PI / 2);
    const poolMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
    this.disposables.push(poolGeo, poolMat);
    lamps.forEach((l, i) => {
      // The lamp head hangs over the track side of the post.
      const p = this.track.pointAt(l.s, l.side * 8.5);
      pos.set([p.x, p.y + 6.6, p.z], i * 3);
      col.set([1, 0.82, 0.55], i * 3);
      const pool = new THREE.Mesh(poolGeo, poolMat);
      const q = this.track.pointAt(l.s, l.side * 5);
      pool.position.set(q.x, q.y + 0.13, q.z);
      this.group.add(pool);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('pcolor', new THREE.BufferAttribute(col, 3));
    g.setAttribute('palpha', new THREE.BufferAttribute(a, 1));
    g.setAttribute('psize', new THREE.BufferAttribute(sz, 1));
    this.lampMat = pointsMaterial(true);
    const pts = new THREE.Points(g, this.lampMat);
    pts.frustumCulled = false;
    this.group.add(pts);
    this.disposables.push(g, this.lampMat);
    this.night = true;
  }

  /** Headlights: a spotlight and two glows per car (called once the car objects exist). */
  addHeadlights(kartObjs) {
    if (!this.night) return;
    const glowGeo = new THREE.SphereGeometry(0.16, 8, 6);
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xfff6d8 });
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
    this.disposables.push(glowGeo, glowMat, tailMat);
    for (const o of kartObjs) {
      const spot = new THREE.SpotLight(0xfff2d0, 60, 55, 0.55, 0.5, 1.6);
      spot.position.set(0, 1.0, 2.4);
      const tgt = new THREE.Object3D(); tgt.position.set(0, 0, 14);
      spot.target = tgt;
      o.root.add(spot, tgt);
      for (const x of [-0.6, 0.6]) {
        const h = new THREE.Mesh(glowGeo, glowMat); h.position.set(x, 0.55, 2.55); o.root.add(h);
        const t = new THREE.Mesh(glowGeo, tailMat); t.position.set(x * 0.8, 0.75, -2.7); o.root.add(t);
      }
    }
  }

  // ---- rain: streaks that fall around each camera (one draw call for all of them) ----
  buildRain() {
    this.rainN = 2400;
    this.rainPos = new Float32Array(this.rainN * 6);
    this.rainVel = new Float32Array(this.rainN).map(() => 22 + Math.random() * 8);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.LineBasicMaterial({ color: 0xeef4ff, transparent: true, opacity: 0.7, depthWrite: false });
    this.rain = new THREE.LineSegments(g, m);
    this.rain.frustumCulled = false;
    this.group.add(this.rain);
    this.disposables.push(g, m);
    this.rainInit = false;
  }

  // ---- track details ----
  buildTrackFx() {
    const fx = this.theme.fx;
    const isl = this.trackRoot.userData.island;
    if (fx === 'boats' && isl) {
      this.boats = [];
      const hullMat = new THREE.MeshLambertMaterial({ color: 0xf5f1e6 });
      const sailMat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
      const stripe = new THREE.MeshLambertMaterial({ color: 0x1f6fb5 });
      const hullGeo = new THREE.BoxGeometry(2.4, 1, 7);
      const stripeGeo = new THREE.BoxGeometry(2.45, 0.25, 7.05);
      const sailShape = new THREE.Shape(); sailShape.moveTo(0, 0); sailShape.lineTo(0, 8); sailShape.lineTo(3.6, 0); sailShape.closePath();
      const sailGeo = new THREE.ShapeGeometry(sailShape);
      const mastGeo = new THREE.CylinderGeometry(0.1, 0.1, 9, 6);
      this.disposables.push(hullMat, sailMat, stripe, hullGeo, stripeGeo, sailGeo, mastGeo);
      for (let i = 0; i < 9; i++) {
        const b = new THREE.Group();
        const hull = new THREE.Mesh(hullGeo, hullMat);
        const st = new THREE.Mesh(stripeGeo, stripe); st.position.y = 0.25;
        const mast = new THREE.Mesh(mastGeo, hullMat); mast.position.y = 5;
        const sail = new THREE.Mesh(sailGeo, sailMat); sail.position.set(0.05, 1, -0.5); sail.rotation.y = Math.PI / 2;
        b.add(hull, st, mast, sail);
        const a = (i / 9) * Math.PI * 2 + Math.random() * 0.4;
        const extra = 30 + Math.random() * 120;
        this.group.add(b);
        this.boats.push({ b, a, extra, speed: (Math.random() < 0.5 ? -1 : 1) * (0.01 + Math.random() * 0.012), phase: Math.random() * 6 });
      }
    }
    if (fx === 'lava' && isl) this.lava = true;
    if (fx === 'leaves') this.leaves = true;
  }

  /** Per frame. cams = the active cameras; particles = {flames, sparks, smoke}. */
  update(dt, time, cams, particles) {
    const isl = this.trackRoot.userData.island;
    const gy = this.trackRoot.userData.groundY ?? -0.4;
    if (this.boats) {
      for (const o of this.boats) {
        o.a += o.speed * dt;
        const r = isl.at(isl.cx + Math.cos(o.a), isl.cz + Math.sin(o.a)) + o.extra;
        o.b.position.set(isl.cx + Math.cos(o.a) * r, gy - 0.4 + Math.sin(time * 1.3 + o.phase) * 0.15, isl.cz + Math.sin(o.a) * r);
        o.b.rotation.y = -o.a + (o.speed > 0 ? 0 : Math.PI);
        o.b.rotation.z = Math.sin(time * 1.1 + o.phase) * 0.05;
      }
    }
    if (this.lava && particles) {
      // Bubbles that pop on the lava near each camera
      for (const cam of cams) {
        for (let n = 0; n < 2; n++) {
          if (Math.random() > dt * 14) continue;
          const a = Math.random() * Math.PI * 2;
          const fx = cam.position.x + Math.cos(a) * 140, fz = cam.position.z + Math.sin(a) * 140;
          const r = isl.at(fx, fz) + 8 + Math.random() * 80;
          const ang = Math.atan2(fz - isl.cz, fx - isl.cx);
          const x = isl.cx + Math.cos(ang) * r, z = isl.cz + Math.sin(ang) * r;
          for (let k = 0; k < 6; k++) {
            tmpC.setHSL(0.03 + Math.random() * 0.07, 1, 0.55);
            particles.flames.emit(x, gy - 0.4, z, (Math.random() - 0.5) * 3, 3 + Math.random() * 4, (Math.random() - 0.5) * 3, 0.5 + Math.random() * 0.4, tmpC, 9, 1.3);
          }
        }
      }
    }
    if (this.leaves && particles) {
      for (const cam of cams) {
        if (Math.random() > dt * 30) continue;
        const x = cam.position.x + (Math.random() - 0.5) * 50, z = cam.position.z + (Math.random() - 0.5) * 50;
        tmpC.setHSL(0.04 + Math.random() * 0.08, 0.85, 0.45 + Math.random() * 0.15);
        particles.smoke.emit(x, cam.position.y + 8 + Math.random() * 6, z, (Math.random() - 0.5) * 2 + 1, -1.2, (Math.random() - 0.5) * 2, 6, tmpC, 0.15, 0.35, 0);
      }
    }
    if (this.rain && cams.length) {
      const p = this.rainPos, per = Math.floor(this.rainN / cams.length);
      for (let i = 0; i < this.rainN; i++) {
        const cam = cams[Math.min(cams.length - 1, Math.floor(i / per))].position;
        const o = i * 6;
        let y = p[o + 1] - this.rainVel[i] * dt;
        if (!this.rainInit || y < cam.y - 8 || Math.abs(p[o] - cam.x) > 30 || Math.abs(p[o + 2] - cam.z) > 30) {
          p[o] = cam.x + (Math.random() - 0.5) * 50; p[o + 2] = cam.z + (Math.random() - 0.5) * 50;
          y = cam.y + Math.random() * 18 - (this.rainInit ? -6 : 6);
        }
        p[o + 1] = y; p[o + 3] = p[o] + 0.2; p[o + 4] = y + 1.6; p[o + 5] = p[o + 2] + 0.12;
      }
      this.rainInit = true;
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
  }

  setViewportHeight(h) { if (this.lampMat) this.lampMat.uniforms.scale.value = h * 0.5; }

  dispose() {
    this.group.parent?.remove(this.group);
    for (const d of this.disposables) d.dispose?.();
  }
}
