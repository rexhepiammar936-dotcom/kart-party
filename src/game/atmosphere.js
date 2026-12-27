// Weather and track details on the TV. Visual only, except rain, which also lowers grip a little (see
// WEATHER.rain.grip, applied by the race through RaceLogic opts.grip).
//   * Weather (lobby option): day, sunset, night (floodlight poles that light the track), rain (streaks around each camera)
//   * Track details (theme.fx): lava bubbles, boats on the sea, falling leaves
import * as THREE from 'three';
import { pointsMaterial } from './particles.js';
import { TRACK } from './tuning.js';
import { Sky } from './sky.js';
import { StaticBatch } from './static-batch.js';
import { sceneClock } from './scenery.js';

const NIGHT_LIGHTS = 10; // real spotlights at night (moved to the poles nearest each view's camera)

// sky/zenith: colours of the sky (mixed into the track's own sky by `mix`); hemi: [sky light, ground light,
// strength]; sun: [colour, strength]; fog: [near, far] in metres; env: strength of reflections.
export const WEATHER = {
  day: { name: 'Day', hemi: [0xe6f3ff, 0x8a8f70, 1.2], sun: [0xfff1d6, 2.9], sunPos: [90, 105, 60], fog: [130, 430], cloud: 0.9, glow: 0.5, env: 0.55 },
  sunset: { name: 'Sunset', sky: 0xffae6b, zenith: 0x6a5aa0, mix: 0.8, hemi: [0xffd9b8, 0x8a6a70, 1.25], sun: [0xffa860, 3], sunPos: [170, 62, 70], fog: [100, 410], cloud: 0.8, cloudColor: 0xffc9a0, glow: 1, dim: 0.75, env: 0.5 },
  night: { name: 'Night', sky: 0x18234a, zenith: 0x050815, mix: 1, hemi: [0x6a7cc0, 0x23233a, 0.5], sun: [0x8fa6ff, 0.3], sunPos: [-60, 120, -40], fog: [70, 340], cloud: 0.25, cloudColor: 0x2a3566, glow: 0.25, stars: true, dim: 0.16, env: 0.22 },
  rain: { name: 'Rain', sky: 0x9aa6b4, zenith: 0x5a6676, mix: 0.9, hemi: [0xd0dae8, 0x5c6670, 1.5], sun: [0xdde6f0, 0.7], sunPos: [60, 120, 40], fog: [55, 280], cloud: 0.95, cloudColor: 0x6d7886, glow: 0, dim: 0.7, env: 0.6, grip: 0.88 },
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
    const own = new THREE.Color(this.theme.sky);
    const horizon = own.clone().lerp(new THREE.Color(0xffffff), 0.3), zenith = own.clone().offsetHSL(0.01, 0.12, -0.24);
    if (w.sky) { horizon.lerp(new THREE.Color(w.sky), w.mix); zenith.lerp(new THREE.Color(w.zenith), w.mix); }
    this.renderer.setClearColor(horizon);
    this.scene.fog.color.copy(horizon);           // scenery fades into the sky's horizon
    this.scene.fog.near = w.fog[0]; this.scene.fog.far = w.fog[1];
    this.hemi.color.set(w.hemi[0]); this.hemi.groundColor.set(w.hemi[1]).lerp(tmpC.set(this.theme.ground), 0.35); this.hemi.intensity = w.hemi[2];
    this.sun.color.set(w.sun[0]); this.sun.intensity = w.sun[1];
    const dir = new THREE.Vector3(...w.sunPos);
    this.sky = new Sky({ horizon, zenith, sunDir: dir, sunColor: w.sun[0], glow: w.glow, cloud: w.cloud, cloudColor: w.cloudColor, stars: w.stars, trackId: this.trackId, dim: w.dim });
    this.scene.add(this.sky.group);
    this.scene.environment = this.sky.environment(this.renderer, this.theme.ground);
    this.scene.environmentIntensity = w.env;
    // One sun shadow map for all the scenery, drawn once when the race loads: nothing in it moves, so
    // it costs no drawing time during the race. (Cars have their own soft shadow underneath.)
    const [x0, x1, z0, z1] = this.trackRoot.userData.bounds, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, r = Math.hypot(x1 - x0, z1 - z0) / 2 + 45;
    dir.normalize();
    this.sun.target.position.set(cx, 0, cz); this.scene.add(this.sun.target);
    this.sun.position.set(cx + dir.x * 320, dir.y * 320, cz + dir.z * 320);
    this.sun.castShadow = !!this.shadows && !w.stars;
    if (this.sun.castShadow) {
      const sh = this.sun.shadow, c = sh.camera;
      sh.mapSize.set(4096, 4096); c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = 760; c.updateProjectionMatrix();
      sh.bias = -0.0007; sh.normalBias = 0.35; sh.intensity = this.weather === 'rain' ? 0.45 : 0.85;
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ---- night: floodlight poles along the track that really light it ----
  // Real lights cost GPU time for every pixel, so there is a fixed pool of SpotLights (NIGHT_LIGHTS).
  // Before each player's view is drawn, the pool moves to the poles nearest that view's camera
  // (lightFor); far poles still show their glowing heads and light beams.
  buildNight() {
    const tr = this.track, W = TRACK.wallHalf;
    const spacing = 38;
    const n = Math.max(8, Math.round(tr.length / spacing));
    this.lamps = [];
    const poleGeo = new THREE.CylinderGeometry(0.22, 0.32, 1, 8).translate(0, 0.5, 0);
    const armGeo = new THREE.BoxGeometry(0.25, 0.25, 1).translate(0, 0, 0.5);
    const headGeo = new THREE.BoxGeometry(3.2, 0.45, 1.1);
    const poleMat = new THREE.MeshLambertMaterial({ vertexColors: true }), headMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    // Poles, lamp heads and beams never move: baked together like the rest of the scenery
    const batch = new StaticBatch({ pole: { material: poleMat }, head: { material: headMat, receive: false }, beam: { material: null, renderOrder: 7, receive: false } }, 130);
    const bake = (o, color, cls) => { o.updateMatrix(); batch.addGeo(o.geometry, o.matrix, color, cls); };
    const poleCol = new THREE.Color(0x5a6070), headCol = new THREE.Color(0xfff6e0);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xffe9b8, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    batch.classes.beam.material = beamMat;
    this.disposables.push(poleGeo, armGeo, headGeo, poleMat, headMat, beamMat);
    const H = 13;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), a = new Float32Array(n).fill(0.85), sz = new Float32Array(n).fill(9);
    for (let i = 0; i < n; i++) {
      const sAt = (i / n) * tr.length;
      const side = i % 2 ? 1 : -1;
      const base = tr.pointAt(sAt, side * (W + 3.2));
      const aim = tr.pointAt(sAt + 4, -side * 1.5);         // the middle of the road, a little ahead
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(base.x, base.y - 0.5, base.z); pole.scale.y = H + 0.5;
      // Arm from the top of the pole out over the barrier, lamp bar at its end, tilted toward the road
      const toward = Math.atan2(aim.x - base.x, aim.z - base.z);
      const arm = new THREE.Mesh(armGeo, poleMat);
      arm.position.set(base.x, base.y + H, base.z); arm.rotation.y = toward; arm.scale.z = 3;
      const hx = base.x + Math.sin(toward) * 3, hz = base.z + Math.cos(toward) * 3, hy = base.y + H - 0.3;
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.set(hx, hy, hz); head.rotation.set(0, toward + Math.PI / 2, 0);
      head.rotateX(side * 0.35);
      // Faint light beam from the lamp to the road
      const beamLen = Math.hypot(aim.x - hx, aim.y - hy, aim.z - hz);
      const beamGeo = new THREE.ConeGeometry(6.5, beamLen, 20, 1, true).translate(0, -beamLen / 2, 0);
      this.disposables.push(beamGeo);
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(hx, hy, hz);
      beam.lookAt(aim.x, aim.y, aim.z); beam.rotateX(-Math.PI / 2);
      bake(pole, poleCol, 'pole'); bake(arm, poleCol, 'pole'); bake(head, headCol, 'head'); bake(beam, headCol, 'beam');
      pos.set([hx, hy - 0.2, hz], i * 3); col.set([1, 0.9, 0.7], i * 3);
      this.lamps.push({ x: hx, y: hy, z: hz, tx: aim.x, ty: aim.y, tz: aim.z });
    }
    const baked = batch.build();
    for (const m of baked.children) this.disposables.push(m.geometry);
    this.group.add(baked);
    // Glow around each lamp head (visible from far away)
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
    // The pool of real lights
    this.spots = [];
    for (let i = 0; i < Math.min(NIGHT_LIGHTS, n); i++) {
      const sp = new THREE.SpotLight(0xfff0d0, 900, 60, 0.85, 0.55, 1.6);
      sp.target = new THREE.Object3D();
      this.scene.add(sp, sp.target);
      this.spots.push(sp);
    }
    this.night = true;
  }

  /** Points the light pool at the poles nearest this camera (call before drawing each view). */
  lightFor(camPos) {
    if (!this.spots) return;
    const lamps = this.lamps, n = this.spots.length;
    for (const l of lamps) { l.d = (l.x - camPos.x) ** 2 + (l.z - camPos.z) ** 2; l.used = false; }
    for (let k = 0; k < n; k++) {
      let best = null;
      for (const l of lamps) if (!l.used && (!best || l.d < best.d)) best = l;
      best.used = true;
      const sp = this.spots[k];
      sp.position.set(best.x, best.y, best.z);
      sp.target.position.set(best.tx, best.ty, best.tz);
      sp.target.updateMatrixWorld();
    }
  }

  /** (No car headlights: the track is lit by its floodlights.) */
  addHeadlights() {}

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
    if (fx === 'snow') this.snowing = true;
  }

  /** Per frame. cams = the active cameras; particles = {flames, sparks, smoke}. */
  update(dt, time, cams, particles) {
    this.clock = (this.clock || 0) + dt;
    sceneClock.value = this.clock;             // flags and crowds
    this.sky.update(this.clock);
    const sea = this.trackRoot.userData.seaTex;
    if (sea) sea.offset.set(Math.sin(this.clock * 0.05) * 0.4, this.clock * (this.theme.sea.emissive ? 0.006 : 0.012));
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
    if (this.snowing && particles) {
      for (const cam of cams) {
        for (let n = 0; n < 3; n++) {
          if (Math.random() > dt * 40) continue;
          const x = cam.position.x + (Math.random() - 0.5) * 60, z = cam.position.z + (Math.random() - 0.5) * 60;
          tmpC.setRGB(1, 1, 1);
          particles.smoke.emit(x, cam.position.y + 6 + Math.random() * 10, z, (Math.random() - 0.5) * 1.5, -2.2, (Math.random() - 0.5) * 1.5, 7, tmpC, 0, 0.28, 0);
        }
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
    this.sky.dispose();
    this.sun.shadow.map?.dispose();
    this.scene.environment = null;
    for (const sp of this.spots || []) { sp.parent?.remove(sp); sp.target.parent?.remove(sp.target); sp.dispose?.(); }
    for (const d of this.disposables) d.dispose?.();
  }
}
