// The victory ceremony: its own small scene with the real karts of the race.
//   stage.js      floor, platforms, WINNER screen, flags, audience
//   trophies.js   the three trophies
//   materials.js  metals, text and easing shared by all of them
// This file is the director: lights, the timeline (CUES), the karts' little performances, camera and particles.
// It only shows the result the race gives it; it never works out places itself.
import * as THREE from 'three';
import { Particles } from '../particles.js';
import { kartMaterial } from '../kart-material.js';
import { sceneClock } from '../scenery.js';
import { PLACE, makeMaterials, clamp01, easeOut, easeInOut, overshoot } from './materials.js';
import { PLATFORMS, SCREEN, makeStage, setBoard, setScreen } from './stage.js';
import { makeTrophy } from './trophies.js';

/** Seconds from the start of the ceremony. `land` = when 1st, 2nd, 3rd touch down. */
export const CUES = { rise: [1.0, 0.65, 0.3], land: [5.0, 3.4, 2.1], column: 5.2, trophy: 5.7, screen: 5.2, card: 7.8 };
const FALL = 0.55;                 // seconds a kart drops before it lands
const TURN = [0, 0.45, -0.45];       // how the karts are angled towards the middle
const TROPHY_AT = [[0, 0, -3.45], [-2.45, 0, 2.05], [2.45, 0, 2.05]]; // on the deck, beside or behind the kart

const CAM_Y = 7.6;
// Points that must stay in the picture: platform feet and the corners of the screen's truss
const FRAME = [[-11.2, 0, 4.6], [11.2, 0, 4.6], [-10.9, 3, 0], [10.9, 3, 0], [-10.9, SCREEN.y + SCREEN.h / 2 + 1.2, SCREEN.z], [10.9, SCREEN.y + SCREEN.h / 2 + 1.2, SCREEN.z]];

export class Podium {
  constructor({ title = '', quality = {}, renderer }) {
    this.title = title; this.renderer = renderer;
    this.disposables = [];
    const keep = (this.keep = (x) => { this.disposables.push(x); return x; });
    const scene = (this.scene = new THREE.Scene());
    this.M = makeMaterials(keep);
    scene.background = new THREE.Color(0x0b0c11); scene.fog = new THREE.Fog(0x0b0c11, 45, 110);
    this.quality = { shadows: quality.shadows !== false, reflect: quality.shadows !== false };
    this.makeEnvironment();
    this.stage = makeStage(scene, this.M, keep, this.quality);
    this.lights();
    // trophies: gold behind the winner on its own column, the others on their decks
    this.trophies = [0, 1, 2].map((i) => { const t = makeTrophy(i, this.M, keep), g = this.stage.platforms[i].group; t.position.set(TROPHY_AT[i][0], PLATFORMS[i].h, TROPHY_AT[i][2]); t.scale.setScalar(i ? 0.82 : 0.92); g.add(t); return t; });
    const col = (this.column = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.72, 0.86, 2.5, 8)), this.M.body)); col.position.set(0, PLATFORMS[0].h + 1.25, TROPHY_AT[0][2]); col.castShadow = true; this.stage.platforms[0].group.add(col);
    for (const y of [-1.2, 1.2]) { const b = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.84, 0.88, 0.12, 8)), this.M.metal[0]); b.position.y = y; col.add(b); }
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.5, 200);
    this.confetti = new Particles(scene, 700, 0.42, { additive: false, alpha: 1, floor: 0.04 });
    this.sparks = new Particles(scene, 1100, 0.42, { additive: true, floor: 0.04 });
    this.color = new THREE.Color();
    this.acts = [];
    this.warm();
  }

  /**
   * Graphics drivers prepare a material the first time it is really drawn, which can take a moment. So the
   * whole stage is drawn once while the track is loading, together with a dummy in the karts' material that
   * stays under the floor (it keeps that version of the shader ready over rematches).
   */
  warm() {
    const g = this.keep(new THREE.BoxGeometry(0.1, 0.1, 0.1)), n = g.attributes.position.count, one = () => new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 4);
    g.setAttribute('color', one()); g.setAttribute('_pbr', one());
    const dummy = new THREE.Mesh(g, this.keep(kartMaterial())); dummy.position.y = -1; dummy.castShadow = dummy.receiveShadow = true; dummy.frustumCulled = false; this.scene.add(dummy);
    const hidden = []; this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    for (const p of [this.confetti, this.sparks]) { this.color.set(0); p.emit(0, -5, 0, 0, 0, 0, 0.01, this.color); p.points.visible = true; }
    const r = this.renderer, size = r.getSize(new THREE.Vector2());
    this.frame(Math.max(2, size.x), Math.max(2, size.y), 1, 9); this.free = undefined;
    r.setScissorTest(false); r.setViewport(0, 0, 64, 64);
    if (this.quality.shadows) r.shadowMap.needsUpdate = true;
    r.render(this.scene, this.camera);
    r.clear();
    for (const o of hidden) o.visible = false;
  }

  /** Soft boxes around the stage, for reflections in the metal and paint. */
  makeEnvironment() {
    const s = new THREE.Scene(), g = new THREE.BoxGeometry(1, 1, 1), mats = [], lamp = (c, i, x, y, z, w, h, d) => { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) }); mats.push(m); const b = new THREE.Mesh(g, m); b.position.set(x, y, z); b.scale.set(w, h, d); s.add(b); };
    s.background = new THREE.Color(0x15161d);
    lamp(0xffe9c4, 12, 0, 16, 6, 14, 0.3, 5); lamp(0xffffff, 5, -14, 7, 8, 0.3, 8, 6); lamp(0xffffff, 5, 14, 7, 8, 0.3, 8, 6); lamp(0xffb84a, 5, 0, 6, -15, 20, 3, 0.3); lamp(0xfff0dd, 2.6, 0, 5, 18, 22, 5, 0.3); lamp(0x24262d, 1, 0, -4, 0, 60, 0.3, 60);
    const pm = new THREE.PMREMGenerator(this.renderer), rt = pm.fromScene(s, 0.03);
    pm.dispose(); g.dispose(); mats.forEach((m) => m.dispose());
    this.keep(rt); this.scene.environment = rt.texture; this.scene.environmentIntensity = 0.75;
  }

  lights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xaab4e8, 0x1a1712, 0.55));
    const key = (this.key = new THREE.DirectionalLight(0xfff2dc, 1.5)); key.position.set(7, 19, 15); s.add(key);
    key.castShadow = this.quality.shadows; key.shadow.mapSize.set(1536, 1536); Object.assign(key.shadow.camera, { left: -14, right: 14, top: 12, bottom: -8, near: 4, far: 44 }); key.shadow.normalBias = 0.04; key.shadow.radius = 3;
    // one lamp per place, dark until its kart lands
    this.spots = PLATFORMS.map((p, i) => { const l = new THREE.SpotLight(i ? 0xffffff : 0xffe3a0, 0, 46, i ? 0.3 : 0.36, 0.55, 1.3); l.position.set(p.x * 0.7, 19, 12); l.target.position.set(p.x, p.h + 0.6, p.z); s.add(l, l.target); return l; });
    // visible beams: cones that fade out along their length, swinging slowly
    const mat = (this.beamMat = this.keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, uniforms: { a: { value: 0 }, c: { value: new THREE.Color(0xffd27a) } },
      vertexShader: 'varying float v; varying vec3 n; varying vec3 e; void main(){ v = uv.y; vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalMatrix * normal; e = -p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: 'uniform float a; uniform vec3 c; varying float v; varying vec3 n; varying vec3 e; void main(){ float f = pow(abs(dot(normalize(n), normalize(e))), 1.6); gl_FragColor = vec4(c, a * v * v * f * 0.28); }' })));
    const geo = this.keep(new THREE.ConeGeometry(2.4, 26, 28, 1, true).translate(0, -13, 0));
    this.beams = [-10.4, -5.2, 5.2, 10.4].map((x, i) => { const b = new THREE.Mesh(geo, mat); b.position.set(x, SCREEN.y + SCREEN.h / 2 + 0.8, SCREEN.z + 0.4); b.renderOrder = 5; b.userData.i = i; s.add(b); return b; });
  }

  /**
   * places = up to 3 of [{obj (the race's kart object), name, color, time, kart}] in finishing order.
   * cb = {onLand(place)}: called as each kart touches down (sounds, phones).
   */
  show(places, cb = {}) {
    this.cb = cb; this.t = 0; this.fired = new Set();
    for (const a of this.acts) a.obj.root.parent?.remove(a.obj.root);
    this.acts = places.slice(0, 3).map((p, i) => {
      const o = p.obj, u = o.body.userData, holder = i ? this.stage.platforms[i].group : this.stage.table;
      // from the race into the show: full model, no race effects, real shadows
      u.detail(true); u.brake(false); o.root.visible = true;
      for (const x of [o.flame, o.bubble, o.magnetRing, o.ice, o.shadow]) if (x) x.visible = false;
      u.mat.emissive.set(0); o.root.traverse((m) => { if (m.isMesh && m.material === u.mat) m.castShadow = true; });
      o.body.rotation.set(0, 0, 0); o.body.position.set(0, 0, 0); o.chassis.rotation.set(0, 0, 0); o.driver.rotation.set(0, 0, 0);
      for (const w of Object.values(o.wheels)) { w.rotation.set(0, 0, 0); w.position.y = w.userData.y; }
      o.root.rotation.set(0, TURN[i], 0); o.root.scale.setScalar(i ? 1.1 : 1.22); holder.add(o.root); // a little larger than life, the winner most of all
      setBoard(this.stage.platforms[i], i, p);
      return { obj: o, i, land: CUES.land[i], base: i ? PLATFORMS[i].h : 0.1, z: i ? -0.45 : 0, dip: 0, dipV: 0 };
    });
    this.trophies.forEach((t, i) => { t.visible = false; t.userData.on = i < places.length; });
    this.stage.platforms.forEach((p) => { p.board.visible = false; });
    setScreen(this.stage, { title: this.title, ...(places[0] || { name: '', time: '' }) });
  }

  once(name, at, fn) { if (this.t >= at && !this.fired.has(name)) { this.fired.add(name); fn(); } }

  // ---- particles (two fixed pools) ----
  burst(x, y, z, n, hex, speed, up = 4) { this.color.set(hex); for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = speed * (0.4 + Math.random() * 0.6); this.sparks.emit(x, y, z, Math.cos(a) * s, up * Math.random(), Math.sin(a) * s, 0.5 + Math.random() * 0.6, this.color, 7, 0.34, 1); } }
  cannon(side) { for (let i = 0; i < 70; i++) { this.color.setHSL([0.12, 0.13, 0.02, 0.58, 0.36][i % 5], 0.9, 0.58); this.confetti.emit(side * 11.6, 1, 3, -side * (3 + Math.random() * 9), 10 + Math.random() * 9, -3 + Math.random() * 5, 4.5 + Math.random() * 2.5, this.color, 7, 0.4, 0.9); } }
  firework() {
    const x = (Math.random() < 0.5 ? -1 : 1) * (13 + Math.random() * 12), y = 12 + Math.random() * 8, z = -16 - Math.random() * 10;
    this.color.setHSL([0.12, 0.6, 0.95, 0.36][Math.floor(Math.random() * 4)], 1, 0.62);
    for (let i = 0; i < 54; i++) { const a = Math.random() * 6.283, b = Math.acos(2 * Math.random() - 1), s = 8 + Math.random() * 3; this.sparks.emit(x, y, z, Math.sin(b) * Math.cos(a) * s, Math.cos(b) * s, Math.sin(b) * Math.sin(a) * s, 1 + Math.random() * 0.5, this.color, 5, 0.6, 1.3); }
  }

  /** One kart: falls in, bounces on its springs, then idles; the winner celebrates. */
  act(a, dt) {
    const { obj: o, i } = a, t = this.t, since = t - a.land, r = o.root;
    r.visible = since > -FALL;
    if (!r.visible) return;
    const fall = clamp01(-since / FALL);
    let y = a.base + (1 - (1 - fall) ** 2) * 9, hop = 0;
    this.once('land' + i, a.land, () => {
      const p = PLATFORMS[i]; a.dipV = -2.6;
      this.burst(p.x, p.h + 0.25, p.z, i ? 34 : 80, PLACE[i].metal, i ? 6 : 9, i ? 3 : 7);
      this.stage.platforms[i].board.visible = true;
      this.cb.onLand?.(i);
      if (!i) { this.cannon(-1); this.cannon(1); }
    });
    if (since > 0) {
      const s = Math.min(dt, 0.033); a.dipV += (-a.dip * 210 - a.dipV * 9) * s; a.dip = Math.max(-0.16, a.dip + a.dipV * s);
      const buzz = Math.sin(t * 61 + i) * 0.004;                                  // engine ticking over
      if (!i && since > 1.4) { const k = (since - 1.4) % 2.6; if (k < 0.5) hop = Math.sin((k / 0.5) * Math.PI) * 0.42; if (k >= 0.5 && !a.down) { a.down = true; a.dipV = -1.5; } if (k < 0.5) a.down = false; } // jumps for joy
      o.chassis.position.y = a.dip + buzz; o.chassis.rotation.z = Math.sin(t * 1.7 + i * 2) * (i ? 0.008 : 0.025); o.chassis.rotation.x = hop * -0.12;
      o.driver.position.y = i ? Math.max(0, Math.sin(t * 2.4 + i)) * 0.015 : Math.abs(Math.sin(t * 6.2)) * 0.07; o.driver.rotation.y = Math.sin(t * (i ? 0.9 : 2.2) + i) * 0.22;
      const steer = Math.sin(t * 1.3 + i * 1.7) * 0.32;
      for (const n in o.wheels) { const w = o.wheels[n]; if (n[0] === 'f') w.rotation.y = steer; else if (!i) w.rotation.x += dt * (hop > 0 ? 22 : 2.5); w.position.y = w.userData.y; }
    }
    r.position.set(0, y + hop, a.z);
  }

  /** @param free the share of the screen's width left of the results card (1 = no card yet) */
  draw(renderer, dt, W, H, free = 0.5) {
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const t = this.t, st = this.stage, n = this.acts.length;
    sceneClock.value += dt; // flags
    // platforms rise out of the floor
    st.platforms.forEach((p, i) => { p.group.position.y = -(PLATFORMS[i].h + 0.2) * (1 - overshoot((t - CUES.rise[i]) / 0.9)); p.group.visible = t > CUES.rise[i]; p.edge.material.color.set(PLACE[i].metal).multiplyScalar(0.75 + 0.35 * Math.sin(t * 2.2 - i * 0.9)); });
    for (const a of this.acts) this.act(a, dt);
    st.table.rotation.y = Math.sin((t - CUES.land[0]) * 0.45) * 0.75 * easeInOut((t - CUES.land[0] - 0.8) / 2);
    // lamps come on with each landing
    this.spots.forEach((l, i) => { l.intensity = i < n ? easeOut((t - CUES.land[i] + 0.1) / 0.35) * (i ? 420 : 900 + Math.sin(t * 3) * 90) : 0; });
    this.key.intensity = 0.45 + 1.05 * easeInOut((t - 0.3) / 1.6);
    // trophies: 2nd and 3rd pop up beside their karts, the gold one comes down in a shower of sparkles
    this.trophies.forEach((tr, i) => {
      const s = t - (i ? CUES.land[i] + 0.35 : CUES.trophy);
      tr.visible = tr.userData.on && s > 0; if (!tr.visible) return;
      if (i) { tr.scale.setScalar(0.82 * Math.max(0.01, overshoot(s / 0.5))); tr.rotation.y = t * 0.5; return; }
      tr.position.y = PLATFORMS[0].h + 2.55 + (1 - easeOut(s / 1.5)) * 7; tr.rotation.y = t * 0.7 + (1 - easeOut(s / 1.5)) * 9;
      this.glitter = (this.glitter || 0) + dt * (s < 1.6 ? 90 : 16);
      while (this.glitter > 1) { this.glitter -= 1; const a = Math.random() * 6.283, q = 0.5 + Math.random() * 0.8; this.color.setHSL(0.12 + Math.random() * 0.03, 1, 0.68); this.sparks.emit(Math.cos(a) * q, tr.position.y + Math.random() * 3, PLATFORMS[0].z + TROPHY_AT[0][2] + Math.sin(a) * q, 0, -0.4 + Math.random() * 0.6, 0, 0.7 + Math.random() * 0.6, this.color, 0.4, 0.2 + Math.random() * 0.2); }
    });
    { const k = easeOut((t - CUES.column) / 0.5); this.column.visible = this.trophies[0].userData.on && k > 0; this.column.scale.y = Math.max(0.01, k); this.column.position.y = PLATFORMS[0].h + 1.25 * k; }
    // WINNER screen flickers on, then breathes
    const on = t - CUES.screen, lit = on < 0 ? 0 : on < 0.5 ? (Math.sin(on * 70) > 0 ? 0.9 : 0.25) : 1;
    st.screenMat.color.setScalar(lit); st.frameMat.color.set(PLACE[0].metal).multiplyScalar(lit * (0.85 + 0.25 * Math.sin(t * 3)));
    this.beamMat.uniforms.a.value = 0.35 * easeInOut((t - 0.6) / 1.5) + 0.65 * easeInOut((t - CUES.land[0]) / 0.6);
    this.beams.forEach((b, i) => { const s = i < 2 ? -1 : 1; b.rotation.set(-0.62 + Math.sin(t * 0.6 + i) * 0.12, 0, s * (0.05 + Math.sin(t * 0.5 + i * 1.7) * 0.22)); });
    // audience jumps when someone lands
    const cheer = 0.05 + this.acts.reduce((m, a) => Math.max(m, t > a.land ? Math.exp(-(t - a.land) * 0.55) * (a.i ? 0.35 : 1) : 0), 0) * 0.5;
    if ((this.crowdT = (this.crowdT || 0) + dt) > 0.04) { this.crowdT = 0; const e = st.crowd.instanceMatrix.array; for (let i = 0; i < st.spots.length; i++) e[i * 16 + 13] = st.spots[i][1] + Math.max(0, Math.sin(t * (6 + (i % 7) * 0.4) + i)) * cheer; st.crowd.instanceMatrix.needsUpdate = true; }
    // celebration that keeps going, within the fixed pools
    if (t > CUES.land[0]) {
      if (Math.random() < dt * 26) { this.color.setHSL([0.12, 0.02, 0.58, 0.36][Math.floor(Math.random() * 4)], 0.9, 0.6); this.confetti.emit((Math.random() - 0.5) * 24, 17, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 2, -2, (Math.random() - 0.5) * 2, 7, this.color, 0.3, 0.38, 0.4); }
      if ((this.nextFire = (this.nextFire ?? 0.3) - dt) <= 0) { this.firework(); this.nextFire = 1 + Math.random() * 1.4; }
    }
    this.confetti.update(dt); this.sparks.update(dt);
    this.frame(W, H, free, t);
    for (const p of [this.confetti, this.sparks]) p.setViewportHeight(H * renderer.getPixelRatio());
    if (this.quality.shadows) renderer.shadowMap.needsUpdate = true;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    renderer.render(this.scene, this.camera);
  }

  /**
   * Camera: opens low and close, moves out as places are revealed, and always ends with the whole stage
   * and the WINNER screen inside the part of the picture that the results card leaves free.
   */
  frame(W, H, free, t) {
    const cam = this.camera; cam.aspect = W / H;
    this.free = this.free === undefined || t < 0.1 ? free : this.free + (free - this.free) * 0.06;
    const shot = this.fit(W, H, Math.max(0.3, this.free));
    const open = easeInOut((t - 0.2) / 3.2), sway = Math.sin(t * 0.3) * 1.1 * open;
    cam.setViewOffset(W, H, (W * (1 - this.free)) / 2, 0, W, H);                // slides the picture into the free part
    cam.position.set(sway - (1 - open) * 9, 3.6 + (CAM_Y - 3.6) * open, shot.dist * (0.72 + 0.28 * open));
    cam.lookAt(sway * 0.25, 3 + (shot.y - 3) * open, 0);
    cam.updateProjectionMatrix();
    this.scene.fog.near = shot.dist + 22; this.scene.fog.far = shot.dist + 75; // only the far edge of the floor fades, however far back we stand
  }

  /** Distance and height to aim at so that the frame box (stage, trophies, screen) just fits. */
  fit(W, H, free) {
    const key = `${W}x${H}x${free.toFixed(3)}`;
    if (this.shot?.key === key) return this.shot;
    const c = (this.probe ||= new THREE.PerspectiveCamera(this.camera.fov, 1, 0.5, 200)), v = new THREE.Vector3();
    c.aspect = W / H; c.updateProjectionMatrix();
    let y = 7, lo = 18, hi = 95;
    for (let pass = 0; pass < 14; pass++) {
      const dist = (lo + hi) / 2; let x = 0, up = -9, dn = 9;
      for (let n = 0; n < 4; n++) { // centre it vertically
        c.position.set(0, CAM_Y, dist); c.lookAt(0, y, 0); c.updateMatrixWorld(); x = 0; up = -9; dn = 9;
        for (const p of FRAME) { v.set(...p).project(c); x = Math.max(x, Math.abs(v.x)); up = Math.max(up, v.y); dn = Math.min(dn, v.y); }
        y += ((up + dn) / 2) * dist * Math.tan((c.fov * Math.PI) / 360);
      }
      if (x < free * 0.97 && up - dn < 1.9) hi = dist; else lo = dist;
    }
    return (this.shot = { key, dist: hi, y });
  }

  dispose() {
    for (const a of this.acts) a.obj.root.parent?.remove(a.obj.root);
    this.confetti.dispose(); this.sparks.dispose();
    for (const p of this.stage.platforms) p.board.material.map?.dispose();
    this.stage.screenMat.map?.dispose(); this.stage.crowd.dispose(); this.key.shadow.map?.dispose();
    this.scene.environment = null;
    for (const d of this.disposables) d.dispose?.();
  }
}
