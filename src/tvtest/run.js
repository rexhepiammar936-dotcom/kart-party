// TV test page (/test): runs real races, driven by CPUs, at different picture sizes and measures them.
// Nothing is sent to the server or saved: the room is a stand-in with the same functions as RoomClient.
import './polyfills.js';
import '@fontsource-variable/saira/standard.css';
import '../tv/tv.css';
import { loadModels } from '../game/models.js';
import { Game, sfx } from '../game/game.js';
import { verdict, bottleneck } from './verdict.js';

const T = window.TVTEST, $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const COLORS = ['#e6402e', '#2e7de6', '#f2c12e', '#36b24a'], KARTS = ['classic', 'ion', 'monster', 'retro'];

// Lightest first. A test marked `needs` is skipped when an earlier one was too slow.
const TESTS = [
  { id: 'm540', name: 'Meadow, 1 player, 540p', track: 'meadow', players: 1, h: 540, quality: 'low' },
  { id: 'm720', name: 'Meadow, 1 player, 720p', track: 'meadow', players: 1, h: 720, quality: 'low' },
  { id: 'm1080', name: 'Meadow, 1 player, 1080p', track: 'meadow', players: 1, h: 1080, quality: 'low', needs: ['m720', 8] },
  { id: 'two', name: 'Meadow, 2 players, 720p', track: 'meadow', players: 2, h: 720, quality: 'low', needs: ['m720', 8] },
  { id: 'city', name: 'City, 1 player, 720p', track: 'city', players: 1, h: 720, quality: 'low', needs: ['m720', 8] },
  { id: 'full', name: 'City, 4 players, full graphics', track: 'city', players: 4, h: 1080, quality: 'high', needs: ['city', 25] },
];

class FakeRoom extends EventTarget {
  constructor(n) {
    super();
    this.raceInfo = {};
    this.players = [0, 1, 2, 3].map((i) => (i < n ? { name: 'Player ' + (i + 1), color: COLORS[i], kart: KARTS[i], car: 'balanced', connected: true, fresh: false } : null));
  }
  buttons() { return 0; }
  steerValue() { return 0; }
}
for (const f of ['event', 'setState', 'setPlayerInfo', 'send', 'kick']) FakeRoom.prototype[f] = () => {};

let game = null;
function startGame(t, models) {
  const room = new FakeRoom(t.players);
  game = new Game({ container: $('stage'), room, models, onExit: () => {},
    options: { track: t.track, laps: 9, difficulty: 'normal', weather: 'day', items: true, ghost: false, quality: t.quality, renderScale: 1, mode: 'single' } });
  game.saveResults = () => {};
  game.introT = 0;
  // CPUs drive everybody; skip the countdown and get up to speed so there is something to draw
  const go = () => game.race.karts.forEach((k) => { if (!k.out) k.cpuControl = true; });
  go();
  for (let i = 0; i < 120 * 12 && game.race.time < 4; i++) { game.race.update(1 / 120, () => ({ steer: 0 })); game.race.events.length = 0; if (game.race.items) game.race.items.events.length = 0; }
  go();
}

/** Exactly `h` lines high, whatever the window and its pixel ratio. */
function setHeight(h) {
  game.opts.renderScale = h / (window.innerHeight * Math.min(window.devicePixelRatio || 1, 1.5) * game.q.scale);
  game.resize();
}

/** Smoothness as seen on screen, then the time one frame really takes (without waiting for the screen). */
async function measure(seconds) {
  const gaps = [], code = [], proto = Game.prototype.frame;
  let last = 0, on = false;
  game.frame = function (now) {
    const a = performance.now();
    proto.call(this, now);
    if (on) { code.push(performance.now() - a); if (last) gaps.push(now - last); last = now; }
  };
  await wait(1500);
  on = true;
  await wait(seconds * 1000);
  while (gaps.length < 3) await wait(200);
  on = false;
  const total = gaps.reduce((a, b) => a + b, 0), sorted = [...gaps].sort((a, b) => b - a);
  const out = { fps: gaps.length * 1000 / total, slow: sorted[Math.floor(gaps.length * 0.02)], code: median(code) };
  // readPixels makes the browser wait until the graphics chip is finished
  game.running = false;
  await wait(60);
  const gl = game.renderer.getContext(), px = new Uint8Array(4), work = [], until = performance.now() + 2500;
  for (let i = 0; i < 40 && (i < 3 || performance.now() < until); i++) {
    const a = performance.now();
    game.draw(1 / 60);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (i) work.push(performance.now() - a);
  }
  out.work = median(work);
  game.running = true; game.last = performance.now(); game.acc = 0;
  const g = game;
  requestAnimationFrame((t) => g.frame(t)); // (does nothing once the race has been stopped)
  return out;
}

function stopGame() {
  if (!game) return;
  game.running = false; game.results = null;
  game.exit(); game = null;
  $('stage').textContent = '';
}

function table(results) {
  const mood = (f) => (f >= 50 ? 'good' : f >= 25 ? 'mid' : 'bad');
  $('speed').innerHTML = '<tr><th>Test race</th><th>Frames/s</th><th>Slowest</th><th>Work</th><th>Code</th></tr>' + TESTS.map((t) => {
    const r = results[t.id];
    return r ? `<tr><td>${t.name}</td><td class="${mood(r.fps)}">${r.fps < 10 ? r.fps.toFixed(1) : Math.round(r.fps)}</td><td>${Math.round(r.slow)} ms</td><td>${Math.round(r.work)} ms</td><td>${Math.round(r.code)} ms</td></tr>`
      : `<tr><td>${t.name}</td><td>–</td><td colspan="3">skipped, too heavy</td></tr>`;
  }).join('');
  $('left').style.display = 'block';
}

async function screenHz() {
  return new Promise((done) => { const t = []; const f = (n) => { t.push(n); if (t.length < 50) requestAnimationFrame(f); else done(1000 / median(t.slice(1).map((x, i) => x - t[i]))); }; requestAnimationFrame(f); });
}

async function run() {
  T.alive = true;
  if (!T.webgl2 || T.done) return;
  // The remote or keyboard must not pause the test race
  addEventListener('keydown', (e) => { if (!T.done) { e.stopImmediatePropagation(); if (e.key === 'Escape' || e.key === 'Enter') e.preventDefault(); } }, true);
  sfx.muted = true; sfx.play = () => {}; sfx.engine = () => {}; // silent, whatever the saved sound setting is
  const hz = await screenHz();
  T.fact('Screen', `${Math.round(hz)} Hz`);
  const t0 = performance.now();
  $('text').textContent = 'Loading the game…';
  const models = await loadModels((p) => { $('text').textContent = `Loading the game, ${Math.round(p * 100)} %`; });
  const results = {}, load = (performance.now() - t0) / 1000;
  let current = '';
  for (let i = 0; i < TESTS.length; i++) {
    const t = TESTS[i];
    if (t.needs && !T.all && !(results[t.needs[0]]?.fps >= t.needs[1])) continue;
    const key = t.track + t.players + t.quality;
    $('tag').style.display = 'block';
    $('tag').textContent = `Test ${i + 1} of ${TESTS.length}: ${t.name}`;
    if (key !== current) {
      const a = performance.now();
      stopGame(); await wait(80);
      startGame(t, models); current = key;
      if (i === 0) { results.start = (performance.now() - a) / 1000; }
    }
    $('page').style.display = 'none';
    setHeight(t.h);
    results[t.id] = await measure(T.seconds || 6);
  }
  T.results = results;
  stopGame();
  T.fact('Loading', `${load.toFixed(1)} s, then ${results.start.toFixed(1)} s to build Meadow`);
  T.fact('Held back by', bottleneck(results));
  table(results);
  const v = verdict(results, T.modern);
  T.finish(v.title, v.text);
}

run().catch((e) => {
  T.fact('Error', String(e?.message || e).slice(0, 110), 'bad');
  T.finish('The test race could not finish', 'Something went wrong while racing. Please send a photo of this screen.');
});
