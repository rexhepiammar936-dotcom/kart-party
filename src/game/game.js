// The race on the TV: one renderer, scissor viewports per human, chase cameras, HUD, race flow.
import * as THREE from 'three';
import { TrackPath, TRACKS } from './track.js';
import { RaceLogic } from './race-logic.js';
import { buildTrackScene } from './track-mesh.js';
import { makeKartModel, WHEEL_RADIUS } from './models.js';
import { KART, RACE, GHOST_DT } from './tuning.js';
import { Particles, SkidMarks } from './particles.js';
import { ItemVisuals } from './item-visuals.js';
import { ItemSystem, ITEM_DEFS, ROLL_IDS } from './items.js';
import { Sfx } from './audio.js';
import { Atmosphere, WEATHER } from './atmosphere.js';
import { TRACK_INFO, CUPS, pointsFor } from '../shared/results.js';

/** One sound player for the whole page (browsers limit audio contexts). */
export const sfx = new Sfx();
const ITEM_SOUND = { turbo3: 'boost', turbo2: 'boost', turbo1: 'boost', snowball: 'shieldOn', mushroom: 'boost', banana: 'drop', oil: 'drop', rocket: 'rocket', bomb: 'throw', shield: 'shieldOn', star: 'star', magnet: 'magnet' };
import { BTN, PLAYER_COLORS , CAR_TYPES } from '../shared/config.js';
import { layoutViewports } from './game-layout.js';
export { layoutViewports };

const CPU_NAMES = ['Bolt', 'Nova', 'Pip', 'Rex'];
const INTRO_SECONDS = 3.5;
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const smooth = (u) => u * u * (3 - 2 * u);
const ROLL_ICONS = ROLL_IDS;
const EFFECT_LABEL = { frozen: '❄️ Frozen', star: '⭐ Star', spin: '💫 Spun out', oil: '🛢️ Slipping', mushroom: '🍄 Boost', shield: '🛡️ Shield', magnet: '🧲 Magnet' };
const CPU_COLORS = ['#f07e1f', '#a24be0', '#1fc4c4', '#e84aa6'];
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');
const fmtLap = (t) => (t == null || t < 0 ? '0:00.0' : `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`);
const fmtTime = (t) => (t == null ? '—' : `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`);

export class Game {
  constructor({ container, room, models, options, onExit, gp = null, onNext = null }) {
    this.gp = gp;          // Grand Prix: {cup, index, points[4]} or null for a single race
    this.onNext = onNext;  // GP: called with the next cup state to start the next race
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
    this.hemi = new THREE.HemisphereLight(0xdff1ff, 0x4f7a3a, 1.6);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(60, 120, 40);
    this.sun = sun;
    this.scene.add(sun);
    this.trackRoot = buildTrackScene(this.track, models);
    {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < this.track.n; i += 8) { x0 = Math.min(x0, this.track.x[i]); x1 = Math.max(x1, this.track.x[i]); z0 = Math.min(z0, this.track.z[i]); z1 = Math.max(z1, this.track.z[i]); }
      this.trackCenter = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
      this.trackExtent = Math.max(x1 - x0, z1 - z0);
    }
    this.scene.add(this.trackRoot);
    this.atmo = new Atmosphere({ scene: this.scene, renderer: this.renderer, hemi: this.hemi, sun, track: this.track, trackRoot: this.trackRoot,
      weather: options.weather || 'day', theme: this.track.def.theme });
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
    sfx.stopEngines();
    this.humans = this.room.players.map((p, i) => (p?.connected ? i : -1)).filter((i) => i >= 0);
    // Starting grid: random for the first race; after that, the finishing order of the last race
    // (a rematch here, or the next race of a cup via this.gp.grid).
    const grid = this.lastOrder || this.gp?.grid || shuffle([0, 1, 2, 3]);
    this.race = new RaceLogic(this.track, {
      grid, trial: this.opts.mode === 'trial',
      laps: this.opts.laps, difficulty: this.opts.difficulty, humans: new Set(this.humans), items: this.opts.items !== false,
      cars: this.room.players.map((p) => p?.car || 'balanced'), catchUp: !!this.opts.catchUp,
      grip: (WEATHER[this.opts.weather]?.grip || 1) * (this.track.def.theme.grip || 1), // rain, snow
    });
    this.names = this.race.karts.map((k, i) => (k.human ? this.room.players[i].name : CPU_NAMES[i]));
    this.colors = this.race.karts.map((k, i) => (k.human ? this.room.players[i].color : CPU_COLORS[i]));
    // Avoid a CPU sharing a colour with a human.
    this.colors = this.colors.map((c, i) => (!this.race.karts[i].human && this.colors.some((h, j) => j !== i && this.race.karts[j].human && h === c) ? PLAYER_COLORS[(i + 4) % 8] : c));

    if (this.kartObjs) for (const o of this.kartObjs) o.root.parent?.remove(o.root);
    this.podiumOn = false;
    this.hud.classList.remove('podium');
    this.itemVis?.dispose();
    this.itemVis = this.race.items ? new ItemVisuals(this.scene, this.race.items, { sparks: this.sparks, flames: this.flames, smoke: this.smoke }) : null;
    this.kartObjs = this.race.karts.map((k, i) => this.makeKartObj(this.colors[i], k.human ? this.room.players[i]?.car : 'balanced'));
    this.race.karts.forEach((k, i) => { if (k.out) this.kartObjs[i].root.visible = false; }); // time trial: no CPU cars
    if (this.itemVis) for (const o of this.kartObjs) this.itemVis.decorate(o);
    this.atmo.addHeadlights(this.kartObjs);
    this.introT = this.introDur = INTRO_SECONDS; // camera fly-over before the countdown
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
    this.ghostLabel = '';
    this.loadGhost();
  }

  makeKartObj(color, carType = 'balanced') {
    const root = new THREE.Group();
    const body = makeKartModel(this.models, color, carType || 'balanced');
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
        <div class="vp-coins"><i></i><span>0</span></div><div class="vp-drift"></div>
        <div class="vp-time"><b></b><span></span></div><canvas class="vp-map"></canvas>`;
      el.querySelector('.vp-item').hidden = !this.race.items;
      el.querySelector('.vp-coins').hidden = !this.race.items;
      el.querySelector('.vp-name i').style.background = this.colors[slot];
      el.querySelector('.vp-name span').textContent = `${this.names[slot]} ${CAR_TYPES[this.room.players[slot]?.car || 'balanced'].icon}`;
      this.hud.appendChild(el);
      return {
        el, pos: el.querySelector('.vp-pos'), lap: el.querySelector('.vp-lap'), speed: el.querySelector('.vp-speed'), warn: el.querySelector('.vp-warn'), msg: el.querySelector('.vp-msg'),
        item: el.querySelector('.vp-item'), itemIcon: el.querySelector('.vp-item-icon'), itemName: el.querySelector('.vp-item-name'),
        fx: el.querySelector('.vp-fx'), fxIcon: el.querySelector('.vp-fx-icon'), fxBar: el.querySelector('.vp-fx-bar i'),
        coins: el.querySelector('.vp-coins span'), drift: el.querySelector('.vp-drift'), cache: {},
        time: el.querySelector('.vp-time b'), best: el.querySelector('.vp-time span'), map: el.querySelector('.vp-map'),
      };
    });
    // One shared minimap where the views meet (2 and 4 players), with the race order next to it.
    this.sharedMap?.el.remove();
    this.sharedMap = null;
    if (this.humans.length === 2 || this.humans.length === 4) {
      const el = document.createElement('div');
      el.className = 'shared-map';
      el.innerHTML = '<ol class="mm-order"></ol><canvas></canvas>';
      this.hud.appendChild(el);
      this.sharedMap = { el, cv: el.querySelector('canvas'), list: el.querySelector('ol'), base: null };
    }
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
      // HUD on the outer side of each view (left views: left, right views: right), like a console split screen.
      const right = this.humans.length > 1 && v[0] + v[2] / 2 > W / 2;
      el.classList.toggle('R', right); el.classList.toggle('L', !right);
      // Own minimap only when there is no shared one (1 player, or 3 players who have the big one).
      if (!this.sharedMap && this.humans.length === 1) {
        const size = Math.round(Math.min(v[3] * 0.3, v[2] * 0.26));
        this.vpEls[i].mapBase = this.trackOutline(size, size * 0.06);
        this.vpEls[i].map.width = this.vpEls[i].map.height = size;
      } else {
        this.vpEls[i].mapBase = null;
        this.vpEls[i].map.width = this.vpEls[i].map.height = 0;
      }
    });
    if (this.sharedMap) {
      const m = this.sharedMap;
      const stacked = this.humans.length === 2 && this.opts.stacked;
      const size = Math.round(Math.min(W, H) * (this.humans.length === 4 ? 0.24 : 0.26));
      m.base = this.trackOutline(size, size * 0.07);
      m.cv.width = m.cv.height = size;
      m.el.classList.toggle('edge', stacked);
      Object.assign(m.el.style, stacked
        ? { left: 'auto', right: '0.6rem', top: H / 2 + 'px' }
        : { left: W / 2 + 'px', right: 'auto', top: H / 2 + 'px' });
      m.el.style.fontSize = Math.max(11, size / 14) + 'px';
    }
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
    if (this.introT > 0) {
      this.introT = Math.max(0, this.introT - dt); // the race clock waits for the fly-over
    } else if (!this.paused && this.race.state !== 'finished') {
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
    if (this.introT > 0) {
      const gpLine = this.gp ? `${CUPS[this.gp.cup].name} · Race ${this.gp.index + 1} of ${CUPS[this.gp.cup].tracks.length}` : `${r.laps} lap${r.laps > 1 ? 's' : ''}`;
      const html = `${this.track.def.name}<small>${gpLine}${this.opts.weather && this.opts.weather !== 'day' ? ' · ' + WEATHER[this.opts.weather].name : ''}</small>`;
      if (this.center._intro !== html) { this.center.innerHTML = html; this.center._intro = html; this.center.className = 'hud-center intro'; }
      return;
    }
    this.center._intro = null;
    // Countdown numbers (sent to phones once each)
    if (r.state === 'countdown') {
      const cd = Math.ceil(-r.time);
      if (cd !== this.lastCd && cd >= 1 && cd <= RACE.countdown) {
        this.lastCd = cd;
        sfx.play('countdown');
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
      if (e.type === 'go') { this.room.event(-1, { cd: 0, haptic: [80, 40, 80] }); sfx.play('go'); if (this.ghostLabel) this.toast(this.ghostLabel, 4000); }
      if (e.type === 'finish' && r.karts[e.slot].human) {
        sfx.play('finish');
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
          if (k.human) this.flashMsg(e.slot, e.kind === 'oil' ? 'Slipping!' : e.kind === 'snowball' ? 'Frozen!' : 'Spun out!');
          if (e.by >= 0 && e.by !== e.slot && r.karts[e.by].human) this.flashMsg(e.by, `Hit ${this.names[e.slot]}!`);
          break;
        case 'block':
          sfx.play(e.by === 'shield' ? 'shieldPop' : 'got', vol);
          if (phone(e.slot)) this.room.event(e.slot, { blk: e.by, haptic: 30 });
          if (k.human) this.flashMsg(e.slot, e.by === 'shield' ? 'Shield blocked it!' : 'Star protected you!');
          break;
        case 'boom': sfx.play(e.kind === 'snow' ? 'pop' : 'explosion', 0.9); break;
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
    if (this.podiumOn) return this.drawPodium(dt);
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

    this.updateGhost();
    if (!this.paused) this.atmo.update(dt, performance.now() / 1000, this.cameras, { flames: this.flames, sparks: this.sparks, smoke: this.smoke });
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
      const look = this.tmpLook || (this.tmpLook = new THREE.Vector3());
      look.set(k.x + fx * 5, k.y + 1.3, k.z + fz * 5);
      if (this.introT > 0) {
        // Fly-over: start high above the track, circling, then swoop down behind your car.
        const u = 1 - this.introT / this.introDur;
        const c = this.trackCenter, R = this.trackExtent * 0.75;
        const a = 0.6 + i * 1.6 + u * 1.4;
        const ox = c.x + Math.cos(a) * R, oy = R * 0.55, oz = c.z + Math.sin(a) * R;
        const b = smooth(Math.max(0, (u - 0.45) / 0.55));
        cam.position.set(ox + (cam.position.x - ox) * b, oy + (cam.position.y - oy) * b, oz + (cam.position.z - oz) * b);
        look.set(c.x + (look.x - c.x) * b, (look.y) * b, c.z + (look.z - c.z) * b);
      }
      cam.lookAt(look);

      // Boost "speed" feel: the field of view widens a little while boosting.
      const o = this.kartObjs[slot];
      const fovGoal = k.boostT > 0 ? (k.itemBoostT > 0 ? 80 : 75) : 68;
      if (Math.abs(o.fov - fovGoal) > 0.05) { o.fov += (fovGoal - o.fov) * Math.min(1, dt * 6); cam.fov = o.fov; cam.updateProjectionMatrix(); }
      const v = this.layout.views[i];
      const y = H - v[1] - v[3];
      for (const p of this.pointSystems) p.setViewportHeight(v[3] * this.renderer.getPixelRatio());
      this.atmo.setViewportHeight(v[3] * this.renderer.getPixelRatio());
      this.atmo.lightFor(cam.position);
      this.itemVis?.setViewportHeight(v[3] * this.renderer.getPixelRatio());
      this.renderer.setViewport(v[0], y, v[2], v[3]);
      this.renderer.setScissor(v[0], y, v[2], v[3]);
      this.renderer.render(this.scene, cam);
      this.updateVpHud(i, k);
    });
    this.renderer.setScissorTest(false);
    if (this.spareEl) this.drawMinimap();
    if (this.sharedMap) this.drawSharedMap();
    // Engine hum for each player's car (quieter with more players so the total stays the same).
    const live = !this.paused && !this.results;
    this.humans.forEach((slot, i) => {
      const k = r.karts[slot];
      sfx.engine(i, Math.abs(k.speed) / KART.maxSpeed, live && r.state !== 'finished', 1 / Math.sqrt(this.humans.length));
    });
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
    const lapHtml = k.finished ? 'Finished!' : `<small>LAP</small> ${r.displayLap(k)}/${r.laps}`;
    if (h.cache.lap !== lapHtml) { h.lap.innerHTML = lapHtml; h.cache.lap = lapHtml; }
    h.speed.textContent = `${Math.round(Math.abs(k.speed) * 3.6)} km/h`;
    h.warn.textContent = k.wrongWay && !k.finished ? 'WRONG WAY' : '';
    h.el.classList.toggle('cpu', k.human && k.cpuControl && !k.finished);
    // Lap time (current lap, or the race time once finished) and best lap
    const cur = k.finished ? k.finishTime : r.state === 'racing' ? r.time - k.lapStart : 0;
    h.time.textContent = fmtLap(cur);
    const best = k.lapTimes.length ? Math.min(...k.lapTimes) : null;
    const bestTxt = best != null ? `best ${fmtLap(best)}` : '';
    if (h.cache.best !== bestTxt) { h.best.textContent = bestTxt; h.cache.best = bestTxt; }
    this.drawVpMap(h, k);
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

  /** Track outline on a canvas of `size` px, plus the mapping from world to canvas. */
  trackOutline(size, pad) {
    const t = this.track;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < t.n; i++) { minX = Math.min(minX, t.x[i]); maxX = Math.max(maxX, t.x[i]); minZ = Math.min(minZ, t.z[i]); maxZ = Math.max(maxZ, t.z[i]); }
    const sc = (size - pad * 2) / Math.max(maxX - minX, maxZ - minZ);
    const ox = pad + (size - pad * 2 - (maxX - minX) * sc) / 2, oz = pad + (size - pad * 2 - (maxZ - minZ) * sc) / 2;
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const g = cv.getContext('2d');
    const px = (x) => ox + (x - minX) * sc, pz = (z) => oz + (z - minZ) * sc;
    g.lineJoin = 'round';
    for (const [w, col] of [[Math.max(5, size / 16), '#0006'], [Math.max(3, size / 28), '#ffffffb0']]) {
      g.lineWidth = w; g.strokeStyle = col; g.beginPath();
      for (let i = 0; i <= t.n; i += 6) { const j = i % t.n; i ? g.lineTo(px(t.x[j]), pz(t.z[j])) : g.moveTo(px(t.x[j]), pz(t.z[j])); }
      g.closePath(); g.stroke();
    }
    // start line
    g.fillStyle = '#ffd84a'; g.beginPath(); g.arc(px(t.x[0]), pz(t.z[0]), Math.max(3, size / 40), 0, 7); g.fill();
    return { cv, px, pz, size };
  }

  /** The per-player minimap: other cars as dots, you as a bigger dot with a white ring. */
  drawVpMap(h, me) {
    const m = h.mapBase;
    if (!m) return;
    const g = h.map.getContext('2d');
    g.clearRect(0, 0, m.size, m.size);
    g.drawImage(m.cv, 0, 0);
    const r = Math.max(3, m.size / 30);
    for (const k of this.race.racers) {
      if (k === me) continue;
      g.fillStyle = this.colors[k.slot]; g.beginPath(); g.arc(m.px(k.x), m.pz(k.z), r, 0, 7); g.fill();
    }
    if (this.ghost?.visible) { g.fillStyle = '#ffffffaa'; g.beginPath(); g.arc(m.px(this.ghost.x), m.pz(this.ghost.z), r * 0.8, 0, 7); g.fill(); }
    g.fillStyle = this.colors[me.slot]; g.strokeStyle = '#fff'; g.lineWidth = Math.max(2, r / 2);
    g.beginPath(); g.arc(m.px(me.x), m.pz(me.z), r * 1.5, 0, 7); g.fill(); g.stroke();
  }

  /** Shared minimap: every car as a dot (players with a white ring), plus the race order as a column of dots. */
  drawSharedMap() {
    const m = this.sharedMap, b = m.base;
    if (!b) return;
    const g = m.cv.getContext('2d');
    g.clearRect(0, 0, b.size, b.size);
    g.drawImage(b.cv, 0, 0);
    const r = Math.max(4, b.size / 26);
    if (this.ghost?.visible) { g.fillStyle = '#ffffffaa'; g.beginPath(); g.arc(b.px(this.ghost.x), b.pz(this.ghost.z), r * 0.8, 0, 7); g.fill(); }
    for (const k of [...this.race.order].reverse()) {
      g.fillStyle = this.colors[k.slot];
      g.beginPath(); g.arc(b.px(k.x), b.pz(k.z), k.human ? r * 1.3 : r, 0, 7); g.fill();
      if (k.human) { g.strokeStyle = '#fff'; g.lineWidth = Math.max(2, r / 2.5); g.stroke(); }
    }
    const html = this.race.order.map((k) => `<li class="${k.human ? 'h' : ''}"><i style="background:${this.colors[k.slot]}">${k.position}</i></li>`).join('');
    if (m.list._h !== html) { m.list.innerHTML = html; m.list._h = html; }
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
      if (pressed & BTN.DRIFT) this.gp ? this.nextCupRace(this.gp.index === CUPS[this.gp.cup].tracks.length - 1) : this.rematch();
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
    if (this.introT > 0 && e.key === 'Enter') { this.introT = 0; return; } // Enter on the TV skips the fly-over
    if (e.key === 'p' || e.key === 'P') this.togglePause('the host');
    if (e.key === 'm' || e.key === 'M') this.toast(sfx.toggleMute() ? 'Sound off (M)' : 'Sound on (M)', 1500);
    if (e.key === '[' || e.key === ']') {
      this.opts.renderScale = Math.max(0.5, Math.min(1.5, (this.opts.renderScale || 1) + (e.key === ']' ? 0.1 : -0.1)));
      this.resize();
      this.toast(`Render scale ${Math.round(this.opts.renderScale * 100)} %`, 1500);
    }
    if (this.results) {
      if (e.key === 'Enter') this.gp ? this.nextCupRace(this.gp.index === CUPS[this.gp.cup].tracks.length - 1) : this.rematch();
      if (e.key === 'Escape') this.exit();
    } else if (e.key === 'Escape' && confirm('Leave the race and go back to the lobby?')) this.exit();
  }

  showResults() {
    this.room.setState('results');
    this.lastOrder = this.race.results().map((x) => x.slot); // next race's grid
    if (this.gp) this.gp.grid = this.lastOrder;
    this.showPodium();
    if (this.gp) return this.showCupResults();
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
  saveResults(cup = null) {
    const status = document.createElement('p');
    status.className = 'res-saved';
    (this.center.querySelector('.cup-cols') || this.center.querySelector('table')).after(status);
    if (!TRACK_INFO[this.opts.track]) { status.textContent = 'This track is not saved.'; return; }
    status.textContent = 'Saving results…';
    const onSaved = (ev) => {
      this.room.removeEventListener('saved', onSaved);
      clearTimeout(timer);
      const d = ev.detail;
      if (d.error) { status.textContent = `Results not saved (${d.error.replace(/_/g, ' ')}).`; status.classList.add('err'); return; }
      status.innerHTML = `Saved ✓${d.cupId ? ' (and the cup result)' : ''} &nbsp;All results and records: <b>${location.host}/results</b>`;
      if (d.ghostSaved) status.innerHTML += ' 👻 New ghost saved';
      if (d.cupError) status.innerHTML += ` <span class="err">Cup result not saved (${d.cupError.replace(/_/g, ' ')}).</span>`;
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
      track: this.opts.track, laps: this.race.laps, difficulty: this.race.trial ? 'trial' : this.opts.difficulty, items: !!this.race.items, cup,
      results: this.race.results().map((x) => ({ slot: x.slot, position: x.position, finished: !!x.finished, time: x.finished ? x.time : null, bestLap: x.bestLap })),
      ghost: this.fastestGhost(),
    });
  }

  /** The recording of this race's fastest human lap (the server keeps it if it beats the track's ghost). */
  fastestGhost() {
    let best = null;
    for (const k of this.race.karts) {
      if (!k.human || !k.bestGhost) continue;
      if (Math.abs(k.bestGhost.t - Math.min(...k.lapTimes)) > 0.001) continue;
      if (!best || k.bestGhost.t < best.t) best = { slot: k.slot, t: k.bestGhost.t, s: k.bestGhost.s };
    }
    return best;
  }

  // ---- ghost of the track's record lap ----
  async loadGhost() {
    this.ghost?.obj && this.scene.remove(this.ghost.obj);
    this.ghost = null;
    if (!this.opts.ghost || !TRACK_INFO[this.opts.track]) return;
    try {
      const r = await fetch(`/api/ghost?track=${this.opts.track}`);
      const { ghost } = await r.json();
      if (!ghost || !this.running) return;
      const obj = makeKartModel(this.models, '#ffffff');
      const mat = new THREE.MeshBasicMaterial({ color: 0xd8ecff, transparent: true, opacity: 0.33, depthWrite: false });
      obj.traverse((m) => { if (m.isMesh) m.material = mat; });
      obj.visible = false;
      this.scene.add(obj);
      this.ghost = { obj, mat, data: ghost, visible: false, x: 0, z: 0 };
      this.ghostLabel = `👻 Record lap: ${ghost.name} ${fmtTime(ghost.t)}`;
    } catch { /* no ghost (offline or none saved yet) */ }
  }

  /** The ghost loops its lap from GO, starting at the line like the recorded lap did. */
  updateGhost() {
    const g = this.ghost;
    if (!g) return;
    const r = this.race, s = g.data.s, n = s.length / 3;
    if (r.state === 'countdown' || this.results || n < 2) { g.obj.visible = g.visible = false; return; }
    const t = r.time % g.data.t;
    const f = Math.min(n - 1.001, t / GHOST_DT), i = Math.floor(f), u = f - i;
    const lerp = (a, b) => a + (b - a) * u;
    g.x = lerp(s[i * 3], s[i * 3 + 3]) / 10; g.z = lerp(s[i * 3 + 1], s[i * 3 + 4]) / 10;
    let h0 = s[i * 3 + 2] / 100, h1 = s[i * 3 + 5] / 100;
    while (h1 - h0 > Math.PI) h1 -= 2 * Math.PI; while (h1 - h0 < -Math.PI) h1 += 2 * Math.PI;
    const nn = this.track.nearest(g.x, g.z, g.hint ?? -1); g.hint = nn.i;
    g.obj.position.set(g.x, nn.y + 0.1, g.z);
    g.obj.rotation.y = lerp(h0, h1);
    g.obj.visible = g.visible = true;
    g.mat.opacity = 0.28 + 0.06 * Math.sin(performance.now() / 250);
  }

  // ---- podium: the top three on the steps, in a small scene of its own, with confetti ----
  showPodium() {
    if (!this.podium) this.buildPodium();
    const P = this.podium;
    for (const o of P.cars) o.root.parent?.remove(o.root);
    const top = this.race.results().slice(0, 3);
    const spots = [[0, 2.0], [-4.4, 1.35], [4.4, 0.85]];
    P.cars = top.map((x, i) => {
      const o = this.kartObjs[x.slot];
      o.root.position.set(spots[i][0], spots[i][1], 0);
      o.root.rotation.set(0, i === 0 ? 0 : i === 1 ? 0.35 : -0.35, 0);
      o.body.rotation.set(0, 0, 0); o.body.position.y = 0; o.flame.visible = false;
      P.scene.add(o.root);
      return o;
    });
    P.t = 0;
    this.podiumOn = true;
    this.hud.classList.add('podium');
  }

  buildPodium() {
    const scene = new THREE.Scene();
    const theme = this.track.def.theme;
    const w = WEATHER[this.opts.weather];
    const sky = new THREE.Color(theme.sky);
    if (w?.sky) sky.lerp(new THREE.Color(w.sky), w.mix * 0.7);
    scene.background = sky;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445544, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(10, 20, 15); scene.add(sun);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: theme.grassA }));
    scene.add(ground);
    const label = (txt, col) => {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#fff'; g.font = 'bold 96px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 64, 70);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    [[0, 2.0, '1', '#d9a521'], [-4.4, 1.35, '2', '#8f9bb0'], [4.4, 0.85, '3', '#b0703a']].forEach(([x, h, n, col]) => {
      const side = new THREE.MeshLambertMaterial({ color: col });
      const front = new THREE.MeshLambertMaterial({ map: label(n, col) });
      const box = new THREE.Mesh(new THREE.BoxGeometry(4.2, h, 6.4), [side, side, side, side, front, side]);
      box.position.set(x, h / 2, 0);
      scene.add(box);
    });
    const cam = new THREE.PerspectiveCamera(40, 1, 0.5, 300);
    const confetti = new Particles(scene, 700, 0.35, { additive: false, alpha: 1, floor: 0.05 });
    this.podium = { scene, cam, confetti, cars: [], t: 0 };
  }

  drawPodium(dt) {
    const P = this.podium;
    P.t += dt;
    const W = this.container.clientWidth, H = this.container.clientHeight;
    // Podium on the left half of the screen (the results card is on the right), slow drift.
    P.cam.aspect = W / H; P.cam.updateProjectionMatrix();
    // Frame the podium (x -6.5..6.5) in the left part of the screen whatever the screen shape.
    // The podium plus a margin (x -8.5..6.5) fills the left 45 % of the screen.
    const halfW = 15 / 0.45 / 2;
    const dist = halfW / (Math.tan((P.cam.fov * Math.PI) / 360) * P.cam.aspect);
    const sway = Math.sin(P.t * 0.4) * 1.2;
    const lookX = -8.5 + halfW;
    P.cam.position.set(lookX + sway, 5.5, dist);
    P.cam.lookAt(lookX + sway * 0.5, 2.2, 0);
    if (Math.random() < dt * 60) {
      this.tmpColor.setHSL(Math.random(), 0.9, 0.6);
      P.confetti.emit((Math.random() - 0.5) * 16, 14, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 2, -2, (Math.random() - 0.5) * 2, 7, this.tmpColor, 0.3, 0.35, 0.4);
    }
    P.confetti.update(dt);
    P.confetti.setViewportHeight(H * this.renderer.getPixelRatio());
    for (const [i, o] of P.cars.entries()) o.body.position.y = Math.abs(Math.sin(P.t * 3 + i)) * (i === 0 ? 0.25 : 0.1);
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, W, H);
    this.renderer.render(P.scene, P.cam);
  }

  /** Grand Prix: race result with points, then the cup standings; next race or the final ranking. */
  showCupResults() {
    const gp = this.gp, cup = CUPS[gp.cup];
    const res = this.race.results();
    const before = [...gp.points];
    for (const x of res) gp.points[x.slot] += pointsFor(x.position);
    const last = gp.index === cup.tracks.length - 1;
    const rows = res.map((x) => `<tr data-slot="${x.slot}"><td>${ordinal(x.position)}</td><td><i style="background:${this.colors[x.slot]}"></i>${this.names[x.slot]}${x.human ? '' : ' <em>CPU</em>'}</td>
      <td>${x.finished ? fmtTime(x.time) : '—'}</td><td>${fmtTime(x.bestLap)}</td><td class="pts">+${pointsFor(x.position)}</td></tr>`).join('');
    const standing = [0, 1, 2, 3].sort((a, b) => gp.points[b] - gp.points[a] || a - b);
    const srows = standing.map((slot, i) => `<tr class="${last && i === 0 ? 'winner' : ''}"><td>${last ? ['🏆', '🥈', '🥉', '4th'][i] : ordinal(i + 1)}</td>
      <td><i style="background:${this.colors[slot]}"></i>${this.names[slot]}${this.race.karts[slot].human ? '' : ' <em>CPU</em>'}</td>
      <td class="pts">${gp.points[slot]}</td><td class="muted">${gp.points[slot] - before[slot] ? `+${gp.points[slot] - before[slot]}` : ''}</td></tr>`).join('');
    const nextName = last ? '' : TRACKS[cup.tracks[gp.index + 1]].name;
    this.center.className = 'hud-center results cup';
    this.center.innerHTML = `<h2>${cup.name} <small>Race ${gp.index + 1} of ${cup.tracks.length} · ${this.track.def.name}</small></h2>
      <div class="cup-cols"><table><tr><th></th><th>Driver</th><th>Time</th><th>Best lap</th><th>Pts</th></tr>${rows}</table>
      <div><h3>${last ? 'Final standings' : 'Cup standings'}</h3><table class="standing">${srows}</table></div></div>
      <div class="res-btns">${last
        ? '<button class="btn" data-a="again">Play the cup again <kbd>Enter</kbd></button><button class="btn ghost" data-a="lobby">Back to lobby <kbd>Esc</kbd></button>'
        : `<button class="btn" data-a="next">Next race: ${nextName} <kbd>Enter</kbd></button><button class="btn ghost" data-a="lobby">Quit the cup <kbd>Esc</kbd></button>`}</div>
      <p class="res-hint">On a phone: DRIFT = ${last ? 'play again' : 'next race'}, BRAKE = lobby</p>`;
    if (last) {
      const w = standing[0];
      this.center.querySelector('h2').insertAdjacentHTML('afterend', `<p class="cup-winner">🏆 ${this.names[w]} wins the ${cup.name}!</p>`);
    }
    this.center.querySelector('[data-a=next]')?.addEventListener('click', () => this.nextCupRace());
    this.center.querySelector('[data-a=again]')?.addEventListener('click', () => this.nextCupRace(true));
    this.center.querySelector('[data-a=lobby]').onclick = () => this.exit();
    this.results = { at: performance.now() };
    this.hud.classList.add('dim');
    this.saveResults(last ? { id: gp.cup, points: gp.points } : null);
  }

  nextCupRace(again = false) {
    const gp = this.gp;
    // The grid follows the last finishing order, also when the cup starts again.
    const next = again ? { cup: gp.cup, index: 0, points: [0, 0, 0, 0], grid: gp.grid } : { ...gp, index: gp.index + 1, points: [...gp.points] };
    if (!this.room.anyPhoneConnected()) return this.exit();
    this.destroy();
    this.onNext?.(next);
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
    this.atmo?.dispose();
    if (this.podium) { this.podium.confetti.dispose(); this.podium.scene.traverse((m) => { m.geometry?.dispose?.(); }); }
    sfx.stopEngines();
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
