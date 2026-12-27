// The lobby's 3D garage: four bays, one per player. A player's kart drives in through its door when they
// join, turns slowly on its platform, and answers their phone (steering, gas, brake, drift), so everybody
// sees at once which kart is theirs and that their phone works. Looks only: it never decides anything.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeKartModel, disposeKartModel } from '../game/models.js';
import { getRenderer } from '../game/game.js';
import { QUALITY } from '../game/tuning.js';
import { Particles } from '../game/particles.js';
import { canvasTex, checkerTex, easeInOut, easeOut } from '../game/podium/materials.js';
import { BTN } from '../shared/config.js';

const GAP = 5.7, SIZE = 1.32, BAYS = [-1.5, -0.5, 0.5, 1.5].map((n) => n * GAP); // x of each bay
const WALL = -5.4, DOOR = { w: 4.3, h: 3.7 }, FAR = -15;           // the back wall, its doors, and where karts come from
const DRIVE = 2.1;                                                 // seconds to drive in or out
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const INK = '#17181c', PAPER = '#f4f2ea';

export class Garage {
  /** onLayout(bays, W): where each bay is on screen, [{x, y, w}], in CSS pixels: for the name plates. */
  constructor({ holder, onLayout }) {
    this.holder = holder; this.onLayout = onLayout;
    this.models = null; this.on = false; this.t = 0; this.scale = 1; this.slow = 0;
    this.bays = BAYS.map((x) => ({ x, key: '', obj: null, phase: '', t: 0, open: 0, dip: 0, dipV: 0, steer: 0, puff: 0, pop: 1 }));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xe4e7ea);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.5, 90);
    this.build();
    addEventListener('resize', () => { if (this.on) this.resize(); });
  }

  // ---- the room ----
  build() {
    const s = this.scene, mat = (color, roughness = 0.7, metalness = 0, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...o });
    const parts = new Map(); // one mesh per material
    const add = (m, g) => { if (!parts.has(m)) parts.set(m, []); parts.get(m).push(g.index ? g.toNonIndexed() : g); };
    const box = (m, w, h, d, x, y, z, ry = 0) => add(m, new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z));
    const tube = (m, r, h, x, y, z, r2 = r) => add(m, new THREE.CylinderGeometry(r, r2, h, 20).translate(x, y, z));
    const M = { wall: mat(0xf1efe8), band: mat(0x1f6fd0, 0.5), stripe: mat(0xf6b81a, 0.5), steel: mat(0xb9c0c8, 0.35, 0.7), dark: mat(0x2a2c31, 0.5, 0.3), red: mat(0xd8322a, 0.35, 0.2), rubber: mat(0x222327, 0.85), orange: mat(0xf07e1f, 0.5), white: mat(0xffffff, 0.5), glass: (this.sky = new THREE.MeshBasicMaterial({ color: 0x9fd3ff })) };

    // back wall around the four doors, with a blue band and a yellow line running through
    const W = 60, top = 40, edge = [-W / 2, ...BAYS.flatMap((x) => [x - DOOR.w / 2, x + DOOR.w / 2]), W / 2];
    box(M.wall, W, top - DOOR.h, 0.5, 0, (top + DOOR.h) / 2, WALL - 0.25);
    for (let i = 0; i < edge.length; i += 2) {
      const w = edge[i + 1] - edge[i], x = (edge[i] + edge[i + 1]) / 2;
      box(M.wall, w, DOOR.h, 0.5, x, DOOR.h / 2, WALL - 0.25);
      box(M.band, w, 1.15, 0.06, x, 0.575, WALL + 0.03); box(M.stripe, w, 0.14, 0.07, x, 1.24, WALL + 0.035);
    }
    for (const x of BAYS) { // door frames
      box(M.dark, 0.2, DOOR.h + 0.2, 0.62, x - DOOR.w / 2, DOOR.h / 2, WALL - 0.2); box(M.dark, 0.2, DOOR.h + 0.2, 0.62, x + DOOR.w / 2, DOOR.h / 2, WALL - 0.2);
      box(M.dark, DOOR.w + 0.2, 0.42, 0.72, x, DOOR.h + 0.15, WALL - 0.16);
    }
    // a row of high windows with daylight behind them
    for (const x of [-14, -10, 10, 14]) { box(M.dark, 3.3, 1.9, 0.12, x, 7.4, WALL + 0.04); for (const k of [-0.79, 0.79]) box(M.glass, 1.45, 1.6, 0.14, x + k, 7.4, WALL + 0.05); }
    // workshop things between and beside the bays
    const tyre = (x, y, z) => add(M.rubber, new THREE.TorusGeometry(0.36, 0.17, 10, 22).rotateX(Math.PI / 2).translate(x, y, z));
    const stack = (x, z, n) => { for (let i = 0; i < n; i++) tyre(x + (i % 2) * 0.05, 0.17 + i * 0.32, z); };
    const chest = (x, z, m) => { box(m, 1.25, 1.35, 0.62, x, 0.83, z); box(M.dark, 1.31, 0.07, 0.68, x, 1.54, z); for (let i = 0; i < 4; i++) box(M.steel, 1.0, 0.045, 0.05, x, 0.42 + i * 0.3, z + 0.33); for (const a of [-0.5, 0.5]) tube(M.rubber, 0.09, 0.14, x + a, 0.08, z + 0.2); };
    chest(-GAP, WALL + 0.45, M.red); stack(0.42, WALL + 0.6, 4); stack(-0.5, WALL + 0.62, 2); chest(GAP, WALL + 0.45, M.red);
    const sideX = BAYS[3] + 3.4;
    stack(-sideX, WALL + 0.8, 5); stack(-sideX - 1, WALL + 0.7, 3); chest(sideX + 0.3, WALL + 0.45, M.band);
    for (const x of [sideX + 1.5, sideX + 2.2]) { tube(M.orange, 0.32, 0.95, x, 0.475, WALL + 0.6); tube(M.white, 0.33, 0.2, x, 0.5, WALL + 0.6); }
    for (const x of [-GAP, 0, GAP]) for (const z of [2.7]) { add(M.orange, new THREE.ConeGeometry(0.2, 0.62, 18).translate(x, 0.34, z)); add(M.white, new THREE.CylinderGeometry(0.098, 0.135, 0.12, 18).translate(x, 0.38, z)); box(M.orange, 0.46, 0.05, 0.46, x, 0.025, z); }
    for (const [m, list] of parts) { const mesh = new THREE.Mesh(mergeGeometries(list), m); mesh.castShadow = ![M.wall, M.glass].includes(m); mesh.receiveShadow = true; s.add(mesh); }

    // floor: painted resin, with the bay lines, big numbers and a checkered edge
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 60).rotateX(-Math.PI / 2), mat(0xaab1b8, 0.34));
    this.floor.receiveShadow = true; s.add(this.floor);
    const paint = (w, d, x, z, tex) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, 0.012, z), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, transparent: true })); p.receiveShadow = true; s.add(p); };
    paint(GAP * 4, 7.4, 0, -1.6, canvasTex(2048, 632, (g, w, h) => {
      g.fillStyle = '#ffffff'; for (let i = 0; i <= 4; i++) g.fillRect(Math.min(w - 12, Math.max(0, (w / 4) * i - 6)), 0, 12, h);
      g.fillStyle = '#f6b81a'; g.fillRect(0, h - 12, w, 12);
    }));
    const chk = checkerTex(48, 2, PAPER, INK); paint(GAP * 4, 1, 0, 2.62, chk);

    // the four platforms: a steel disc with a ring in the player's colour
    const disc = new THREE.CylinderGeometry(2.62, 2.7, 0.16, 56), ring = new THREE.TorusGeometry(2.66, 0.085, 8, 72).rotateX(Math.PI / 2);
    const plate = mat(0x8f969f, 0.38, 0.55), slats = canvasTex(64, 512, (g, w, h) => { for (let y = 0; y < h; y += 32) { const k = g.createLinearGradient(0, y, 0, y + 32); k.addColorStop(0, '#f3f5f7'); k.addColorStop(0.8, '#cdd2d8'); k.addColorStop(1, '#8d949c'); g.fillStyle = k; g.fillRect(0, y, w, 32); } });
    const doorGeo = new THREE.PlaneGeometry(DOOR.w, DOOR.h).translate(0, -DOOR.h / 2, 0), numGeo = new THREE.PlaneGeometry(2.3, 2.3);
    this.bays.forEach((b, i) => {
      const d = new THREE.Mesh(disc, plate); d.position.set(b.x, 0.08, 0); d.receiveShadow = true; s.add(d);
      b.ringMat = mat(0xffffff, 0.4, 0, { emissive: 0xffffff, emissiveIntensity: 0.25 });
      const r = new THREE.Mesh(ring, b.ringMat); r.position.set(b.x, 0.15, 0); s.add(r);
      b.table = new THREE.Group(); b.table.position.set(b.x, 0.16, 0); s.add(b.table);
      // roller door with the bay's number; it rolls up, so only its lower part stays visible
      const tex = slats.clone(); tex.needsUpdate = true;
      b.door = new THREE.Mesh(doorGeo.clone(), mat(0xffffff, 0.5, 0.1, { map: tex })); b.door.position.set(b.x, DOOR.h, WALL - 0.22); b.door.receiveShadow = true; s.add(b.door);
      const num = canvasTex(256, 256, (g) => { g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'italic 900 230px "Saira Variable", system-ui, sans-serif'; g.fillText(i + 1, 122, 142); });
      b.num = new THREE.Mesh(numGeo, new THREE.MeshBasicMaterial({ map: num, transparent: true })); b.num.position.set(0, -DOOR.h / 2 - 0.1, 0.02); b.door.add(b.num);
    });
    s.add(new THREE.Mesh(new THREE.PlaneGeometry(80, 9).translate(0, 4.5, FAR - 4), this.sky)); // outside
    // sign over the doors
    const sign = canvasTex(1536, 256, (g, w, h) => {
      g.fillStyle = INK; g.beginPath(); g.moveTo(40, 0); g.lineTo(w, 0); g.lineTo(w - 40, h); g.lineTo(0, h); g.fill();
      g.fillStyle = '#f6b81a'; g.fillRect(0, h - 14, w, 14);
      for (let y = 0; y < 6; y++) for (let x = 0; x < 5; x++) if ((x + y) & 1) { g.fillStyle = PAPER; const o = 34 - y * 5; g.fillRect(70 + o + x * 36, 13 + y * 36, 36, 36); g.fillRect(w - 290 + o + x * 36, 13 + y * 36, 36, 36); }
      g.fillStyle = PAPER; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'italic 900 186px "Saira Variable", system-ui, sans-serif'; g.fillText('KART PARTY', w / 2 - 6, h / 2 + 2, w - 640);
    });
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(15.6, 2.6), new THREE.MeshBasicMaterial({ map: sign, transparent: true })); sg.position.set(0, 6.7, WALL + 0.12); s.add(sg);

    // light
    s.add(new THREE.HemisphereLight(0xffffff, 0xc9c4b8, 1.5));
    const key = (this.key = new THREE.DirectionalLight(0xfff6e6, 1.9)); key.position.set(-5, 13, 9); s.add(key);
    key.shadow.mapSize.set(2048, 1024); Object.assign(key.shadow.camera, { left: -15, right: 15, top: 9, bottom: -7, near: 2, far: 32 }); key.shadow.normalBias = 0.04; key.shadow.radius = 4;
    this.smoke = new Particles(s, 260, 0.5, { additive: false, grow: 2.4, alpha: 0.4, floor: 0.2 });
    this.grey = new THREE.Color(0x8b8f96);
  }

  /** What the paint and chrome mirror: a bright room with long lamps. Belongs to one renderer, so it is remade if that changes. */
  environment() {
    const s = new THREE.Scene(), g = new THREE.BoxGeometry(1, 1, 1), mats = [];
    const lamp = (c, i, x, y, z, w, h, d) => { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) }); mats.push(m); const b = new THREE.Mesh(g, m); b.position.set(x, y, z); b.scale.set(w, h, d); s.add(b); };
    s.background = new THREE.Color(0xaeb4ba);
    for (const x of [-9, -3, 3, 9]) lamp(0xffffff, 9, x, 9, 0, 1.2, 0.2, 9);
    lamp(0xffffff, 2.2, 0, 4, 16, 30, 6, 0.2); lamp(0x1f6fd0, 0.8, 0, 0.5, -10, 40, 1.6, 0.2); lamp(0x9a9c9e, 1, 0, -3, 0, 60, 0.2, 60);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.env?.dispose(); this.env = pm.fromScene(s, 0.02);
    pm.dispose(); g.dispose(); mats.forEach((m) => m.dispose());
    this.scene.environment = this.env.texture; this.scene.environmentIntensity = 0.55;
  }

  // ---- on and off (a race uses the same renderer) ----
  start(quality) {
    this.q = QUALITY[quality] || QUALITY.auto;
    const r = getRenderer(this.q.antialias);
    if (r !== this.renderer) { this.renderer = r; this.environment(); }
    r.shadowMap.enabled = this.key.castShadow = this.q.shadows;
    this.holder.replaceChildren(r.domElement); // (a changed graphics setting brings a new canvas)
    this.on = true; this.last = performance.now(); this.scale = 1; this.slow = 0;
    this.resize();
    if (!this.looping) { this.looping = true; requestAnimationFrame((t) => this.frame(t)); }
  }

  stop() { this.on = false; }

  setTrack(def) { if (def) this.sky.color.set(def.theme.sky); } // the daylight outside the doors

  resize() {
    const W = innerWidth, H = innerHeight, r = this.renderer;
    r.setPixelRatio(Math.min(devicePixelRatio, 1.5) * this.q.scale * this.scale); r.setSize(W, H); r.setClearColor(0xe4e7ea);
    this.view(W, H);
  }

  /** The bays fill the part of the picture that `free` (left, top, right, bottom in pixels) leaves open. */
  setFree(free) { this.free = free; if (this.on) this.view(innerWidth, innerHeight); }

  view(W, H) {
    const f = this.free || { l: 0, t: 0, r: W, b: H }, c = this.camera, fw = Math.max(80, f.r - f.l), fh = Math.max(80, f.b - f.t);
    c.aspect = W / H;
    // Far enough back for the four bays (width) and for door tops down to the front edge (height)
    const tan = Math.tan((c.fov * Math.PI) / 360), need = Math.max((GAP * 4 + 0.6) / 2 / (tan * c.aspect * (fw / W)), 3.6 / (tan * (fh / H)));
    const dist = need + 2.2, dx = W / 2 - (f.l + f.r) / 2;
    c.position.set(0, 2.6 + dist * 0.24, dist); c.lookAt(0, 2, 0);
    // slide the picture so that the front edge of the bays stands right on the name plates
    c.clearViewOffset(); c.updateProjectionMatrix(); c.updateMatrixWorld();
    const front = (1 - new THREE.Vector3(0, 0, 3.2).project(c).y) / 2 * H;
    c.setViewOffset(W, H, dx, front - f.b, W, H);
    c.updateProjectionMatrix(); c.updateMatrixWorld();
    const v = new THREE.Vector3(), at = (x, y, z) => { v.set(x, y, z).project(c); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
    this.onLayout?.(BAYS.map((x) => { const a = at(x - GAP / 2, 0, 3.15), b = at(x + GAP / 2, 0, 3.15); return { x: (a[0] + b[0]) / 2, y: a[1], w: b[0] - a[0] }; }));
  }

  // ---- players ----
  /** Keeps each bay in step with the player list: karts drive in, change their look, or drive out. */
  sync(players) {
    if (!this.models) return;
    this.bays.forEach((b, i) => {
      const p = players[i], key = p ? `${p.kart}|${p.color}` : '';
      if (key === b.key) return;
      const had = b.key; b.key = key;
      if (!p) { b.phase = 'out'; b.t = 0; return; }
      const coming = !had || b.phase === 'out';
      this.drop(b);
      const o = b.obj = makeKartModel(this.models, p.color, p.kart);
      o.scale.setScalar(SIZE);
      o.traverse((m) => { if (m.isMesh) m.castShadow = true; });
      b.table.add(o); b.ringMat.color.set(p.color); b.ringMat.emissive.set(p.color); b.lit = 1;
      if (coming) { b.phase = 'in'; b.t = 0; b.table.rotation.y = 0; o.position.z = FAR; } else b.pop = 0; // a new look: it pops in place
    });
  }

  drop(b) { if (b.obj) { b.table.remove(b.obj); disposeKartModel(b.obj); b.obj = null; } }

  // ---- every frame ----
  frame(now) {
    if (!this.on) { this.looping = false; return; }
    requestAnimationFrame((t) => this.frame(t));
    const busy = this.bays.some((b) => b.phase === 'in' || b.phase === 'out') || now - (this.touched || 0) < 1500;
    if (!busy && now - this.last < 30) return; // nobody is doing anything: 30 frames/s is plenty
    const gap = (now - this.last) / 1000, dt = Math.min(0.05, gap); this.last = now;
    // A slow computer draws the garage a little coarser
    if (gap < 0.5 && !document.hidden) { this.slow = this.slow * 0.96 + (gap > 0.045 ? 0.04 : 0); if (this.slow > 0.7 && this.scale > 0.5) { this.scale -= 0.15; this.slow = 0; this.resize(); } }
    this.t += dt;
    this.bays.forEach((b, i) => this.bay(b, i, dt, now));
    this.smoke.update(dt); this.smoke.setViewportHeight(innerHeight * this.renderer.getPixelRatio());
    const r = this.renderer;
    if (this.q.shadows) r.shadowMap.needsUpdate = true;
    r.setScissorTest(false); r.setViewport(0, 0, innerWidth, innerHeight);
    r.render(this.scene, this.camera);
  }

  bay(b, i, dt, now) {
    const moving = b.phase === 'in' || b.phase === 'out', o = b.obj;
    b.open += ((moving ? 1 : 0) - b.open) * Math.min(1, dt * (moving ? 7 : 3.5));
    const shut = Math.max(0.02, 1 - b.open);
    b.door.scale.y = shut; b.door.material.map.repeat.y = shut; b.num.visible = shut > 0.9; // the slats keep their size
    b.door.visible = shut > 0.03;
    if (!o) { b.ringMat.color.set(0xffffff); b.ringMat.emissive.set(0xffffff); return; }
    b.t += dt;
    const u = o.userData, prev = o.position.z;
    if (b.phase === 'in') {
      o.position.z = FAR * (1 - easeOut((b.t - 0.25) / DRIVE)); o.position.y = -0.16 * easeInOut((-o.position.z - 2.4) / 1.5);
      if (b.t > DRIVE + 0.25) { b.phase = 'idle'; b.dipV = -1.6; o.position.set(0, 0, 0); }
    } else if (b.phase === 'out') {
      const turn = easeInOut(b.t / 0.7), a = wrap(b.table.rotation.y - Math.PI);
      if (b.t < 0.7) b.table.rotation.y = Math.PI + a * (1 - turn);
      else { b.table.rotation.y = Math.PI; o.position.z = -FAR * easeInOut((b.t - 0.7) / DRIVE / 1.6) * 1.6; o.position.y = -0.16 * easeInOut((o.position.z - 2.4) / 1.5); }
      if (o.position.z > -FAR) { this.drop(b); b.phase = ''; return; }
    } else { // all four turn together, from one side to the other: always facing the room and never into each other
      const want = still ? 0.5 : Math.sin(this.t * 0.42) * 0.75;
      b.table.rotation.y += (want - b.table.rotation.y) * Math.min(1, dt * 1.6);
    }

    // the player's phone
    const steer = this.steer?.(i) || 0, btn = this.buttons?.(i) || 0;
    if (btn || Math.abs(steer) > 0.08) this.touched = now;
    b.steer += (steer * -0.5 - b.steer) * Math.min(1, dt * 14);
    const gas = !!(btn & BTN.ACCEL), brake = !!(btn & BTN.BRAKE);
    if (b.brake !== brake) { b.brake = brake; u.brake(brake); }
    if (btn & ~(b.btn || 0) & (BTN.DRIFT | BTN.ITEM) && b.phase === 'idle') b.dipV = -2.4; // a little jump
    b.btn = btn;
    const s = Math.min(dt, 0.033); b.dipV += (-b.dip * 190 - b.dipV * 8) * s; b.dip = Math.max(-0.12, Math.min(0.25, b.dip + b.dipV * s));
    u.chassis.position.y = b.dip + Math.sin(this.t * 58 + i) * (gas ? 0.012 : 0.003);
    u.chassis.rotation.x += ((brake ? 0.05 : gas ? -0.045 : 0) - u.chassis.rotation.x) * Math.min(1, dt * 9);
    u.chassis.rotation.z = b.steer * 0.06; u.driver.rotation.z = b.steer * 0.18; u.driver.rotation.y = b.steer * 0.5 + Math.sin(this.t * 0.8 + i * 2) * 0.12;
    const roll = Math.abs(o.position.z - prev);
    for (const n in u.wheels) { const w = u.wheels[n]; w.rotation.x += roll / (w.userData.r * SIZE); if (n[0] === 'f') w.rotation.y = b.steer; }
    if (gas || moving) { // exhaust
      b.puff += dt * 14;
      while (b.puff > 1) { b.puff -= 1; const e = u.exhausts[Math.floor(Math.random() * u.exhausts.length)].clone().multiplyScalar(SIZE), a = b.table.rotation.y, c = Math.cos(a), q = Math.sin(a), z = e.z + o.position.z; this.smoke.emit(b.x + e.x * c + z * q, 0.2 + e.y, z * c - e.x * q, -q * 1.6 + (Math.random() - 0.5) * 0.4, 0.5, -c * 1.6, 0.7, this.grey, -0.4, 0.4, 1.4); }
    }
    if (b.pop < 1) { b.pop = Math.min(1, b.pop + dt * 3.2); const k = b.pop; o.scale.setScalar(SIZE * (0.7 + 0.3 * easeOut(k) + Math.sin(k * Math.PI) * 0.12)); }
    if (b.lit > 0) { b.lit -= dt * 0.5; b.ringMat.emissiveIntensity = 0.35 + Math.max(0, b.lit) * 0.9; }
  }
}
