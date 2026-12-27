// The race on the TV: one renderer, scissor viewports per human, chase cameras, HUD, race flow.
import * as THREE from 'three';
import { TrackPath, TRACKS } from './track.js';
import { RaceLogic } from './race-logic.js';
import { buildTrackScene } from './track-mesh.js';
import { makeKartModel, disposeKartModel } from './models.js';
import { KART, RACE, GHOST_DT, CAMERA, QUALITY } from './tuning.js';
import { Particles, SkidMarks } from './particles.js';
import { ItemVisuals } from './item-visuals.js';
import { ItemSystem, ITEM_DEFS, ROLL_IDS } from './items.js';
import { Sfx } from './audio.js';
import { Atmosphere, WEATHER } from './atmosphere.js';
import { Podium, CUES } from './podium/podium.js';
import { kartPic } from '../shared/kart-pic.js';
import { TRACK_INFO, pointsFor } from '../shared/results.js';

/** One sound player for the whole page (browsers limit audio contexts). */
export const sfx = new Sfx();
const ITEM_SOUND = { turbo3: 'boost', turbo2: 'boost', turbo1: 'boost', snowball: 'throw', mushroom: 'boost', banana: 'drop', oil: 'drop', rocket: 'rocket', bomb: 'throw', shield: 'shieldOn', star: 'star', magnet: 'magnet' };
const HIT_SOUND = { oil: 'slip', banana: 'spin', snowball: 'freeze' };
import { BTN, PLAYER_COLORS, KARTS } from '../shared/config.js';
import { TUTORIAL_HTML } from '../shared/tutorial.js';
import { layoutViewports } from './game-layout.js';
export { layoutViewports };

const CPU_NAMES = ['Bolt', 'Nova', 'Pip', 'Rex'];
const INTRO_SECONDS = 3.5;
const TUTORIAL_SECONDS = 5; // shown before the fly-over title when someone plays for the first time
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const smooth = (u) => u * u * (3 - 2 * u);
const ROLL_ICONS = ROLL_IDS;
const EFFECT_LABEL = { frozen: '❄️ Frozen', star: '⭐ Star', spin: '💫 Spun out', oil: '🛢️ Slipping', mushroom: '🍄 Boost', shield: '🛡️ Shield', magnet: '🧲 Magnet' };
const CPU_COLORS = ['#f07e1f', '#a24be0', '#1fc4c4', '#e84aa6'];
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');
const fmtLap = (t) => (t == null || t < 0 ? '0:00.0' : `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`);
const fmtTime = (t) => (t == null ? '—' : `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`);

const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const STEP = 1 / 120; // fixed physics step

// One WebGL renderer for the whole page: browsers allow few WebGL contexts, compiled shaders are kept
// from race to race, and shared geometry stays on the graphics card.
let shared = null;
export function getRenderer(antialias) {
  if (shared && shared.aa !== antialias) { shared.r.dispose(); shared.r.forceContextLoss(); shared = null; }
  if (!shared) {
    const r = new THREE.WebGLRenderer({ antialias, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false; // the sun's shadows are drawn once per race (see atmosphere.js)
    r.domElement.className = 'game-canvas';
    shared = { r, aa: antialias };
  }
  return shared.r;
}

export class Game {
  constructor({ container, room, models, options, onExit, gp = null, onNext = null }) {
    this.gp = gp;          // Grand Prix: {cup, name, tracks, index, points[4]} or null for a single race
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

    // Renderer. `quality`: high/low are fixed, auto starts high and lowers the resolution when it can't keep up.
    this.q = QUALITY[options.quality] || QUALITY.auto;
    this.renderer = getRenderer(this.q.antialias);
    this.renderer.shadowMap.enabled = this.q.shadows;
    this.renderer.setClearColor(sky);
    container.appendChild(this.renderer.domElement);
    this.dyn = { scale: 1, t: 0, n: 0, hold: QUALITY.settle, wait: QUALITY.raiseAfter };

    // Scene
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(sky, 120, 420);
    this.hemi = new THREE.HemisphereLight(0xdff1ff, 0x4f7a3a, 1.6);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(60, 120, 40);
    this.sun = sun;
    this.scene.add(sun);
    this.trackRoot = buildTrackScene(this.track, models, { id: options.track, weather: options.weather || 'day' });
    {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < this.track.n; i += 8) { x0 = Math.min(x0, this.track.x[i]); x1 = Math.max(x1, this.track.x[i]); z0 = Math.min(z0, this.track.z[i]); z1 = Math.max(z1, this.track.z[i]); }
      this.trackCenter = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
      this.trackExtent = Math.max(x1 - x0, z1 - z0);
    }
    this.scene.add(this.trackRoot);
    this.atmo = new Atmosphere({ scene: this.scene, renderer: this.renderer, hemi: this.hemi, sun, track: this.track, trackRoot: this.trackRoot,
      weather: options.weather || 'day', theme: this.track.def.theme, trackId: options.track, shadows: this.q.shadows });
    this.sparks = new Particles(this.scene, 2400, 0.42);   // drift sparks, item bursts
    this.flames = new Particles(this.scene, 1400, 0.9);    // boost flames, rocket exhaust, explosions
    this.smoke = new Particles(this.scene, 900, 1.1, { additive: false, grow: 2.2, alpha: 0.5, floor: 0.2 }); // tyre smoke, explosion smoke
    this.trail = new Particles(this.scene, 900, 0.55);     // boost speed trail
    this.skids = new SkidMarks(this.scene);
    this.pointSystems = [this.sparks, this.flames, this.smoke, this.trail];
    this.tmpColor = new THREE.Color();

    // Shared by every car: the soft shadow underneath and the exhaust flames
    const sc = document.createElement('canvas'); sc.width = 64; sc.height = 128;
    const sg = sc.getContext('2d');
    sg.filter = 'blur(7px)'; sg.fillStyle = 'rgba(0,0,0,0.8)';
    sg.fillRect(20, 16, 24, 96); sg.fillRect(12, 24, 40, 22); sg.fillRect(11, 82, 42, 24); // body and the two axles
    this.shadowTex = new THREE.CanvasTexture(sc);
    this.shadowGeo = new THREE.PlaneGeometry(3.2, 7).rotateX(-Math.PI / 2);
    this.shadowMat = new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.flameGeo = new THREE.ConeGeometry(0.3, 1.25, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.62);

    // HUD root
    this.hud = document.createElement('div');
    this.hud.className = 'hud-root';
    container.appendChild(this.hud);
    this.center = document.createElement('div');
    this.center.className = 'hud-center';
    this.hud.appendChild(this.center);
    this.endsEl = document.createElement('div');   // "RACE ENDS IN 20"
    this.endsEl.className = 'hud-ends';
    this.endsEl.innerHTML = '<span>Race ends in</span><b></b><i><u></u></i>';
    this.hud.appendChild(this.endsEl);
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

    this.tapped = [0, 0, 0, 0];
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
    // Players drive the kart they picked on their phone; CPUs get karts nobody picked (while there are any).
    // A kart is how it looks and how it drives, for players and CPUs alike.
    const picked = new Set(this.humans.map((s) => this.room.players[s].kart)), spare = shuffle(Object.keys(KARTS).filter((d) => !picked.has(d)));
    this.designs = [0, 1, 2, 3].map((i) => (this.humans.includes(i) ? this.room.players[i]?.kart || 'classic' : spare.pop() || 'classic'));
    const grid = this.keepGrid || this.lastOrder || this.gp?.grid || shuffle([0, 1, 2, 3]);
    this.keepGrid = null; this.grid = grid;
    this.race = new RaceLogic(this.track, {
      grid, trial: this.opts.mode === 'trial',
      laps: this.opts.laps, grace: this.opts.grace, difficulty: this.opts.difficulty, humans: new Set(this.humans), items: this.opts.items !== false,
      designs: this.designs, equal: !!this.opts.equal, catchUp: !!this.opts.catchUp,
      grip: (WEATHER[this.opts.weather]?.grip || 1) * (this.track.def.theme.grip || 1), // rain, snow
    });
    this.names = this.race.karts.map((k, i) => (k.human ? this.room.players[i].name : CPU_NAMES[i]));
    this.colors = this.race.karts.map((k, i) => (k.human ? this.room.players[i].color : CPU_COLORS[i]));
    // Avoid a CPU sharing a colour with a human.
    this.colors = this.colors.map((c, i) => (!this.race.karts[i].human && this.colors.some((h, j) => j !== i && this.race.karts[j].human && h === c) ? PLAYER_COLORS[(i + 4) % 8] : c));

    this.disposeKarts();
    this.podiumOn = false; this.cardLeft = 1;
    this.hud.classList.remove('podium');
    this.itemVis?.dispose();
    this.itemVis = this.race.items ? new ItemVisuals(this.scene, this.race.items, { sparks: this.sparks, flames: this.flames, smoke: this.smoke }) : null;
    this.kartObjs = this.race.karts.map((k, i) => this.makeKartObj(this.colors[i], this.designs[i]));
    this.race.karts.forEach((k, i) => { if (k.out) this.kartObjs[i].root.visible = false; }); // time trial / CPUs off: no CPU cars
    if (this.itemVis) for (const o of this.kartObjs) this.itemVis.decorate(o);
    this.introT = this.introDur = INTRO_SECONDS; // camera fly-over before the countdown
    this.startTutorial();
    this.lastItemSent = [null, null, null, null];
    this.cameras = this.humans.map(() => new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.4, this.atmo.w.fog[1] + 60)); // nothing is visible past the fog
    this.tapped.fill(0);
    this.shake = this.humans.map(() => 0);
    this.acc = 0;
    this.snap();
    this.buildHud();
    this.resize();
    this.renderer.compile(this.scene, this.cameras[0] || new THREE.PerspectiveCamera()); // no shader hiccups in the race
    this.lastCd = null;
    this.results = null;
    // The podium is built with the track, so the ceremony starts without a stutter
    this.podium ||= new Podium({ title: this.gp ? `${this.gp.name}, ${this.track.def.name}` : this.track.def.name, renderer: this.renderer, quality: this.q });
    this.renderer.shadowMap.needsUpdate = true; // (that used the shadow pass: draw the track's shadows afterwards)
    this.setPaused(false);
    this.hud.classList.add('intro');  // race HUD stays hidden during the fly-over
    this.endShown = null; this.endsEl.className = 'hud-ends';
    this.hud.classList.remove('dim');
    this.room.raceInfo = {};
    this.room.setState('racing', { track: this.opts.track, laps: this.race.laps, weather: this.opts.weather || 'day', ...(this.gp && { cup: this.gp.name, race: this.gp.index + 1, races: this.gp.tracks.length }) });
    this.toast('');
    this.ghostLabel = '';
    this.loadGhost();
  }

  makeKartObj(color, design = 'classic') {
    const root = new THREE.Group();
    const body = makeKartModel(this.models, color, design);
    root.add(body);
    const shadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    shadow.position.y = 0.025;
    root.add(shadow);
    // Exhaust flame: a coloured cone with a white-hot one inside (drift sparks are particles, see emitEffects)
    const glow = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const flame = new THREE.Group(), outer = new THREE.Mesh(this.flameGeo, glow(0xff8a1e, 0.8)), core = new THREE.Mesh(this.flameGeo, glow(0xfff2c8, 0.95));
    core.scale.set(0.5, 0.5, 0.6);
    const { wheels, chassis, driver, brake, detail, exhausts, box, rear } = body.userData;
    exhausts.forEach((p, i) => { // one at the end of every exhaust pipe
      const jet = i ? flame.children[0].clone() : new THREE.Group();
      if (!i) jet.add(outer, core);
      jet.position.copy(p); jet.scale.setScalar(exhausts.length > 1 ? 0.8 : 1);
      flame.add(jet);
    });
    flame.visible = false;
    root.add(flame);
    this.scene.add(root);
    return { root, body, shadow, chassis, driver, brake, detail, exhausts, box, rear, flame, flameMats: [outer.material, core.material], wheels, roll: 0, steer: 0, bumpT: 0, bounce: 0, bounceV: 0, sparkAcc: 0, flameAcc: 0, smokeAcc: 0, trailAcc: 0, dustAcc: 0, skid: [null, null], fov: CAMERA.fov,
      v: { x: 0, y: 0, z: 0, heading: 0, yaw: 0, hop: 0 } }; // v = the smoothed position that is drawn (see interpolate)
  }

  disposeKarts() {
    for (const o of this.kartObjs || []) { o.root.parent?.remove(o.root); disposeKartModel(o.body); for (const m of o.flameMats) m.dispose(); }
    this.kartObjs = null;
  }

  // ---- drawing between physics steps ----
  // Physics runs at a fixed 120 steps/s, the screen at whatever it can do. Cars and projectiles are drawn
  // between their last two steps, so movement is even at any frame rate. Physics itself is untouched.
  snap() {
    for (const k of this.race.karts) { const p = (k.prev ||= {}); p.x = k.x; p.y = k.y; p.z = k.z; p.heading = k.heading; p.yaw = k.visYaw; p.hop = k.hop; }
    if (this.race.items) for (const o of this.race.items.objects) { o.px = o.x; o.py = o.y; o.pz = o.z; }
  }

  interpolate(a) {
    this.race.karts.forEach((k, i) => {
      const v = this.kartObjs[i].v, p = k.prev;
      if (!p || Math.abs(k.x - p.x) + Math.abs(k.z - p.z) > 4) { v.x = k.x; v.y = k.y; v.z = k.z; v.heading = k.heading; v.yaw = k.visYaw; v.hop = k.hop; return; } // respawned
      v.x = p.x + (k.x - p.x) * a; v.y = p.y + (k.y - p.y) * a; v.z = p.z + (k.z - p.z) * a;
      v.heading = p.heading + wrap(k.heading - p.heading) * a; v.yaw = p.yaw + wrap(k.visYaw - p.yaw) * a; v.hop = p.hop + (k.hop - p.hop) * a;
    });
  }

  buildHud() {
    for (const el of this.hud.querySelectorAll('.vp, .spare')) el.remove();
    this.hud.classList.toggle('split', this.humans.length > 1);
    this.vpEls = this.humans.map((slot) => {
      const el = document.createElement('div');
      el.className = 'vp';
      el.style.setProperty('--pc', this.colors[slot]);
      el.innerHTML = `<div class="vp-rush"></div><div class="vp-name"><i></i><span></span></div><div class="vp-pos"></div><div class="vp-lap"></div>
        <div class="vp-speed"></div><div class="vp-warn"></div><div class="vp-msg"></div>
        <div class="vp-item"><div class="vp-item-icon"></div><div class="vp-item-name"></div></div>
        <div class="vp-fx"><span class="vp-fx-icon"></span><span class="vp-fx-bar"><i></i></span></div>
        <div class="vp-coins"><i></i><span>0</span></div><div class="vp-drift"><b></b><span><i></i></span></div>
        <div class="vp-time"><b></b><span></span></div><canvas class="vp-map"></canvas>`;
      el.querySelector('.vp-item').hidden = !this.race.items;
      el.querySelector('.vp-coins').hidden = !this.race.items;
      el.querySelector('.vp-name i').style.background = this.colors[slot];
      el.querySelector('.vp-name span').textContent = this.names[slot];
      this.hud.appendChild(el);
      return {
        el, pos: el.querySelector('.vp-pos'), lap: el.querySelector('.vp-lap'), speed: el.querySelector('.vp-speed'), warn: el.querySelector('.vp-warn'), msg: el.querySelector('.vp-msg'),
        item: el.querySelector('.vp-item'), itemIcon: el.querySelector('.vp-item-icon'), itemName: el.querySelector('.vp-item-name'),
        fx: el.querySelector('.vp-fx'), fxIcon: el.querySelector('.vp-fx-icon'), fxBar: el.querySelector('.vp-fx-bar i'),
        coins: el.querySelector('.vp-coins span'), drift: el.querySelector('.vp-drift'), driftText: el.querySelector('.vp-drift b'), driftBar: el.querySelector('.vp-drift i'), cache: {},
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
    this.setResolution();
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

  setResolution() { this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * this.q.scale * (this.opts.renderScale || 1) * this.dyn.scale); }

  /**
   * Auto quality: if the computer can't hold about 60 frames/s, draw at a lower resolution; go back up in
   * small steps when it has been smooth for a while (and wait longer each time that didn't work out).
   */
  watchSpeed(dt) {
    const d = this.dyn;
    if (!this.q.auto || this.paused || document.hidden || dt > 0.09) return;
    if (d.hold > 0) { d.hold -= dt; return; }
    d.t += dt; d.n++;
    if (d.t < 1.5) return;
    const fps = d.n / d.t; d.t = d.n = 0;
    // Did the last step down help? If not, the resolution isn't the problem: take it back and leave it alone for a while.
    if (d.before && fps < QUALITY.lowerBelow && fps < d.before.fps * 1.08) {
      d.scale = d.before.scale; d.before = null; d.hold = QUALITY.giveUp;
      this.setResolution();
      return;
    }
    const was = { fps, scale: d.scale };
    d.before = null;
    if (fps < QUALITY.lowerBelow && d.scale > QUALITY.minScale) {
      if (d.raised) { d.wait = Math.min(120, d.wait * 2); d.raised = false; }
      d.scale = Math.max(QUALITY.minScale, d.scale * Math.max(0.8, Math.sqrt(fps / 60))); d.good = 0; d.before = was;
    } else if (fps > QUALITY.raiseAbove && d.scale < 1) {
      d.good = (d.good || 0) + 1.5;
      if (d.good < d.wait) return;
      d.scale = Math.min(1, d.scale + 0.12); d.good = 0; d.raised = true;
    } else return;
    d.hold = 1;
    this.setResolution();
  }

  inputFor(slot) {
    // A tap that starts and ends between two frames still counts: ITEM presses are kept until read once.
    const b = this.room.buttons(slot) | this.tapped[slot];
    this.tapped[slot] = 0;
    return { steer: this.room.steerValue(slot), accel: !!(b & BTN.ACCEL), brake: !!(b & BTN.BRAKE), drift: !!(b & BTN.DRIFT), item: !!(b & BTN.ITEM) };
  }

  frame(now) {
    if (!this.running) return;
    requestAnimationFrame((t) => this.frame(t));
    let dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.introT > 0) {
      if (!this.paused) this.introT = Math.max(0, this.introT - dt); // the race clock waits for the fly-over
    } else if (!this.paused && this.race.state !== 'finished') {
      this.acc += dt;
      while (this.acc >= STEP) { this.snap(); this.race.update(STEP, (s) => this.inputFor(s)); this.acc -= STEP; }
    }
    this.handleRaceEvents();
    this.draw(dt);
    this.watchSpeed(dt);
    this.frames++;
    if (now - this.fpsT > 1000) { this.fps = this.frames * 1000 / (now - this.fpsT); this.frames = 0; this.fpsT = now; }
  }

  handleRaceEvents() {
    const r = this.race;
    this.updateEndCountdown();
    if (this.tutorial) this.updateTutorial();
    if (this.introT > INTRO_SECONDS) { if (this.center._intro !== 'tut') { this.center._intro = 'tut'; this.center.innerHTML = ''; } return; }
    if (this.introT <= 0) this.hud.classList.remove('intro'); // fades in with the 3-2-1
    if (this.introT > 0) {
      const gpLine = this.gp ? `${this.gp.name} · Race ${this.gp.index + 1} of ${this.gp.tracks.length}` : `${r.laps} lap${r.laps > 1 ? 's' : ''}`;
      const html = `${this.track.def.name}<small>${gpLine}${this.opts.weather && this.opts.weather !== 'day' ? ', ' + WEATHER[this.opts.weather].name.toLowerCase() : ''}${this.opts.equal ? ', equal karts' : ''}</small>`;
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
      if (e.type === 'lap' && r.karts[e.slot].human && e.lap === r.laps) { this.flashMsg(e.slot, 'FINAL LAP'); sfx.play('lastLap', 0.9); }
      if (e.type === 'respawn' && r.karts[e.slot].human) {
        this.flashMsg(e.slot, 'Car reset');
        sfx.play('drop', 0.8);
        if (!r.karts[e.slot].cpuControl) this.room.event(e.slot, { rst: e.auto ? 'auto' : 'ok', haptic: [40, 40, 40] });
        this.kartObjs[e.slot].skid = [null, null];
      }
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
      if (k.bump) this.addShake(k.slot, Math.min(0.6, k.bump / 25));
      k.bump = 0;
      for (const ev of k.events) {
        if (ev === 'driftSwitch') sfx.play('driftSwitch', k.human ? 1 : 0.4);
        else if (ev.startsWith('spark') && k.human) sfx.play('charge' + ev.slice(5));
        else if (ev.startsWith('boost')) { k.boostColor = KART.miniTurbo[ev.slice(5) - 1]?.color; sfx.play('miniturbo', k.human ? 1 : 0.4); }
      }
      k.events.length = 0;
      if (k.human) {
        const fx = ItemSystem.activeEffect(k);
        this.room.setPlayerInfo(k.slot, {
          pos: k.position, lap: r.displayLap(k), laps: r.laps,
          item: k.item || (k.itemRollT > 0 ? '?' : ''),
          fx: fx ? fx[0] : '', fxT: fx ? Math.ceil(fx[1] * 10) : 0, fxD: fx ? Math.round(fx[2] * 10) : 0,
          drift: k.drifting ? k.driftDir * (k.driftLevel + 1) : 0, coins: k.coins || 0, stuck: k.stuckIn != null ? Math.ceil(k.stuckIn) : 0,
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
      this.itemVis?.onEvent(e, r.karts, this.kartObjs);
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
          if (phone(e.slot)) this.room.event(e.slot, { it: k.item || '', used: e.item, dur: d.kind === 'self' ? d.duration : 0 });
          if (k.human) this.flashMsg(e.slot, `${d.icon} ${d.name}!`);
          break;
        }
        case 'hit':
          sfx.play(HIT_SOUND[e.kind] || 'pop', vol);
          this.addShake(e.slot, e.kind === 'oil' ? 0.2 : 0.8);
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
        case 'boom':
          for (const slot of this.humans) { const q = r.karts[slot], d = Math.hypot(q.x - e.x, q.z - e.z); if (d < 45) this.addShake(slot, (1 - d / 45) * (e.kind === 'bomb' ? 1 : 0.5)); }
          sfx.play(e.kind === 'snow' ? 'pop' : 'explosion', 0.9); break;
        case 'coin': if (e.gained) sfx.play('coin', vol); break;
      }
    }
    items.events.length = 0;
  }

  addShake(slot, a) { const i = this.humans.indexOf(slot); if (i >= 0) this.shake[i] = Math.max(this.shake[i], a); }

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
    const alpha = Math.min(1, this.acc / STEP);
    this.interpolate(alpha);
    r.karts.forEach((k, i) => {
      if (k.out) return;
      const o = this.kartObjs[i], v = o.v;
      o.root.position.set(v.x, v.y + 0.1, v.z); // the track pieces' asphalt surface is 0.1 m up
      o.root.rotation.y = v.yaw;
      const hillPitch = -Math.atan(k.slope * (Math.sin(k.heading) * this.track.tx[Math.max(0, k.hint)] + Math.cos(k.heading) * this.track.tz[Math.max(0, k.hint)]));
      o.body.rotation.x = hillPitch;            // the whole car follows the hill...
      o.body.position.y = v.hop;                // ...and hops on impacts and drift starts
      if (!this.paused) {
        this.emitEffects(k, o, dt);
        // Suspension: a landing or grass shakes the chassis while the wheels stay down
        if (o.lastHop > 0.02 && v.hop <= 0.001) o.bounceV -= 1.1;
        if (k.offroad && Math.abs(k.speed) > 4) o.bounceV += (Math.random() - 0.5) * 60 * dt;
        o.lastHop = v.hop;
        const sub = Math.min(dt, 0.033);
        o.bounceV += (-o.bounce * 260 - o.bounceV * 15) * sub; o.bounce = Math.max(-0.1, Math.min(0.1, o.bounce + o.bounceV * sub));
        o.steer += ((k.drifting ? k.driftSide * 0.32 - (k.input.steer || 0) * 0.16 : -(k.input.steer || 0) * 0.42) - o.steer) * Math.min(1, dt * 14); // counter-steer in a drift
      }
      o.chassis.rotation.set(k.pitch, 0, k.roll * 1.15); // nose dips when braking, body leans in corners
      o.chassis.position.y = o.bounce;
      const braking = k.input.brake && k.speed > 1;
      if (o.braking !== braking) { o.braking = braking; o.brake(braking); }
      // Wheels roll with the car's speed; front wheels follow the steering.
      // On grass and kerbs each wheel also hops by itself, below a steadier body.
      const step = this.paused ? 0 : k.speed * dt, kerb = Math.abs(Math.abs(k.lat) - 7.8) < 0.7, rough = Math.min(1, Math.abs(k.speed) / 14) * (k.offroad ? 0.05 : kerb ? 0.022 : 0.004);
      o.roll += step;
      let wi = 0;
      for (const name in o.wheels) {
        const w = o.wheels[name], u = w.userData, p = wi++;
        w.rotation.x = (w.rotation.x + step / u.r) % (Math.PI * 2);
        if (name[0] === 'f') w.rotation.y = o.steer;
        w.position.y = u.y + Math.max(0, Math.sin(o.roll * 1.9 + p * 2.3) + Math.sin(o.roll * 0.83 + p)) * rough;
      }
      o.driver.rotation.z += (-k.roll * 0.5 - o.steer * 0.06 - o.driver.rotation.z) * Math.min(1, dt * 8); // the racer leans into the turn
      o.root.visible = !(k.recoverT > 0) || Math.sin(k.recoverT * 22) > -0.4; // blinks while it is being put back
      o.flame.visible = k.boostT > 0;
      if (o.flame.visible) {
        const big = k.itemBoostT > 0 ? 1.45 : 1;
        o.flame.scale.set(big, big, big * (0.75 + Math.random() * 0.5));
        o.flameMats[0].color.set(k.itemBoostT > 0 ? 0xff5a1e : k.boostColor || 0xff8a1e);
      }
    });

    this.updateGhost();
    if (!this.paused) this.atmo.update(dt, performance.now() / 1000, this.cameras, { flames: this.flames, sparks: this.sparks, smoke: this.smoke });
    if (!this.paused) {
      for (const p of this.pointSystems) p.update(dt);
      this.itemVis?.update(dt, r.karts, this.kartObjs, alpha);
    }
    const W = this.container.clientWidth, H = this.container.clientHeight;
    this.renderer.setScissorTest(true);
    this.renderer.setViewport(0, 0, W, H); this.renderer.setScissor(0, 0, W, H);
    this.renderer.clear();
    this.humans.forEach((slot, i) => {
      const k = r.karts[slot];
      const cam = this.cameras[i];
      // Fixed chase camera: always the same distance straight behind the kart, no lag or swinging.
      const back = CAMERA.back, up = CAMERA.up, v0 = this.kartObjs[slot].v;
      const fx = Math.sin(v0.heading), fz = Math.cos(v0.heading);
      cam.position.set(v0.x - fx * back, v0.y + up, v0.z - fz * back);
      const look = this.tmpLook || (this.tmpLook = new THREE.Vector3());
      look.set(v0.x + fx * 5, v0.y + 1.3, v0.z + fz * 5);
      // Explosions, hits and hard bumps: a few centimetres of shake for a fraction of a second.
      if (this.shake[i] > 0 && !this.paused) {
        const a = this.shake[i], t = performance.now() / 1000;
        this.shake[i] = Math.max(0, a - dt * CAMERA.shakeFade);
        const dy = Math.sin(t * 71) * a * CAMERA.shake, dx = Math.sin(t * 57 + 1) * a * CAMERA.shake * 0.6;
        cam.position.y += dy; look.y += dy * 0.4; cam.position.x -= fz * dx; cam.position.z += fx * dx;
      }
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
      if (this.camHook) this.camHook(cam, k, i); // screenshots: a free camera can take over (window.__kpGame.camHook)

      // Full models close to this view's camera, light ones further away
      r.karts.forEach((q, j) => { if (!q.out) { const w = this.kartObjs[j]; w.detail((w.v.x - cam.position.x) ** 2 + (w.v.z - cam.position.z) ** 2 < 24 * 24); } });
      // Boost "speed" feel: the field of view widens a little while boosting.
      const o = this.kartObjs[slot];
      const fovGoal = CAMERA.fov + (k.boostT > 0 ? (k.itemBoostT > 0 ? CAMERA.boostFov : CAMERA.miniFov) : 0);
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
    // Maps change slowly: 20 times a second is plenty
    const now = performance.now();
    this.mapDue = now - (this.mapT || 0) > 50;
    if (this.mapDue) {
      this.mapT = now;
      if (this.spareEl) this.drawMinimap();
      if (this.sharedMap) this.drawSharedMap();
    }
    // Engine hum for each player's car (quieter with more players so the total stays the same).
    const live = !this.paused && !this.results;
    this.humans.forEach((slot, i) => {
      const k = r.karts[slot];
      sfx.engine(i, Math.abs(k.speed) / KART.maxSpeed, live && r.state !== 'finished', 1 / Math.sqrt(this.humans.length),
        k.input.accel || k.boostT > 0, k.drifting ? 0.5 + 0.5 * Math.min(1, k.speed / 30) : 0);
    });
  }

  /**
   * Per-car effects: drift sparks (outside rear wheel mostly, coloured by mini-turbo level, swinging over
   * smoothly with driftSide when switching), tyre smoke and skid marks while drifting/sliding, boost
   * flames + a speed trail, oil splashes. Visual only.
   */
  emitEffects(k, o, dt) {
    const yaw = o.v.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -Math.cos(yaw), rz = Math.sin(yaw);
    const at = (lx, ly, lz) => [o.v.x + rx * lx + fx * lz, o.v.y + 0.1 + ly, o.v.z + rz * lx + fz * lz];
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
        const [x, y, z] = at(wheelSide * o.rear.x, 0.05, o.rear.z - 0.3);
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
        const [x, y, z] = at(w * o.rear.x, 0.15, o.rear.z - 0.3);
        this.tmpColor.setRGB(0.86, 0.86, 0.88);
        this.smoke.emit(x, y, z, vx * 0.25 + (Math.random() - 0.5), 0.6 + Math.random() * 0.8, vz * 0.25 + (Math.random() - 0.5), 0.7 + Math.random() * 0.5, this.tmpColor, -0.3, 0.9, 1.8);
      }
      for (let w = 0; w < 2; w++) {
        const [x, , z] = at(w ? o.rear.x : -o.rear.x, 0, o.rear.z - 0.1);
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
        const e = o.exhausts[Math.floor(Math.random() * o.exhausts.length)], [x, y, z] = at(-e.x + (Math.random() - 0.5) * 0.12, e.y + (Math.random() - 0.5) * 0.12, e.z - 0.5);
        this.tmpColor.setHSL(0.05 + Math.random() * 0.08, 1, 0.55);
        this.flames.emit(x, y, z, vx * 0.6 - fx * 9, (Math.random() - 0.3) * 1.5, vz * 0.6 - fz * 9, 0.12 + Math.random() * 0.1, this.tmpColor, 0);
      }
    } else o.flameAcc = 0;
    // Pulling away hard: grey puffs from the exhausts
    if (k.input.accel && k.boostT <= 0 && k.speed > 0.5 && k.speed < 16) {
      o.dustAcc += dt * 16;
      while (o.dustAcc >= 1) {
        o.dustAcc -= 1;
        const e = o.exhausts[Math.floor(Math.random() * o.exhausts.length)], [x, y, z] = at(-e.x, e.y, e.z - 0.1);
        this.tmpColor.setRGB(0.42, 0.42, 0.45);
        this.smoke.emit(x, y, z, vx * 0.5 - fx * 2, 0.7 + Math.random() * 0.5, vz * 0.5 - fz * 2, 0.45, this.tmpColor, -0.5, 0.32, 1.5);
      }
    } else o.dustAcc = 0;
    // Boost item: speed trail streaming from both sidepods (long-lived, so it draws lines behind the car).
    if (k.itemBoostT > 0 || k.starT > 0 || k.tow > 0.5) { // also in a slipstream
      o.trailAcc += dt * 90;
      while (o.trailAcc >= 1) {
        o.trailAcc -= 1;
        const w = Math.random() < 0.5 ? -1 : 1;
        const [x, y, z] = at(w * 1.05, 0.45, -2.2);
        if (k.starT > 0) this.tmpColor.setHSL((performance.now() / 600 + Math.random() * 0.2) % 1, 1, 0.6);
        else if (k.itemBoostT <= 0) this.tmpColor.setRGB(0.5, 0.5, 0.52);
        else this.tmpColor.setRGB(0.55, 0.85, 1);
        this.trail.emit(x, y, z, vx * 0.08, 0, vz * 0.08, 0.35, this.tmpColor, 0, 0.5);
      }
    } else o.trailAcc = 0;
  }

  updateVpHud(i, k) {
    const h = this.vpEls[i];
    const r = this.race;
    if (h.cache.pos !== k.position) { h.cache.pos = k.position; h.pos.innerHTML = `${k.position}<small>${ordinal(k.position).slice(-2)}</small>`; h.pos.dataset.p = k.position; }
    const put = (el, key, txt) => { if (h.cache[key] !== txt) { h.cache[key] = txt; el.textContent = txt; } }; // touch the page only when something changed
    const lapHtml = k.finished ? 'Finished!' : `<small>LAP</small> ${r.displayLap(k)}/${r.laps}`;
    if (h.cache.lap !== lapHtml) { h.lap.innerHTML = lapHtml; h.cache.lap = lapHtml; }
    put(h.speed, 'speed', `${Math.round(Math.abs(k.speed) * 3.6)} km/h`);
    put(h.warn, 'warn', k.wrongWay && !k.finished ? 'WRONG WAY' : k.stuckIn != null && !k.finished ? `STUCK? RESET IN ${Math.max(1, Math.ceil(k.stuckIn))}` : r.items?.objects.some((o) => o.type === 'rocket' && o.target === k.slot && Math.hypot(o.x - k.x, o.z - k.z) < 45) ? 'ROCKET!' : '');
    const cpu = k.human && k.cpuControl && !k.finished;
    if (h.cache.cpu !== cpu) { h.cache.cpu = cpu; h.el.classList.toggle('cpu', cpu); }
    if (h.cache.fin !== k.finished) { h.cache.fin = k.finished; h.el.classList.toggle('fin', k.finished); }
    const rush = k.boostT > 0 && !this.paused;
    if (h.cache.rush !== rush) { h.cache.rush = rush; h.el.classList.toggle('rush', rush); }
    // Lap time (current lap, or the race time once finished) and best lap
    const cur = k.finished ? k.finishTime : r.state === 'racing' ? r.time - k.lapStart : 0;
    put(h.time, 'time', fmtLap(cur));
    const best = k.lapTimes.length ? Math.min(...k.lapTimes) : null;
    const bestTxt = best != null ? `best ${fmtLap(best)}` : '';
    if (h.cache.best !== bestTxt) { h.best.textContent = bestTxt; h.cache.best = bestTxt; }
    if (this.mapDue) this.drawVpMap(h, k);
    const c = h.cache;
    // Drift direction arrow (with the mini-turbo colour)
    const dr = k.drifting ? (k.driftDir > 0 ? '⟩⟩' : '⟨⟨') + k.driftLevel : '';
    if (c.drift !== dr) {
      c.drift = dr;
      h.drift.classList.toggle('on', k.drifting);
      h.driftText.textContent = k.drifting ? (k.driftDir > 0 ? 'DRIFT ▶' : '◀ DRIFT') : '';
      h.drift.style.color = k.driftLevel ? '#' + KART.miniTurbo[k.driftLevel - 1].color.toString(16).padStart(6, '0') : '#fff';
    }
    if (k.drifting) { // how close the next mini-turbo is
      const next = KART.miniTurbo[k.driftLevel], from = k.driftLevel ? KART.miniTurbo[k.driftLevel - 1].at : 0;
      h.driftBar.style.width = `${next ? Math.round(((k.driftCharge - from) / (next.at - from)) * 100) : 100}%`;
    }
    if (!this.race.items) return;
    // Item slot: roulette while rolling, then the item's icon and name.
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
    if (pressed & BTN.RESET && !this.paused && this.humans.includes(slot) && !this.race.requestReset(slot)) this.room.event(slot, { rst: 'no' });
    if (this.race.state === 'racing' && !this.paused) this.tapped[slot] |= pressed & BTN.ITEM;
    // Players can't pause: only the host can (P on the TV keyboard). A pause bit from a phone is ignored.
    if (this.results && !this.resultsLocked()) {
      if (pressed & BTN.DRIFT) this.gp ? this.nextCupRace(this.gp.index === this.gp.tracks.length - 1) : this.rematch();
      else if (pressed & BTN.BRAKE) this.exit();
    }
  }

  // ---- "RACE ENDS IN 20": from the first finisher until the race closes ----
  updateEndCountdown() {
    const left = this.race.endsIn, info = this.room.raceInfo;
    info.t = Math.max(0, Math.floor(this.race.time)); // race clock, for the admin page
    const n = left == null ? null : Math.ceil(left);
    if (n == null) delete info.end; else info.end = Math.ceil(left * 10); // tenths, on every broadcast
    if (n === this.endShown) return;
    if (n != null && this.endShown == null) this.room.event(-1, { end: Math.ceil(left * 10), haptic: [60, 60, 60] }); // phones start at once
    this.endShown = n;
    const el = this.endsEl, last = n != null && n <= RACE.endWarn;
    el.className = 'hud-ends' + (n > 0 ? ' on' : '') + (last ? ' last' : n != null && n <= 10 ? ' soon' : '');
    if (!n) return;
    el.querySelector('b').textContent = n;
    el.querySelector('u').style.width = `${(n / this.race.grace) * 100}%`;
    if (last) { el.querySelector('b').animate?.([{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 420, easing: 'ease-out' }); sfx.play('tick'); }
  }

  // ---- first race: how DRIFT and ITEM work (TV card; new players also get it on their phone) ----
  startTutorial() {
    this.tutorial?.el.remove(); this.tutorial = null;
    const fresh = this.humans.filter((s) => this.room.players[s].fresh);
    if (!fresh.length) return;
    this.introT = this.introDur = INTRO_SECONDS + TUTORIAL_SECONDS;
    const el = document.createElement('div');
    el.className = 'tut';
    el.innerHTML = TUTORIAL_HTML(!!this.race.items);
    this.hud.appendChild(el);
    this.tutorial = { el, fresh, drawn: 0 };
  }

  updateTutorial() {
    const { el, fresh } = this.tutorial;
    // The first picture of a race can take a moment; phones start their card when the TV's is really on screen.
    if (++this.tutorial.drawn === 3) for (const s of fresh) { this.room.players[s] && (this.room.players[s].fresh = false); this.room.event(s, { tut: TUTORIAL_SECONDS, items: this.race.items ? 1 : 0 }); }
    if (this.introT > INTRO_SECONDS) return;
    this.tutorial = null;
    el.classList.add('out');
    setTimeout(() => el.remove(), 400);
  }

  // ---- pause menu: only the host's keyboard opens it (Esc or P). Everyone waits; phones say so. ----
  setPaused(on) {
    if (this.paused === on) return;
    this.paused = on;
    this.last = performance.now(); // the time spent in the menu never reaches the race clock
    if (on) this.room.raceInfo.pz = 1; else delete this.room.raceInfo.pz;
    this.room.event(-1, { pz: on ? 1 : 0 });
    this.tapped.fill(0);
    this.menu?.remove(); this.menu = null;
    if (on) this.openMenu();
  }

  openMenu() {
    const m = this.menu = document.createElement('div');
    m.className = 'pause';
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', 'Race paused');
    this.container.appendChild(m);
    const page = (title, text, items, focus = 0) => {
      m.innerHTML = `<div class="pause-card"><h2>${title}</h2>${text ? `<p>${text}</p>` : ''}<div class="pause-list">${items.map(([label, , cls]) => `<button class="${cls || ''}">${label}</button>`).join('')}</div>
        <small><kbd>↑</kbd> <kbd>↓</kbd> choose, <kbd>Enter</kbd> select, <kbd>Esc</kbd> ${this.menuBack ? 'back' : 'resume'}</small></div>`;
      m.querySelectorAll('button').forEach((b, i) => { b.onclick = items[i][1]; b.onpointerenter = () => b.focus(); });
      m.querySelectorAll('button')[focus].focus();
    };
    const main = (focus = 0) => {
      this.menuBack = null;
      page('Paused', `${this.track.def.name}${this.gp ? `, race ${this.gp.index + 1} of ${this.gp.tracks.length}` : ''}`, [
        ['Resume', () => this.setPaused(false), 'go'],
        ['Restart race', () => ask('Restart the race?', this.gp ? 'This race starts again from the grid. Cup points stay.' : 'Everyone goes back to the grid.', 'Restart race', () => this.restart(), 1)],
        [`Sound: ${sfx.muted ? 'off' : 'on'}`, () => { sfx.toggleMute(); this.opts.onSound?.(); main(2); }],
        ['Return to lobby', () => ask('Return to the lobby?', this.gp ? 'The cup ends here and its points are lost.' : 'This race is not saved.', 'Return to lobby', () => this.exit(), 3)],
      ], focus);
    };
    const ask = (title, text, yes, act, from) => {
      this.menuBack = () => main(from);
      page(title, text, [['No, go back', () => main(from)], [yes, act, 'risky']]);
    };
    main();
  }

  /** Race control from the admin page (the room has checked that it fits the state). The podium still stays up for its full time. */
  adminCommand(cmd, slot) {
    if (cmd === 'again') { if (this.results) this.gp ? this.nextCupRace(this.gp.index === this.gp.tracks.length - 1) : this.rematch(); return; }
    if (cmd === 'lobby') { this.exit(); return; }
    if (this.results) return;
    if (cmd === 'pause' || cmd === 'resume') this.setPaused(cmd === 'pause');
    else if (cmd === 'restart') this.restart();
    else if (cmd === 'reset' && !this.paused && this.humans.includes(slot)) this.race.requestReset(slot);
  }

  /** Same race again from the same grid. */
  restart() {
    this.setPaused(false);
    this.keepGrid = this.grid;
    this.center.innerHTML = '';
    this.start();
  }

  menuKey(e) {
    const btns = [...this.menu.querySelectorAll('button')], at = btns.indexOf(document.activeElement);
    if (e.key === 'Escape') this.menuBack ? this.menuBack() : this.setPaused(false);
    else if (e.key === 'p' || e.key === 'P') this.setPaused(false);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') btns[(at + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length].focus();
    else if (e.key === 'Enter' && at < 0) btns[0].focus();
    else return;                                   // Enter/Space on a focused button is a normal click
    e.preventDefault();
  }

  key(e) {
    if (e.repeat && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) return; // held down: once is enough
    if (this.menu) return this.menuKey(e);
    if (!this.results && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) { e.preventDefault(); this.setPaused(true); return; }
    if (this.introT > 0 && e.key === 'Enter') { this.introT = 0; return; } // Enter on the TV skips the fly-over
    if (e.key === 'm' || e.key === 'M') { this.toast(sfx.toggleMute() ? 'Sound off (M)' : 'Sound on (M)', 1500); this.opts.onSound?.(); }
    if (e.key === '[' || e.key === ']') {
      this.opts.renderScale = Math.max(0.5, Math.min(1.5, (this.opts.renderScale || 1) + (e.key === ']' ? 0.1 : -0.1)));
      this.resize();
      this.toast(`Render scale ${Math.round(this.opts.renderScale * 100)} %`, 1500);
    }
    if (this.results) {
      if (this.resultsLocked()) return; // the podium stays for RACE.podiumHold seconds, whatever is pressed
      if (e.key === 'Enter') this.gp ? this.nextCupRace(this.gp.index === this.gp.tracks.length - 1) : this.rematch();
      if (e.key === 'Escape') this.exit();
    }
  }

  showResults() {
    this.room.setState('results');
    // The phones' own Results sheet: this race's order (the full records page opens inside it)
    this.room.event(-1, { res: { track: this.track.def.name, rows: this.race.results().map((x) => [x.slot, this.names[x.slot], this.colors[x.slot], x.finished ? x.time : null, x.bestLap]) } });
    this.lastOrder = this.race.results().map((x) => x.slot); // next race's grid
    if (this.gp) this.gp.grid = this.lastOrder;
    this.showPodium();
    if (this.gp) return this.showCupResults();
    this.center.className = 'hud-center results wait';
    this.center.innerHTML = `<h2>Results <small>${this.track.def.name}, ${this.race.laps} lap${this.race.laps > 1 ? 's' : ''}</small></h2>${this.resultsTable()}
      <div class="res-btns"><button class="btn" data-a="rematch">Race again <kbd>Enter</kbd></button><button class="btn ghost" data-a="lobby">Return to lobby <kbd>Esc</kbd></button></div>
      <p class="res-hint">On a phone: DRIFT = race again, BRAKE = return to lobby</p>`;
    this.center.querySelector('[data-a=rematch]').onclick = () => this.rematch();
    this.center.querySelector('[data-a=lobby]').onclick = () => this.exit();
    this.results = { at: performance.now() };
    this.hud.classList.add('dim');
    this.holdResults();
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
        const row = this.center.querySelector(`tr[data-slot="${r.slot}"] td:nth-child(3)`);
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
    if (this.ghost) { this.scene.remove(this.ghost.obj); this.ghost.mat.dispose(); }
    this.ghost = null;
    if (!this.opts.ghost || !TRACK_INFO[this.opts.track]) return;
    try {
      const r = await fetch(`/api/ghost?track=${this.opts.track}`);
      const { ghost } = await r.json();
      if (!ghost || !this.running) return;
      const obj = makeKartModel(this.models, '#ffffff', 'apex');
      obj.userData.detail(false);
      disposeKartModel(obj); // the ghost has its own see-through material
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

  // ---- podium: the victory stage with the top three (src/game/podium.js) ----
  showPodium() {
    const top = this.race.results().slice(0, 3);
    this.hud.insertAdjacentHTML('afterbegin', '<div class="pod-fade"></div>');
    setTimeout(() => this.hud.querySelector('.pod-fade')?.remove(), 1200);
    this.podium.show(top.map((x) => ({ obj: this.kartObjs[x.slot], name: this.names[x.slot], color: this.colors[x.slot],
      time: x.finished ? fmtTime(x.time) : 'Not finished', kart: KARTS[this.designs[x.slot]].name })), {
      // Each place is revealed on that player's phone at the moment their kart lands on the TV
      onLand: (i) => {
        const x = top[i];
        sfx.play(i ? 'drop' : 'explosion', i ? 1 : 0.35);
        sfx.play(i ? 'got' : 'finish');
        if (x.human) this.room.event(x.slot, { place: i + 1, haptic: i ? [50, 40, 50] : [80, 50, 80, 50, 250] });
      },
    });
    this.podiumOn = true;
    this.hud.classList.add('podium');
  }

  drawPodium(dt) {
    // The results card slides in after the ceremony; measure it now and then and frame the podium beside it
    const W = this.container.clientWidth, H = this.container.clientHeight, now = performance.now();
    if (this.podium.t >= CUES.card && this.center.classList.contains('wait')) { this.center.classList.remove('wait'); this.cardT = 0; }
    if (this.podium.t < CUES.card) this.cardLeft = 1;
    else if (now - (this.cardT || 0) > 500) { this.cardT = now; this.cardLeft = Math.max(0.3, 1 - (this.center.offsetWidth + W * 0.03) / W); }
    this.podium.draw(this.renderer, dt, W, H, this.cardLeft);
  }

  /** Final order with each driver's kart in their colour. Same rows for a single race and a cup race. */
  resultsTable(points = false) {
    return `<table class="res-table"><tr><th></th><th></th><th>Driver</th><th>Time</th><th>Best lap</th>${points ? '<th>Pts</th>' : ''}</tr>${this.race.results().map((x) => `
      <tr data-slot="${x.slot}" class="${x.position === 1 ? 'first' : ''}"><td><b class="pl p${x.position}">${x.position}</b></td><td class="res-kart">${kartPic(this.designs[x.slot], this.colors[x.slot])}</td>
      <td><span class="res-name">${this.names[x.slot]}</span><span class="res-model">${KARTS[this.designs[x.slot]].name}${x.human ? '' : ', CPU'}</span></td>
      <td>${x.finished ? fmtTime(x.time) : '—'}</td><td>${fmtTime(x.bestLap)}</td>${points ? `<td class="pts">+${pointsFor(x.position)}</td>` : ''}</tr>`).join('')}</table>`;
  }

  /** Grand Prix: race result with points, then the cup standings; next race or the final ranking. */
  showCupResults() {
    const gp = this.gp, cup = { name: gp.name, tracks: gp.tracks };
    const res = this.race.results();
    const before = [...gp.points];
    for (const x of res) gp.points[x.slot] += pointsFor(x.position);
    const last = gp.index === cup.tracks.length - 1;
    const standing = [0, 1, 2, 3].filter((slot) => !this.race.karts[slot].out).sort((a, b) => gp.points[b] - gp.points[a] || a - b);
    const srows = standing.map((slot, i) => `<tr class="${last && i === 0 ? 'winner' : ''}"><td><b class="pl p${i + 1}">${i + 1}</b></td>
      <td><i style="background:${this.colors[slot]}"></i>${this.names[slot]}${this.race.karts[slot].human ? '' : ' <em>CPU</em>'}</td>
      <td class="pts">${gp.points[slot]}</td><td class="muted">${gp.points[slot] - before[slot] ? `+${gp.points[slot] - before[slot]}` : ''}</td></tr>`).join('');
    const nextName = last ? '' : TRACKS[cup.tracks[gp.index + 1]].name;
    this.center.className = 'hud-center results cup wait';
    this.center.innerHTML = `<h2>${cup.name} <small>Race ${gp.index + 1} of ${cup.tracks.length} · ${this.track.def.name}</small></h2>
      <div class="cup-cols">${this.resultsTable(true)}
      <div><h3>${last ? 'Final standings' : 'Cup standings'}</h3><table class="standing">${srows}</table></div></div>
      <div class="res-btns">${last
        ? '<button class="btn" data-a="again">Race again <kbd>Enter</kbd></button><button class="btn ghost" data-a="lobby">Return to lobby <kbd>Esc</kbd></button>'
        : `<button class="btn" data-a="next">Next race: ${nextName} <kbd>Enter</kbd></button><button class="btn ghost" data-a="lobby">Quit the cup <kbd>Esc</kbd></button>`}</div>
      <p class="res-hint">On a phone: DRIFT = ${last ? 'race again' : 'next race'}, BRAKE = return to lobby</p>`;
    if (last) {
      const w = standing[0];
      this.center.querySelector('h2').insertAdjacentHTML('afterend', `<p class="cup-winner">${this.names[w]} wins the ${cup.name}!</p>`);
    }
    this.center.querySelector('[data-a=next]')?.addEventListener('click', () => this.nextCupRace());
    this.center.querySelector('[data-a=again]')?.addEventListener('click', () => this.nextCupRace(true));
    this.center.querySelector('[data-a=lobby]').onclick = () => this.exit();
    this.results = { at: performance.now() };
    this.hud.classList.add('dim');
    this.holdResults();
    this.saveResults(last ? { id: gp.cup, points: gp.points, tracks: gp.tracks } : null);
  }

  /** True while the podium must stay up (the first RACE.podiumHold seconds of the results). */
  resultsLocked() { return !!this.results && performance.now() - this.results.at < RACE.podiumHold * 1000; }

  /** Results buttons are disabled with a countdown until the podium has been up for RACE.podiumHold seconds. */
  holdResults() {
    const btns = [...this.center.querySelectorAll('.res-btns .btn')];
    const hint = this.center.querySelector('.res-hint');
    const hintText = hint?.textContent || '';
    const tick = () => {
      if (!this.results || !this.running) return;
      const left = Math.ceil(RACE.podiumHold - (performance.now() - this.results.at) / 1000);
      if (left > 0) {
        btns.forEach((b) => { b.disabled = true; });
        if (hint) hint.textContent = `Celebrate! You can go on in ${left} s`;
        this.holdT = setTimeout(tick, 250);
      } else {
        btns.forEach((b) => { b.disabled = false; });
        if (hint) hint.textContent = hintText;
      }
    };
    clearTimeout(this.holdT);
    tick();
  }

  nextCupRace(again = false) {
    if (this.resultsLocked()) return;
    const gp = this.gp;
    // The grid follows the last finishing order, also when the cup starts again.
    const next = again ? { ...gp, index: 0, points: [0, 0, 0, 0] } : { ...gp, index: gp.index + 1, points: [...gp.points] };
    if (!this.room.anyPhoneConnected()) return this.exit();
    this.destroy();
    this.onNext?.(next);
  }

  rematch() {
    if (this.resultsLocked()) return;
    if (!this.room.anyPhoneConnected()) return this.exit();
    this.center.innerHTML = '';
    this.start();
  }

  exit() {
    if (this.resultsLocked()) return; // the podium stays up for RACE.podiumHold seconds, no matter what
    this.destroy();
    this.room.setState('lobby');
    this.onExit?.();
  }

  destroy() {
    this.menu?.remove(); this.menu = null;
    this.room.raceInfo = {};
    clearTimeout(this.holdT);
    this.podium?.dispose();
    this.disposeKarts();
    if (this.ghost) this.ghost.mat.dispose();
    this.atmo?.dispose();
    this.trackRoot.userData.dispose();
    for (const d of [this.shadowTex, this.shadowGeo, this.shadowMat, this.flameGeo]) d.dispose();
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
    this.renderer.renderLists.dispose();
    this.container.innerHTML = '';
  }
}
