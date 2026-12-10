// The race on the TV: one renderer, scissor viewports per human, chase cameras, HUD, race flow.
import * as THREE from 'three';
import { TrackPath, TRACKS } from './track.js';
import { RaceLogic } from './race-logic.js';
import { buildTrackScene } from './track-mesh.js';
import { makeKartModel, WHEEL_RADIUS } from './models.js';
import { KART, RACE } from './tuning.js';
import { Particles, SkidMarks } from './particles.js';
import { ItemVisuals } from './item-visuals.js';
import { ItemSystem, ITEM_DEFS } from './items.js';
import { Sfx } from './audio.js';
import { TRACK_INFO } from '../shared/results.js';

/** One sound player for the whole page (browsers limit audio contexts). */
export const sfx = new Sfx();
const ITEM_SOUND = { mushroom: 'boost', banana: 'drop', oil: 'drop', rocket: 'rocket', bomb: 'throw', shield: 'shieldOn', star: 'star', magnet: 'magnet' };
import { BTN, PLAYER_COLORS } from '../shared/config.js';
import { layoutViewports } from './game-layout.js';
export { layoutViewports };

const CPU_NAMES = ['Bolt', 'Nova', 'Pip', 'Rex'];
const ROLL_ICONS = Object.keys(ITEM_DEFS);
const EFFECT_LABEL = { star: '⭐ Star', spin: '💫 Spun out', oil: '🛢️ Slipping', mushroom: '🍄 Boost', shield: '🛡️ Shield', magnet: '🧲 Magnet' };
const CPU_COLORS = ['#f07e1f', '#a24be0', '#1fc4c4', '#e84aa6'];
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');
const fmtTime = (t) => (t == null ? '—' : `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`);

export class Game {
  constructor({ container, room, models, options, onExit }) {
    this.container = container;
    this.room = room;
    this.models = models;
    this.opts = options; // {laps, difficulty, stacked, renderScale}
    this.onExit = onExit;
    this.track = new TrackPath(TRACKS[options.track] || TRACKS.meadow);
    const sky = this.track.def.theme.sky;
    this.paused = false;
    this.fps = 0;
    this.frames = 0;
    this.fpsT = performance.now();
    this.bumpCooldown = [0, 0, 0, 0];

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(sky);
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.className = 'game-canvas';

    // Scene
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(sky, 120, 420);
    this.scene.add(new THREE.HemisphereLight(0xdff1ff, 0x4f7a3a, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(60, 120, 40);
    this.scene.add(sun);
    this.scene.add(buildTrackScene(this.track, models));
    this.sparks = new Particles(this.scene, 2400, 0.42);   // drift sparks, item bursts
    this.flames = new Particles(this.scene, 1400, 0.9);    // boost flames, rocket exhaust, explosions
    this.smoke = new Particles(this.scene, 900, 1.1, { additive: false, grow: 2.2, alpha: 0.5, floor: 0.2 }); // tyre smoke, explosion smoke
    this.trail = new Particles(this.scene, 900, 0.55);     // boost speed trail
    this.skids = new SkidMarks(this.scene);
    this.pointSystems = [this.sparks, this.flames, this.smoke, this.trail];
    this.tmpColor = new THREE.Color();

    // Blob shadow texture
    const sc = document.createElement('canvas'); sc.width = sc.height = 64;
    const sg = sc.getContext('2d');
    const grd = sg.createRadialGradient(32, 32, 4, 32, 32, 32);
    grd.addColorStop(0, 'rgba(0,0,0,0.55)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    sg.fillStyle = grd; sg.fillRect(0, 0, 64, 64);
    this.shadowTex = new THREE.CanvasTexture(sc);

    // HUD root
    this.hud = document.createElement('div');
    this.hud.className = 'hud-root';
    container.appendChild(this.hud);
    this.center = document.createElement('div');
    this.center.className = 'hud-center';
    this.hud.appendChild(this.center);
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'hud-toast';
    this.hud.appendChild(this.toastEl);

    this.onResize = () => this.resize();
    addEventListener('resize', this.onResize);
    this.onKey = (e) => this.key(e);
    addEventListener('keydown', this.onKey);
    this.onRoomJoin = (e) => this.playerJoined(e.detail);
    this.onRoomLeave = (e) => this.playerLeft(e.detail);
    this.onRoomButtons = (e) => this.phoneButtons(e.detail);
    room.addEventListener('join', this.onRoomJoin);
    room.addEventListener('leave', this.onRoomLeave);
    room.addEventListener('buttons', this.onRoomButtons);

    this.start();
    this.last = performance.now();
    this.acc = 0;
    this.running = true;
    requestAnimationFrame((t) => this.frame(t));
  }

  /** (Re)start a race with the humans connected right now. */
  start() {
    this.humans = this.room.players.map((p, i) => (p?.connected ? i : -1)).filter((i) => i >= 0);
    this.race = new RaceLogic(this.track, { laps: this.opts.laps, difficulty: this.opts.difficulty, humans: new Set(this.humans), items: this.opts.items !== false });
    this.names = this.race.karts.map((k, i) => (k.human ? this.room.players[i].name : CPU_NAMES[i]));
    this.colors = this.race.karts.map((k, i) => (k.human ? this.room.players[i].color : CPU_COLORS[i]));
    // Avoid a CPU sharing a colour with a human.
    this.colors = this.colors.map((c, i) => (!this.race.karts[i].human && this.colors.some((h, j) => j !== i && this.race.karts[j].human && h === c) ? PLAYER_COLORS[(i + 4) % 8] : c));

    if (this.kartObjs) for (const o of this.kartObjs) this.scene.remove(o.root);
    this.itemVis?.dispose();
    this.itemVis = this.race.items ? new ItemVisuals(this.scene, this.race.items, { sparks: this.sparks, flames: this.flames, smoke: this.smoke }) : null;
    this.kartObjs = this.race.karts.map((k, i) => this.makeKartObj(this.colors[i]));
    if (this.itemVis) for (const o of this.kartObjs) this.itemVis.decorate(o);
    this.lastItemSent = [null, null, null, null];
    this.cameras = this.humans.map(() => new THREE.PerspectiveCamera(68, 1, 0.3, 600));
    this.buildHud();
    this.resize();
    this.lastCd = null;
    this.results = null;
    this.paused = false;
    this.hud.classList.remove('dim');
    this.room.setState('racing');
    this.toast('');
  }

  makeKartObj(color) {
    const root = new THREE.Group();
    const body = makeKartModel(this.models, color);
    root.add(body);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 6.6), new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.06;
    root.add(shadow);
    // Boost flame (drift sparks are particles, see emitEffects).
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.8, 8), new THREE.MeshBasicMaterial({ color: 0xff8a1e, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(0, 0.55, -3.0); // behind the gearbox
    root.add(flame);
    this.scene.add(root);
    return { root, body, flame, wheels: body.userData.wheels, spin: 0, sparkAcc: 0, flameAcc: 0, smokeAcc: 0, trailAcc: 0, skid: [null, null], fov: 68 };
  }

  buildHud() {
    for (const el of this.hud.querySelectorAll('.vp, .spare')) el.remove();
    this.vpEls = this.humans.map((slot) => {
      const el = document.createElement('div');
      el.className = 'vp';
      el.innerHTML = `<div class="vp-name"><i></i><span></span></div><div class="vp-pos"></div><div class="vp-lap"></div>
        <div class="vp-speed"></div><div class="vp-warn"></div><div class="vp-msg"></div>
        <div class="vp-item"><div class="vp-item-icon"></div><div class="vp-item-name"></div></div>
        <div class="vp-fx"><span class="vp-fx-icon"></span><span class="vp-fx-bar"><i></i></span></div>
        <div class="vp-coins"><i></i><span>0</span></div><div class="vp-drift"></div>`;
      el.querySelector('.vp-item').hidden = !this.race.items;
      el.querySelector('.vp-coins').hidden = !this.race.items;
      el.querySelector('.vp-name i').style.background = this.colors[slot];
      el.querySelector('.vp-name span').textContent = this.names[slot];
      this.hud.appendChild(el);
      return {
        el, pos: el.querySelector('.vp-pos'), lap: el.querySelector('.vp-lap'), speed: el.querySelector('.vp-speed'), warn: el.querySelector('.vp-warn'), msg: el.querySelector('.vp-msg'),
        item: el.querySelector('.vp-item'), itemIcon: el.querySelector('.vp-item-icon'), itemName: el.querySelector('.vp-item-name'),
        fx: el.querySelector('.vp-fx'), fxIcon: el.querySelector('.vp-fx-icon'), fxBar: el.querySelector('.vp-fx-bar i'),
        coins: el.querySelector('.vp-coins span'), drift: el.querySelector('.vp-drift'), cache: {},
      };
    });
    this.spareEl = null;
    if (this.humans.length === 3) {
      this.spareEl = document.createElement('div');
      this.spareEl.className = 'spare';
      this.spareEl.innerHTML = '<canvas></canvas><ol class="standings"></ol>';
      this.hud.appendChild(this.spareEl);
    }
  }

  resize() {
    const W = this.container.clientWidth, H = this.container.clientHeight;
    const scale = this.opts.renderScale || 1;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * scale);
    this.renderer.setSize(W, H);
    this.layout = layoutViewports(this.humans.length, W, H, this.opts.stacked);
    this.layout.views.forEach((v, i) => {
      this.cameras[i].aspect = v[2] / v[3];
      this.cameras[i].updateProjectionMatrix();
      const el = this.vpEls[i].el;
      Object.assign(el.style, { left: v[0] + 'px', top: v[1] + 'px', width: v[2] + 'px', height: v[3] + 'px', fontSize: Math.max(11, v[3] / 22) + 'px' });
    });
    if (this.spareEl && this.layout.spare) {
      const s = this.layout.spare;
      Object.assign(this.spareEl.style, { left: s[0] + 'px', top: s[1] + 'px', width: s[2] + 'px', height: s[3] + 'px', fontSize: Math.max(11, s[3] / 22) + 'px' });
      this.drawMinimapBase();
    }
  }

  inputFor(slot) {
    const b = this.room.buttons(slot);
    return { steer: this.room.steerValue(slot), accel: !!(b & BTN.ACCEL), brake: !!(b & BTN.BRAKE), drift: !!(b & BTN.DRIFT), item: !!(b & BTN.ITEM) };
  }

  frame(now) {
    if (!this.running) return;
    requestAnimationFrame((t) => this.frame(t));
    let dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.paused && this.race.state !== 'finished') {
      this.acc += dt;
      const step = 1 / 120;
      while (this.acc >= step) { this.race.update(step, (s) => this.inputFor(s)); this.acc -= step; }
    }
    this.handleRaceEvents();
    this.draw(dt);
    this.frames++;
    if (now - this.fpsT > 1000) { this.fps = this.frames * 1000 / (now - this.fpsT); this.frames = 0; this.fpsT = now; }
  }

  handleRaceEvents() {
    const r = this.race;
    // Countdown numbers (sent to phones once each)
    if (r.state === 'countdown') {
      const cd = Math.ceil(-r.time);
      if (cd !== this.lastCd && cd >= 1 && cd <= RACE.countdown) {
        this.lastCd = cd;
        this.room.event(-1, { cd, haptic: 40 });
      }
      this.center.textContent = cd >= 1 ? String(cd) : '';
      this.center.className = 'hud-center big';
    } else if (r.time < 1 && r.state === 'racing') {
      this.center.textContent = 'GO!';
      this.center.className = 'hud-center big go';
    } else if (!this.paused && !this.results) {
      this.center.textContent = '';
      this.center.className = 'hud-center';
    }
    for (const e of r.events) {
      if (e.type === 'go') this.room.event(-1, { cd: 0, haptic: [80, 40, 80] });
      if (e.type === 'finish' && r.karts[e.slot].human) {
        this.room.event(e.slot, { fin: r.karts[e.slot].position, haptic: [60, 60, 60, 60, 200] });
      }
      if (e.type === 'lap' && r.karts[e.slot].human && e.lap === r.laps) this.flashMsg(e.slot, 'FINAL LAP');
      if (e.type === 'raceOver') this.showResults();
    }
    r.events.length = 0;
    if (r.items) this.handleItemEvents(r.items);
    // Haptic bumps for humans (max one per 1.5 s each, each costs one TV message)
    const now = performance.now();
    for (const k of r.karts) {
      if (k.bump && k.human && !k.cpuControl && now > this.bumpCooldown[k.slot]) {
        this.bumpCooldown[k.slot] = now + 1500;
        this.room.event(k.slot, { haptic: 50 });
      }
      k.bump = 0;
      for (const ev of k.events) {
        if (ev === 'driftSwitch') sfx.play('driftSwitch', k.human ? 1 : 0.4);
        else if (ev.startsWith('boost')) sfx.play('miniturbo', k.human ? 1 : 0.4);
      }
      k.events.length = 0;
      if (k.human) {
        const fx = ItemSystem.activeEffect(k);
        this.room.setPlayerInfo(k.slot, {
          pos: k.position, lap: r.displayLap(k), laps: r.laps,
          item: k.item || (k.itemRollT > 0 ? '?' : ''),
          fx: fx ? fx[0] : '', fxT: fx ? Math.ceil(fx[1] * 10) : 0, fxD: fx ? Math.round(fx[2] * 10) : 0,
          drift: k.drifting ? k.driftDir * (k.driftLevel + 1) : 0, coins: k.coins || 0,
        });
      }
    }
  }

  /**
   * Item events → visuals, sounds, and a message to the phone it concerns. Phones get the few things
   * they must show at once (rolling, item in hand, used, hit, blocked); the rest arrives with the
   * regular 3/s broadcast. Each event message is one incoming room message (see docs/BUDGET.md).
   */
  handleItemEvents(items) {
    const r = this.race;
    const phone = (slot) => r.karts[slot].human && !r.karts[slot].cpuControl;
    for (const e of items.events) {
      this.itemVis?.onEvent(e, r.karts);
      const k = e.slot != null && e.slot >= 0 ? r.karts[e.slot] : null;
      const vol = k ? (k.human ? 1 : 0.45) : 0.8;
      switch (e.t) {
        case 'box':
          sfx.play('box', vol);
          if (e.gets && phone(e.slot)) this.room.event(e.slot, { it: '?', haptic: 25 });
          break;
        case 'got':
          sfx.play('got', vol);
          if (phone(e.slot)) this.room.event(e.slot, { it: e.item, haptic: [20, 30, 20] });
          break;
        case 'use': {
          sfx.play('use', vol * 0.7);
          sfx.play(ITEM_SOUND[e.item] || 'use', vol);
          const d = ITEM_DEFS[e.item];
          if (phone(e.slot)) this.room.event(e.slot, { it: '', used: e.item, dur: d.kind === 'self' ? d.duration : 0 });
          if (k.human) this.flashMsg(e.slot, `${d.icon} ${d.name}!`);
          break;
        }
        case 'hit':
          sfx.play(e.kind === 'oil' ? 'slip' : e.kind === 'banana' ? 'spin' : 'pop', vol);
          k.bump = 0; // the hit message below carries the vibration
          if (phone(e.slot)) this.room.event(e.slot, { hit: e.kind, haptic: e.kind === 'oil' ? [40, 30, 40] : [120, 40, 80] });
          if (k.human) this.flashMsg(e.slot, e.kind === 'oil' ? 'Slipping!' : 'Spun out!');
          if (e.by >= 0 && e.by !== e.slot && r.karts[e.by].human) this.flashMsg(e.by, `Hit ${this.names[e.slot]}!`);
          break;
        case 'block':
          sfx.play(e.by === 'shield' ? 'shieldPop' : 'got', vol);
          if (phone(e.slot)) this.room.event(e.slot, { blk: e.by, haptic: 30 });
          if (k.human) this.flashMsg(e.slot, e.by === 'shield' ? 'Shield blocked it!' : 'Star protected you!');
          break;
        case 'boom': sfx.play('explosion', 0.9); break;
        case 'coin': if (e.gained) sfx.play('coin', vol); break;
      }
    }
    items.events.length = 0;
  }

  flashMsg(slot, text) {
    const i = this.humans.indexOf(slot);
    if (i < 0) return;
    const m = this.vpEls[i].msg;
    m.textContent = text;
    m.classList.add('show');
    clearTimeout(m._t);
    m._t = setTimeout(() => m.classList.remove('show'), 2200);
  }

  toast(text, ms = 4000) {
    this.toastEl.textContent = text;
    this.toastEl.classList.toggle('show', !!text);
    clearTimeout(this.toastT);
    if (text) this.toastT = setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  draw(dt) {
    const r = this.race;
    r.karts.forEach((k, i) => {
      const o = this.kartObjs[i];
      o.root.position.set(k.x, k.y + 0.1, k.z); // the track pieces' asphalt surface is 0.1 m up
      o.root.rotation.y = k.visYaw;
      const hillPitch = -Math.atan(k.slope * (Math.sin(k.heading) * this.track.tx[Math.max(0, k.hint)] + Math.cos(k.heading) * this.track.tz[Math.max(0, k.hint)]));
      o.body.rotation.x = hillPitch + k.pitch;  // hills + nose dip when braking / lift when accelerating
      o.body.rotation.z = k.roll;               // lean in corners
      o.body.position.y = k.hop;                // little hop on impacts and drift starts
      if (!this.paused) this.emitEffects(k, o, dt);
      // Wheels roll with the car's speed; front wheels follow the steering.
      o.spin += (k.speed * dt) / WHEEL_RADIUS;
      for (const [name, w] of Object.entries(o.wheels || {})) {
        w.rotation.x = o.spin;
        w.rotation.y = name.startsWith('front') ? -(k.input.steer || 0) * 0.4 : 0;
      }
      o.flame.visible = k.boostT > 0;
      o.flame.scale.set(1, 0.7 + Math.random() * 0.6, 1);
    });

    if (!this.paused) {
      for (const p of this.pointSystems) p.update(dt);
      this.skids.update();
      this.itemVis?.update(dt, r.karts, this.kartObjs);
    }
    const W = this.container.clientWidth, H = this.container.clientHeight;
    this.renderer.setScissorTest(true);
    this.renderer.setViewport(0, 0, W, H); this.renderer.setScissor(0, 0, W, H);
    this.renderer.clear();
    this.humans.forEach((slot, i) => {
      const k = r.karts[slot];
      const cam = this.cameras[i];
      // Fixed chase camera: always the same distance straight behind the kart, no lag or swinging.
      const back = 10, up = 3.8;
      const fx = Math.sin(k.heading), fz = Math.cos(k.heading);
      cam.position.set(k.x - fx * back, k.y + up, k.z - fz * back);
      cam.lookAt(k.x + fx * 5, k.y + 1.3, k.z + fz * 5);

      // Boost "speed" feel: the field of view widens a little while boosting.
      const o = this.kartObjs[slot];
      const fovGoal = k.boostT > 0 ? (k.itemBoostT > 0 ? 80 : 75) : 68;
      if (Math.abs(o.fov - fovGoal) > 0.05) { o.fov += (fovGoal - o.fov) * Math.min(1, dt * 6); cam.fov = o.fov; cam.updateProjectionMatrix(); }
      const v = this.layout.views[i];
      const y = H - v[1] - v[3];
      for (const p of this.pointSystems) p.setViewportHeight(v[3] * this.renderer.getPixelRatio());
      this.itemVis?.setViewportHeight(v[3] * this.renderer.getPixelRatio());
      this.renderer.setViewport(v[0], y, v[2], v[3]);
      this.renderer.setScissor(v[0], y, v[2], v[3]);
      this.renderer.render(this.scene, cam);
      this.updateVpHud(i, k);
    });
    this.renderer.setScissorTest(false);
    if (this.spareEl) this.drawMinimap();
  }

  /**
   * Per-car effects: drift sparks (outside rear wheel mostly, coloured by mini-turbo level, swinging over
   * smoothly with driftSide when switching), tyre smoke and skid marks while drifting/sliding, boost
   * flames + a speed trail, oil splashes. Visual only.
   */
  emitEffects(k, o, dt) {
    const yaw = k.visYaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -Math.cos(yaw), rz = Math.sin(yaw);
    const at = (lx, ly, lz) => [k.x + rx * lx + fx * lz, k.y + 0.1 + ly, k.z + rz * lx + fz * lz];
    const vx = k.vx, vz = k.vz;
    const side = k.driftSide || 0;          // -1..1, + = drifting right (outside = left = -x)
    if (k.drifting && Math.abs(k.speed) > 5) {
      const lvl = k.driftLevel;
      this.tmpColor.set(lvl ? KART.miniTurbo[lvl - 1].color : 0xfff0c8);
      if (lvl) this.tmpColor.multiplyScalar(1.4); // charged sparks glow brighter
      o.sparkAcc += dt * (lvl ? 110 : 55);
      while (o.sparkAcc >= 1) {
        o.sparkAcc -= 1;
        // 75 % from the outside wheel. "Outside" follows driftSide, so the spray swings across smoothly.
        const outer = Math.random() < 0.75;
        const wheelSide = outer ? -Math.sign(side || 1) : Math.sign(side || 1);
        const [x, y, z] = at(wheelSide * 0.85, 0.05, -1.85);
        const spread = (Math.random() - 0.5) * 2.5;
        const out = -side * 3.2;                // sideways throw toward the outside of the drift
        this.sparks.emit(x, y, z,
          vx * 0.5 - fx * 3 + rx * (out + spread), 2 + Math.random() * 3.5, vz * 0.5 - fz * 3 + rz * (out + spread),
          0.16 + Math.random() * 0.22, this.tmpColor, 9.8, outer ? 0.45 : 0.32);
      }
    } else o.sparkAcc = 0;
    // Tyre smoke + skid marks: drifting, sliding sideways, spinning out, or on oil.
    const sliding = (k.drifting && k.speed > 5) || Math.abs(k.slide) > 3.5 || k.spinT > 0 || (k.slipT > 0 && k.speed > 5);
    if (sliding) {
      o.smokeAcc += dt * (k.spinT > 0 ? 40 : 22);
      while (o.smokeAcc >= 1) {
        o.smokeAcc -= 1;
        const w = Math.random() < 0.5 ? -1 : 1;
        const [x, y, z] = at(w * 0.85, 0.15, -1.85);
        this.tmpColor.setRGB(0.86, 0.86, 0.88);
        this.smoke.emit(x, y, z, vx * 0.25 + (Math.random() - 0.5), 0.6 + Math.random() * 0.8, vz * 0.25 + (Math.random() - 0.5), 0.7 + Math.random() * 0.5, this.tmpColor, -0.3, 0.9, 1.8);
      }
      for (let w = 0; w < 2; w++) {
        const [x, , z] = at(w ? 0.85 : -0.85, 0, -1.7);
        const last = o.skid[w];
        if (last && Math.hypot(x - last[0], z - last[1]) > 0.35) { this.skids.add(last[0], last[1], x, z, k.y + 0.115, 0.34); o.skid[w] = [x, z]; }
        else if (!last) o.skid[w] = [x, z];
      }
    } else { o.smokeAcc = 0; o.skid[0] = o.skid[1] = null; }
    if (k.slipT > 0 && Math.random() < dt * 30) {
      this.tmpColor.set(0x1a1820);
      const [x, y, z] = at((Math.random() - 0.5) * 2, 0.1, -1.6);
      this.smoke.emit(x, y, z, (Math.random() - 0.5) * 3, 2, (Math.random() - 0.5) * 3, 0.4, this.tmpColor, 9, 0.35, 0);
    }
    if (k.boostT > 0) {
      o.flameAcc += dt * 70;
      while (o.flameAcc >= 1) {
        o.flameAcc -= 1;
        const [x, y, z] = at((Math.random() - 0.5) * 0.3, 0.55 + (Math.random() - 0.5) * 0.2, -2.9);
        this.tmpColor.setHSL(0.05 + Math.random() * 0.08, 1, 0.55);
        this.flames.emit(x, y, z, vx * 0.6 - fx * 9, (Math.random() - 0.3) * 1.5, vz * 0.6 - fz * 9, 0.12 + Math.random() * 0.1, this.tmpColor, 0);
      }
    } else o.flameAcc = 0;
    // Boost item: speed trail streaming from both sidepods (long-lived, so it draws lines behind the car).
    if (k.itemBoostT > 0 || k.starT > 0) {
      o.trailAcc += dt * 90;
      while (o.trailAcc >= 1) {
        o.trailAcc -= 1;
        const w = Math.random() < 0.5 ? -1 : 1;
        const [x, y, z] = at(w * 1.05, 0.45, -2.2);
        if (k.starT > 0) this.tmpColor.setHSL((performance.now() / 600 + Math.random() * 0.2) % 1, 1, 0.6);
        else this.tmpColor.setRGB(0.55, 0.85, 1);
        this.trail.emit(x, y, z, vx * 0.08, 0, vz * 0.08, 0.35, this.tmpColor, 0, 0.5);
      }
    } else o.trailAcc = 0;
  }

  updateVpHud(i, k) {
    const h = this.vpEls[i];
    const r = this.race;
    h.pos.innerHTML = `${k.position}<small>${ordinal(k.position).slice(-2)}</small>`;
    h.lap.textContent = k.finished ? 'Finished!' : `Lap ${r.displayLap(k)}/${r.laps}`;
    h.speed.textContent = `${Math.round(Math.abs(k.speed) * 3.6)} km/h`;
    h.warn.textContent = k.wrongWay && !k.finished ? 'WRONG WAY' : '';
    h.el.classList.toggle('cpu', k.human && k.cpuControl && !k.finished);
    if (!this.race.items) return;
    // Item slot: roulette while rolling, then the item's icon and name.
    const c = h.cache;
    const rolling = k.itemRollT > 0;
    const icon = rolling ? ITEM_DEFS[ROLL_ICONS[Math.floor(performance.now() / 70) % ROLL_ICONS.length]].icon : k.item ? ITEM_DEFS[k.item].icon : '';
    if (c.icon !== icon) { h.itemIcon.textContent = icon; c.icon = icon; }
    const name = rolling ? '…' : k.item ? ITEM_DEFS[k.item].name : '';
    if (c.name !== name) { h.itemName.textContent = name; c.name = name; h.item.classList.toggle('has', !!k.item); h.item.classList.toggle('rolling', rolling); }
    // Active effect with a time bar
    const fx = ItemSystem.activeEffect(k);
    const fxId = fx ? fx[0] : '';
    if (c.fx !== fxId) {
      c.fx = fxId;
      h.fx.className = 'vp-fx' + (fx ? ' on fx-' + fxId : '');
      h.fxIcon.textContent = fx ? (EFFECT_LABEL[fxId] || fxId) : '';
    }
    if (fx) h.fxBar.style.width = Math.max(0, Math.min(100, (fx[1] / fx[2]) * 100)) + '%';
    if (c.coins !== k.coins) { h.coins.textContent = k.coins; c.coins = k.coins; }
    // Drift direction arrow (with the mini-turbo colour)
    const dr = k.drifting ? (k.driftDir > 0 ? '⟩⟩' : '⟨⟨') + k.driftLevel : '';
    if (c.drift !== dr) {
      c.drift = dr;
      h.drift.textContent = k.drifting ? (k.driftDir > 0 ? 'DRIFT ▶' : '◀ DRIFT') : '';
      h.drift.style.color = k.driftLevel ? '#' + KART.miniTurbo[k.driftLevel - 1].color.toString(16).padStart(6, '0') : '#fff';
    }
  }

  drawMinimapBase() {
    const cv = this.spareEl.querySelector('canvas');
    const s = this.layout.spare;
    cv.width = s[3] * 0.9; cv.height = s[3] * 0.9;
    const t = this.track;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < t.n; i++) { minX = Math.min(minX, t.x[i]); maxX = Math.max(maxX, t.x[i]); minZ = Math.min(minZ, t.z[i]); maxZ = Math.max(maxZ, t.z[i]); }
    const pad = 20, sc = (cv.width - pad * 2) / Math.max(maxX - minX, maxZ - minZ);
    this.mm = { sc, minX, minZ, pad, cv, ctx: cv.getContext('2d'), w: cv.width };
  }

  drawMinimap() {
    const m = this.mm;
    if (!m) return;
    const g = m.ctx, t = this.track;
    const px = (x) => m.pad + (x - m.minX) * m.sc; // seen from above: +X right, +Z down
    const pz = (z) => m.pad + (z - m.minZ) * m.sc;
    g.clearRect(0, 0, m.w, m.w);
    g.lineWidth = Math.max(4, m.w / 40); g.strokeStyle = '#ffffffcc'; g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i <= t.n; i += 8) { const j = i % t.n; i ? g.lineTo(px(t.x[j]), pz(t.z[j])) : g.moveTo(px(t.x[j]), pz(t.z[j])); }
    g.closePath(); g.stroke();
    for (const k of [...this.race.karts].reverse()) {
      g.fillStyle = this.colors[k.slot]; g.strokeStyle = '#000';
      g.beginPath(); g.arc(px(k.x), pz(k.z), Math.max(5, m.w / 36), 0, 7); g.fill(); g.lineWidth = 2; g.stroke();
    }
    const list = this.spareEl.querySelector('.standings');
    const html = this.race.order.map((k) => `<li><i style="background:${this.colors[k.slot]}"></i>${this.names[k.slot]}${k.human ? '' : ' <em>CPU</em>'}${k.item ? ` <b class="st-item">${ITEM_DEFS[k.item].icon}</b>` : ''}</li>`).join('');
    if (list._h !== html) { list.innerHTML = html; list._h = html; }
  }

  // ---- players joining/leaving during the race ----
  playerLeft({ slot, removed }) {
    if (!this.humans.includes(slot) || removed) return;
    this.race.setHumanControl(slot, false);
    this.toast(`${this.names[slot]} disconnected, the CPU is driving for now`, 6000);
  }

  playerJoined({ slot, name }) {
    if (!this.humans.includes(slot)) return;
    this.race.setHumanControl(slot, true);
    this.toast(`${name} is back in control`);
    // A reconnecting phone gets its current item straight away (the broadcast follows within 1/3 s).
    const k = this.race.karts[slot];
    if (this.race.items) this.room.event(slot, { it: k.item || (k.itemRollT > 0 ? '?' : '') });
  }

  phoneButtons({ slot, buttons, changed }) {
    const pressed = changed & buttons;
    if (pressed & BTN.PAUSE && this.race.state !== 'finished') this.togglePause(this.room.players[slot]?.name);
    if (this.results && performance.now() - this.results.at > 2500) {
      if (pressed & BTN.DRIFT) this.rematch();
      else if (pressed & BTN.BRAKE) this.exit();
    }
  }

  togglePause(who) {
    this.paused = !this.paused;
    this.center.className = this.paused ? 'hud-center paused' : 'hud-center';
    this.center.innerHTML = this.paused ? `Paused${who ? ` by ${who}` : ''}<small>Press pause again to continue</small>` : '';
    this.last = performance.now();
  }

  key(e) {
    if (e.key === 'p' || e.key === 'P') this.togglePause('the host');
    if (e.key === '[' || e.key === ']') {
      this.opts.renderScale = Math.max(0.5, Math.min(1.5, (this.opts.renderScale || 1) + (e.key === ']' ? 0.1 : -0.1)));
      this.resize();
      this.toast(`Render scale ${Math.round(this.opts.renderScale * 100)} %`, 1500);
    }
    if (this.results) {
      if (e.key === 'Enter') this.rematch();
      if (e.key === 'Escape') this.exit();
    } else if (e.key === 'Escape' && confirm('Leave the race and go back to the lobby?')) this.exit();
  }

  showResults() {
    this.room.setState('results');
    const rows = this.race.results().map((x) => `<tr data-slot="${x.slot}"><td>${ordinal(x.position)}</td><td><i style="background:${this.colors[x.slot]}"></i>${this.names[x.slot]}${x.human ? '' : ' <em>CPU</em>'}</td>
      <td>${x.finished ? fmtTime(x.time) : '—'}</td><td>${fmtTime(x.bestLap)}</td></tr>`).join('');
    this.center.className = 'hud-center results';
    this.center.innerHTML = `<h2>Results <small>${this.track.def.name}</small></h2><table><tr><th></th><th>Driver</th><th>Time</th><th>Best lap</th></tr>${rows}</table>
      <div class="res-btns"><button class="btn" data-a="rematch">Rematch <kbd>Enter</kbd></button><button class="btn ghost" data-a="lobby">Back to lobby <kbd>Esc</kbd></button></div>
      <p class="res-hint">On a phone: DRIFT = rematch, BRAKE = lobby</p>`;
    this.center.querySelector('[data-a=rematch]').onclick = () => this.rematch();
    this.center.querySelector('[data-a=lobby]').onclick = () => this.exit();
    this.results = { at: performance.now() };
    this.hud.classList.add('dim');
    this.saveResults();
  }

  /** Sends the results to the room, which checks and stores them (shown on /results). */
  saveResults() {
    const status = document.createElement('p');
    status.className = 'res-saved';
    this.center.querySelector('table').after(status);
    if (!TRACK_INFO[this.opts.track]) { status.textContent = 'This track is not saved.'; return; }
    status.textContent = 'Saving results…';
    const onSaved = (ev) => {
      this.room.removeEventListener('saved', onSaved);
      clearTimeout(timer);
      const d = ev.detail;
      if (d.error) { status.textContent = `Results not saved (${d.error.replace(/_/g, ' ')}).`; status.classList.add('err'); return; }
      status.innerHTML = `Saved ✓ &nbsp;All results and records: <b>${location.host}/results</b>`;
      // Badges next to the drivers who set a record or a personal best
      for (const r of d.records || []) {
        const badges = [];
        if (r.raceRank === 1) badges.push('🏆 Fastest race');
        if (r.lapRank === 1) badges.push('🏆 Lap record');
        else if (r.lapRank && r.lapRank <= 10) badges.push(`#${r.lapRank} lap`);
        if (r.lapPb && r.lapRank !== 1) badges.push('Personal best lap');
        if (r.racePb && r.raceRank !== 1) badges.push('Personal best race');
        const row = this.center.querySelector(`tr[data-slot="${r.slot}"] td:nth-child(2)`);
        if (row && badges.length) row.insertAdjacentHTML('beforeend', badges.map((b) => ` <span class="badge">${b}</span>`).join(''));
        if (badges.length && this.race.karts[r.slot]?.human) this.room.event(r.slot, { rec: badges[0] });
      }
    };
    const timer = setTimeout(() => { this.room.removeEventListener('saved', onSaved); status.textContent = 'Results not saved (no answer from the server).'; status.classList.add('err'); }, 8000);
    this.room.addEventListener('saved', onSaved);
    this.room.sendResults({
      track: this.opts.track, laps: this.race.laps, difficulty: this.opts.difficulty, items: this.opts.items !== false,
      results: this.race.results().map((x) => ({ slot: x.slot, position: x.position, finished: !!x.finished, time: x.finished ? x.time : null, bestLap: x.bestLap })),
    });
  }

  rematch() {
    if (!this.room.anyPhoneConnected()) return this.exit();
    this.center.innerHTML = '';
    this.start();
  }

  exit() {
    this.destroy();
    this.room.setState('lobby');
    this.onExit?.();
  }

  destroy() {
    this.running = false;
    removeEventListener('resize', this.onResize);
    removeEventListener('keydown', this.onKey);
    this.room.removeEventListener('join', this.onRoomJoin);
    this.room.removeEventListener('leave', this.onRoomLeave);
    this.room.removeEventListener('buttons', this.onRoomButtons);
    for (const p of this.pointSystems) p.dispose();
    this.skids.dispose();
    this.itemVis?.dispose();
    this.renderer.dispose();
    this.container.innerHTML = '';
  }
}
